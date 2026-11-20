// Node.js and Bun entry. Call init() before your app imports http, express, pg, etc.
// so auto-instrumentation can patch them, for example from a preload file:
//
//   // instrument.ts
//   import { init } from "@dp24x7/sdk/node";
//   init({ service: "lms-api" });
//
//   node --import ./instrument.js server.js     (Node)
//   bun --preload ./instrument.ts server.ts     (Bun)
//
// Bun does not support Node's module patching for every library, so on Bun wrap your
// fetch handler with instrumentHandler() to get request spans and error capture.
import {
  context,
  propagation,
  SpanKind,
  SpanStatusCode,
  trace,
  logs,
  ROOT_CONTEXT,
  type Attributes,
} from "@opentelemetry/api";
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
  CompositePropagator,
  W3CBaggagePropagator,
  W3CTraceContextPropagator,
} from "@opentelemetry/core";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { registerInstrumentations } from "@opentelemetry/instrumentation";
import { BatchLogRecordProcessor, LoggerProvider } from "@opentelemetry/sdk-logs";
import {
  BatchSpanProcessor,
  ParentBasedSampler,
  TraceIdRatioBasedSampler,
  TracerProvider,
  type ReadableSpan,
  type Span,
  type SpanProcessor,
} from "@opentelemetry/sdk-trace";
import {
  buildResource,
  captureException,
  exporterOptions,
  resolveConfig,
  SDK_NAME,
  SDK_VERSION,
  type DPConfig,
} from "./core.js";

export {
  captureException,
  log,
  setUser,
  startLLMSpan,
  withLLMSpan,
  type DPConfig,
  type LLMSpan,
} from "./core.js";

export interface NodeConfig extends DPConfig {
  /** Patch http, express, fastify, pg, mysql, redis, ... automatically. Default true (Node only). */
  autoInstrument?: boolean;
}

const isBun = typeof (globalThis as { Bun?: unknown }).Bun !== "undefined";
let tracerProvider: TracerProvider | undefined;
let loggerProvider: LoggerProvider | undefined;

export function init(config: NodeConfig = {}): void {
  if (tracerProvider) return;
  const cfg = resolveConfig(config, "node-app");
  if (!cfg) return;

  const runtime = isBun
    ? {
        "process.runtime.name": "bun",
        "process.runtime.version": (globalThis as any).Bun.version as string,
      }
    : { "process.runtime.name": "nodejs", "process.runtime.version": process.versions.node };
  const resource = buildResource(cfg, runtime);

  tracerProvider = new TracerProvider({
    resource,
    sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(cfg.sampleRate) }),
    spanProcessors: [
      new RouteToServerSpan(),
      new BatchSpanProcessor({ exporter: new OTLPTraceExporter(exporterOptions(cfg, "traces")) }),
    ],
  });
  loggerProvider = new LoggerProvider({
    resource,
    processors: [
      new BatchLogRecordProcessor({ exporter: new OTLPLogExporter(exporterOptions(cfg, "logs")) }),
    ],
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(
    new CompositePropagator({
      propagators: [new W3CTraceContextPropagator(), new W3CBaggagePropagator()],
    }),
  );
  trace.setGlobalTracerProvider(tracerProvider);
  logs.setGlobalLoggerProvider(loggerProvider);

  if (config.autoInstrument ?? !isBun) {
    registerInstrumentations({
      instrumentations: getNodeAutoInstrumentations({
        "@opentelemetry/instrumentation-fs": { enabled: false }, // very noisy, rarely useful
        "@opentelemetry/instrumentation-http": {
          ignoreOutgoingRequestHook: (req) => isIngest(cfg.endpoint, req), // the exporter's own requests
        },
      }),
    });
  }

  // Listening for these events stops the runtime's default crash. When the app has no
  // handler of its own, behave like the default (print, exit 1) after exporting the error.
  const crash = (event: "uncaughtException" | "unhandledRejection") => (err: unknown) => {
    captureException(err, { "exception.escaped": true });
    if (process.listenerCount(event) > 1) {
      void flush();
      return;
    }
    console.error(err);
    void flush(2000).finally(() => process.exit(1));
  };
  process.on("uncaughtException", crash("uncaughtException"));
  process.on("unhandledRejection", crash("unhandledRejection"));

  const onSignal = (sig: NodeJS.Signals) => {
    void shutdown().finally(() => {
      // Re-raise only if nobody else handles the signal, so the default action (exit) runs.
      if (process.listenerCount(sig) === 0) process.kill(process.pid, sig);
    });
  };
  process.once("SIGTERM", onSignal);
  process.once("SIGINT", onSignal);
  process.once("beforeExit", () => void shutdown());

  if (cfg.debug)
    console.info(
      `[dp24x7] ${runtime["process.runtime.name"]} SDK started for ${cfg.service} → ${cfg.endpoint}`,
    );
}

/**
 * Framework instrumentations (express, koa, ...) put http.route on their own child
 * spans, but the HTTP server span does not always receive it, and the Performance
 * page groups requests by the server span's route. While a server span is still
 * open, copy the route from its request-handler child onto it.
 */
class RouteToServerSpan implements SpanProcessor {
  private open = new Map<string, Span>();

  onStart(span: Span): void {
    if (span.kind === SpanKind.SERVER) {
      this.open.set(span.spanContext().spanId, span);
      return;
    }
    // Handler spans start with http.route set but may end after the server span.
    const parentId = span.parentSpanContext?.spanId;
    const route = span.attributes["http.route"];
    const server = parentId ? this.open.get(parentId) : undefined;
    if (!server || typeof route !== "string" || !route) return;
    // The request handler's route is the most specific; middleware routes are a fallback.
    const handler = span.attributes["express.type"] === "request_handler";
    const parent = server as unknown as ReadableSpan;
    if (parent.attributes["http.route"] && !handler) return;
    server.setAttribute("http.route", route);
    server.updateName(`${parent.attributes["http.request.method"] ?? "GET"} ${route}`);
  }

  onEnd(span: ReadableSpan): void {
    if (span.kind === SpanKind.SERVER) this.open.delete(span.spanContext().spanId);
  }

  forceFlush(): Promise<void> {
    return Promise.resolve();
  }

  shutdown(): Promise<void> {
    this.open.clear();
    return Promise.resolve();
  }
}

function isIngest(
  endpoint: string,
  req: {
    hostname?: string | null;
    host?: string | null;
    port?: string | number | null;
    path?: string | null;
  },
) {
  try {
    const u = new URL(endpoint);
    return (req.hostname ?? req.host) === u.hostname && (req.path ?? "").startsWith("/otlp/");
  } catch {
    return false;
  }
}

/** Exports everything buffered, waiting at most `timeoutMs`. */
export async function flush(timeoutMs = 5000): Promise<void> {
  const work = Promise.all([tracerProvider?.forceFlush(), loggerProvider?.forceFlush()]);
  await Promise.race([work, new Promise((r) => setTimeout(r, timeoutMs).unref?.())]).catch(
    () => {},
  );
}

let shuttingDown: Promise<void> | undefined;
/** Flushes and stops the SDK. Called automatically on SIGTERM/SIGINT and normal exit. */
export function shutdown(): Promise<void> {
  shuttingDown ??= Promise.all([tracerProvider?.shutdown(), loggerProvider?.shutdown()])
    .then(() => {})
    .catch(() => {});
  return shuttingDown;
}

type FetchHandler = (req: Request, ...rest: any[]) => Response | Promise<Response>;

/**
 * Wraps a fetch-style handler (Bun.serve, Hono, Elysia, Next route handlers) in a
 * server span and records thrown errors. `route` maps a request to its route
 * template (e.g. "/users/:id") so the Performance page groups requests correctly.
 */
export function instrumentHandler<H extends FetchHandler>(
  handler: H,
  opts: { route?: (req: Request) => string | undefined } = {},
): H {
  const tracer = trace.getTracer(SDK_NAME, SDK_VERSION);
  return (async (req: Request, ...rest: any[]) => {
    const url = new URL(req.url);
    const route = opts.route?.(req);
    const parent = propagation.extract(ROOT_CONTEXT, Object.fromEntries(req.headers));
    const attributes: Attributes = {
      "http.request.method": req.method,
      "url.full": req.url,
      "url.path": url.pathname,
      "user_agent.original": req.headers.get("user-agent") ?? "",
      ...(route ? { "http.route": route } : {}),
    };
    const span = tracer.startSpan(
      `${req.method} ${route ?? url.pathname}`,
      { kind: SpanKind.SERVER, attributes },
      parent,
    );
    return context.with(trace.setSpan(parent, span), async () => {
      try {
        const res = await handler(req, ...rest);
        span.setAttribute("http.response.status_code", res.status);
        if (res.status >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
        return res;
      } catch (e) {
        captureException(e);
        span.setAttribute("http.response.status_code", 500);
        throw e;
      } finally {
        span.end();
      }
    });
  }) as H;
}
