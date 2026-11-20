# DP Internal 24x7 — MVP Plan

### Context

Digital Pathshala needs an internal monitoring system to test and watch its customers' products: SaaS platforms, LMS systems and agent-first platforms.
Goal is to build the MVP model used by the internal team only.

### Requirements gathered

# Real end-to-end features

- Uptime/API monitors
- Error tracking
- Performance (APM)
- Alerting (email, Slack, webhook)

# Runtimes

- Bun (JS tooling/frontend)
- Go for backend services,
- Python for AI service

# Storage

One database:

- PostgreSQL: Plain Postgres tables for config and state
- TimescaleDB: TimescaleDB hypertables for high-volume checks, spans, error events and logs. No ClickHouse and no Redis in the MVP: Go goroutines handle scheduling

# Hosting

**Docker Compose** on **one always-on server** (small VPS or office machine, ~4 vCPU / 8 GB RAM). Developers use it from the browser; they run the stack locally only to develop it

# SDK targets

- Browser JS (React/Next)
- Bun/Node
- Python
- Go
- Ingestion
- OpenTelemetry (OTLP/HTTP): Thin DP wrappers around the official OTel SDKs
- AI (Python): Incident summaries, slow-API optimization tips, LLM/agent monitoring.
- LLM: Self-hosted Ollama

# Users & Scale

- Users: Internal team only (5–6 developers, may grow), single org, but schema is multi-tenant ready
- Scale: 5–6 projects to start, no hard limit on adding more. A single node is enough.
- Alert channels: Email, Slack, WhatsApp, Clickup generic webhook (replaces Telegram in the UI)

## Architecture

```
 customer apps - (OTLP + x-dp-key)──┐
                                    ▼
 apps/web (Next.js) ──REST──► services/core  (Go: cmd/api + cmd/worker)
                                     │
                                     ▼
                     PostgreSQL 17 + TimescaleDB
                     ├─ regular tables  (config & state)
                     └─ hypertables     (telemetry, 30-day retention)
                                     ▲
                   services/ai (Python FastAPI) ──► Ollama
```

- services/core is one Go module with two binaries:
  - `cmd/api`: dashboard REST API, auth, OTLP ingest endpoints (`/v1/traces`, `/v1/logs`), authenticated by project API key.
  - `cmd/worker`: monitor scheduler (goroutine per interval bucket), incident open/resolve, alert-rule evaluator, notifiers (SMTP, Slack, webhook), performance rollups.
- services/ai (Python, FastAPI):
  - `POST /incidents/{id}/summary` & `POST /routes/{id}/tips`. The worker calls it and stores results in `ai_insights`. Calls Ollama (default model `qwen2.5:7b` or `llama3.1:8b` or gemma2:2b, configurable).
- **packages/sdk-js** (browser + Bun/Node), **sdk-python**, **sdk-go**. Each wrapper does `init({ dsn, service, env, release })`. It configures the OTel trace and log exporters to the DP endpoint, enables auto-instrumentation for HTTP and DB, and captures unhandled errors (`window.onerror`, `unhandledrejection`, process hooks, Python `sys.excepthook`, Go `recover` middleware) as `exception` span events.
- **packages/types**: shared TS types, moved from `apps/web/src/types`.

## Backend tech stack (services/core)

| Tool             | What it is                                                     | What we use it for                                                                                                                                    |
| ---------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Go**           | Compiled, fast language with built-in concurrency (goroutines) | API server and background worker. Goroutines run monitor checks on schedules without needing Redis or a queue                                         |
| **chi**          | Lightweight HTTP router for Go                                 | REST routes, middleware (auth, logging, CORS, panic recovery)                                                                                         |
| **pgx** (v5)     | Native PostgreSQL driver for Go                                | All database connections, connection pooling (`pgxpool`), fast bulk inserts with `COPY` for telemetry                                                 |
| **sqlc**         | Generates type-safe Go code from plain `.sql` queries          | We write SQL in `queries/*.sql`; sqlc generates Go functions and structs. Typos and type mismatches fail at build time, not in production             |
| **goose**        | Database migration tool                                        | Versioned `migrations/NNNN_name.sql` files in git, each with `-- +goose Up` / `-- +goose Down`. Every schema change goes through goose, never by hand |
| **OTel `pdata`** | OpenTelemetry's Go data model                                  | Decoding incoming OTLP traces and logs from the SDKs before storing them                                                                              |
| **google/uuid**  | UUID library                                                   | Generating UUIDv7 primary keys in Go (time-ordered, safe to expose, same ID in any future database)                                                   |

ORMs (Prisma, Drizzle, GORM) are not used. The Go API is the only service that talks to the database; Next.js always goes through the REST API. This keeps a single source of truth for the schema.

## Database

### Why PostgreSQL + TimescaleDB

| Component               | What it is                                                                                              | What we use it for                                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PostgreSQL 17**       | Relational database with transactions, foreign keys and constraints                                     | Everything people create and edit: users, projects, monitors, alert rules, incidents. Guarantees consistency (e.g. deleting a project cleans up its monitors) |
| **TimescaleDB**         | Free Postgres extension for time-series data. It is still Postgres: same SQL, same driver, same backups | Everything machines send: check results, spans, errors, logs. Adds the features below                                                                         |
| ↳ Hypertables           | Tables automatically split into time chunks (e.g. 1 day each)                                           | Inserts and time-range queries stay fast as data grows                                                                                                        |
| ↳ Compression           | Columnar compression of old chunks (~90% smaller)                                                       | Keeps disk usage low on a small server                                                                                                                        |
| ↳ Retention policies    | Automatic drop of chunks older than N days                                                              | Raw telemetry kept 30 days, no manual cleanup jobs                                                                                                            |
| ↳ Continuous aggregates | Auto-refreshed materialized rollups                                                                     | Hourly/daily p50/p95/p99, uptime %, error counts, kept ~1 year for dashboards                                                                                 |

Why not the alternatives: ClickHouse only shines at billions of rows and adds a second database to run, back up and learn. Supabase adds auth/REST features we already build in Go, and is heavy to self-host. At our scale one Postgres + TimescaleDB instance is enough, free, and simple.

Docker image: `timescale/timescaledb:2.31.0-pg17` (pinned; same version in dev and production).

Detailed table design, ER diagram and frontend mapping: [docs/database.md](docs/database.md). Production deployment: [docs/deployment.md](docs/deployment.md).

### Tables (MVP)

**Regular Postgres tables (config & state):**

| Group          | Tables                                                                                                                  |
| -------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Tenancy & auth | `organizations`, `users`, `organization_members` (role: owner/admin/member/viewer), `sessions`, `password_reset_tokens` |
| Projects       | `projects`, `api_keys` (SDK/DSN keys, stored hashed)                                                                    |
| Uptime         | `monitors` (type: http / api / keyword / ssl / heartbeat, type-specific fields in `config JSONB`)                       |
| Errors         | `error_groups` (fingerprint, status, first_seen, last_seen, count, assignee)                                            |
| Alerting       | `notification_channels`, `alert_rules`, `alert_rule_channels`, `alert_logs`                                             |
| Incidents      | `incidents`, `incident_events` (timeline)                                                                               |
| AI & audit     | `ai_insights`, `audit_logs` (`actor_type`: user / agent / system)                                                       |

**TimescaleDB hypertables (telemetry, 30-day retention, compressed after 7 days):**

- `check_results`: monitor_id, ts, status, response_ms, status_code, error.
- `spans`: OTel schema (trace_id, span_id, parent_span_id, service, name, kind, duration, status, `attributes JSONB`), including `gen_ai.*` attributes.
- `error_events`: fingerprint, type, message, stack, release, user, browser.
- `logs`: OTel log schema (severity, body, `attributes JSONB`, trace_id).

Rollups (continuous aggregates): `check_results_hourly`, `spans_route_hourly`, `error_events_hourly`.

Deferred to later versions: RUM & session replay, browser (Playwright) checks, multistep API flows, private workers/locations, infra host metrics, on-call schedules & escalation, status pages, custom dashboards, SLA reports, releases/source maps, log pipelines.

### Schema rules

- **Multi-tenant ready:** every tenant-owned table has `organization_id NOT NULL`; telemetry rows carry `organization_id` + `project_id`. One org is seeded now; going SaaS later means enabling Postgres Row-Level Security, with no data migration.
- **Roles live on `organization_members`**, never on `users`.
- **IDs:** UUIDv7 generated in Go. Hypertables use a composite primary key `(id, ts)` because TimescaleDB requires the time column in unique indexes.
- **Standard columns:** `created_at`, `updated_at`; `deleted_at` (soft delete) on important records.
- **Flexible fields:** type-specific settings go in a `config JSONB` column so new options need no migration; promote to a real column only when it must be indexed.
- **Safe migrations on live data:** additive only (new nullable column or constant `DEFAULT`). Renames/type changes use expand → backfill → switch → drop-later. Back up before every production migration.
- **Backups:** nightly `pg_dump` to another machine or cheap object storage, with one practiced restore.
- **Trace sampling:** keep 100% of errors and slow traces, sample normal traces (e.g. 20%) to control storage.

### Future path to ClickHouse (if ever needed)

All telemetry reads/writes go through one Go interface, `TelemetryStore`, with no TimescaleDB-specific SQL outside it. Telemetry tables use OTel field names so they map 1:1 to ClickHouse. If telemetry outgrows Postgres (dashboards slow even with rollups, or > ~100 GB):

1. **Dual-write** new events to both TimescaleDB and ClickHouse.
2. **Backfill** history day by day (ClickHouse `postgresql()` table function), or simply wait out the 30-day retention.
3. **Verify** row counts, error counts and p95 per project per day in both stores.
4. **Switch reads** with a config flag (`TELEMETRY_READ=clickhouse`), instantly reversible.
5. **Keep TimescaleDB read-only** as a fallback for 30–60 days, then retire it.

Config and state tables (users, projects, monitors, incidents) always stay in Postgres. Nothing is deleted until both copies are proven to match.

### Query notes

- **Error grouping**: fingerprint = hash(exception.type + normalized top 5 in-app frames). On first sight the API upserts an `error_group`.
- **Performance**: p50/p95/p99 per route come from server spans (`http.route`), via `percentile_cont` and the `spans_route_hourly` rollup. Slow queries come from `db.statement` spans.
- **LLM/agent monitoring**: SDK spans follow the OTel GenAI semantic conventions (`gen_ai.request.model`, `gen_ai.usage.input_tokens/output_tokens`). A new "LLM & Agents" page shows tokens, latency, error rate and estimated cost per model and per agent run (trace).

## Frontend changes (apps/web)

- Replace the mock bodies in `apps/web/src/lib/api/index.ts` with `fetch` calls to the Go API, keeping the same function signatures so the pages don't change.
- Real auth on the existing `login`, `register`, `forgot-password` and `reset-password` pages: httpOnly session cookie from the Go API, enforced by a dashboard route guard.
- `Channel.type` changes from `email|telegram` to `email|slack|webhook`, and the channel form in settings is updated to match.
- Add a `dashboard/llm` page plus an "AI summary" card on incident detail and a "tips" card on performance.
- Note `apps/web/AGENTS.md`: read `node_modules/next/dist/docs/` before writing Next code, because this Next version has breaking changes.

## 4-week schedule

1. **Week 1: Foundation and uptime.**
   - Docker Compose with postgres (TimescaleDB image), ollama, and mailpit for dev email.
   - Go skeleton, goose migrations, sqlc setup, auth, CRUD for projects, monitors and API keys.
   - Worker checks write to the `check_results` hypertable and open and close incidents.
   - Wire the frontend projects, monitors and incidents pages.
2. **Week 2: Ingestion and errors.**
   - OTLP ingest endpoints behind the `TelemetryStore` interface.
   - JS and Python SDK wrappers, then the Go SDK.
   - Error grouping, plus wiring the errors list and detail pages.
3. **Week 3: Performance and alerting.**
   - Route and query percentiles, continuous aggregates.
   - Alert evaluator covering downtime, p95, error spike and SSL expiry, with cooldowns.
   - Email, Slack and webhook notifiers, plus alert logs.
   - LLM & Agents page.
4. **Week 4: AI and dogfooding.**
   - Python AI service with incident summaries and slow-route tips.
   - Hardening, backups, and README/SDK docs.
   - Instrument one real internal product end-to-end.

## Verification

- Run `docker compose up`, then register the owner and create a project and API key.
- Create a monitor on `https://httpbin.org/status/500`. Expect rows in `check_results`, an incident to open, and alerts to arrive in mailpit, Slack and webhook.site. Switch the monitor to `/status/200` and expect the incident to resolve.
- Run example apps in `examples/` (Next, Bun, FastAPI, Go) that throw errors and make slow DB calls. Expect grouped errors with stack traces on the Errors page and p95 and slow queries on Performance.
- Run an example agent that makes Ollama/LLM calls. Expect token and latency data on the LLM page.
- Open a resolved incident and expect the AI summary to be generated.
- Restore last night's `pg_dump` into a fresh container and confirm data is intact.
- Run `go test ./...`, `pytest`, and `bun run lint` / `build` for web.
