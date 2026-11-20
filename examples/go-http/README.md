# go-http example

A `net/http` service instrumented with the [DP 24x7 Go SDK](../../packages/sdk-go).
A `replace` directive in `go.mod` builds it against the local SDK.

```sh
export DP_API_KEY=dp_live_...            # a project API key
export DP_ENDPOINT=http://localhost:8080 # optional, this is the default
go run .                                 # listens on :3001 (set PORT to change it); DP_DEBUG=1 logs spans
```

| Route             | What it shows                                                                             |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `GET /`           | a normal request span                                                                     |
| `GET /slow`       | a slow request (300–700 ms)                                                               |
| `GET /panic`      | a panic: middleware records it with a stack trace and answers 500                         |
| `GET /error`      | `CaptureError` and an error-level slog record, both attributed to `user-42` via `SetUser` |
| `GET /users/{id}` | a SQLite query through `otelsql` (pure Go `modernc.org/sqlite`); try ids 1–3 and 99       |
| `GET /llm`        | a fake LLM call reported with `StartLLMSpan`                                              |
| `GET /background` | a goroutine panic caught by `defer dp24x7.Recover(ctx)`                                   |

```sh
for p in / /slow /panic /error /users/2 /llm /background; do curl -s localhost:3001$p; done
```

Stop the service with Ctrl+C. It shuts down cleanly and flushes the buffered
telemetry. In DP 24x7, look for the service `go-http-example`.

`/error` creates two error groups on purpose. One comes from the span exception
and has a stack trace. The other comes from the log record and is grouped by
its message.
