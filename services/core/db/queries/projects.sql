-- name: CreateProject :one
-- Creates a project inside an organization from the "new project" form.
INSERT INTO projects (id, organization_id, name, slug, description, platform, environment, created_by)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
RETURNING *;

-- name: GetProject :one
-- Loads one active project. organization_id is always part of the filter so a user can never read another organization's project by guessing its id.
SELECT * FROM projects
WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL;

-- name: GetProjectBySlug :one
-- Loads one active project by slug; dashboard URLs may use either id or slug.
SELECT * FROM projects
WHERE organization_id = $1 AND slug = $2 AND deleted_at IS NULL;

-- name: ListProjects :many
-- Active projects of an organization, sorted by name, for the projects page and project picker.
SELECT * FROM projects
WHERE organization_id = $1 AND deleted_at IS NULL
ORDER BY name;

-- name: ListProjectSummaries :many
-- Projects with the counts the project cards show: monitors, down/slow monitors, unresolved incidents and the newest active API key prefix.
SELECT p.*,
       (SELECT count(*) FROM monitors m
         WHERE m.project_id = p.id AND m.deleted_at IS NULL)::bigint                                       AS monitors_count,
       (SELECT count(*) FROM monitors m
         WHERE m.project_id = p.id AND m.deleted_at IS NULL AND NOT m.is_paused AND m.status = 'down')::bigint AS down_monitors,
       (SELECT count(*) FROM monitors m
         WHERE m.project_id = p.id AND m.deleted_at IS NULL AND NOT m.is_paused AND m.status = 'slow')::bigint AS slow_monitors,
       (SELECT count(*) FROM incidents i
         WHERE i.project_id = p.id AND i.status <> 'resolved')::bigint                                      AS open_incidents,
       coalesce((SELECT k.key_prefix FROM api_keys k
         WHERE k.project_id = p.id AND k.revoked_at IS NULL
         ORDER BY k.created_at DESC LIMIT 1), '')::text                                                     AS api_key_prefix
FROM projects p
WHERE p.organization_id = $1 AND p.deleted_at IS NULL
ORDER BY p.name;

-- name: UpdateProject :one
-- Edits a project. Every field is optional; NULL keeps the current value.
UPDATE projects SET
    name        = coalesce(sqlc.narg('name'), name),
    slug        = coalesce(sqlc.narg('slug'), slug),
    description = coalesce(sqlc.narg('description'), description),
    platform    = coalesce(sqlc.narg('platform'), platform),
    environment = coalesce(sqlc.narg('environment'), environment)
WHERE organization_id = sqlc.arg('organization_id') AND id = sqlc.arg('id') AND deleted_at IS NULL
RETURNING *;

-- name: TouchProjectLastEvent :exec
-- Bumped by ingest. Only writes when the stored value is over a minute old, so a busy project does not update this row on every batch.
UPDATE projects SET last_event_at = now()
WHERE id = $1 AND (last_event_at IS NULL OR last_event_at < now() - interval '1 minute');

-- name: SoftDeleteProject :execrows
-- Hides a project instead of deleting it, so it can be restored. Returns rows affected: 0 means not found or already deleted (respond 404).
UPDATE projects SET deleted_at = now()
WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL;
