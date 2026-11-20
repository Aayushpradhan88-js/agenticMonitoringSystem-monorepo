# @dp24x7/sdk

A thin wrapper around OpenTelemetry (JS SDK 3.x) that sends traces, logs and errors to DP 24x7.
It has two entry points:

| Import                | Runtime                          | What it captures                                                                                                      |
| --------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `@dp24x7/sdk/browser` | Browsers (React, Next.js client) | page load, `fetch()` calls, uncaught errors, unhandled rejections                                                     |
| `@dp24x7/sdk/node`    | Node.js 18+, Bun                 | HTTP server/client, Express/Fastify/Koa/Nest, pg/mysql/redis/mongo (Node auto-instrumentation), uncaught errors, logs |

Every option falls back to an environment variable:

| Option        | Env                               | Default                                                           |
| ------------- | --------------------------------- | ----------------------------------------------------------------- |
| `apiKey`      | `DP_API_KEY`                      | none. Without a key the SDK does nothing, and your app still runs |
| `endpoint`    | `DP_ENDPOINT`                     | `http://localhost:8080`                                           |
| `service`     | `DP_SERVICE`, `OTEL_SERVICE_NAME` | `node-app` / `browser-app`                                        |
| `environment` | `DP_ENVIRONMENT`                  | `production`                                                      |
| `release`     | `DP_RELEASE`                      | unset. Set it to your git SHA or version                          |
| `sampleRate`  | `DP_SAMPLE_RATE`                  | `1` (keep every trace)                                            |

Create the API key in the dashboard under **Settings → API keys**.

## Node.js

The SDK must start before your app imports `http`, `express`, `pg` and so on, so load it with `--import`:

```js
// instrument.js
import { init } from "@dp24x7/sdk/node";
init({ service: "lms-api", release: process.env.GIT_SHA });
```

```sh
DP_API_KEY=dp_live_... node --import ./instrument.js server.js
```

## Bun

Node's module patching does not work for every library on Bun, so wrap your fetch handler instead.
`route` maps a URL to its template so the Performance page groups requests:

```ts
// instrument.ts  →  bun --preload ./instrument.ts server.ts
import { init } from "@dp24x7/sdk/node";
init({ service: "orders-api" });

// server.ts
import { instrumentHandler } from "@dp24x7/sdk/node";
Bun.serve({
  fetch: instrumentHandler(app.fetch, { route: (req) => matchRoute(req) }),
});
```

`instrumentHandler` also works with Hono, Elysia and Next.js route handlers.

## Browser / Next.js

```tsx
// app/dp-init.tsx
"use client";
import { init } from "@dp24x7/sdk/browser";
init({
  apiKey: process.env.NEXT_PUBLIC_DP_API_KEY,
  endpoint: "https://monitor.example.com",
  service: "lms-web",
  // Add the traceparent header to calls to your own API so browser and server spans join one trace:
  propagateTraceHeaderCorsUrls: [/^https:\/\/api\.example\.com/],
});
export default function DPInit() {
  return null;
}
```

Browser API keys are visible to users. Give each frontend its own key, scoped to one project, and revoke it if it is abused.

## API (both entry points)

```ts
captureException(err, attributes?)           // record a handled error
log("error", "payment failed", { orderId }, err) // log record; with err it also becomes an error group
setUser(userId)                              // tag the current request's span (user counts on errors)
await withLLMSpan("llama3.1:8b", async (llm) => {   // LLM call → LLM & Agents page
  const res = await ollama.chat(...);
  llm.recordUsage(res.prompt_eval_count, res.eval_count);
  return res;
}, { system: "ollama" });
await flush();                               // export now (e.g. at the end of a serverless function)
```

## Examples

- [examples/node-express](../../examples/node-express): Express 5 + Postgres
- [examples/bun-server](../../examples/bun-server): `Bun.serve` with `instrumentHandler`

## Development

```sh
bun test          # unit tests (in-memory exporter, no network)
bun run build     # emits dist/ (ESM + .d.ts)
```
