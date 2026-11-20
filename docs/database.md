# Database design

PostgreSQL 17 + TimescaleDB 2.31. This document covers **pass 1: config and state tables** (migrations `00002`–`00006`). Pass 2, the telemetry hypertables (`check_results`, `spans`, `error_events`, `logs`) and their rollups, comes with ingestion in week 2.

Source of truth is the SQL in [`services/core/db/migrations/`](../services/core/db/migrations/). Open the ER diagram below in VS Code's Markdown preview or on GitHub.

## Entity relationships

```mermaid
erDiagram
    organizations ||--o{ organization_members : has
    users ||--o{ organization_members : "belongs via"
    organizations ||--o{ organization_invitations : sends
    users ||--o{ sessions : "logs in with"
    users ||--o{ password_reset_tokens : requests

    organizations ||--o{ projects : owns
    projects ||--o{ api_keys : "ingests with"
    projects ||--o{ monitors : has
    projects ||--o{ error_groups : collects
    projects ||--o{ incidents : has

    organizations ||--o{ notification_channels : configures
    organizations ||--o{ alert_rules : defines
    projects |o--o{ alert_rules : "scoped to (optional)"
    monitors |o--o{ alert_rules : "scoped to (optional)"
    alert_rules ||--o{ alert_rule_channels : "notifies via"
    notification_channels ||--o{ alert_rule_channels : ""

    monitors |o--o{ incidents : opens
    alert_rules |o--o{ incidents : triggers
    incidents ||--o{ incident_events : "timeline"
    incidents |o--o{ alert_logs : "delivered as"
    notification_channels |o--o{ alert_logs : "sent through"

    organizations ||--o{ ai_insights : has
    organizations ||--o{ audit_logs : records
```

## Tables

| Migration | Table                      | Purpose                                        | Key points                                                                                                  |
| --------- | -------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 00002     | `organizations`            | Tenant                                         | Slug unique among non-deleted orgs. `plan` matches the frontend `OrgPlan`                                   |
|           | `users`                    | Global user account                            | Email is `citext`: `A@x.com` = `a@x.com`. Password is an argon2id hash                                      |
|           | `organization_members`     | User ↔ org with **role**                       | PK `(organization_id, user_id)`. Roles: owner / admin / member / viewer                                     |
|           | `organization_invitations` | Invite teammates by email                      | Only a SHA-256 of the token is stored. One pending invite per email per org                                 |
|           | `sessions`                 | Login sessions (httpOnly cookie)               | Token stored hashed; `organization_id` = currently active org                                               |
|           | `password_reset_tokens`    | Forgot-password flow                           | Hashed token, single-use (`used_at`), expiring                                                              |
| 00003     | `projects`                 | One monitored product                          | Unique slug per org. `last_event_at` is updated by ingest                                                   |
|           | `api_keys`                 | SDK / DSN keys per project                     | Hashed. `key_prefix` is shown in the UI; the full key is shown only once, at creation                       |
| 00004     | `monitors`                 | Uptime checks                                  | Types: http / keyword / ssl / heartbeat. Current state (`status`, `last_checked_at`…) written by the worker |
| 00005     | `notification_channels`    | Where alerts go                                | email / slack / webhook. Settings in `config` JSONB                                                         |
|           | `alert_rules`              | When to alert                                  | `project_id` / `monitor_id` NULL = applies to all. Cooldown and duration in seconds                         |
|           | `alert_rule_channels`      | Rule → channels (many-to-many)                 |                                                                                                             |
|           | `incidents`                | An outage or problem                           | **At most one unresolved incident per monitor** (partial unique index)                                      |
|           | `incident_events`          | Incident timeline                              | `actor_type` user / agent / system                                                                          |
|           | `alert_logs`               | Every notification attempt                     | Keeps `channel_type` so logs stay readable after deletes                                                    |
| 00006     | `error_groups`             | One row per error fingerprint                  | Unique `(project_id, fingerprint)`. `last_event` keeps the latest stack trace after raw events expire       |
|           | `ai_insights`              | Ollama output (incident summaries, route tips) | Token counts and latency recorded                                                                           |
|           | `audit_logs`               | Who did what                                   | Append-only, no FKs on actor/target so history survives deletes                                             |

## Design rules applied

**Multi-tenant safety in the database itself.** Every tenant-owned table has `organization_id`. Child tables reference parents by the pair `(organization_id, id)`, so the database rejects a monitor in org B pointing at a project in org A. This is tested: inserting such a row fails with a foreign key error. Going SaaS later means adding Row-Level Security policies on `organization_id`, with no data migration.

**Secrets are never stored raw.** Session tokens, API keys, invitation and reset tokens are stored as SHA-256 hashes, and passwords as argon2id. A database leak doesn't leak working credentials.

**Soft delete where history matters.** `deleted_at` exists on organizations, users, projects, monitors, channels and alert rules. Unique constraints are partial (`WHERE deleted_at IS NULL`), so a deleted project's slug can be reused.

**State lives where it's read.** `monitors.status`, `last_checked_at` and `error_groups.event_count`/`last_seen_at` are kept current by the worker and ingest, so list pages don't aggregate telemetry on every request.

**Extend without migrations.** `settings` / `config` / `metadata` JSONB columns hold optional and type-specific options. Promote a key to a real column once you need to filter or index on it.

**Database-enforced invariants.** These include: a resolved incident must have `resolved_at`; an http monitor must have a URL; a keyword monitor must have a keyword; slugs match `^[a-z0-9][a-z0-9-]*[a-z0-9]$`; intervals are 30 s – 24 h; timeouts are 1–60 s.

**IDs.** UUIDs, generated as UUIDv7 in Go (time-ordered). `gen_random_uuid()` is only a fallback default.

**`updated_at`** is maintained by the `set_updated_at()` trigger from `00001`.

## Mapping to the frontend types (`apps/web/src/types`)

| Frontend field                                          | Database                               | Note                                                |
| ------------------------------------------------------- | -------------------------------------- | --------------------------------------------------- |
| `Project.apiKey`                                        | `api_keys.key_prefix`                  | Full keys are never readable after creation         |
| `Project.status`, `monitorsCount`, `openIncidentsCount` | computed in the API                    | From monitors and incidents                         |
| `Monitor.intervalMinutes`, `timeoutSeconds`             | `interval_seconds`, `timeout_ms`       | API converts units                                  |
| `Monitor.status = "paused"`                             | `monitors.is_paused`                   | `status` column holds the last check result         |
| `Monitor.uptime24h/7d/30d`, `avgResponseTime`           | `check_results` rollups (pass 2)       |                                                     |
| `Monitor.sslExpiryDays`                                 | `monitors.ssl_expires_at`              | API computes days                                   |
| `Monitor.alertRuleId`                                   | `alert_rules.monitor_id`               | A rule can target one monitor or all                |
| `Incident.status`                                       | `open` / `acknowledged` / `resolved`   | DB adds `acknowledged`; the UI can treat it as open |
| `Incident.duration`                                     | computed                               | `resolved_at - started_at`                          |
| `ErrorGroup.occurrences`, `usersAffected`               | `event_count`, `user_count`            |                                                     |
| `ErrorGroup.stackTrace`, `request`                      | `error_groups.last_event`              |                                                     |
| `AlertRule.durationMinutes`, `cooldownMinutes`          | `duration_seconds`, `cooldown_seconds` |                                                     |
| `Channel.type = "telegram"`                             | not supported                          | Replace with `slack` / `webhook` in the UI          |
| `Channel.destination`, `status`                         | `config`, `verified_at`                |                                                     |

## Open decision

`notification_channels.type` allows `email`, `slack` and `webhook`. ClickUp works through `webhook`. Adding WhatsApp later is a one-line migration that widens the CHECK constraint.

## Changing the schema

```powershell
bun run db:new add_something sql   # creates services/core/db/migrations/0000N_add_something.sql
bun run db:migrate                 # apply
bun run db:generate                # regenerate sqlc Go code
```

Never edit a migration that has run on production. Write a new one. On live data use additive changes only. Rename or retype via expand → backfill → switch → drop. See [project.md](../project.md) → Schema rules.
