-- name: CreateAlertRule :one
-- Creates an alert rule. Channels are attached separately with AddAlertRuleChannel in the same transaction.
INSERT INTO alert_rules (
    id, organization_id, project_id, monitor_id, name, metric, operator, threshold, unit,
    duration_seconds, cooldown_seconds, severity, is_enabled, created_by
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
RETURNING *;

-- name: GetAlertRule :one
-- One active rule with the ids of the channels it notifies.
SELECT r.*, array(SELECT c.channel_id FROM alert_rule_channels c WHERE c.alert_rule_id = r.id)::uuid[] AS channel_ids
FROM alert_rules r
WHERE r.organization_id = $1 AND r.id = $2 AND r.deleted_at IS NULL;

-- name: ListAlertRules :many
-- Active rules for the alert rules page. A project filter also returns rules that apply to all projects (project_id NULL).
SELECT r.*, array(SELECT c.channel_id FROM alert_rule_channels c WHERE c.alert_rule_id = r.id)::uuid[] AS channel_ids
FROM alert_rules r
WHERE r.organization_id = sqlc.arg('organization_id') AND r.deleted_at IS NULL
  AND (sqlc.narg('project_id')::uuid IS NULL OR r.project_id IS NULL OR r.project_id = sqlc.narg('project_id'))
ORDER BY r.created_at;

-- name: UpdateAlertRule :one
-- Edits a rule. NULL keeps the current value; scope (project/monitor) is replaced as given because NULL is meaningful there ("all").
UPDATE alert_rules SET
    project_id       = sqlc.narg('project_id'),
    monitor_id       = sqlc.narg('monitor_id'),
    name             = coalesce(sqlc.narg('name'), name),
    metric           = coalesce(sqlc.narg('metric'), metric),
    operator         = coalesce(sqlc.narg('operator'), operator),
    threshold        = coalesce(sqlc.narg('threshold'), threshold),
    unit             = coalesce(sqlc.narg('unit'), unit),
    duration_seconds = coalesce(sqlc.narg('duration_seconds'), duration_seconds),
    cooldown_seconds = coalesce(sqlc.narg('cooldown_seconds'), cooldown_seconds),
    severity         = coalesce(sqlc.narg('severity'), severity),
    is_enabled       = coalesce(sqlc.narg('is_enabled'), is_enabled)
WHERE organization_id = sqlc.arg('organization_id') AND id = sqlc.arg('id') AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteAlertRule :execrows
-- Hides a rule; incidents it opened keep the reference.
UPDATE alert_rules SET deleted_at = now(), is_enabled = false
WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL;

-- name: ClearAlertRuleChannels :exec
-- Removes all channel links of a rule before re-adding the new set.
DELETE FROM alert_rule_channels WHERE alert_rule_id = $1;

-- name: AddAlertRuleChannel :exec
-- Links a rule to a channel. The composite foreign keys reject channels of other organizations.
INSERT INTO alert_rule_channels (organization_id, alert_rule_id, channel_id)
VALUES ($1, $2, $3)
ON CONFLICT DO NOTHING;

-- name: ListEnabledAlertRules :many
-- Every enabled rule of every organization, for the worker's evaluator.
SELECT * FROM alert_rules
WHERE is_enabled AND deleted_at IS NULL
ORDER BY organization_id, id;

-- name: MarkAlertRuleEvaluated :exec
-- Stamps an evaluation; triggered = true also records the firing time used for cooldown.
UPDATE alert_rules SET
    last_evaluated_at = now(),
    last_triggered_at = CASE WHEN sqlc.arg('triggered')::boolean THEN now() ELSE last_triggered_at END
WHERE id = sqlc.arg('id');

-- name: CreateChannel :one
-- Creates a notification channel.
INSERT INTO notification_channels (id, organization_id, name, type, config, is_enabled, created_by)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: GetChannel :one
-- One active channel.
SELECT * FROM notification_channels
WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL;

-- name: ListChannels :many
-- Active channels of an organization for the settings page.
SELECT * FROM notification_channels
WHERE organization_id = $1 AND deleted_at IS NULL
ORDER BY created_at;

-- name: UpdateChannel :one
-- Edits a channel. NULL keeps the current value. A config change clears verified_at so the channel has to be tested again.
UPDATE notification_channels SET
    name        = coalesce(sqlc.narg('name'), name),
    config      = coalesce(sqlc.narg('config'), config),
    is_enabled  = coalesce(sqlc.narg('is_enabled'), is_enabled),
    verified_at = CASE WHEN sqlc.narg('config')::jsonb IS NULL THEN verified_at ELSE NULL END
WHERE organization_id = sqlc.arg('organization_id') AND id = sqlc.arg('id') AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteChannel :execrows
-- Hides a channel and unlinks it from rules; alert logs keep their copy of the type.
WITH deleted AS (
    UPDATE notification_channels SET deleted_at = now(), is_enabled = false
    WHERE notification_channels.organization_id = $1 AND notification_channels.id = $2 AND deleted_at IS NULL
    RETURNING notification_channels.id
)
DELETE FROM alert_rule_channels WHERE channel_id IN (SELECT id FROM deleted);

-- name: MarkChannelVerified :exec
-- Set after a successful test message.
UPDATE notification_channels SET verified_at = now() WHERE id = $1;

-- name: ListRuleChannels :many
-- Enabled channels a rule notifies, for the notifier.
SELECT c.* FROM notification_channels c
JOIN alert_rule_channels rc ON rc.channel_id = c.id
WHERE rc.alert_rule_id = $1 AND c.is_enabled AND c.deleted_at IS NULL;

-- name: CreateAlertLog :exec
-- Records one delivery attempt.
INSERT INTO alert_logs (id, organization_id, project_id, alert_rule_id, incident_id, channel_id, channel_type, delivery_status, message, error, attempt)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11);

-- name: ListAlertLogs :many
-- Delivery history for the alert logs page, newest first.
SELECT l.*, r.name AS rule_name, p.name AS project_name, c.name AS channel_name
FROM alert_logs l
LEFT JOIN alert_rules r ON r.id = l.alert_rule_id
LEFT JOIN projects p ON p.id = l.project_id
LEFT JOIN notification_channels c ON c.id = l.channel_id
WHERE l.organization_id = sqlc.arg('organization_id')
  AND (sqlc.narg('project_id')::uuid IS NULL OR l.project_id = sqlc.narg('project_id'))
ORDER BY l.sent_at DESC
LIMIT sqlc.arg('max_rows');

-- name: RuleAlertedIncident :one
-- Whether a rule already sent a notification for an incident, so downtime alerts go out once per incident.
SELECT EXISTS (
    SELECT 1 FROM alert_logs WHERE alert_rule_id = $1 AND incident_id = $2
);

-- name: ListRulesThatAlertedIncident :many
-- Rules that notified about an incident; on resolution they send the recovery message to the same channels.
SELECT DISTINCT r.* FROM alert_rules r
JOIN alert_logs l ON l.alert_rule_id = r.id
WHERE l.incident_id = $1 AND r.deleted_at IS NULL;
