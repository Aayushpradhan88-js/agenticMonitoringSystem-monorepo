"""Thin, lazily-imported wrappers over opentelemetry-instrumentation-* packages."""

from __future__ import annotations

import importlib
from typing import Any


def _load(module: str, cls: str, extra: str) -> Any:
    try:
        return getattr(importlib.import_module(module), cls)
    except ImportError as e:
        raise ImportError(f"{module} is not installed; run: pip install 'dp24x7[{extra}]'") from e


def instrument_fastapi(app: Any, **kwargs: Any) -> Any:
    kwargs.setdefault("exclude_spans", ["receive", "send"])  # drop per-ASGI-message "http send" noise
    _load("opentelemetry.instrumentation.fastapi", "FastAPIInstrumentor", "fastapi").instrument_app(app, **kwargs)
    return app


def instrument_flask(app: Any, **kwargs: Any) -> Any:
    _load("opentelemetry.instrumentation.flask", "FlaskInstrumentor", "flask").instrument_app(app, **kwargs)
    return app


def instrument_requests(**kwargs: Any) -> None:
    _load("opentelemetry.instrumentation.requests", "RequestsInstrumentor", "requests")().instrument(**kwargs)


def instrument_httpx(**kwargs: Any) -> None:
    _load("opentelemetry.instrumentation.httpx", "HTTPXClientInstrumentor", "httpx")().instrument(**kwargs)


def instrument_sqlalchemy(engine: Any = None, **kwargs: Any) -> None:
    """Instrument one engine (or, with no engine, every engine created afterwards)."""
    inst = _load("opentelemetry.instrumentation.sqlalchemy", "SQLAlchemyInstrumentor", "sqlalchemy")()
    inst.instrument(**({"engine": engine} if engine is not None else {}), **kwargs)


def instrument_psycopg(**kwargs: Any) -> None:
    _load("opentelemetry.instrumentation.psycopg", "PsycopgInstrumentor", "psycopg")().instrument(**kwargs)
