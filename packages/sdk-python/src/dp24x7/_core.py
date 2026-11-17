"""Setup of the OpenTelemetry pipeline plus error capture helpers."""

from __future__ import annotations

import asyncio
import atexit
import contextvars
import logging
import os
import platform
import sys
import threading
from dataclasses import dataclass, field
from typing import Any

from opentelemetry import _logs, trace
from opentelemetry.sdk._logs import LoggerProvider
from opentelemetry.sdk._logs.export import BatchLogRecordProcessor, LogRecordExporter
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import (
    BatchSpanProcessor,
    ConsoleSpanExporter,
    SimpleSpanProcessor,
    SpanExporter,
)
from opentelemetry.sdk.trace.sampling import ParentBased, TraceIdRatioBased
from opentelemetry.trace import Status, StatusCode

try:  # the handler moved out of the SDK; keep the SDK one as a fallback
    from opentelemetry.instrumentation.logging.handler import LoggingHandler
except ImportError:  # pragma: no cover
    from opentelemetry.sdk._logs import LoggingHandler

from .version import __version__

log = logging.getLogger("dp24x7")
DEFAULT_ENDPOINT = "http://localhost:8080"
# Loggers whose records are never shipped: our own and the export pipeline's,
# so a failing export cannot feed itself.
_IGNORED_LOGGERS = ("dp24x7", "opentelemetry", "urllib3", "requests")

_user: contextvars.ContextVar[str | None] = contextvars.ContextVar("dp24x7_user", default=None)


@dataclass
class _State:
    tracer_provider: TracerProvider | None = None
    logger_provider: LoggerProvider | None = None
    handler: logging.Handler | None = None
    hooks: dict[str, Any] = field(default_factory=dict)
    warned: bool = False


_state = _State()
_lock = threading.Lock()


def init(
    api_key: str | None = None,
    endpoint: str | None = None,
    service: str | None = None,
    environment: str | None = None,
    release: str | None = None,
    sample_rate: float = 1.0,
    debug: bool = False,
    *,
    span_exporter: SpanExporter | None = None,
    log_exporter: LogRecordExporter | None = None,
) -> bool:
    """Start shipping traces, error logs and unhandled exceptions to DP 24x7.

    Every argument falls back to an env var (DP_API_KEY, DP_ENDPOINT, DP_SERVICE /
    OTEL_SERVICE_NAME, DP_ENVIRONMENT, DP_RELEASE). Without an API key this warns once
    and does nothing. Safe to call more than once. ``span_exporter`` / ``log_exporter``
    replace the OTLP exporters (tests, custom pipelines). Returns True when active.
    """
    with _lock:
        if _state.tracer_provider is not None:
            log.debug("dp24x7.init() called again; ignoring")
            return True
        api_key = api_key or os.getenv("DP_API_KEY")
        if not api_key and span_exporter is None:
            if not _state.warned:
                _state.warned = True
                log.warning("dp24x7: no API key (pass api_key= or set DP_API_KEY); telemetry disabled")
            return False
        try:
            _setup(api_key, endpoint, service, environment, release, sample_rate, debug, span_exporter, log_exporter)
        except Exception:  # never take the host app down
            log.exception("dp24x7: initialisation failed; telemetry disabled")
            return False
        return True


def _setup(api_key, endpoint, service, environment, release, sample_rate, debug, span_exporter, log_exporter):
    if debug:
        log.setLevel(logging.DEBUG)
    endpoint = (endpoint or os.getenv("DP_ENDPOINT") or DEFAULT_ENDPOINT).rstrip("/")
    attrs = {
        "deployment.environment.name": environment or os.getenv("DP_ENVIRONMENT") or "production",
        "process.runtime.name": sys.implementation.name,
        "process.runtime.version": platform.python_version(),
        "telemetry.distro.name": "dp24x7",
        "telemetry.distro.version": __version__,
    }
    if service := service or os.getenv("DP_SERVICE") or os.getenv("OTEL_SERVICE_NAME"):
        attrs["service.name"] = service
    if release := release or os.getenv("DP_RELEASE"):
        attrs["service.version"] = release
    resource = Resource.create(attrs)

    if span_exporter is None or log_exporter is None:
        from opentelemetry.exporter.otlp.proto.http import Compression
        from opentelemetry.exporter.otlp.proto.http._log_exporter import OTLPLogExporter
        from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter

        opts = {"headers": {"X-DP-Key": api_key}, "compression": Compression.Gzip}
        span_exporter = span_exporter or OTLPSpanExporter(endpoint=f"{endpoint}/otlp/v1/traces", **opts)
        log_exporter = log_exporter or OTLPLogExporter(endpoint=f"{endpoint}/otlp/v1/logs", **opts)

    tp = TracerProvider(resource=resource, sampler=ParentBased(TraceIdRatioBased(sample_rate)))
    tp.add_span_processor(BatchSpanProcessor(span_exporter))
    if debug:
        tp.add_span_processor(SimpleSpanProcessor(ConsoleSpanExporter()))
    lp = LoggerProvider(resource=resource)
    lp.add_log_record_processor(BatchLogRecordProcessor(log_exporter))
    trace.set_tracer_provider(tp)
    _logs.set_logger_provider(lp)

    handler = LoggingHandler(level=logging.WARNING, logger_provider=lp)
    handler.addFilter(_filter_record)
    logging.getLogger().addHandler(handler)

    _state.tracer_provider, _state.logger_provider, _state.handler = tp, lp, handler
    _install_hooks()
    log.debug("dp24x7 %s: exporting to %s as service %r", __version__, endpoint, service)


def _filter_record(record: logging.LogRecord) -> bool:
    if record.name.startswith(_IGNORED_LOGGERS):
        return False
    if (uid := _user.get()) is not None:
        setattr(record, "enduser.id", uid)  # becomes a log attribute
    return True


# --- unhandled exceptions ---


def _install_hooks() -> None:
    _state.hooks = {"sys": sys.excepthook, "threading": threading.excepthook}
    sys.excepthook = _sys_hook
    threading.excepthook = _thread_hook
    try:
        capture_asyncio_exceptions(asyncio.get_running_loop())
    except RuntimeError:
        pass  # no loop yet; call capture_asyncio_exceptions() from inside one
    atexit.register(flush)


def _sys_hook(exc_type, exc, tb):
    if not issubclass(exc_type, KeyboardInterrupt):
        _record(exc, "unhandled exception", escaped=True)
        flush()
    _state.hooks.get("sys", sys.__excepthook__)(exc_type, exc, tb)


def _thread_hook(args):
    if args.exc_type is not SystemExit and args.exc_value is not None:
        _record(args.exc_value, f"unhandled exception in thread {getattr(args.thread, 'name', '?')}", escaped=True)
        flush()
    _state.hooks.get("threading", threading.__excepthook__)(args)


def capture_asyncio_exceptions(loop: asyncio.AbstractEventLoop | None = None) -> None:
    """Report exceptions that reach the asyncio loop handler (e.g. never-awaited task errors)."""
    loop = loop or asyncio.get_running_loop()
    previous = loop.get_exception_handler()

    def handler(lp, context):
        if isinstance(exc := context.get("exception"), BaseException):
            _record(exc, "unhandled asyncio exception", escaped=True)
        if previous:
            previous(lp, context)
        else:
            lp.default_exception_handler(context)

    loop.set_exception_handler(handler)


# --- public helpers ---


def _record(exc: BaseException, name: str, escaped: bool = False) -> None:
    tp = _state.tracer_provider
    if tp is None:
        return
    try:
        with tp.get_tracer("dp24x7", __version__).start_as_current_span(
            name, record_exception=False, set_status_on_exception=False
        ) as span:
            if (uid := _user.get()) is not None:
                span.set_attribute("enduser.id", uid)
            span.record_exception(exc, attributes={"exception.escaped": escaped})
            span.set_status(Status(StatusCode.ERROR, f"{type(exc).__name__}: {exc}"))
    except Exception:  # pragma: no cover
        log.debug("dp24x7: failed to record exception", exc_info=True)


def capture_exception(exc: BaseException | None = None) -> None:
    """Report a handled exception (defaults to the one being handled) as an error."""
    exc = exc or sys.exc_info()[1]
    if exc is not None:
        _record(exc, "captured exception")


def set_user(user_id: str | int | None) -> None:
    """Attach ``enduser.id`` to the current span and to errors captured in this context."""
    uid = None if user_id is None else str(user_id)
    _user.set(uid)
    if uid is not None:
        trace.get_current_span().set_attribute("enduser.id", uid)


def flush(timeout: float = 5.0) -> bool:
    """Export everything buffered so far. Returns False on timeout or when not initialised."""
    ms = int(timeout * 1000)
    ok = True
    for p in (_state.tracer_provider, _state.logger_provider):
        if p is not None:
            try:
                ok = p.force_flush(ms) and ok
            except Exception:  # pragma: no cover
                ok = False
    return ok and _state.tracer_provider is not None


def shutdown() -> None:
    """Flush and stop exporting; restores the exception hooks. ``init()`` may be called again."""
    with _lock:
        if _state.tracer_provider is None:
            return
        if _state.handler:
            logging.getLogger().removeHandler(_state.handler)
        if sys.excepthook is _sys_hook:
            sys.excepthook = _state.hooks["sys"]
        if threading.excepthook is _thread_hook:
            threading.excepthook = _state.hooks["threading"]
        atexit.unregister(flush)
        _state.tracer_provider.shutdown()
        _state.logger_provider.shutdown()
        _state.tracer_provider = _state.logger_provider = _state.handler = None


def get_tracer(name: str = "dp24x7") -> trace.Tracer:
    """A tracer from the DP 24x7 provider (a no-op tracer before ``init()``)."""
    tp = _state.tracer_provider
    return tp.get_tracer(name, __version__) if tp else trace.get_tracer(name)
