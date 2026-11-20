import { afterEach, beforeAll, expect, test } from "bun:test";
import { context, SpanStatusCode, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import { captureException, resolveConfig, setUser, withLLMSpan } from "./core";

const exporter = new InMemorySpanExporter();

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(
    new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] }),
  );
});
afterEach(() => exporter.reset());

test("resolveConfig disables the SDK without an API key", () => {
  const prev = process.env.DP_API_KEY;
  delete process.env.DP_API_KEY;
  expect(resolveConfig({}, "x")).toBeUndefined();
  process.env.DP_API_KEY = prev;
});

test("resolveConfig applies defaults and trims the endpoint", () => {
  const cfg = resolveConfig(
    { apiKey: "dp_live_x", endpoint: "https://m.example.com/", sampleRate: 4 },
    "svc",
  );
  expect(cfg).toMatchObject({
    endpoint: "https://m.example.com",
    service: "svc",
    environment: "production",
    sampleRate: 1,
  });
});

test("captureException without an active span creates an error span with an exception event", () => {
  captureException(new TypeError("boom"));
  const [span] = exporter.getFinishedSpans();
  expect(span?.status.code).toBe(SpanStatusCode.ERROR);
  const ev = span?.events.find((e) => e.name === "exception");
  expect(ev?.attributes?.["exception.type"]).toBe("TypeError");
  expect(ev?.attributes?.["exception.message"]).toBe("boom");
  expect(String(ev?.attributes?.["exception.stacktrace"])).toContain("core.test.ts");
});

test("captureException and setUser attach to the active span", () => {
  const tracer = trace.getTracer("t");
  tracer.startActiveSpan("GET /x", (span) => {
    setUser(42);
    captureException("plain string");
    span.end();
  });
  const spans = exporter.getFinishedSpans();
  expect(spans).toHaveLength(1);
  expect(spans[0]?.attributes["enduser.id"]).toBe("42");
  expect(spans[0]?.events[0]?.attributes?.["exception.type"]).toBe("NonError");
});

test("withLLMSpan records GenAI attributes and usage", async () => {
  const out = await withLLMSpan("llama3.1:8b", async (llm) => {
    llm.recordUsage(12, 34);
    return "hi";
  });
  expect(out).toBe("hi");
  const [span] = exporter.getFinishedSpans();
  expect(span?.name).toBe("chat llama3.1:8b");
  expect(span?.attributes).toMatchObject({
    "gen_ai.request.model": "llama3.1:8b",
    "gen_ai.system": "ollama",
    "gen_ai.usage.input_tokens": 12,
    "gen_ai.usage.output_tokens": 34,
  });
});

test("withLLMSpan marks failures and rethrows", async () => {
  await expect(withLLMSpan("m", async () => Promise.reject(new Error("timeout")))).rejects.toThrow(
    "timeout",
  );
  expect(exporter.getFinishedSpans()[0]?.status.code).toBe(SpanStatusCode.ERROR);
});
