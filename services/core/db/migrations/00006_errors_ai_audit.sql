-- Error groups (one row per fingerprint; individual events go to the
-- error_events hypertable later), AI output, and the audit trail.

-- +goose Up
CREATE TABLE error_groups (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id      uuid        NOT NULL,
    project_id           uuid        NOT NULL,
    fingerprint          text        NOT NULL, -- hash(exception type + normalized top in-app frames)
    exception_type       text        NOT NULL,
    message              text        NOT NULL,
    culprit              text        NOT NULL DEFAULT '', -- top in-app frame, e.g. "src/api/user.ts in getUser"
    level                text        NOT NULL DEFAULT 'error' CHECK (level IN ('fatal', 'error', 'warning', 'info')),
    environment          text        NOT NULL DEFAULT 'production',
    status               text        NOT NULL DEFAULT 'unresolved' CHECK (status IN ('unresolved', 'resolved', 'ignored')),
    event_count          bigint      NOT NULL DEFAULT 0,
    user_count           bigint      NOT NULL DEFAULT 0, -- approximate
    first_seen_at        timestamptz NOT NULL,
    last_seen_at         timestamptz NOT NULL,
    first_release        text,
    last_release         text,
    -- Latest stack trace + request, kept here so the detail page still works
    -- after raw events expire from telemetry (30-day retention).
    last_event           jsonb       NOT NULL DEFAULT '{}',
    assigned_to          uuid        REFERENCES users (id) ON DELETE SET NULL,
    resolved_at          timestamptz,
    resolved_by          uuid        REFERENCES users (id) ON DELETE SET NULL,
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    UNIQUE (project_id, fingerprint),
    FOREIGN KEY (organization_id, project_id) REFERENCES projects (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX error_groups_org_status_idx ON error_groups (organization_id, status, last_seen_at DESC);
CREATE INDEX error_groups_project_idx ON error_groups (project_id, last_seen_at DESC);

CREATE TABLE ai_insights (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  uuid        NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    project_id       uuid,
    subject_type     text        NOT NULL CHECK (subject_type IN ('incident', 'route', 'error_group', 'project')),
    subject_id       uuid,       -- incident / error group / project id
    subject_key      text,       -- non-uuid subjects, e.g. "GET /api/courses/:id"
    kind             text        NOT NULL CHECK (kind IN ('incident_summary', 'route_tips')),
    status           text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed')),
    model            text        NOT NULL,
    content          text,
    error            text,
    input_tokens     int,
    output_tokens    int,
    latency_ms       int,
    metadata         jsonb       NOT NULL DEFAULT '{}',
    created_at       timestamptz NOT NULL DEFAULT now(),
    completed_at     timestamptz,
    FOREIGN KEY (organization_id, project_id) REFERENCES projects (organization_id, id) ON DELETE CASCADE,
    CHECK (subject_id IS NOT NULL OR subject_key IS NOT NULL)
);
CREATE INDEX ai_insights_subject_idx ON ai_insights (subject_type, subject_id, created_at DESC);
CREATE INDEX ai_insights_org_idx ON ai_insights (organization_id, created_at DESC);

-- Append-only. No FKs on actor/target so history survives deletes.
CREATE TABLE audit_logs (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  uuid        NOT NULL REFERENCES organizations (id),
    actor_type       text        NOT NULL CHECK (actor_type IN ('user', 'agent', 'system', 'api_key')),
    actor_id         uuid,
    action           text        NOT NULL, -- "<resource>.<verb>", e.g. "monitor.created"
    target_type      text,
    target_id        uuid,
    ip               inet,
    user_agent       text,
    metadata         jsonb       NOT NULL DEFAULT '{}', -- e.g. changed fields before/after
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_org_idx ON audit_logs (organization_id, created_at DESC);
CREATE INDEX audit_logs_target_idx ON audit_logs (target_type, target_id);

CREATE TRIGGER error_groups_updated_at BEFORE UPDATE ON error_groups
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Documentation (copied into internal/db/models.go by sqlc).
COMMENT ON TABLE error_groups IS 'Application errors grouped by fingerprint, so thousands of occurrences of one bug show as one issue. Individual events live in telemetry; this row keeps counts, triage status and the latest sample.';
COMMENT ON COLUMN error_groups.organization_id IS 'Owning organization.';
COMMENT ON COLUMN error_groups.project_id IS 'Project the error was reported from.';
COMMENT ON COLUMN error_groups.fingerprint IS 'Hash of the exception type and normalized top in-app stack frames. Events with the same fingerprint are the same bug. Unique per project.';
COMMENT ON COLUMN error_groups.exception_type IS 'Exception class, e.g. TypeError.';
COMMENT ON COLUMN error_groups.message IS 'Error message of the latest event.';
COMMENT ON COLUMN error_groups.culprit IS 'Top in-app frame where the error happened, e.g. "src/api/user.ts in getUser".';
COMMENT ON COLUMN error_groups.level IS 'fatal, error, warning or info.';
COMMENT ON COLUMN error_groups.environment IS 'Environment the error was seen in, e.g. production.';
COMMENT ON COLUMN error_groups.status IS 'Triage state: unresolved, resolved or ignored.';
COMMENT ON COLUMN error_groups.event_count IS 'Total number of occurrences.';
COMMENT ON COLUMN error_groups.user_count IS 'Approximate number of distinct affected users.';
COMMENT ON COLUMN error_groups.first_seen_at IS 'When the error first occurred.';
COMMENT ON COLUMN error_groups.last_seen_at IS 'When the error last occurred. Used for sorting and to spot errors that came back.';
COMMENT ON COLUMN error_groups.first_release IS 'App release where the error first appeared. Tells which deploy introduced the bug.';
COMMENT ON COLUMN error_groups.last_release IS 'App release where the error was last seen.';
COMMENT ON COLUMN error_groups.last_event IS 'Latest stack trace and request as JSON, kept so the detail page still works after raw events expire (30-day retention).';
COMMENT ON COLUMN error_groups.assigned_to IS 'User responsible for fixing it.';
COMMENT ON COLUMN error_groups.resolved_at IS 'When the error was marked resolved.';
COMMENT ON COLUMN error_groups.resolved_by IS 'User who marked it resolved.';

COMMENT ON TABLE ai_insights IS 'Output of AI features (incident summaries, route performance tips). Stored so results are not regenerated on every page view and AI cost and latency can be tracked.';
COMMENT ON COLUMN ai_insights.organization_id IS 'Owning organization.';
COMMENT ON COLUMN ai_insights.project_id IS 'Project the insight is about, if any.';
COMMENT ON COLUMN ai_insights.subject_type IS 'Kind of thing analyzed: incident, route, error_group or project.';
COMMENT ON COLUMN ai_insights.subject_id IS 'Id of the analyzed incident, error group or project.';
COMMENT ON COLUMN ai_insights.subject_key IS 'Identifier for subjects without a uuid, e.g. "GET /api/courses/:id".';
COMMENT ON COLUMN ai_insights.kind IS 'Which AI feature produced it: incident_summary or route_tips.';
COMMENT ON COLUMN ai_insights.status IS 'pending (running), completed or failed.';
COMMENT ON COLUMN ai_insights.model IS 'LLM model used. Needed to compare output quality across models.';
COMMENT ON COLUMN ai_insights.content IS 'Generated text, when completed.';
COMMENT ON COLUMN ai_insights.error IS 'Failure reason, when failed.';
COMMENT ON COLUMN ai_insights.input_tokens IS 'Prompt tokens used, for cost and limit tracking.';
COMMENT ON COLUMN ai_insights.output_tokens IS 'Generated tokens, for cost and limit tracking.';
COMMENT ON COLUMN ai_insights.latency_ms IS 'How long generation took.';
COMMENT ON COLUMN ai_insights.metadata IS 'Extra data such as prompt version or the inputs used.';
COMMENT ON COLUMN ai_insights.completed_at IS 'When generation finished (completed or failed).';

COMMENT ON TABLE audit_logs IS 'Append-only record of who did what, e.g. "monitor.created". Answers "who changed this?" for security reviews. No foreign keys on actor or target so history survives deletes.';
COMMENT ON COLUMN audit_logs.organization_id IS 'Organization the action happened in.';
COMMENT ON COLUMN audit_logs.actor_type IS 'Who acted: user, agent, system or api_key.';
COMMENT ON COLUMN audit_logs.actor_id IS 'Id of the user, agent or API key that acted.';
COMMENT ON COLUMN audit_logs.action IS 'What was done, as "<resource>.<verb>", e.g. "monitor.created".';
COMMENT ON COLUMN audit_logs.target_type IS 'Kind of object acted on, e.g. monitor.';
COMMENT ON COLUMN audit_logs.target_id IS 'Id of the object acted on.';
COMMENT ON COLUMN audit_logs.ip IS 'Client IP of the request.';
COMMENT ON COLUMN audit_logs.user_agent IS 'Client browser or SDK of the request.';
COMMENT ON COLUMN audit_logs.metadata IS 'Details such as changed fields before and after.';

-- +goose Down
DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS ai_insights;
DROP TABLE IF EXISTS error_groups;
