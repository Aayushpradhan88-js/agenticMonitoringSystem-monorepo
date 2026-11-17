package dp24x7

import (
	"context"

	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

// LLMSpan is a span around one LLM call, using the OTel GenAI conventions.
type LLMSpan struct {
	trace.Span // The underlying span, for extra attributes.
}

// StartLLMSpan starts a "chat {model}" client span for a call to model on
// system (the provider: "openai", "anthropic", "ollama", ...). End it with End.
//
//	ctx, llm := dp24x7.StartLLMSpan(ctx, "llama3.2", "ollama")
//	resp, err := client.Chat(ctx, req)
//	llm.RecordUsage(resp.PromptTokens, resp.CompletionTokens)
//	llm.End(err)
func StartLLMSpan(ctx context.Context, model, system string) (context.Context, *LLMSpan) {
	ctx, span := tracer().Start(ctx, "chat "+model,
		trace.WithSpanKind(trace.SpanKindClient),
		trace.WithAttributes(
			attribute.String("gen_ai.operation.name", "chat"),
			attribute.String("gen_ai.system", system),
			attribute.String("gen_ai.provider.name", system),
			attribute.String("gen_ai.request.model", model),
		))
	return ctx, &LLMSpan{span}
}

// RecordUsage sets the input (prompt) and output (completion) token counts.
func (s *LLMSpan) RecordUsage(in, out int) {
	s.SetAttributes(
		attribute.Int("gen_ai.usage.input_tokens", in),
		attribute.Int("gen_ai.usage.output_tokens", out),
	)
}

// End ends the span; a non-nil err is recorded as an exception.
func (s *LLMSpan) End(err error) {
	if err != nil {
		recordException(s.Span, typeName(err), err.Error(), stack())
	}
	s.Span.End()
}
