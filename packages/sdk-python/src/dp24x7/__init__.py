"""DP 24x7 SDK: a thin wrapper over OpenTelemetry that ships traces and errors to DP 24x7."""

from ._core import (
    capture_asyncio_exceptions,
    capture_exception,
    flush,
    get_tracer,
    init,
    set_user,
    shutdown,
)
from .instrument import (
    instrument_fastapi,
    instrument_flask,
    instrument_httpx,
    instrument_psycopg,
    instrument_requests,
    instrument_sqlalchemy,
)
from .llm import LLMSpan, llm_span
from .version import __version__

__all__ = [
    "LLMSpan",
    "__version__",
    "capture_asyncio_exceptions",
    "capture_exception",
    "flush",
    "get_tracer",
    "init",
    "instrument_fastapi",
    "instrument_flask",
    "instrument_httpx",
    "instrument_psycopg",
    "instrument_requests",
    "instrument_sqlalchemy",
    "llm_span",
    "set_user",
    "shutdown",
]
