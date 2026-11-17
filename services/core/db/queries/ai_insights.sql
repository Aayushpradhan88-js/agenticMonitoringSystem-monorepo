-- name: QueueAIInsight :one
-- Queues an AI job. Returns no row when the same job is already pending.
INSERT INTO ai_insights (id, organization_id, project_id, subject_type, subject_id, subject_key, kind, model, metadata)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
ON CONFLICT (organization_id, kind, subject_type, coalesce(subject_id::text, ''), coalesce(subject_key, ''))
    WHERE status = 'pending' DO NOTHING
RETURNING *;

-- name: ListPendingAIInsights :many
-- Oldest pending jobs first, for the worker.
SELECT * FROM ai_insights
WHERE status = 'pending'
ORDER BY created_at
LIMIT $1;

-- name: CompleteAIInsight :exec
UPDATE ai_insights
SET status = 'completed', content = $2, model = $3, input_tokens = $4, output_tokens = $5, latency_ms = $6, completed_at = now(), error = NULL
WHERE id = $1;

-- name: FailAIInsight :exec
UPDATE ai_insights SET status = 'failed', error = $2, completed_at = now()
WHERE id = $1;

-- name: LatestAIInsight :one
-- Newest insight of a kind for one subject (by id, or by key for routes).
SELECT * FROM ai_insights
WHERE organization_id = sqlc.arg('organization_id') AND kind = sqlc.arg('kind')
  AND (sqlc.narg('project_id')::uuid IS NULL OR project_id = sqlc.narg('project_id'))
  AND (sqlc.narg('subject_id')::uuid IS NULL OR subject_id = sqlc.narg('subject_id'))
  AND (sqlc.narg('subject_key')::text IS NULL OR subject_key = sqlc.narg('subject_key'))
ORDER BY created_at DESC
LIMIT 1;

-- name: ListIncidentsNeedingSummary :many
-- Incidents resolved recently that have never had a summary queued.
SELECT i.id, i.organization_id, i.project_id FROM incidents i
WHERE i.status = 'resolved' AND i.resolved_at > now() - interval '24 hours'
  AND NOT EXISTS (
      SELECT 1 FROM ai_insights a
      WHERE a.subject_type = 'incident' AND a.subject_id = i.id AND a.kind = 'incident_summary')
ORDER BY i.resolved_at
LIMIT $1;
