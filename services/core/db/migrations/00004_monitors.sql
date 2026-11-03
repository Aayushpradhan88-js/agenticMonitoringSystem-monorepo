-- Uptime monitors. Fields every HTTP check needs are real columns;
-- rarely used, type-specific options live in config (no migration to add one).

-- +goose Up
CREATE TABLE monitors (
    id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id        uuid        NOT NULL,
    project_id             uuid        NOT NULL,
    name                   text        NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    type                   text        NOT NULL DEFAULT 'http' CHECK (type IN ('http', 'keyword', 'ssl', 'heartbeat')),
    url                    text,       -- NULL only for heartbeat monitors
    method                 text        NOT NULL DEFAULT 'GET'
                                       CHECK (method IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD')),
    headers                jsonb       NOT NULL DEFAULT '[]', -- [{"key": "...", "value": "..."}]
    body                   text,
    keyword                text,       -- keyword monitors: response body must contain this
    expected_status_code   int         NOT NULL DEFAULT 200 CHECK (expected_status_code BETWEEN 100 AND 599),
    interval_seconds       int         NOT NULL DEFAULT 60 CHECK (interval_seconds BETWEEN 30 AND 86400),
    timeout_ms             int         NOT NULL DEFAULT 10000 CHECK (timeout_ms BETWEEN 1000 AND 60000),
    slow_threshold_ms      int         NOT NULL DEFAULT 2000 CHECK (slow_threshold_ms > 0),
    config                 jsonb       NOT NULL DEFAULT '{}', -- e.g. follow_redirects, ssl_warn_days, heartbeat_grace_seconds
    heartbeat_token        text        UNIQUE, -- heartbeat monitors: secret part of the ping URL
    is_paused              boolean     NOT NULL DEFAULT false,

    -- Current state, written by the worker after each check.
    status                 text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'up', 'slow', 'down')),
    last_checked_at        timestamptz,
    last_status_change_at  timestamptz,
    last_response_ms       int,
    ssl_expires_at         timestamptz,

    created_by             uuid        REFERENCES users (id) ON DELETE SET NULL,
    created_at             timestamptz NOT NULL DEFAULT now(),
    updated_at             timestamptz NOT NULL DEFAULT now(),
    deleted_at             timestamptz,
    UNIQUE (organization_id, id),
    FOREIGN KEY (organization_id, project_id) REFERENCES projects (organization_id, id) ON DELETE CASCADE,
    CHECK (type = 'heartbeat' OR url IS NOT NULL),
    CHECK (type <> 'keyword' OR keyword IS NOT NULL)
);
CREATE INDEX monitors_project_idx ON monitors (project_id) WHERE deleted_at IS NULL;
-- Scheduler: "which active monitors are due?"
CREATE INDEX monitors_due_idx ON monitors (last_checked_at NULLS FIRST)
    WHERE deleted_at IS NULL AND NOT is_paused;

CREATE TRIGGER monitors_updated_at BEFORE UPDATE ON monitors
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Documentation (copied into internal/db/models.go by sqlc).
COMMENT ON TABLE monitors IS 'An uptime check: what to call, how often, and what counts as healthy. The worker runs due monitors and writes the current state back to the status columns.';
COMMENT ON COLUMN monitors.organization_id IS 'Owning organization, stored for tenant-scoped queries and the composite foreign key.';
COMMENT ON COLUMN monitors.project_id IS 'Project the monitor belongs to. Incidents and alerts are grouped by it.';
COMMENT ON COLUMN monitors.name IS 'Display name, e.g. "API Health". Used in alert messages.';
COMMENT ON COLUMN monitors.type IS 'http: endpoint must return expected_status_code. keyword: response body must also contain keyword. ssl: watches certificate expiry. heartbeat: the monitored job pings us and missing pings mean down.';
COMMENT ON COLUMN monitors.url IS 'Address to check. NULL only for heartbeat monitors, which are pinged instead of polled.';
COMMENT ON COLUMN monitors.method IS 'HTTP method used for the check.';
COMMENT ON COLUMN monitors.headers IS 'Extra request headers as [{"key": "...", "value": "..."}], e.g. an Authorization header for private endpoints.';
COMMENT ON COLUMN monitors.body IS 'Request body for POST, PUT and PATCH checks.';
COMMENT ON COLUMN monitors.keyword IS 'keyword monitors: text the response body must contain to count as up.';
COMMENT ON COLUMN monitors.expected_status_code IS 'HTTP status that counts as up (default 200).';
COMMENT ON COLUMN monitors.interval_seconds IS 'How often the check runs, from 30 seconds to 24 hours.';
COMMENT ON COLUMN monitors.timeout_ms IS 'The check fails if no response arrives within this time.';
COMMENT ON COLUMN monitors.slow_threshold_ms IS 'Responses slower than this mark the monitor slow instead of up.';
COMMENT ON COLUMN monitors.config IS 'Rarely used, type-specific options as JSON (follow_redirects, ssl_warn_days, heartbeat_grace_seconds), so adding one needs no migration.';
COMMENT ON COLUMN monitors.heartbeat_token IS 'heartbeat monitors: secret part of the ping URL that the monitored job calls.';
COMMENT ON COLUMN monitors.is_paused IS 'True stops checks (e.g. during planned maintenance) without deleting the monitor or its history.';
COMMENT ON COLUMN monitors.status IS 'Current state written by the worker: pending (never checked), up, slow or down.';
COMMENT ON COLUMN monitors.last_checked_at IS 'When the last check ran. The scheduler uses it to find monitors that are due.';
COMMENT ON COLUMN monitors.last_status_change_at IS 'When status last changed. Used to show "down for 5 min" or "up for 3 days".';
COMMENT ON COLUMN monitors.last_response_ms IS 'Response time of the last check, shown in the monitor list.';
COMMENT ON COLUMN monitors.ssl_expires_at IS 'Certificate expiry seen in the last check. Used by ssl_expiry alert rules.';
COMMENT ON COLUMN monitors.created_by IS 'User who created the monitor. NULL if that user was deleted.';
COMMENT ON COLUMN monitors.deleted_at IS 'Soft delete: the monitor stops running but its incidents keep a valid reference. NULL means active.';

-- +goose Down
DROP TABLE IF EXISTS monitors;
