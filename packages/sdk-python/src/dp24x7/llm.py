"""Minimal GenAI-semconv spans for LLM calls."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

from opentelemetry.trace import Span, SpanKind

from ._core import get_tracer


class LLMSpan:
    """Handle yielded by :func:`llm_span`; ``.span`` is the underlying OTel span."""

    def __init__(self, span: Span) -> None:
        self.span = span

    def record_usage(self, input_tokens: int | None = None, output_tokens: int | None = None) -> None:
        if input_tokens is not None:
            self.span.set_attribute("gen_ai.usage.input_tokens", int(input_tokens))
        if output_tokens is not None:
            self.span.set_attribute("gen_ai.usage.output_tokens", int(output_tokens))

    def set_response_model(self, model: str) -> None:
        self.span.set_attribute("gen_ai.response.model", model)


@contextmanager
def llm_span(model: str, system: str = "ollama", operation: str = "chat") -> Iterator[LLMSpan]:
    """Trace one LLM call: ``with llm_span("llama3") as s: ...; s.record_usage(12, 40)``."""
    attrs = {
        "gen_ai.system": system,
        "gen_ai.provider.name": system,
        "gen_ai.operation.name": operation,
        "gen_ai.request.model": model,
    }
    with get_tracer("dp24x7.llm").start_as_current_span(f"{operation} {model}", kind=SpanKind.CLIENT, attributes=attrs) as span:
        yield LLMSpan(span)
