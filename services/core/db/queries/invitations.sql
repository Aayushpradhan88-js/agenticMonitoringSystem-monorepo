-- name: CreateInvitation :one
-- Invites an email address to the organization. Fails on the pending-invite unique index if one is already open for that email.
INSERT INTO organization_invitations (id, organization_id, email, role, token_hash, invited_by, expires_at)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: ListPendingInvitations :many
-- Open invitations of an organization for the team settings page, newest first.
SELECT i.*, u.display_name AS invited_by_name
FROM organization_invitations i
LEFT JOIN users u ON u.id = i.invited_by
WHERE i.organization_id = $1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
ORDER BY i.created_at DESC;

-- name: GetInvitationByTokenHash :one
-- Looks up a usable invitation from the link token, with the organization name to show on the accept page.
SELECT i.*, o.name AS organization_name
FROM organization_invitations i
JOIN organizations o ON o.id = i.organization_id AND o.deleted_at IS NULL
WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now();

-- name: AcceptInvitation :execrows
-- Marks an invitation used. Run in the same transaction as AddMember; 0 rows means it was used or revoked concurrently.
UPDATE organization_invitations SET accepted_at = now()
WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL;

-- name: RevokeInvitation :execrows
-- Cancels a pending invitation. 0 rows means not found (respond 404).
UPDATE organization_invitations SET revoked_at = now()
WHERE organization_id = $1 AND id = $2 AND accepted_at IS NULL AND revoked_at IS NULL;
