package dp24x7_test

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"sync"
	"testing"

	dp24x7 "github.com/Aayushpradhan88-js/dp-internal-24x7/packages/sdk-go"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/log/global"
	sdklog "go.opentelemetry.io/otel/sdk/log"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
)

func setup(t *testing.T) *tracetest.InMemoryExporter {
	t.Helper()
	exp := tracetest.NewInMemoryExporter()
	tp := sdktrace.NewTracerProvider(sdktrace.WithSyncer(exp))
	otel.SetTracerProvider(tp)
	t.Cleanup(func() { _ = tp.Shutdown(context.Background()) })
	return exp
}

func attr(kvs []attribute.KeyValue, key string) (attribute.Value, bool) {
	for _, kv := range kvs {
		if string(kv.Key) == key {
			return kv.Value, true
		}
	}
	return attribute.Value{}, false
}

func spanNamed(t *testing.T, exp *tracetest.InMemoryExporter, name string) tracetest.SpanStub {
	t.Helper()
	for _, s := range exp.GetSpans() {
		if s.Name == name {
			return s
		}
	}
	t.Fatalf("no span %q in %d spans", name, len(exp.GetSpans()))
	return tracetest.SpanStub{}
}

// goFile and goFrames mirror the server's Go stack parser (services/core/internal/ingest/stack.go).
var goFile = regexp.MustCompile(`^\s+(.+\.go):(\d+)(?: \+0x[0-9a-f]+)?$`)

func goFrames(raw string) (fns []string) {
	lines := strings.Split(raw, "\n")
	for i, l := range lines {
		if goFile.MatchString(l) && i > 0 {
			fn := strings.TrimSpace(lines[i-1])
			if j := strings.LastIndex(fn, "("); j > 0 {
				fn = fn[:j]
			}
			fns = append(fns, fn)
		}
	}
	return fns
}

func exception(t *testing.T, s tracetest.SpanStub) (typ, msg string, frames []string) {
	t.Helper()
	for _, ev := range s.Events {
		if ev.Name == "exception" {
			a, _ := attr(ev.Attributes, "exception.type")
			m, _ := attr(ev.Attributes, "exception.message")
			st, _ := attr(ev.Attributes, "exception.stacktrace")
			return a.AsString(), m.AsString(), goFrames(st.AsString())
		}
	}
	t.Fatalf("span %q has no exception event", s.Name)
	return
}

func TestMiddlewareRoute(t *testing.T) {
	exp := setup(t)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /users/{id}", func(w http.ResponseWriter, r *http.Request) { dp24x7.SetUser(r.Context(), "u1") })
	rec := httptest.NewRecorder()
	dp24x7.Middleware(mux).ServeHTTP(rec, httptest.NewRequest("GET", "/users/42", nil))

	s := spanNamed(t, exp, "GET /users/{id}")
	for key, want := range map[string]string{"http.route": "/users/{id}", "http.request.method": "GET", "user.id": "u1"} {
		if v, _ := attr(s.Attributes, key); v.AsString() != want {
			t.Errorf("%s = %q, want %q", key, v.AsString(), want)
		}
	}
	if v, _ := attr(s.Attributes, "http.response.status_code"); v.AsInt64() != 200 {
		t.Errorf("status code = %d", v.AsInt64())
	}
}

func panicky(http.ResponseWriter, *http.Request) { panic("boom") }

func TestMiddlewarePanic(t *testing.T) {
	exp := setup(t)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /panic", panicky)
	rec := httptest.NewRecorder()
	dp24x7.Middleware(mux).ServeHTTP(rec, httptest.NewRequest("GET", "/panic", nil))

	if rec.Code != 500 {
		t.Fatalf("response code = %d, want 500", rec.Code)
	}
	s := spanNamed(t, exp, "GET /panic")
	if s.Status.Code != codes.Error {
		t.Errorf("status = %v, want Error", s.Status.Code)
	}
	if v, _ := attr(s.Attributes, "http.route"); v.AsString() != "/panic" {
		t.Errorf("http.route = %q", v.AsString())
	}
	typ, msg, frames := exception(t, s)
	if typ != "panic" || msg != "boom" {
		t.Errorf("exception = %q %q", typ, msg)
	}
	if len(frames) == 0 || !strings.HasSuffix(frames[0], ".panicky") {
		t.Errorf("top frame should be the panicking handler, got %v", frames)
	}
	for _, f := range frames {
		if strings.HasPrefix(f, "runtime.") || strings.Contains(f, "sdk-go.") {
			t.Errorf("unexpected frame %q", f)
		}
	}
}

func TestMiddlewareRepanic(t *testing.T) {
	setup(t)
	h := dp24x7.HandlerFunc(panicky, dp24x7.WithRepanic(true))
	defer func() {
		if recover() == nil {
			t.Error("expected re-panic")
		}
	}()
	h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/", nil))
}

func TestCaptureErrorStandalone(t *testing.T) {
	exp := setup(t)
	ctx := dp24x7.SetUser(context.Background(), "u2")
	dp24x7.CaptureError(ctx, errors.New("nope"))
	dp24x7.CaptureError(ctx, nil)

	spans := exp.GetSpans()
	if len(spans) != 1 {
		t.Fatalf("got %d spans, want 1", len(spans))
	}
	typ, msg, frames := exception(t, spans[0])
	if typ != "*errors.errorString" || msg != "nope" {
		t.Errorf("exception = %q %q", typ, msg)
	}
	if len(frames) == 0 || !strings.HasSuffix(frames[0], ".TestCaptureErrorStandalone") {
		t.Errorf("frames = %v", frames)
	}
	if v, _ := attr(spans[0].Attributes, "user.id"); v.AsString() != "u2" {
		t.Errorf("user.id = %q", v.AsString())
	}
}

func TestRecover(t *testing.T) {
	exp := setup(t)
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		defer dp24x7.Recover(context.Background())
		var m map[string]int
		m["x"] = 1 // nil map write: a runtime error panic
	}()
	wg.Wait()

	typ, _, frames := exception(t, spanNamed(t, exp, "panic"))
	if typ != "runtime.plainError" && !strings.HasPrefix(typ, "runtime.") {
		t.Errorf("type = %q", typ)
	}
	if len(frames) == 0 || !strings.Contains(frames[0], "TestRecover.func") {
		t.Errorf("frames = %v", frames)
	}
}

func TestLLMSpan(t *testing.T) {
	exp := setup(t)
	_, llm := dp24x7.StartLLMSpan(context.Background(), "llama3.2", "ollama")
	llm.RecordUsage(12, 34)
	llm.End(nil)

	s := spanNamed(t, exp, "chat llama3.2")
	for key, want := range map[string]any{
		"gen_ai.system": "ollama", "gen_ai.request.model": "llama3.2", "gen_ai.operation.name": "chat",
		"gen_ai.usage.input_tokens": int64(12), "gen_ai.usage.output_tokens": int64(34),
	} {
		if v, _ := attr(s.Attributes, key); v.AsInterface() != want {
			t.Errorf("%s = %v, want %v", key, v.AsInterface(), want)
		}
	}
}

type captureProcessor struct {
	mu   sync.Mutex
	recs []sdklog.Record
}

func (p *captureProcessor) OnEmit(_ context.Context, r *sdklog.Record) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.recs = append(p.recs, r.Clone())
	return nil
}
func (p *captureProcessor) Enabled(context.Context, sdklog.EnabledParameters) bool { return true }
func (p *captureProcessor) Shutdown(context.Context) error                         { return nil }
func (p *captureProcessor) ForceFlush(context.Context) error                       { return nil }

func TestSlogHandler(t *testing.T) {
	p := &captureProcessor{}
	global.SetLoggerProvider(sdklog.NewLoggerProvider(sdklog.WithProcessor(p)))
	ctx := dp24x7.SetUser(context.Background(), "u3")
	slog.New(dp24x7.SlogHandler()).ErrorContext(ctx, "payment failed", "error", errors.New("card declined"), "order", 7)

	if len(p.recs) != 1 {
		t.Fatalf("got %d records", len(p.recs))
	}
	got := map[string]string{}
	p.recs[0].WalkAttributes(func(kv attribute.KeyValue) bool { got[string(kv.Key)] = kv.Value.Emit(); return true })
	for key, want := range map[string]string{"exception.message": "card declined", "exception.type": "*errors.errorString", "user.id": "u3"} {
		if got[key] != want {
			t.Errorf("%s = %q, want %q (all: %v)", key, got[key], want, got)
		}
	}
}

func TestInitWithoutKey(t *testing.T) {
	t.Setenv("DP_API_KEY", "")
	shutdown, err := dp24x7.Init(context.Background(), dp24x7.Config{Service: "test"})
	if err != nil || shutdown == nil {
		t.Fatalf("Init = %v", err)
	}
	if err := shutdown(context.Background()); err != nil {
		t.Fatal(err)
	}
}
