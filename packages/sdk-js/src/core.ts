// Shared pieces of the browser and Node/Bun entry points. Everything here goes
// through the global OpenTelemetry API, so it works whichever init() ran.
import {
  context,
  logs,
  SeverityNumber,
  SpanKind,
  SpanStatusCode,
  trace,
  type Attributes,
  type Span,
} from "@opentelemetry/api";
import { resourceFromAttributes, type Resource } from "@opentelemetry/resources";

export const SDK_NAME = "dp24x7";
export const SDK_VERSION = "0.1.0";

export interface DPConfig {
  /** Project API key (dp_live_...). Falls back to DP_API_KEY. Without a key the SDK does nothing. */
  apiKey?: string;
  /** DP 24x7 API base URL. Falls back to DP_ENDPOINT, then http://localhost:8080. */
  endpoint?: string;
  /** service.name shown in the dashboard. Falls back to DP_SERVICE / OTEL_SERVICE_NAME. */
  service?: string;
  /** deployment.environment.name, e.g. production or staging. Falls back to DP_ENVIRONMENT. */
  environment?: string;
  /** service.version; errors are grouped per release. Falls back to DP_RELEASE. */
  release?: string;
  /** Fraction of traces to keep, 0..1. Errors captured with captureException are always sent. */
  sampleRate?: number;
  /** Log SDK setup problems to the console. */
  debug?: boolean;
}

export interface ResolvedConfig {
  apiKey: string;
  endpoint: string;
  service: string;
  environment: string;
  release?: string;
  sampleRate: number;
  debug: boolean;
}

function env(name: string): string | undefined {
  const p = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return p?.env?.[name] || undefined;
}

export function resolveConfig(c: DPConfig, defaultService: string): ResolvedConfig | undefined {
  const apiKey = c.apiKey ?? env("DP_API_KEY");
  const debug = c.debug ?? false;
  if (!apiKey) {
    console.warn("[dp24x7] no API key (apiKey or DP_API_KEY); telemetry is disabled");
    return undefined;
  }
  const rate = c.sampleRate ?? Number(env("DP_SAMPLE_RATE") ?? 1);
  return {
    apiKey,
    endpoint: (c.endpoint ?? env("DP_ENDPOINT") ?? "http://localhost:8080").replace(/\/+$/, ""),
    service: c.service ?? env("DP_SERVICE") ?? env("OTEL_SERVICE_NAME") ?? defaultService,
    environment: c.environment ?? env("DP_ENVIRONMENT") ?? "production",
    release: c.release ?? env("DP_RELEASE"),
    sampleRate: Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 1,
    debug,
  };
}

export function buildResource(cfg: ResolvedConfig, extra: Attributes = {}): Resource {
  return resourceFromAttributes({
    "service.name": cfg.service,
    "deployment.environment.name": cfg.environment,
    ...(cfg.release ? { "service.version": cfg.release } : {}),
    "telemetry.distro.name": SDK_NAME,
    "telemetry.distro.version": SDK_VERSION,
    ...extra,
  });
}

export function exporterOptions(cfg: ResolvedConfig, signal: "traces" | "logs") {
  return { url: `${cfg.endpoint}/otlp/v1/${signal}`, headers: { "X-DP-Key": cfg.apiKey } };
}

const tracer = () => trace.getTracer(SDK_NAME, SDK_VERSION);

function toError(e: unknown): Error {
  if (e instanceof Error) return e;
  const err = new Error(typeof e === "string" ? e : safeJSON(e));
  err.name = "NonError";
  return err;
}

function safeJSON(v: unknown): string {
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
}

/**
 * Records an error. With an active span (e.g. inside an instrumented request) the
 * exception is attached to it; otherwise a short "exception" span is created so the
 * error is never lost to sampling decisions of a parent that does not exist.
 */
export function captureException(e: unknown, attributes: Attributes = {}): void {
  const err = toError(e);
  const active = trace.getActiveSpan();
  if (active?.isRecording()) {
    active.recordException(err);
    active.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
    if (Object.keys(attributes).length) active.setAttributes(attributes);
    return;
  }
  const span = tracer().startSpan(
    `exception ${err.name}`,
    { kind: SpanKind.INTERNAL, attributes },
    context.active(),
  );
  span.recordException(err);
  span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
  span.end();
}

/** Tags the current span (and errors recorded on it) with the end user's id. */
export function setUser(id: string | number): void {
  trace.getActiveSpan()?.setAttribute("enduser.id", String(id));
}

const severities = {
  debug: [SeverityNumber.DEBUG, "DEBUG"],
  info: [SeverityNumber.INFO, "INFO"],
  warn: [SeverityNumber.WARN, "WARN"],
  error: [SeverityNumber.ERROR, "ERROR"],
  fatal: [SeverityNumber.FATAL, "FATAL"],
} as const;

/**
 * Sends a log record, correlated with the active trace. Passing an Error as `err`
 * adds exception.* attributes, which the server also groups as an error.
 */
export function log(
  level: keyof typeof severities,
  message: string,
  attributes: Attributes = {},
  err?: unknown,
): void {
  const [severityNumber, severityText] = severities[level];
  const attrs: Attributes = { ...attributes };
  if (err !== undefined) {
    const e = toError(err);
    attrs["exception.type"] = e.name;
    attrs["exception.message"] = e.message;
    if (e.stack) attrs["exception.stacktrace"] = e.stack;
  }
  logs
    .getLogger(SDK_NAME, SDK_VERSION)
    .emit({
      severityNumber,
      severityText,
      body: message,
      attributes: attrs,
      context: context.active(),
    });
}

export interface LLMSpan {
  span: Span;
  /** Token usage reported by the model provider. */
  recordUsage(inputTokens: number, outputTokens: number): void;
  /** Ends the span; pass the error if the call failed. */
  end(err?: unknown): void;
}

/**
 * Starts a span following the OpenTelemetry GenAI conventions so model calls show up
 * on the LLM & Agents page. Use `withLLMSpan` for the common async case.
 */
export function startLLMSpan(
  model: string,
  opts: { system?: string; operation?: string; attributes?: Attributes } = {},
): LLMSpan {
  const operation = opts.operation ?? "chat";
  const span = tracer().startSpan(`${operation} ${model}`, {
    kind: SpanKind.CLIENT,
    attributes: {
      "gen_ai.operation.name": operation,
      "gen_ai.system": opts.system ?? "ollama",
      "gen_ai.provider.name": opts.system ?? "ollama",
      "gen_ai.request.model": model,
      ...opts.attributes,
    },
  });
  return {
    span,
    recordUsage(inputTokens, outputTokens) {
      span.setAttributes({
        "gen_ai.usage.input_tokens": inputTokens,
        "gen_ai.usage.output_tokens": outputTokens,
      });
    },
    end(err) {
      if (err !== undefined) {
        const e = toError(err);
        span.recordException(e);
        span.setStatus({ code: SpanStatusCode.ERROR, message: e.message });
      }
      span.end();
    },
  };
}

/** Runs `fn` inside an LLM span; the span is the active span while `fn` runs. */
export async function withLLMSpan<T>(
  model: string,
  fn: (llm: LLMSpan) => Promise<T>,
  opts?: { system?: string; operation?: string; attributes?: Attributes },
): Promise<T> {
  const llm = startLLMSpan(model, opts);
  try {
    const out = await context.with(trace.setSpan(context.active(), llm.span), () => fn(llm));
    llm.end();
    return out;
  } catch (e) {
    llm.end(e);
    throw e;
  }
}
