-- name: CreateSession :one
-- Starts a browser session at login. token_hash is the SHA-256 of the cookie value; the raw token only ever lives in the cookie.
INSERT INTO sessions (id, user_id, organization_id, token_hash, ip, user_agent, expires_at)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: GetSessionAuth :one
-- Resolves a cookie to everything the auth middleware needs in one round trip: the session, its user and the user's role in the active organization. No row means unauthenticated (expired, revoked, deleted user or removed from the org).
SELECT s.id AS session_id, s.organization_id, s.expires_at, s.last_seen_at,
       u.id AS user_id, u.email, u.display_name, u.avatar_url,
       m.role
FROM sessions s
JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL AND u.is_active
JOIN organization_members m ON m.organization_id = s.organization_id AND m.user_id = s.user_id
JOIN organizations o ON o.id = s.organization_id AND o.deleted_at IS NULL
WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now();

-- name: TouchSession :exec
-- Records activity on a session. The middleware calls it at most once a minute per session to keep writes low.
UPDATE sessions SET last_seen_at = now()
WHERE id = $1;

-- name: SetSessionOrganization :exec
-- Switches the active organization of a session (org switcher). The caller checks membership first.
UPDATE sessions SET organization_id = $2
WHERE id = $1 AND revoked_at IS NULL;

-- name: RevokeSession :exec
-- Logs a session out.
UPDATE sessions SET revoked_at = now()
WHERE id = $1 AND revoked_at IS NULL;

-- name: RevokeUserSessions :exec
-- Logs a user out everywhere, e.g. after a password reset.
UPDATE sessions SET revoked_at = now()
WHERE user_id = $1 AND revoked_at IS NULL;

-- name: RevokeUserOrgSessions :exec
-- Ends a user's sessions in one organization, used when they are removed from it.
UPDATE sessions SET revoked_at = now()
WHERE user_id = $1 AND organization_id = $2 AND revoked_at IS NULL;
