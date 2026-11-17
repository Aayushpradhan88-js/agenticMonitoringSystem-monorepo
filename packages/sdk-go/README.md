# DP 24x7 Go SDK

A thin wrapper over the OpenTelemetry Go SDK that ships traces, logs and errors
to DP 24x7 over OTLP/HTTP. Everything it emits is plain OpenTelemetry, so any
other OTel instrumentation library works alongside it.

```sh
go get github.com/Aayushpradhan88-js/dp-internal-24x7/packages/sdk-go
```

## Quick start

```go
import dp24x7 "github.com/Aayushpradhan88-js/dp-internal-24x7/packages/sdk-go"

func main() {
	shutdown, err := dp24x7.Init(context.Background(), dp24x7.Config{Service: "checkout", Release: "1.4.2"})
	if err != nil {
		log.Fatal(err)
	}
	defer shutdown(context.Background()) // flushes buffered telemetry

	slog.SetDefault(slog.New(dp24x7.SlogHandler()))

	mux := http.NewServeMux()
	mux.HandleFunc("GET /orders/{id}", getOrder)
	http.ListenAndServe(":3000", dp24x7.Middleware(mux))
}
```

## Configuration

| Config field  | Environment fallback               | Default                 |
|---------------|------------------------------------|-------------------------|
| `APIKey`      | `DP_API_KEY`                       | none: SDK is disabled   |
| `Endpoint`    | `DP_ENDPOINT`                      | `http://localhost:8080` |
| `Service`     | `DP_SERVICE`, `OTEL_SERVICE_NAME`  | `unknown_service:go`    |
| `Environment` | `DP_ENVIRONMENT`                   | `production`            |
| `Release`     | `DP_RELEASE`                       | none                    |
| `SampleRate`  | none                               | `1` (keep every trace)  |
| `Debug`       | none                               | `false`                 |

Without an API key, `Init` logs a warning and returns a no-op shutdown, so the
app keeps running. `Debug` prints every finished span to stderr. `Init` sets the
global TracerProvider, LoggerProvider and the W3C TraceContext + Baggage
propagators. No metrics are exported.

## API

- `Middleware(handler, opts...)` wraps `otelhttp` and recovers panics. A panic
  is recorded as an `exception` event with a Go stack trace, the span is marked
  as an error and the client gets a 500. `WithRepanic(true)` re-panics after
  recording instead. Wrap the whole `http.ServeMux`: the matched Go 1.22+
  pattern becomes `http.route` and the span name (`GET /orders/{id}`).
  `HandlerFunc(fn, opts...)` does the same for a single function.
- `CaptureError(ctx, err)` records `err` with a stack trace on the current span,
  or on a new standalone span when there is none.
- `defer dp24x7.Recover(ctx)` reports a panic in a goroutine and stops it from
  crashing the program.
- `ctx = dp24x7.SetUser(ctx, id)` attributes the request's errors and logs to a user.
- `SlogHandler()` ships `log/slog` records, correlated with the active trace. An
  error-valued attribute (`"error", err`) becomes `exception.type` and
  `exception.message`, so an error-level log with an error creates an error group.
  To keep console output as well, use
  `slog.NewMultiHandler(slog.NewTextHandler(os.Stderr, nil), dp24x7.SlogHandler())`.
- `StartLLMSpan(ctx, model, system)` returns a GenAI span. Call
  `RecordUsage(inputTokens, outputTokens)` on it, then `End(err)`.

```go
ctx, llm := dp24x7.StartLLMSpan(ctx, "llama3.2", "ollama")
resp, err := client.Chat(ctx, req)
if err == nil {
	llm.RecordUsage(resp.PromptEvalCount, resp.EvalCount)
}
llm.End(err)
```

### Errors and grouping

DP 24x7 groups errors by exception type and the top in-app stack frames
(function names, not line numbers). Stack traces are sent in
`runtime/debug.Stack()` format, with the SDK's own frames and runtime frames
removed. Anonymous handler closures are named `main.main.func4` and so on, and
those numbers change when you add handlers. Use named handler functions if you
want error groups to stay stable across refactors.

### Databases

Use [`github.com/XSAM/otelsql`](https://github.com/XSAM/otelsql). It emits
`db.query.text`, which DP 24x7 reads. It does not emit the database system on
its own, so pass it in:

```go
db, err := otelsql.Open("postgres", dsn,
	otelsql.WithAttributes(attribute.String("db.system.name", "postgresql")))
```

Pass the request context (`QueryContext`, `ExecContext`, ...) so the queries
become children of the request span.

## Development

```sh
go vet ./... && go test ./...
```

A runnable example is in [`examples/go-http`](../../examples/go-http).
