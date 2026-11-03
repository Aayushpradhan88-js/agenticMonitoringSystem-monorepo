-- Incidents opened by rules that are not tied to a monitor (error_spike,
-- p95_response_time on a project) were not deduplicated by
-- incidents_one_open_per_monitor. At most one unresolved incident per rule and project.

-- +goose Up
CREATE UNIQUE INDEX incidents_one_open_per_rule ON incidents (alert_rule_id, project_id)
    WHERE status <> 'resolved' AND monitor_id IS NULL AND alert_rule_id IS NOT NULL;

-- +goose Down
DROP INDEX IF EXISTS incidents_one_open_per_rule;
