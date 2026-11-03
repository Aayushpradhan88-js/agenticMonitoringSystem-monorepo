-- name: OpenMonitorIncident :one
-- Opens an incident for a monitor that went down. Does nothing if the monitor already has an unresolved incident (incidents_one_open_per_monitor), in which case no row is returned.
INSERT INTO incidents (id, organization_id, project_id, monitor_id, title, cause, severity)
VALUES ($1, $2, $3, $4, $5, $6, $7)
ON CONFLICT (monitor_id) WHERE status <> 'resolved' AND monitor_id IS NOT NULL DO NOTHING
RETURNING *;

-- name: OpenRuleIncident :one
-- Opens an incident for an alert rule on a project (metrics not tied to a monitor's up/down state). Does nothing if that rule already has an unresolved incident for the project.
INSERT INTO incidents (id, organization_id, project_id, alert_rule_id, title, cause, severity)
VALUES ($1, $2, $3, $4, $5, $6, $7)
ON CONFLICT (alert_rule_id, project_id) WHERE status <> 'resolved' AND monitor_id IS NULL AND alert_rule_id IS NOT NULL DO NOTHING
RETURNING *;

-- name: GetOpenMonitorIncident :one
-- The unresolved incident of a monitor, if any.
SELECT * FROM incidents
WHERE monitor_id = $1 AND status <> 'resolved';

-- name: GetOpenRuleIncident :one
-- The unresolved incident a rule opened for a project, if any.
SELECT * FROM incidents
WHERE alert_rule_id = $1 AND project_id = $2 AND monitor_id IS NULL AND status <> 'resolved';

-- name: ListOpenMonitorIncidents :many
-- Unresolved monitor incidents in an organization, for downtime alert rules.
SELECT i.*, m.name AS monitor_name
FROM incidents i
JOIN monitors m ON m.id = i.monitor_id
WHERE i.organization_id = $1 AND i.status <> 'resolved';

-- name: ResolveIncident :one
-- Resolves an incident. resolved_by NULL means it resolved automatically after recovery. No row if it was already resolved.
UPDATE incidents SET status = 'resolved', resolved_at = greatest(now(), started_at), resolved_by = sqlc.narg('resolved_by')
WHERE organization_id = sqlc.arg('organization_id') AND id = sqlc.arg('id') AND status <> 'resolved'
RETURNING *;

-- name: AcknowledgeIncident :one
-- Someone takes ownership of an open incident. No row if it is not open.
UPDATE incidents SET status = 'acknowledged', acknowledged_at = now(), acknowledged_by = $3
WHERE organization_id = $1 AND id = $2 AND status = 'open'
RETURNING *;

-- name: GetIncident :one
-- One incident with the names the detail page shows.
SELECT i.*, p.name AS project_name, m.name AS monitor_name, r.name AS rule_name
FROM incidents i
JOIN projects p ON p.id = i.project_id
LEFT JOIN monitors m ON m.id = i.monitor_id
LEFT JOIN alert_rules r ON r.id = i.alert_rule_id
WHERE i.organization_id = $1 AND i.id = $2;

-- name: ListIncidents :many
-- Incidents for the incidents page, newest first. status 'open' also matches acknowledged (anything not resolved).
SELECT i.*, p.name AS project_name, m.name AS monitor_name, r.name AS rule_name
FROM incidents i
JOIN projects p ON p.id = i.project_id AND p.deleted_at IS NULL
LEFT JOIN monitors m ON m.id = i.monitor_id
LEFT JOIN alert_rules r ON r.id = i.alert_rule_id
WHERE i.organization_id = sqlc.arg('organization_id')
  AND (sqlc.narg('project_id')::uuid IS NULL OR i.project_id = sqlc.narg('project_id'))
  AND (sqlc.narg('monitor_id')::uuid IS NULL OR i.monitor_id = sqlc.narg('monitor_id'))
  AND (sqlc.narg('status')::text IS NULL
       OR (sqlc.narg('status')::text = 'open' AND i.status <> 'resolved')
       OR i.status = sqlc.narg('status')::text)
ORDER BY i.started_at DESC
LIMIT sqlc.arg('max_rows');

-- name: CountOpenIncidents :one
-- Overview card: unresolved incidents, optionally for one project.
SELECT count(*) FROM incidents
WHERE organization_id = sqlc.arg('organization_id') AND status <> 'resolved'
  AND (sqlc.narg('project_id')::uuid IS NULL OR project_id = sqlc.narg('project_id'));

-- name: CreateIncidentEvent :exec
-- Appends an entry to an incident timeline.
INSERT INTO incident_events (id, organization_id, incident_id, type, title, description, actor_type, actor_user_id, metadata)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);

-- name: ListIncidentEvents :many
-- Timeline of an incident, oldest first, with the author's name for user events.
SELECT e.*, u.display_name AS actor_name
FROM incident_events e
LEFT JOIN users u ON u.id = e.actor_user_id
WHERE e.organization_id = $1 AND e.incident_id = $2
ORDER BY e.created_at, e.id;
