import asyncio
import logging
import sys
import threading

import pytest
from opentelemetry import trace
from opentelemetry.sdk._logs.export import InMemoryLogRecordExporter
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.trace import StatusCode

import dp24x7
from dp24x7 import _core


def exc_event(span):
    return next(e for e in span.events if e.name == "exception")


def test_no_api_key_warns_once_and_noops(caplog):
    with caplog.at_level(logging.WARNING, logger="dp24x7"):
        assert dp24x7.init() is False
        assert dp24x7.init() is False
    assert sum("no API key" in r.message for r in caplog.records) == 1
    # every public call stays safe without init
    dp24x7.capture_exception(ValueError("x"))
    dp24x7.set_user("u")
    with dp24x7.llm_span("m") as s:
        s.record_usage(1, 2)
    assert dp24x7.flush() is False
    dp24x7.shutdown()


def test_env_fallbacks_resource_and_idempotence(monkeypatch):
    monkeypatch.setenv("DP_API_KEY", "dp_live_env")
    monkeypatch.setenv("OTEL_SERVICE_NAME", "from-otel")
    monkeypatch.setenv("DP_RELEASE", "9.9")
    exp = InMemorySpanExporter()
    assert dp24x7.init(span_exporter=exp, log_exporter=InMemoryLogRecordExporter())
    handlers = len(logging.getLogger().handlers)
    assert dp24x7.init() is True
    assert len(logging.getLogger().handlers) == handlers
    with dp24x7.get_tracer().start_as_current_span("x"):
        pass
    dp24x7.flush()
    res = exp.get_finished_spans()[0].resource.attributes
    assert res["service.name"] == "from-otel"
    assert res["service.version"] == "9.9"
    assert res["deployment.environment.name"] == "production"
    assert res["process.runtime.name"] == sys.implementation.name
    assert res["process.runtime.version"]


def test_otlp_exporters_endpoint_and_auth_header(monkeypatch):
    from opentelemetry.exporter.otlp.proto.http import _log_exporter, trace_exporter

    calls = {}
    monkeypatch.setattr(trace_exporter, "OTLPSpanExporter", lambda **kw: calls.setdefault("traces", kw) and InMemorySpanExporter())
    monkeypatch.setattr(_log_exporter, "OTLPLogExporter", lambda **kw: calls.setdefault("logs", kw) and InMemoryLogRecordExporter())
    assert dp24x7.init(api_key="dp_live_k", endpoint="http://dp.example:8080/", service="s")
    assert calls["traces"]["endpoint"] == "http://dp.example:8080/otlp/v1/traces"
    assert calls["logs"]["endpoint"] == "http://dp.example:8080/otlp/v1/logs"
    assert calls["traces"]["headers"] == {"X-DP-Key": "dp_live_k"}


def test_capture_exception_records_error_span_with_user(sink):
    dp24x7.set_user(42)
    try:
        raise ValueError("bad input")
    except ValueError:
        dp24x7.capture_exception()
    (span,) = sink.spans()
    assert span.status.status_code is StatusCode.ERROR
    assert span.attributes["enduser.id"] == "42"
    ev = exc_event(span)
    assert ev.attributes["exception.type"] == "ValueError"
    assert ev.attributes["exception.message"] == "bad input"
    assert 'File "' in ev.attributes["exception.stacktrace"]
    assert span.resource.attributes["service.name"] == "svc"
    assert span.resource.attributes["service.version"] == "1.2.3"


def test_set_user_on_current_span(sink):
    with dp24x7.get_tracer().start_as_current_span("req"):
        dp24x7.set_user("alice")
    assert sink.spans()[0].attributes["enduser.id"] == "alice"


def test_logger_exception_is_shipped_with_exception_attrs(sink):
    logging.getLogger("app").info("below WARNING: not shipped")
    try:
        {}["k"]
    except KeyError:
        logging.getLogger("app").exception("lookup failed")
    logging.getLogger("opentelemetry.exporter").warning("pipeline noise: not shipped")
    (rec,) = sink.logs()
    assert rec.body == "lookup failed"
    assert rec.attributes["exception.type"] == "KeyError"
    assert "exception.stacktrace" in rec.attributes


def test_sys_excepthook_records_then_chains(sink, monkeypatch):
    seen = []
    monkeypatch.setitem(_core._state.hooks, "sys", lambda *a: seen.append(a[0]))
    try:
        raise RuntimeError("crash")
    except RuntimeError:
        sys.excepthook(*sys.exc_info())
    assert seen == [RuntimeError]
    (span,) = sink.spans()
    assert span.status.status_code is StatusCode.ERROR
    assert exc_event(span).attributes["exception.escaped"] is True


def test_thread_excepthook(sink, monkeypatch):
    seen = []
    monkeypatch.setitem(_core._state.hooks, "threading", lambda args: seen.append(args.exc_type))
    t = threading.Thread(target=lambda: 1 / 0, name="worker")
    t.start()
    t.join()
    assert seen == [ZeroDivisionError]
    (span,) = sink.spans()
    assert span.name == "unhandled exception in thread worker"


def test_asyncio_handler(sink):
    async def main():
        dp24x7.capture_asyncio_exceptions()
        asyncio.get_running_loop().call_exception_handler({"message": "x", "exception": OSError("io")})

    asyncio.run(main())
    assert exc_event(sink.spans()[0]).attributes["exception.type"] == "OSError"


def test_shutdown_restores_hooks(sink):
    assert sys.excepthook is _core._sys_hook
    dp24x7.shutdown()
    assert sys.excepthook is not _core._sys_hook


def test_llm_span(sink):
    with dp24x7.llm_span("llama3", system="ollama") as llm:
        llm.record_usage(input_tokens=10, output_tokens=25)
    (span,) = sink.spans()
    assert span.name == "chat llama3"
    assert span.kind is trace.SpanKind.CLIENT
    assert span.attributes["gen_ai.system"] == "ollama"
    assert span.attributes["gen_ai.request.model"] == "llama3"
    assert span.attributes["gen_ai.operation.name"] == "chat"
    assert span.attributes["gen_ai.usage.input_tokens"] == 10
    assert span.attributes["gen_ai.usage.output_tokens"] == 25


def test_llm_span_error(sink):
    with pytest.raises(TimeoutError), dp24x7.llm_span("m"):
        raise TimeoutError("slow model")
    (span,) = sink.spans()
    assert span.status.status_code is StatusCode.ERROR


def test_sample_rate_zero_drops_new_traces():
    exp = InMemorySpanExporter()
    dp24x7.init(api_key="k", sample_rate=0.0, span_exporter=exp, log_exporter=InMemoryLogRecordExporter())
    with dp24x7.get_tracer().start_as_current_span("x"):
        pass
    dp24x7.flush()
    assert exp.get_finished_spans() == ()


def test_missing_instrumentation_gives_clear_error(monkeypatch):
    monkeypatch.setitem(sys.modules, "opentelemetry.instrumentation.flask", None)
    with pytest.raises(ImportError, match=r"dp24x7\[flask\]"):
        dp24x7.instrument_flask(object())


def test_fastapi_and_sqlalchemy_instrumentation(sink):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine, text

    engine = create_engine("sqlite://")
    dp24x7.instrument_sqlalchemy(engine)
    app = FastAPI()

    @app.get("/items/{item_id}")
    def item(item_id: int):
        with engine.connect() as c:
            return {"v": c.execute(text("select :x"), {"x": item_id}).scalar()}

    dp24x7.instrument_fastapi(app)
    assert TestClient(app).get("/items/7").json() == {"v": 7}
    spans = sink.spans()
    server = next(s for s in spans if s.kind is trace.SpanKind.SERVER)
    assert server.attributes["http.route"] == "/items/{item_id}"
    assert not [s for s in spans if s.name.endswith("http send")]
    db = next(s for s in spans if {"db.system", "db.system.name"} & set(s.attributes))
    assert db.context.trace_id == server.context.trace_id
