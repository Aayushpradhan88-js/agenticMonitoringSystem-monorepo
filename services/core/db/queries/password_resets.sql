-- name: CreatePasswordResetToken :exec
-- Stores a forgot-password token (hashed). The raw token goes out by email only.
INSERT INTO password_reset_tokens (id, user_id, token_hash, requested_ip, expires_at)
VALUES ($1, $2, $3, $4, $5);

-- name: ConsumePasswordResetToken :one
-- Marks a valid token used and returns its user in one statement, so a token can never be used twice.
UPDATE password_reset_tokens SET used_at = now()
WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
RETURNING user_id;
