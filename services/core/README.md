# services/core

Go backend for DP Internal 24x7. One module, three binaries:

| Binary        | Purpose                                                                     |
| ------------- | --------------------------------------------------------------------------- |
| `cmd/api`     | Dashboard REST API (`/api/v1`), auth, OTLP ingest, health probes            |
| `cmd/worker`  | Monitor scheduler, incident lifecycle, alert evaluation, notifiers, rollups |
| `cmd/migrate` | Applies pending migrations and exits (runs before api/worker in Compose)    |

## Layout

```
cmd/                 entrypoints (api, worker, migrate)
db/migrations/       goose SQL migrations, embedded into every binary
db/queries/          SQL queries for sqlc
internal/config/     env → Config struct (caarlos0/env, .env in dev)
internal/database/   pgx pool + embedded goose migrations
internal/db/         sqlc-generated code — do not edit by hand
internal/httpapi/    chi router, middleware, handlers
internal/logging/    slog (text in dev, JSON in production)
internal/auth/       sessions, argon2id passwords, API keys
internal/monitor/    uptime check runners
internal/telemetry/  TelemetryStore (TimescaleDB now, ClickHouse-ready)
internal/alert/      rule evaluator + email/Slack/webhook notifiers
```

## Prerequisites

Go 1.26+, Docker Desktop, plus:

```powershell
go install github.com/pressly/goose/v3/cmd/goose@latest
go install github.com/air-verse/air@latest
docker pull sqlc/sqlc
```

## Local development

All commands run from the repo root.

```powershell
Copy-Item .env.example .env     # first time only
bun run dev:db                  # postgres (TimescaleDB) + mailpit
bun run db:migrate              # apply migrations
bun run dev:api                 # API with hot reload on :8080
bun run dev:worker              # worker (separate terminal)
```

Check it: `curl http://localhost:8080/readyz` → `{"status":"ready","database":"up"}`. Mailpit inbox: http://localhost:8025.

## Database workflow

1. New migration: `bun run db:new add_monitors sql` → edit `db/migrations/NNNNN_add_monitors.sql`.
2. Apply: `bun run db:migrate` (status: `bun run db:status`, roll back one: `bun run db:down`).
3. Write queries in `db/queries/*.sql` with sqlc annotations (`-- name: GetMonitor :one`).
4. Generate Go code: `bun run db:generate` → `internal/db/`.

Rules for migrations on live data (see `project.md` → Schema rules): additive only, every tenant table has `organization_id`, never edit an applied migration, rename/retype via expand → backfill → switch → drop.

## Full stack in Docker

```powershell
bun run stack:up     # postgres, mailpit, migrate, api, worker
bun run stack:down
```

## Checks

```powershell
bun run core:vet
bun run core:test
bun run core:build
```
