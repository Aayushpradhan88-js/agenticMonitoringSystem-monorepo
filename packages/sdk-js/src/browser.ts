// Browser entry: traces page loads and fetch calls, and captures uncaught errors.
//
//   import { init } from "@dp24x7/sdk/browser";
//   init({ apiKey: "dp_live_...", endpoint: "https://monitor.example.com", service: "lms-web" });
import { context, propagation, trace } from "@opentelemetry/api";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { registerInstrumentations } from "@opentelemetry/instrumentation";
import { DocumentLoadInstrumentation } from "@opentelemetry/instrumentation-document-load";
import { FetchInstrumentation } from "@opentelemetry/instrumentation-fetch";
import {
  BatchSpanProcessor,
  ParentBasedSampler,
  StackContextManager,
  TraceIdRatioBasedSampler,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import {
  buildResource,
  captureException,
  exporterOptions,
  resolveConfig,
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

export interface BrowserConfig extends DPConfig {
  /**
   * Backends that should receive the `traceparent` header so browser and server spans
   * join one trace. Your API must allow that header in CORS. Default: same origin only.
   */
  propagateTraceHeaderCorsUrls?: (string | RegExp)[];
  /** Trace fetch() calls. Default true. */
  instrumentFetch?: boolean;
  /** Trace the initial page load. Default true. */
  instrumentDocumentLoad?: boolean;
}

let provider: TracerProvider | undefined;

export function init(config: BrowserConfig = {}): void {
  if (provider || typeof window === "undefined") return;
  const cfg = resolveConfig(config, "browser-app");
  if (!cfg) return;

  provider = new TracerProvider({
    resource: buildResource(cfg, {
      "process.runtime.name": "browser",
      "user_agent.original": navigator.userAgent,
    }),
    sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(cfg.sampleRate) }),
    spanProcessors: [
      new BatchSpanProcessor({
        exporter: new OTLPTraceExporter(exporterOptions(cfg, "traces")),
        scheduledDelayMillis: 2000,
      }),
    ],
  });
  context.setGlobalContextManager(new StackContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(provider);

  const ingest = new RegExp(`^${cfg.endpoint.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
  const instrumentations = [];
  if (config.instrumentFetch !== false) {
    instrumentations.push(
      new FetchInstrumentation({
        ignoreUrls: [ingest], // never trace the exporter's own requests
        propagateTraceHeaderCorsUrls: config.propagateTraceHeaderCorsUrls ?? [],
      }),
    );
  }
  if (config.instrumentDocumentLoad !== false)
    instrumentations.push(new DocumentLoadInstrumentation());
  registerInstrumentations({ instrumentations });

  const pageAttrs = () => ({
    "url.full": location.href,
    "user_agent.original": navigator.userAgent,
  });
  window.addEventListener("error", (ev) => {
    // Resource load failures (img/script 404s) have no error object; skip them.
    if (ev.error || ev.message) captureException(ev.error ?? ev.message, pageAttrs());
  });
  window.addEventListener("unhandledrejection", (ev) => captureException(ev.reason, pageAttrs()));

  // Pages can close at any moment: send what is buffered when the tab is hidden.
  const flush = () => void provider?.forceFlush();
  document.addEventListener(
    "visibilitychange",
    () => document.visibilityState === "hidden" && flush(),
  );
  window.addEventListener("pagehide", flush);

  if (cfg.debug) console.info(`[dp24x7] browser SDK started for ${cfg.service} → ${cfg.endpoint}`);
}

/** Sends everything buffered now, e.g. before a manual redirect. */
export async function flush(): Promise<void> {
  await provider?.forceFlush();
}
