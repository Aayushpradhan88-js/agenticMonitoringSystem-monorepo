-- name: UpsertErrorGroup :one
-- Ingest: adds one occurrence to the group for this fingerprint, creating it on first sight. A resolved group that occurs again is reopened (regression); ignored stays ignored.
INSERT INTO error_groups (
    id, organization_id, project_id, fingerprint, exception_type, message, culprit, level, environment,
    event_count, first_seen_at, last_seen_at, first_release, last_release, last_event
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9,
    1, sqlc.arg('seen_at'), sqlc.arg('seen_at'), sqlc.narg('release'), sqlc.narg('release'), $10
)
ON CONFLICT (project_id, fingerprint) DO UPDATE SET
    event_count   = error_groups.event_count + 1,
    message       = EXCLUDED.message,
    culprit       = EXCLUDED.culprit,
    level         = EXCLUDED.level,
    environment   = EXCLUDED.environment,
    first_seen_at = least(error_groups.first_seen_at, EXCLUDED.first_seen_at),
    last_seen_at  = greatest(error_groups.last_seen_at, EXCLUDED.last_seen_at),
    last_release  = coalesce(EXCLUDED.last_release, error_groups.last_release),
    last_event    = EXCLUDED.last_event,
    status        = CASE WHEN error_groups.status = 'resolved' THEN 'unresolved' ELSE error_groups.status END,
    resolved_at   = CASE WHEN error_groups.status = 'resolved' THEN NULL ELSE error_groups.resolved_at END,
    resolved_by   = CASE WHEN error_groups.status = 'resolved' THEN NULL ELSE error_groups.resolved_by END
RETURNING id;

-- name: SetErrorGroupUserCount :exec
-- Stores the distinct affected-user count computed from telemetry after an ingest batch.
UPDATE error_groups SET user_count = $2 WHERE id = $1;

-- name: ListErrorGroups :many
-- Error groups for the errors page, most recently seen first.
SELECT g.*, p.name AS project_name, u.display_name AS assignee_name
FROM error_groups g
JOIN projects p ON p.id = g.project_id AND p.deleted_at IS NULL
LEFT JOIN users u ON u.id = g.assigned_to
WHERE g.organization_id = sqlc.arg('organization_id')
  AND (sqlc.narg('project_id')::uuid IS NULL OR g.project_id = sqlc.narg('project_id'))
  AND (sqlc.narg('status')::text IS NULL OR g.status = sqlc.narg('status')::text)
ORDER BY g.last_seen_at DESC
LIMIT sqlc.arg('max_rows');

-- name: GetErrorGroup :one
-- One error group with project and assignee names.
SELECT g.*, p.name AS project_name, u.display_name AS assignee_name
FROM error_groups g
JOIN projects p ON p.id = g.project_id
LEFT JOIN users u ON u.id = g.assigned_to
WHERE g.organization_id = $1 AND g.id = $2;

-- name: SetErrorGroupStatus :execrows
-- Triage: resolve, ignore or reopen a group.
UPDATE error_groups SET
    status      = sqlc.arg('status')::text,
    resolved_at = CASE WHEN sqlc.arg('status')::text = 'resolved' THEN now() ELSE NULL END,
    resolved_by = CASE WHEN sqlc.arg('status')::text = 'resolved' THEN sqlc.narg('actor_id')::uuid ELSE NULL END
WHERE organization_id = sqlc.arg('organization_id') AND id = sqlc.arg('id');

-- name: AssignErrorGroup :execrows
-- Assigns a group to a user, or unassigns it with NULL. The caller checks the user is a member.
UPDATE error_groups SET assigned_to = sqlc.narg('assigned_to')
WHERE organization_id = sqlc.arg('organization_id') AND id = sqlc.arg('id');

-- name: CountUnresolvedErrorGroups :one
-- Overview card: error groups still needing attention, optionally for one project.
SELECT count(*) FROM error_groups
WHERE organization_id = sqlc.arg('organization_id') AND status = 'unresolved'
  AND (sqlc.narg('project_id')::uuid IS NULL OR project_id = sqlc.narg('project_id'));
