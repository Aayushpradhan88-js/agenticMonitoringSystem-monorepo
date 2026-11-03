-- Tenancy and authentication.
-- Users are global; what they can see is decided by organization_members.

-- +goose Up
CREATE TABLE organizations (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text        NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    slug        citext      NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
    plan        text        NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'team', 'business', 'enterprise')),
    settings    jsonb       NOT NULL DEFAULT '{}',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    deleted_at  timestamptz
);
CREATE UNIQUE INDEX organizations_slug_key ON organizations (slug) WHERE deleted_at IS NULL;

CREATE TABLE users (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email              citext      NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
    password_hash      text        NOT NULL, -- argon2id, PHC string format
    display_name       text        NOT NULL CHECK (length(display_name) BETWEEN 1 AND 100),
    avatar_url         text,
    is_active          boolean     NOT NULL DEFAULT true,
    email_verified_at  timestamptz,
    last_login_at      timestamptz,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    deleted_at         timestamptz
);
CREATE UNIQUE INDEX users_email_key ON users (email) WHERE deleted_at IS NULL;

CREATE TABLE organization_members (
    organization_id  uuid        NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    user_id          uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role             text        NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'viewer')),
    invited_by       uuid        REFERENCES users (id) ON DELETE SET NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, user_id)
);
CREATE INDEX organization_members_user_idx ON organization_members (user_id);

CREATE TABLE organization_invitations (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  uuid        NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    email            citext      NOT NULL,
    role             text        NOT NULL CHECK (role IN ('admin', 'member', 'viewer')),
    token_hash       bytea       NOT NULL UNIQUE, -- sha256 of the emailed token; the raw token is never stored
    invited_by       uuid        REFERENCES users (id) ON DELETE SET NULL,
    expires_at       timestamptz NOT NULL,
    accepted_at      timestamptz,
    revoked_at       timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX organization_invitations_pending_key
    ON organization_invitations (organization_id, email)
    WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE TABLE sessions (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id          uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    organization_id  uuid        NOT NULL REFERENCES organizations (id) ON DELETE CASCADE, -- active org
    token_hash       bytea       NOT NULL UNIQUE, -- sha256 of the cookie value
    ip               inet,
    user_agent       text,
    expires_at       timestamptz NOT NULL,
    last_seen_at     timestamptz NOT NULL DEFAULT now(),
    revoked_at       timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE password_reset_tokens (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash    bytea       NOT NULL UNIQUE,
    requested_ip  inet,
    expires_at    timestamptz NOT NULL,
    used_at       timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_reset_tokens_user_idx ON password_reset_tokens (user_id);

CREATE TRIGGER organizations_updated_at BEFORE UPDATE ON organizations
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER organization_members_updated_at BEFORE UPDATE ON organization_members
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Documentation. sqlc copies these into internal/db/models.go as Go comments,
-- and they show up in psql (\d+ <table>) and DB GUIs.
COMMENT ON TABLE organizations IS 'A customer company or team (tenant). Every project, monitor, alert and incident belongs to exactly one organization, and all data access is scoped by it.';
COMMENT ON COLUMN organizations.name IS 'Display name shown in the dashboard, e.g. "Digital Pathshala".';
COMMENT ON COLUMN organizations.slug IS 'URL-safe short name used in dashboard URLs (/digital-pathshala/...). Unique among non-deleted organizations.';
COMMENT ON COLUMN organizations.plan IS 'Billing tier: free, team, business or enterprise. Decides limits such as number of monitors and data retention.';
COMMENT ON COLUMN organizations.settings IS 'Organization-wide preferences as JSON (e.g. timezone), so adding an option needs no migration.';
COMMENT ON COLUMN organizations.deleted_at IS 'Soft delete: set instead of removing the row so it can be restored and history is kept. NULL means active.';

COMMENT ON TABLE users IS 'A person who can log in. Users are global, not tied to one organization; organization_members decides which organizations they can access.';
COMMENT ON COLUMN users.email IS 'Login identifier and address for invites and notifications. Case-insensitive and unique among non-deleted users.';
COMMENT ON COLUMN users.password_hash IS 'argon2id hash in PHC string format. The plain password is never stored, so a database leak does not reveal passwords.';
COMMENT ON COLUMN users.display_name IS 'Name shown in the UI, e.g. in member lists and incident timelines.';
COMMENT ON COLUMN users.avatar_url IS 'Optional profile picture URL.';
COMMENT ON COLUMN users.is_active IS 'False blocks login without deleting the account (e.g. a suspended user).';
COMMENT ON COLUMN users.email_verified_at IS 'When the user confirmed they own the email address. NULL means unverified.';
COMMENT ON COLUMN users.last_login_at IS 'Last successful login. Shown to admins and used to spot unused accounts.';
COMMENT ON COLUMN users.deleted_at IS 'Soft delete: the account is hidden but its history (incidents, audit logs) keeps a valid author. NULL means active.';

COMMENT ON TABLE organization_members IS 'Links a user to an organization with a role. One row per (organization, user); a user can belong to several organizations. This table is the source of truth for authorization.';
COMMENT ON COLUMN organization_members.organization_id IS 'Organization the user belongs to.';
COMMENT ON COLUMN organization_members.user_id IS 'The member.';
COMMENT ON COLUMN organization_members.role IS 'Permission level: owner (everything, including billing and deleting the org), admin (manage members and settings), member (create and edit monitors and alerts), viewer (read only).';
COMMENT ON COLUMN organization_members.invited_by IS 'User who invited this member. NULL for the organization creator or if the inviter was deleted.';
COMMENT ON COLUMN organization_members.created_at IS 'When the user joined the organization.';

COMMENT ON TABLE organization_invitations IS 'A pending invite for an email address to join an organization. Needed because the invited person may not have an account yet; on acceptance a row is added to organization_members.';
COMMENT ON COLUMN organization_invitations.organization_id IS 'Organization the person is invited to.';
COMMENT ON COLUMN organization_invitations.email IS 'Address the invite was sent to. An email, not a user id, because the person may not have signed up yet.';
COMMENT ON COLUMN organization_invitations.role IS 'Role granted on acceptance. owner is not allowed: ownership must be transferred explicitly.';
COMMENT ON COLUMN organization_invitations.token_hash IS 'SHA-256 of the secret token in the invite link. Only the hash is stored, so a leaked database cannot be used to accept invites.';
COMMENT ON COLUMN organization_invitations.invited_by IS 'User who sent the invite.';
COMMENT ON COLUMN organization_invitations.expires_at IS 'After this time the invite link no longer works.';
COMMENT ON COLUMN organization_invitations.accepted_at IS 'When the invite was used. Set in the same transaction that inserts the organization_members row.';
COMMENT ON COLUMN organization_invitations.revoked_at IS 'Set when an admin cancels the invite before it is accepted.';

COMMENT ON TABLE sessions IS 'A logged-in browser session. The cookie holds a random token; this row says which user it belongs to and when it expires, so sessions can be listed and revoked server-side.';
COMMENT ON COLUMN sessions.user_id IS 'User who owns the session.';
COMMENT ON COLUMN sessions.organization_id IS 'Organization currently selected in the org switcher. Requests made with this session read and write that organization''s data.';
COMMENT ON COLUMN sessions.token_hash IS 'SHA-256 of the cookie value. The raw token is never stored.';
COMMENT ON COLUMN sessions.ip IS 'Client IP at login, shown in the active-sessions list and used for security review.';
COMMENT ON COLUMN sessions.user_agent IS 'Browser and device description, shown in the active-sessions list.';
COMMENT ON COLUMN sessions.expires_at IS 'The session is rejected after this time and the user must log in again.';
COMMENT ON COLUMN sessions.last_seen_at IS 'Last request made with this session. Used for idle timeout and the active-sessions list.';
COMMENT ON COLUMN sessions.revoked_at IS 'Set on logout or remote sign-out. A revoked session is rejected even before expires_at.';

COMMENT ON TABLE password_reset_tokens IS 'One-time tokens for the forgot-password flow.';
COMMENT ON COLUMN password_reset_tokens.user_id IS 'User whose password will be reset.';
COMMENT ON COLUMN password_reset_tokens.token_hash IS 'SHA-256 of the token sent by email. The raw token is never stored.';
COMMENT ON COLUMN password_reset_tokens.requested_ip IS 'IP that requested the reset, for abuse investigation.';
COMMENT ON COLUMN password_reset_tokens.expires_at IS 'The token stops working after this time; kept short on purpose.';
COMMENT ON COLUMN password_reset_tokens.used_at IS 'Set when the token is used, so it cannot be used twice.';

-- +goose Down
DROP TABLE IF EXISTS password_reset_tokens;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS organization_invitations;
DROP TABLE IF EXISTS organization_members;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS organizations;
