-- Alert rules, where alerts go, the incidents they open, and a delivery log.

-- +goose Up
CREATE TABLE notification_channels (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  uuid        NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    name             text        NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    type             text        NOT NULL CHECK (type IN ('email', 'slack', 'webhook')),
    -- email: {"to": ["a@x.com"]}  slack: {"webhook_url": "..."}  webhook: {"url": "...", "secret": "..."}
    config           jsonb       NOT NULL,
    is_enabled       boolean     NOT NULL DEFAULT true,
    verified_at      timestamptz, -- set after a successful test message
    created_by       uuid        REFERENCES users (id) ON DELETE SET NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    deleted_at       timestamptz,
    UNIQUE (organization_id, id)
);

CREATE TABLE alert_rules (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id    uuid        NOT NULL,
    project_id         uuid,       -- NULL = all projects
    monitor_id         uuid,       -- NULL = all monitors in scope
    name               text        NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    metric             text        NOT NULL
                                   CHECK (metric IN ('downtime', 'p95_response_time', 'slow_query', 'error_spike', 'ssl_expiry')),
    operator           text        NOT NULL DEFAULT '>' CHECK (operator IN ('>', '>=', '<', '<=', '==')),
    threshold          double precision NOT NULL DEFAULT 0,
    unit               text        NOT NULL DEFAULT '',
    duration_seconds   int         NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),   -- condition must hold this long
    cooldown_seconds   int         NOT NULL DEFAULT 900 CHECK (cooldown_seconds >= 0), -- min gap between alerts
    severity           text        NOT NULL DEFAULT 'critical' CHECK (severity IN ('critical', 'warning', 'info')),
    is_enabled         boolean     NOT NULL DEFAULT true,
    last_evaluated_at  timestamptz,
    last_triggered_at  timestamptz,
    created_by         uuid        REFERENCES users (id) ON DELETE SET NULL,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    deleted_at         timestamptz,
    UNIQUE (organization_id, id),
    FOREIGN KEY (organization_id, project_id) REFERENCES projects (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, monitor_id) REFERENCES monitors (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX alert_rules_org_idx ON alert_rules (organization_id) WHERE deleted_at IS NULL;
CREATE INDEX alert_rules_monitor_idx ON alert_rules (monitor_id) WHERE monitor_id IS NOT NULL;

CREATE TABLE alert_rule_channels (
    organization_id  uuid NOT NULL,
    alert_rule_id    uuid NOT NULL,
    channel_id       uuid NOT NULL,
    PRIMARY KEY (alert_rule_id, channel_id),
    FOREIGN KEY (organization_id, alert_rule_id) REFERENCES alert_rules (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, channel_id) REFERENCES notification_channels (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX alert_rule_channels_channel_idx ON alert_rule_channels (channel_id);

CREATE TABLE incidents (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id   uuid        NOT NULL,
    project_id        uuid        NOT NULL,
    monitor_id        uuid,
    alert_rule_id     uuid,
    title             text        NOT NULL,
    cause             text        NOT NULL DEFAULT '',
    status            text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved')),
    severity          text        NOT NULL DEFAULT 'critical' CHECK (severity IN ('critical', 'warning', 'info')),
    started_at        timestamptz NOT NULL DEFAULT now(),
    acknowledged_at   timestamptz,
    acknowledged_by   uuid        REFERENCES users (id) ON DELETE SET NULL,
    resolved_at       timestamptz,
    resolved_by       uuid        REFERENCES users (id) ON DELETE SET NULL, -- NULL + resolved = auto-resolved
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    FOREIGN KEY (organization_id, project_id) REFERENCES projects (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, monitor_id) REFERENCES monitors (organization_id, id) ON DELETE SET NULL (monitor_id),
    FOREIGN KEY (organization_id, alert_rule_id) REFERENCES alert_rules (organization_id, id) ON DELETE SET NULL (alert_rule_id),
    CHECK (resolved_at IS NULL OR resolved_at >= started_at),
    CHECK ((status = 'resolved') = (resolved_at IS NOT NULL))
);
-- At most one unresolved incident per monitor: the worker upserts against this.
CREATE UNIQUE INDEX incidents_one_open_per_monitor ON incidents (monitor_id)
    WHERE status <> 'resolved' AND monitor_id IS NOT NULL;
CREATE INDEX incidents_org_status_idx ON incidents (organization_id, status, started_at DESC);
CREATE INDEX incidents_project_idx ON incidents (project_id, started_at DESC);

CREATE TABLE incident_events (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  uuid        NOT NULL,
    incident_id      uuid        NOT NULL,
    type             text        NOT NULL CHECK (type IN (
                                     'failed', 'opened', 'alert', 'acknowledged',
                                     'recovered', 'resolved', 'comment', 'ai_summary')),
    title            text        NOT NULL,
    description      text        NOT NULL DEFAULT '',
    actor_type       text        NOT NULL DEFAULT 'system' CHECK (actor_type IN ('user', 'agent', 'system')),
    actor_user_id    uuid        REFERENCES users (id) ON DELETE SET NULL,
    metadata         jsonb       NOT NULL DEFAULT '{}',
    created_at       timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (organization_id, incident_id) REFERENCES incidents (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX incident_events_incident_idx ON incident_events (incident_id, created_at);

CREATE TABLE alert_logs (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  uuid        NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    project_id       uuid,
    alert_rule_id    uuid,
    incident_id      uuid,
    channel_id       uuid,
    channel_type     text        NOT NULL, -- copied so the log stays readable if the channel is deleted
    delivery_status  text        NOT NULL CHECK (delivery_status IN ('sent', 'failed')),
    message          text        NOT NULL,
    error            text,
    attempt          int         NOT NULL DEFAULT 1,
    sent_at          timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (organization_id, project_id) REFERENCES projects (organization_id, id) ON DELETE SET NULL (project_id),
    FOREIGN KEY (organization_id, alert_rule_id) REFERENCES alert_rules (organization_id, id) ON DELETE SET NULL (alert_rule_id),
    FOREIGN KEY (organization_id, incident_id) REFERENCES incidents (organization_id, id) ON DELETE SET NULL (incident_id),
    FOREIGN KEY (organization_id, channel_id) REFERENCES notification_channels (organization_id, id) ON DELETE SET NULL (channel_id)
);
CREATE INDEX alert_logs_org_sent_idx ON alert_logs (organization_id, sent_at DESC);
CREATE INDEX alert_logs_incident_idx ON alert_logs (incident_id) WHERE incident_id IS NOT NULL;

CREATE TRIGGER notification_channels_updated_at BEFORE UPDATE ON notification_channels
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER alert_rules_updated_at BEFORE UPDATE ON alert_rules
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER incidents_updated_at BEFORE UPDATE ON incidents
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Documentation (copied into internal/db/models.go by sqlc).
COMMENT ON TABLE notification_channels IS 'A destination for alert messages: an email list, a Slack webhook or a generic webhook. Defined once per organization and reused by many alert rules.';
COMMENT ON COLUMN notification_channels.organization_id IS 'Owning organization.';
COMMENT ON COLUMN notification_channels.name IS 'Label shown when picking channels, e.g. "#ops Slack".';
COMMENT ON COLUMN notification_channels.type IS 'email, slack or webhook. Decides how config is read and how the message is sent.';
COMMENT ON COLUMN notification_channels.config IS 'Type-specific settings as JSON. email: {"to": [...]}, slack: {"webhook_url": "..."}, webhook: {"url": "...", "secret": "..."}.';
COMMENT ON COLUMN notification_channels.is_enabled IS 'False stops sending to this channel without removing it from rules.';
COMMENT ON COLUMN notification_channels.verified_at IS 'Set after a test message was delivered, so the UI can flag channels never confirmed to work.';
COMMENT ON COLUMN notification_channels.created_by IS 'User who created the channel. NULL if that user was deleted.';
COMMENT ON COLUMN notification_channels.deleted_at IS 'Soft delete: hidden but kept so old alert logs still make sense. NULL means active.';

COMMENT ON TABLE alert_rules IS 'A condition that should notify someone: "if metric operator threshold holds for duration_seconds, alert with this severity". The worker evaluates enabled rules and opens incidents when they fire.';
COMMENT ON COLUMN alert_rules.organization_id IS 'Owning organization.';
COMMENT ON COLUMN alert_rules.project_id IS 'Project the rule watches. NULL means all projects in the organization.';
COMMENT ON COLUMN alert_rules.monitor_id IS 'Monitor the rule watches. NULL means all monitors in scope.';
COMMENT ON COLUMN alert_rules.name IS 'Label shown in alert messages and the rule list.';
COMMENT ON COLUMN alert_rules.metric IS 'What is measured: downtime, p95_response_time, slow_query, error_spike or ssl_expiry.';
COMMENT ON COLUMN alert_rules.operator IS 'How the metric value is compared with threshold.';
COMMENT ON COLUMN alert_rules.threshold IS 'Value the metric is compared against, e.g. 2000 for "p95 above 2000 ms".';
COMMENT ON COLUMN alert_rules.unit IS 'Unit of threshold for display: ms, %, days, count.';
COMMENT ON COLUMN alert_rules.duration_seconds IS 'How long the condition must stay true before alerting. Avoids alerts on a single blip.';
COMMENT ON COLUMN alert_rules.cooldown_seconds IS 'Minimum gap between two alerts from this rule, so channels are not flooded.';
COMMENT ON COLUMN alert_rules.severity IS 'critical, warning or info. Copied to the incident and shown in messages.';
COMMENT ON COLUMN alert_rules.is_enabled IS 'False pauses the rule without deleting it.';
COMMENT ON COLUMN alert_rules.last_evaluated_at IS 'When the worker last checked this rule.';
COMMENT ON COLUMN alert_rules.last_triggered_at IS 'When the rule last fired. Compared with cooldown_seconds before alerting again.';
COMMENT ON COLUMN alert_rules.created_by IS 'User who created the rule. NULL if that user was deleted.';
COMMENT ON COLUMN alert_rules.deleted_at IS 'Soft delete: hidden but kept so old incidents still show which rule opened them. NULL means active.';

COMMENT ON TABLE alert_rule_channels IS 'Which channels each alert rule notifies. Many-to-many: one rule can notify several channels and one channel can serve several rules.';
COMMENT ON COLUMN alert_rule_channels.organization_id IS 'Owning organization. Part of both foreign keys, so a rule can never point at a channel of another organization.';
COMMENT ON COLUMN alert_rule_channels.alert_rule_id IS 'Rule that fires.';
COMMENT ON COLUMN alert_rule_channels.channel_id IS 'Channel the rule sends to.';

COMMENT ON TABLE incidents IS 'A period during which something was wrong (e.g. a monitor down), from first failure to resolution. Gives the team one place to acknowledge, discuss and resolve a problem instead of reacting to individual alerts.';
COMMENT ON COLUMN incidents.organization_id IS 'Owning organization.';
COMMENT ON COLUMN incidents.project_id IS 'Affected project.';
COMMENT ON COLUMN incidents.monitor_id IS 'Monitor that caused the incident, if any. A monitor has at most one unresolved incident.';
COMMENT ON COLUMN incidents.alert_rule_id IS 'Rule that opened the incident, if any.';
COMMENT ON COLUMN incidents.title IS 'Short headline, e.g. "API Health is down".';
COMMENT ON COLUMN incidents.cause IS 'What went wrong, e.g. "HTTP 502" or "timeout after 10s".';
COMMENT ON COLUMN incidents.status IS 'open (new), acknowledged (someone is on it) or resolved.';
COMMENT ON COLUMN incidents.severity IS 'critical, warning or info. Decides how loudly the team is notified.';
COMMENT ON COLUMN incidents.started_at IS 'When the problem began. Used for incident duration.';
COMMENT ON COLUMN incidents.acknowledged_at IS 'When someone took ownership. Measures time to acknowledge.';
COMMENT ON COLUMN incidents.acknowledged_by IS 'User who acknowledged the incident.';
COMMENT ON COLUMN incidents.resolved_at IS 'When the incident ended. Set if and only if status is resolved.';
COMMENT ON COLUMN incidents.resolved_by IS 'User who resolved it. NULL with status resolved means it resolved automatically after recovery.';

COMMENT ON TABLE incident_events IS 'Timeline of an incident: failures, alerts sent, acknowledgements, comments and AI summaries. Rendered as the incident activity feed.';
COMMENT ON COLUMN incident_events.organization_id IS 'Owning organization.';
COMMENT ON COLUMN incident_events.incident_id IS 'Incident this event belongs to.';
COMMENT ON COLUMN incident_events.type IS 'What happened: failed, opened, alert, acknowledged, recovered, resolved, comment or ai_summary.';
COMMENT ON COLUMN incident_events.title IS 'One-line text shown in the timeline.';
COMMENT ON COLUMN incident_events.description IS 'Longer details, e.g. the comment text or error output.';
COMMENT ON COLUMN incident_events.actor_type IS 'Who caused the event: user, agent (AI) or system (worker).';
COMMENT ON COLUMN incident_events.actor_user_id IS 'User who caused the event when actor_type is user.';
COMMENT ON COLUMN incident_events.metadata IS 'Extra structured data for the event as JSON, e.g. status code or channel id.';

COMMENT ON TABLE alert_logs IS 'One row per notification delivery attempt. Answers "was the team actually notified?" and helps debug broken channels.';
COMMENT ON COLUMN alert_logs.organization_id IS 'Owning organization.';
COMMENT ON COLUMN alert_logs.project_id IS 'Project the alert was about.';
COMMENT ON COLUMN alert_logs.alert_rule_id IS 'Rule that caused the notification.';
COMMENT ON COLUMN alert_logs.incident_id IS 'Incident the notification was about.';
COMMENT ON COLUMN alert_logs.channel_id IS 'Channel used. NULL if the channel was deleted later.';
COMMENT ON COLUMN alert_logs.channel_type IS 'Copy of the channel type so the log stays readable after the channel is deleted.';
COMMENT ON COLUMN alert_logs.delivery_status IS 'sent or failed.';
COMMENT ON COLUMN alert_logs.message IS 'Text that was sent.';
COMMENT ON COLUMN alert_logs.error IS 'Why delivery failed, e.g. "Slack returned 404". NULL when sent.';
COMMENT ON COLUMN alert_logs.attempt IS 'Retry number, starting at 1.';
COMMENT ON COLUMN alert_logs.sent_at IS 'When delivery was attempted.';

-- +goose Down
DROP TABLE IF EXISTS alert_logs;
DROP TABLE IF EXISTS incident_events;
DROP TABLE IF EXISTS incidents;
DROP TABLE IF EXISTS alert_rule_channels;
DROP TABLE IF EXISTS alert_rules;
DROP TABLE IF EXISTS notification_channels;
