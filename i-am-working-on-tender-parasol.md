# DP Internal 24x7 — MVP Plan

## Context
Digital Pathshala needs an internal monitoring system to test and watch its customers' products: SaaS platforms, LMS systems and agent-first platforms. The repo currently has only a **Next.js frontend backed by mock data** (`apps/web/src/lib/mock`, `apps/web/src/lib/api/index.ts`, types in `apps/web/src/types/index.ts`). There is no backend, ingestion pipeline, SDK or AI layer yet. The goal is a working MVP in about 4 weeks with 1–2 devs, used by the internal team only.

### Requirements gathered
| Area | Decision |
|---|---|
| Real end-to-end features | Uptime/API monitors, Error tracking, Performance (APM), Alerting |
| Runtimes | Bun (JS tooling/frontend), **Go** for backend services, **Python** for AI service |
| Storage | **Postgres** for config and state. **ClickHouse** for high-volume checks, spans and error events. No Redis in the MVP: Go goroutines handle scheduling |
| Hosting | **Docker Compose**, so the same stack runs locally, on a VPS or later on Kubernetes |
| SDK targets | Browser JS (React/Next), Bun/Node, Python, Go |
| Ingestion | **OpenTelemetry (OTLP/HTTP)**. Thin DP wrappers around the official OTel SDKs |
| AI (Python) | Incident summaries, slow-API optimization tips, LLM/agent monitoring. LLM: **self-hosted Ollama** |
| Users | Internal team only, single org |
| Scale | Fewer than 10 products and fewer than 100 monitors, so a single node is enough |
| Alert channels | Email, Slack, generic webhook (replaces Telegram in the UI) |

## Architecture
```
 customer apps ──(OTLP + x-dp-key)──┐
                                     ▼
 apps/web (Next.js) ──REST──► services/core  (Go: cmd/api + cmd/worker)
                                │      │
                           Postgres  ClickHouse
                                │
                   services/ai (Python FastAPI) ──► Ollama
```
- **services/core** is one Go module with two binaries:
  - `cmd/api`: dashboard REST API, auth, OTLP ingest endpoints (`/v1/traces`, `/v1/logs`), authenticated by project API key.
  - `cmd/worker`: monitor scheduler (goroutine per interval bucket), incident open/resolve, alert-rule evaluator, notifiers (SMTP, Slack, webhook), performance rollups.
  - Libraries: chi, pgx + sqlc, goose migrations, clickhouse-go v2, OTel `pdata` for OTLP decoding.
- **services/ai** (Python, FastAPI): `POST /incidents/{id}/summary` and `POST /routes/{id}/tips`. The worker calls it and stores results in `ai_insights`. Calls Ollama (default model `qwen2.5:7b` or `llama3.1:8b`, configurable).
- **packages/sdk-js** (browser + Bun/Node), **sdk-python**, **sdk-go**. Each wrapper does `init({ dsn, service, env, release })`. It configures the OTel trace and log exporters to the DP endpoint, enables auto-instrumentation for HTTP and DB, and captures unhandled errors (`window.onerror`, `unhandledrejection`, process hooks, Python `sys.excepthook`, Go `recover` middleware) as `exception` span events.
- **packages/types**: shared TS types, moved from `apps/web/src/types`.

## Data model
**Postgres:** users, members (owner/admin/member/viewer), projects, api_keys, monitors, alert_rules, channels (email/slack/webhook), incidents and incident_events, error_groups (fingerprint, status), alert_logs, ai_insights.
**ClickHouse:** a TTL of 30 days applies to all three tables.
- `checks`: monitor_id, ts, status, response_ms, status_code, error.
- `spans`: OTel schema, including `gen_ai.*` attributes.
- `error_events`: fingerprint, type, message, stack, release, user, browser.

- **Error grouping**: fingerprint = hash(exception.type + normalized top 5 in-app frames). On first sight the API upserts an `error_group` in Postgres.
- **Performance**: p50/p95/p99 per route come from server spans (`http.route`). Slow queries come from `db.statement` spans. Both are queried via ClickHouse `quantiles`.
- **LLM/agent monitoring**: SDK spans follow the OTel GenAI semantic conventions (`gen_ai.request.model`, `gen_ai.usage.input_tokens/output_tokens`). A new "LLM & Agents" page shows tokens, latency, error rate and estimated cost per model and per agent run (trace).

## Frontend changes (apps/web)
- Replace the mock bodies in `apps/web/src/lib/api/index.ts` with `fetch` calls to the Go API, keeping the same function signatures so the pages don't change.
- Real auth on the existing `login`, `register`, `forgot-password` and `reset-password` pages: httpOnly session cookie from the Go API, enforced by a dashboard route guard.
- `Channel.type` changes from `email|telegram` to `email|slack|webhook`, and the channel form in settings is updated to match.
- Add a `dashboard/llm` page plus an "AI summary" card on incident detail and a "tips" card on performance.
- Note `apps/web/AGENTS.md`: read `node_modules/next/dist/docs/` before writing Next code, because this Next version has breaking changes.

## 4-week schedule
1. **Week 1: Foundation and uptime.**
   - Docker Compose with postgres, clickhouse, ollama, and mailpit for dev email.
   - Go skeleton, migrations, auth, CRUD for projects, monitors and API keys.
   - Worker checks write to ClickHouse and open and close incidents.
   - Wire the frontend projects, monitors and incidents pages.
2. **Week 2: Ingestion and errors.**
   - OTLP ingest endpoints.
   - JS and Python SDK wrappers, then the Go SDK.
   - Error grouping, plus wiring the errors list and detail pages.
3. **Week 3: Performance and alerting.**
   - Route and query percentiles.
   - Alert evaluator covering downtime, p95, error spike and SSL expiry, with cooldowns.
   - Email, Slack and webhook notifiers, plus alert logs.
   - LLM & Agents page.
4. **Week 4: AI and dogfooding.**
   - Python AI service with incident summaries and slow-route tips.
   - Hardening and README/SDK docs.
   - Instrument one real internal product end-to-end.

## Verification
- Run `docker compose up`, then register the owner and create a project and API key.
- Create a monitor on `https://httpbin.org/status/500`. Expect checks to land in ClickHouse, an incident to open, and alerts to arrive in mailpit, Slack and webhook.site. Switch the monitor to `/status/200` and expect the incident to resolve.
- Run example apps in `examples/` (Next, Bun, FastAPI, Go) that throw errors and make slow DB calls. Expect grouped errors with stack traces on the Errors page and p95 and slow queries on Performance.
- Run an example agent that makes Ollama/LLM calls. Expect token and latency data on the LLM page.
- Open a resolved incident and expect the AI summary to be generated.
- Run `go test ./...`, `pytest`, and `bun run lint` / `build` for web.
