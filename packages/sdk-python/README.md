# dp24x7 — Python SDK for DP 24x7

A thin wrapper around the official OpenTelemetry Python SDK. It ships **traces** and
**error logs** over OTLP/HTTP to DP 24x7 and captures unhandled exceptions. No metrics.

## Install

```bash
pip install -e packages/sdk-python                 # core
pip install -e "packages/sdk-python[fastapi,sqlalchemy]"   # + instrumentations
```

Extras: `fastapi`, `flask`, `requests`, `httpx`, `sqlalchemy`, `psycopg`, `all`.

## Quick start

```python
import logging
import dp24x7

dp24x7.init(
    api_key="dp_live_...",          # or DP_API_KEY
    endpoint="http://localhost:8080",  # or DP_ENDPOINT (default http://localhost:8080)
    service="checkout-api",          # or DP_SERVICE / OTEL_SERVICE_NAME
    environment="staging",           # or DP_ENVIRONMENT (default "production")
    release="1.4.2",                 # or DP_RELEASE
    sample_rate=1.0,                 # head sampling ratio for new traces
)

try:
    1 / 0
except ZeroDivisionError as e:
    dp24x7.capture_exception(e)          # explicit
    logging.getLogger(__name__).exception("boom")  # also becomes an error (WARNING+ logs are shipped)

dp24x7.set_user("user-42")   # enduser.id on the current span and later captured errors
dp24x7.flush()               # also runs automatically at exit
```

Without an API key `init()` logs one warning and does nothing; every other call stays a safe no-op.
Calling `init()` again is ignored.

### What gets captured

| Source               | How                                                                                                                                                                                                                                                            |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spans                | `TracerProvider` + `BatchSpanProcessor`, `ParentBased(TraceIdRatioBased(sample_rate))` sampler                                                                                                                                                                 |
| Logs                 | OTel `LoggingHandler` on the root logger at `WARNING`; `logger.exception()` carries `exception.*` attributes                                                                                                                                                   |
| Unhandled exceptions | `sys.excepthook`, `threading.excepthook`, and the running asyncio loop at `init()` time (call `dp24x7.capture_asyncio_exceptions()` inside a loop started later). The exception is recorded on a span with status ERROR, flushed, then the previous hook runs. |

Resource attributes sent: `service.name`, `service.version` (release), `deployment.environment.name`,
`process.runtime.name`, `process.runtime.version`. Auth header: `X-DP-Key`. Payloads are gzip-compressed protobuf.

### Auto-instrumentation

```python
dp24x7.instrument_fastapi(app)        # dp24x7[fastapi]
dp24x7.instrument_flask(app)          # dp24x7[flask]
dp24x7.instrument_requests()          # dp24x7[requests]
dp24x7.instrument_httpx()             # dp24x7[httpx]
dp24x7.instrument_sqlalchemy(engine)  # dp24x7[sqlalchemy]
dp24x7.instrument_psycopg()           # dp24x7[psycopg]
```

Each imports its `opentelemetry-instrumentation-*` package lazily and raises an `ImportError`
naming the extra to install when it is missing. Call `init()` first.

Note: `opentelemetry-instrumentation-sqlalchemy` 0.66b2 supports `sqlalchemy<2.1`; on 2.1+ it logs an
error and instruments nothing, so pin `sqlalchemy<2.1` until upstream catches up.

### LLM calls

```python
with dp24x7.llm_span("llama3.1:8b", system="ollama", operation="chat") as llm:
    reply = ollama.chat(...)
    llm.record_usage(input_tokens=reply["prompt_eval_count"], output_tokens=reply["eval_count"])
```

Sets `gen_ai.system`, `gen_ai.request.model`, `gen_ai.operation.name` and `gen_ai.usage.*` per the
OTel GenAI semantic conventions. Exceptions inside the block mark the span as an error.

### Custom spans

```python
tracer = dp24x7.get_tracer(__name__)
with tracer.start_as_current_span("rebuild-index"):
    ...
```

## Development

```bash
cd packages/sdk-python
python -m venv .venv && .venv/Scripts/pip install -e ".[dev]"   # bin/pip on Linux/macOS
.venv/Scripts/python -m pytest
```

Tests use in-memory exporters (`init(span_exporter=..., log_exporter=...)`), no network.
