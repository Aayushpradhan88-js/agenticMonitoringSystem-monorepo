-- name: CreateAPIKey :one
-- Stores a new SDK key. Only the SHA-256 and a display prefix are kept; the caller shows the full key once.
INSERT INTO api_keys (id, organization_id, project_id, name, key_prefix, key_hash, created_by)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: ListAPIKeys :many
-- Active keys of an organization with their project name, for the API keys settings page. project_id NULL lists all projects.
SELECT k.*, p.name AS project_name
FROM api_keys k
JOIN projects p ON p.id = k.project_id AND p.deleted_at IS NULL
WHERE k.organization_id = sqlc.arg('organization_id')
  AND k.revoked_at IS NULL
  AND (sqlc.narg('project_id')::uuid IS NULL OR k.project_id = sqlc.narg('project_id'))
ORDER BY k.created_at DESC;

-- name: RevokeAPIKey :execrows
-- Revokes a key; ingest rejects it immediately. 0 rows means not found or already revoked.
UPDATE api_keys SET revoked_at = now()
WHERE organization_id = $1 AND id = $2 AND revoked_at IS NULL;

-- name: GetActiveAPIKeyByHash :one
-- Authenticates an ingest request (X-DP-Key). Returns nothing for revoked or expired keys and for keys of deleted projects.
SELECT k.id, k.organization_id, k.project_id, k.scopes
FROM api_keys k
JOIN projects p ON p.id = k.project_id AND p.deleted_at IS NULL
WHERE k.key_hash = $1 AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > now());

-- name: TouchAPIKey :exec
-- Records key usage, throttled to once a minute per key.
UPDATE api_keys SET last_used_at = now()
WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute');
