-- name: CreateMonitor :one
-- Creates a monitor from the "new monitor" form. heartbeat_token is set for heartbeat monitors only.
INSERT INTO monitors (
    id, organization_id, project_id, name, type, url, method, headers, body, keyword,
    expected_status_code, interval_seconds, timeout_ms, slow_threshold_ms, config, heartbeat_token, created_by
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
    $11, $12, $13, $14, $15, $16, $17
)
RETURNING *;

-- name: GetMonitor :one
-- Loads one active monitor with its project name, scoped to the organization.
SELECT m.*, p.name AS project_name
FROM monitors m
JOIN projects p ON p.id = m.project_id
WHERE m.organization_id = $1 AND m.id = $2 AND m.deleted_at IS NULL;

-- name: ListMonitors :many
-- Monitors of an organization for the monitors page, optionally filtered by project and by status ('paused' matches is_paused).
SELECT m.*, p.name AS project_name
FROM monitors m
JOIN projects p ON p.id = m.project_id AND p.deleted_at IS NULL
WHERE m.organization_id = sqlc.arg('organization_id')
  AND m.deleted_at IS NULL
  AND (sqlc.narg('project_id')::uuid IS NULL OR m.project_id = sqlc.narg('project_id'))
  AND (sqlc.narg('status')::text IS NULL
       OR (sqlc.narg('status')::text = 'paused' AND m.is_paused)
       OR (NOT m.is_paused AND m.status = sqlc.narg('status')::text))
ORDER BY p.name, m.name;

-- name: UpdateMonitor :one
-- Edits a monitor. Every field is optional; NULL keeps the current value.
UPDATE monitors SET
    name                 = coalesce(sqlc.narg('name'), name),
    url                  = coalesce(sqlc.narg('url'), url),
    method               = coalesce(sqlc.narg('method'), method),
    headers              = coalesce(sqlc.narg('headers'), headers),
    body                 = coalesce(sqlc.narg('body'), body),
    keyword              = coalesce(sqlc.narg('keyword'), keyword),
    expected_status_code = coalesce(sqlc.narg('expected_status_code'), expected_status_code),
    interval_seconds     = coalesce(sqlc.narg('interval_seconds'), interval_seconds),
    timeout_ms           = coalesce(sqlc.narg('timeout_ms'), timeout_ms),
    slow_threshold_ms    = coalesce(sqlc.narg('slow_threshold_ms'), slow_threshold_ms),
    config               = coalesce(sqlc.narg('config'), config)
WHERE organization_id = sqlc.arg('organization_id') AND id = sqlc.arg('id') AND deleted_at IS NULL
RETURNING *;

-- name: SetMonitorPaused :execrows
-- Pauses or resumes a monitor. Resuming clears last_checked_at so the scheduler checks it right away.
UPDATE monitors SET
    is_paused       = sqlc.arg('is_paused')::boolean,
    last_checked_at = CASE WHEN sqlc.arg('is_paused')::boolean THEN last_checked_at ELSE NULL END
WHERE organization_id = sqlc.arg('organization_id') AND id = sqlc.arg('id') AND deleted_at IS NULL;

-- name: SoftDeleteMonitor :execrows
-- Stops and hides a monitor; its incidents and check history stay.
UPDATE monitors SET deleted_at = now()
WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL;

-- name: ClaimDueMonitors :many
-- Scheduler: picks polled monitors whose interval has elapsed and stamps last_checked_at in the same statement, so a monitor is never claimed twice (also safe with several workers thanks to SKIP LOCKED).
UPDATE monitors m SET last_checked_at = now()
FROM (
    SELECT id FROM monitors
    WHERE deleted_at IS NULL AND NOT is_paused AND type <> 'heartbeat'
      AND (last_checked_at IS NULL OR last_checked_at + make_interval(secs => interval_seconds) <= now())
    ORDER BY last_checked_at NULLS FIRST
    LIMIT $1
    FOR UPDATE SKIP LOCKED
) due
WHERE m.id = due.id
RETURNING m.*;

-- name: ListOverdueHeartbeats :many
-- Heartbeat monitors that missed their ping: no ping within interval + grace (config.heartbeat_grace_seconds, default 60) since the last ping or since creation.
SELECT * FROM monitors
WHERE deleted_at IS NULL AND NOT is_paused AND type = 'heartbeat' AND status <> 'down'
  AND coalesce(last_checked_at, created_at)
      + make_interval(secs => interval_seconds + coalesce((config->>'heartbeat_grace_seconds')::int, 60)) < now();

-- name: GetMonitorByHeartbeatToken :one
-- Resolves a heartbeat ping URL to its monitor.
SELECT * FROM monitors
WHERE heartbeat_token = $1 AND type = 'heartbeat' AND deleted_at IS NULL;

-- name: RecordMonitorCheck :one
-- Writes the result of a check onto the monitor and returns the status it had before, so the caller can detect up→down and down→up transitions.
UPDATE monitors m SET
    status                = sqlc.arg('status')::text,
    last_checked_at       = now(),
    last_response_ms      = sqlc.narg('last_response_ms'),
    ssl_expires_at        = coalesce(sqlc.narg('ssl_expires_at'), m.ssl_expires_at),
    last_status_change_at = CASE WHEN old.status <> sqlc.arg('status')::text THEN now() ELSE m.last_status_change_at END
FROM monitors old
WHERE m.id = sqlc.arg('id') AND old.id = m.id
RETURNING old.status AS previous_status;

-- name: CountMonitorsByStatus :one
-- Overview cards: monitor counts per state, optionally for one project.
SELECT count(*)::bigint                                                  AS total,
       count(*) FILTER (WHERE NOT is_paused AND status = 'up')::bigint   AS up,
       count(*) FILTER (WHERE NOT is_paused AND status = 'down')::bigint AS down,
       count(*) FILTER (WHERE NOT is_paused AND status = 'slow')::bigint AS slow,
       count(*) FILTER (WHERE is_paused)::bigint                         AS paused
FROM monitors
WHERE organization_id = sqlc.arg('organization_id') AND deleted_at IS NULL
  AND (sqlc.narg('project_id')::uuid IS NULL OR project_id = sqlc.narg('project_id'));

-- name: ListMonitorsForSSLRule :many
-- Monitors with a known certificate expiry in an alert rule's scope, for ssl_expiry rules.
SELECT * FROM monitors
WHERE organization_id = sqlc.arg('organization_id') AND project_id = sqlc.arg('project_id')
  AND deleted_at IS NULL AND NOT is_paused AND ssl_expires_at IS NOT NULL
  AND (sqlc.narg('monitor_id')::uuid IS NULL OR id = sqlc.narg('monitor_id'));
