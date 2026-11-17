import pytest
from opentelemetry import _logs, trace
from opentelemetry.sdk._logs.export import InMemoryLogRecordExporter
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.util._once import Once

import dp24x7
from dp24x7 import _core


def _reset_globals():
    trace._TRACER_PROVIDER_SET_ONCE = Once()
    trace._TRACER_PROVIDER = None
    _logs._internal._LOGGER_PROVIDER_SET_ONCE = Once()
    _logs._internal._LOGGER_PROVIDER = None


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    for var in ("DP_API_KEY", "DP_ENDPOINT", "DP_SERVICE", "OTEL_SERVICE_NAME", "DP_ENVIRONMENT", "DP_RELEASE"):
        monkeypatch.delenv(var, raising=False)
    _reset_globals()
    _core._state.warned = False
    yield
    dp24x7.shutdown()
    _core._user.set(None)
    _reset_globals()


class Sink:
    def __init__(self):
        self.spans_exp = InMemorySpanExporter()
        self.logs_exp = InMemoryLogRecordExporter()

    def spans(self):
        dp24x7.flush()
        return self.spans_exp.get_finished_spans()

    def logs(self):
        dp24x7.flush()
        return [getattr(r, "log_record", r) for r in self.logs_exp.get_finished_logs()]


@pytest.fixture
def sink():
    s = Sink()
    assert dp24x7.init(
        api_key="dp_live_test", service="svc", environment="test", release="1.2.3",
        span_exporter=s.spans_exp, log_exporter=s.logs_exp,
    )
    return s
