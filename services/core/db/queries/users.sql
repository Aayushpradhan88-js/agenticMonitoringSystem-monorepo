-- name: CreateUser :one
-- Registers a new account. password_hash must already be an argon2id hash; never pass a plain password.
INSERT INTO users (id, email, password_hash, display_name)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: GetUserByID :one
-- Loads an active user, e.g. the user behind a session on each authenticated request.
SELECT * FROM users
WHERE id = $1 AND deleted_at IS NULL;

-- name: GetUserByEmail :one
-- Finds an active user by email at login (email is case-insensitive). Returns no rows for unknown or deleted accounts.
SELECT * FROM users
WHERE email = $1 AND deleted_at IS NULL;

-- name: TouchUserLogin :exec
-- Records a successful login time on the user.
UPDATE users SET last_login_at = now()
WHERE id = $1;

-- name: UpdateUserPassword :exec
-- Replaces the password hash (reset-password flow). The caller also revokes the user's sessions.
UPDATE users SET password_hash = $2
WHERE id = $1 AND deleted_at IS NULL;

-- name: ListUserOrganizations :many
-- Organizations a user belongs to, with their role, for the org switcher.
SELECT o.id, o.name, o.slug, o.plan, m.role
FROM organization_members m
JOIN organizations o ON o.id = m.organization_id AND o.deleted_at IS NULL
WHERE m.user_id = $1
ORDER BY o.name;
