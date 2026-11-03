-- name: CreateAuditLog :exec
-- Appends one entry to the audit trail. Called for every change made through the API.
INSERT INTO audit_logs (id, organization_id, actor_type, actor_id, action, target_type, target_id, ip, user_agent, metadata)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);

-- name: ListAuditLogs :many
-- Audit trail for the settings page, newest first, with the actor's name for user actions.
SELECT a.*, u.display_name AS actor_name
FROM audit_logs a
LEFT JOIN users u ON a.actor_type = 'user' AND u.id = a.actor_id
WHERE a.organization_id = sqlc.arg('organization_id')
  AND (sqlc.narg('target_type')::text IS NULL OR a.target_type = sqlc.narg('target_type')::text)
ORDER BY a.created_at DESC
LIMIT sqlc.arg('max_rows');
