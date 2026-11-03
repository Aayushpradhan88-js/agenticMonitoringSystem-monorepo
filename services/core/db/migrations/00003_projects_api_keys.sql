-- Projects (one per monitored product) and the SDK keys that send data to them.
-- Child tables reference projects by (organization_id, id) so a row can never
-- point at a project from a different organization.

-- +goose Up
CREATE TABLE projects (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  uuid        NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    name             text        NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    slug             citext      NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
    description      text        NOT NULL DEFAULT '',
    platform         text,       -- nextjs | node | bun | python | go | other (informational)
    environment      text        NOT NULL DEFAULT 'production'
                                 CHECK (environment IN ('production', 'staging', 'development')),
    settings         jsonb       NOT NULL DEFAULT '{}',
    last_event_at    timestamptz, -- bumped by ingest (throttled), drives "last seen"
    created_by       uuid        REFERENCES users (id) ON DELETE SET NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    deleted_at       timestamptz,
    UNIQUE (organization_id, id)
);
CREATE UNIQUE INDEX projects_org_slug_key ON projects (organization_id, slug) WHERE deleted_at IS NULL;

CREATE TABLE api_keys (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  uuid        NOT NULL,
    project_id       uuid        NOT NULL,
    name             text        NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    key_prefix       text        NOT NULL, -- first characters, shown in the UI ("dp_live_a1b2…")
    key_hash         bytea       NOT NULL UNIQUE, -- sha256 of the full key; the key is shown once at creation
    scopes           text[]      NOT NULL DEFAULT '{ingest}',
    created_by       uuid        REFERENCES users (id) ON DELETE SET NULL,
    last_used_at     timestamptz,
    expires_at       timestamptz,
    revoked_at       timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (organization_id, project_id) REFERENCES projects (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX api_keys_project_idx ON api_keys (project_id);

CREATE TRIGGER projects_updated_at BEFORE UPDATE ON projects
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER api_keys_updated_at BEFORE UPDATE ON api_keys
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Documentation (copied into internal/db/models.go by sqlc).
COMMENT ON TABLE projects IS 'One monitored product or service, e.g. the LMS frontend. Groups monitors, API keys, error groups and incidents inside an organization.';
COMMENT ON COLUMN projects.organization_id IS 'Owning organization. Child tables reference (organization_id, id) so they can never point at a project of another organization.';
COMMENT ON COLUMN projects.name IS 'Display name shown in the dashboard.';
COMMENT ON COLUMN projects.slug IS 'URL-safe short name, unique within the organization among non-deleted projects.';
COMMENT ON COLUMN projects.description IS 'Free text shown on the project page.';
COMMENT ON COLUMN projects.platform IS 'Tech stack: nextjs, node, bun, python, go or other. Informational; picks the SDK setup instructions shown in the UI.';
COMMENT ON COLUMN projects.environment IS 'production, staging or development. Keeps test data apart from production data.';
COMMENT ON COLUMN projects.settings IS 'Project-level options as JSON, so adding an option needs no migration.';
COMMENT ON COLUMN projects.last_event_at IS 'Time of the latest telemetry received (bumped by ingest, throttled). Drives the "last seen" indicator and shows when an SDK stopped sending.';
COMMENT ON COLUMN projects.created_by IS 'User who created the project. NULL if that user was deleted.';
COMMENT ON COLUMN projects.deleted_at IS 'Soft delete: the project is hidden but can be restored. NULL means active.';

COMMENT ON TABLE api_keys IS 'Secret keys that SDKs and agents use to send telemetry to a project. Separate from sessions because they are used by servers, not people.';
COMMENT ON COLUMN api_keys.organization_id IS 'Owning organization, stored for tenant-scoped lookups and the composite foreign key.';
COMMENT ON COLUMN api_keys.project_id IS 'Project that data sent with this key is recorded under.';
COMMENT ON COLUMN api_keys.name IS 'Label to tell keys apart, e.g. "production server".';
COMMENT ON COLUMN api_keys.key_prefix IS 'First characters of the key ("dp_live_a1b2..."), shown in the UI so users can recognise a key without seeing all of it.';
COMMENT ON COLUMN api_keys.key_hash IS 'SHA-256 of the full key, used to find the key on each request. The full key is shown only once, at creation.';
COMMENT ON COLUMN api_keys.scopes IS 'What the key may do. The default, ingest, only allows sending telemetry.';
COMMENT ON COLUMN api_keys.created_by IS 'User who created the key. NULL if that user was deleted.';
COMMENT ON COLUMN api_keys.last_used_at IS 'Last request made with this key. Helps find unused keys to revoke.';
COMMENT ON COLUMN api_keys.expires_at IS 'Optional expiry. NULL means the key does not expire.';
COMMENT ON COLUMN api_keys.revoked_at IS 'Set when the key is revoked. Revoked keys are rejected immediately.';

-- +goose Down
DROP TABLE IF EXISTS api_keys;
DROP TABLE IF EXISTS projects;
