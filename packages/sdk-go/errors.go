package dp24x7

import (
	"context"
	"fmt"
	"runtime"
	"strings"

	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
)

type userKey struct{}

// SetUser attaches a user id to the current span (as user.id / enduser.id) so
// errors in this request are attributed to the user. The returned context also
// carries the id, which SlogHandler adds to log records and CaptureError adds
// to standalone error spans.
func SetUser(ctx context.Context, id string) context.Context {
	trace.SpanFromContext(ctx).SetAttributes(userAttrs(id)...)
	return context.WithValue(ctx, userKey{}, id)
}

func userAttrs(id string) []attribute.KeyValue {
	return []attribute.KeyValue{attribute.String("user.id", id), attribute.String("enduser.id", id)}
}

// CaptureError records err as an exception event (with a Go stack trace) on
// the span in ctx and marks it as failed. Without a recording span it records
// the error on a new standalone span. A nil err is ignored.
func CaptureError(ctx context.Context, err error) {
	if err == nil {
		return
	}
	withSpan(ctx, "error", func(span trace.Span) {
		recordException(span, typeName(err), err.Error(), stack())
	})
}

// Recover reports a panic on the span in ctx (or a standalone span) and stops
// it from crashing the program. Use it as the first defer in goroutines:
//
//	go func() { defer dp24x7.Recover(ctx); work() }()
func Recover(ctx context.Context) {
	if p := recover(); p != nil {
		logger.Printf("recovered panic: %v", p)
		withSpan(ctx, "panic", func(span trace.Span) { recordPanic(span, p) })
	}
}

func withSpan(ctx context.Context, name string, fn func(trace.Span)) {
	span := trace.SpanFromContext(ctx)
	if !span.IsRecording() {
		ctx, span = tracer().Start(ctx, name)
		defer span.End()
	}
	if id, ok := ctx.Value(userKey{}).(string); ok {
		span.SetAttributes(userAttrs(id)...)
	}
	fn(span)
}

func recordPanic(span trace.Span, p any) {
	typ, msg := "panic", fmt.Sprint(p)
	if err, ok := p.(error); ok {
		typ = typeName(err)
	}
	recordException(span, typ, msg, stack())
}

func recordException(span trace.Span, typ, msg, stacktrace string) {
	span.AddEvent("exception", trace.WithAttributes(
		attribute.String("exception.type", typ),
		attribute.String("exception.message", msg),
		attribute.String("exception.stacktrace", stacktrace),
	))
	span.SetStatus(codes.Error, msg)
}

// typeName is the Go type of v, e.g. "*errors.errorString" (as the OTel SDK reports it for logs).
func typeName(v any) string { return fmt.Sprintf("%T", v) }

// stack returns the caller's stack in runtime/debug.Stack format (function
// line, then a tab-indented file:line), which the DP 24x7 server parses into
// frames. Frames of this package and of the runtime are dropped; when called
// while panicking, frames above the panic site are dropped too.
func stack() string {
	pcs := make([]uintptr, 64)
	frames := runtime.CallersFrames(pcs[:runtime.Callers(1, pcs)])
	var all []runtime.Frame
	for {
		f, more := frames.Next()
		if f.Function == "runtime.gopanic" {
			all = all[:0] // Everything collected so far is recovery machinery.
		}
		all = append(all, f)
		if !more {
			break
		}
	}
	var b strings.Builder
	b.WriteString("goroutine [running]:\n")
	for _, f := range all {
		if strings.HasPrefix(f.Function, "runtime.") || strings.HasPrefix(f.Function, scopeName+".") {
			continue
		}
		fmt.Fprintf(&b, "%s(...)\n\t%s:%d\n", f.Function, f.File, f.Line)
	}
	return b.String()
}
