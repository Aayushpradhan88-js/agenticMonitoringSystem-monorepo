-- name: CreateOrganization :one
-- Creates a new tenant at sign-up or from the "new organization" form. The caller adds the creator as owner with AddMember in the same transaction.
INSERT INTO organizations (id, name, slug)
VALUES ($1, $2, $3)
RETURNING *;

-- name: GetOrganization :one
-- Loads an active organization by id, e.g. for the org switcher and settings page. Soft-deleted organizations are not returned.
SELECT * FROM organizations
WHERE id = $1 AND deleted_at IS NULL;

-- name: AddMember :exec
-- Gives a user access to an organization with a role. Used when creating an organization (owner) and when an invitation is accepted.
INSERT INTO organization_members (organization_id, user_id, role, invited_by)
VALUES ($1, $2, $3, $4);

-- name: GetMembership :one
-- Returns the user's role in an organization. Every org-scoped API request uses it to check access; no row means no access.
SELECT * FROM organization_members
WHERE organization_id = $1 AND user_id = $2;

-- name: ListMembers :many
-- Members of an organization with their profile and role, for the team settings page. Oldest member first.
SELECT u.id, u.display_name, u.email, u.avatar_url, m.role, m.created_at AS joined_at
FROM organization_members m
JOIN users u ON u.id = m.user_id
WHERE m.organization_id = $1 AND u.deleted_at IS NULL
ORDER BY m.created_at;

-- name: GetOrganizationBySlug :one
-- Finds an active organization by slug. Used by the seed command to stay idempotent.
SELECT * FROM organizations
WHERE slug = $1 AND deleted_at IS NULL;

-- name: UpdateOrganizationName :one
-- Renames an organization from the settings page.
UPDATE organizations SET name = $2
WHERE id = $1 AND deleted_at IS NULL
RETURNING *;

-- name: UpdateMemberRole :execrows
-- Changes a member's role. 0 rows means the user is not a member (respond 404).
UPDATE organization_members SET role = $3
WHERE organization_id = $1 AND user_id = $2;

-- name: RemoveMember :execrows
-- Removes a user from an organization. 0 rows means not a member.
DELETE FROM organization_members
WHERE organization_id = $1 AND user_id = $2;

-- name: CountOwners :one
-- Number of owners, checked before demoting or removing one so an organization never ends up without an owner.
SELECT count(*) FROM organization_members
WHERE organization_id = $1 AND role = 'owner';

-- name: GetDefaultOrganization :one
-- The oldest active organization. Users who register without an invitation join it, since the MVP runs one org for the whole team.
SELECT * FROM organizations
WHERE deleted_at IS NULL
ORDER BY created_at
LIMIT 1;
