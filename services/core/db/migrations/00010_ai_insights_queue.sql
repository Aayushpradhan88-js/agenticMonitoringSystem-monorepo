-- ai_insights doubles as the AI job queue: the API and the worker insert 'pending'
-- rows and the worker completes them. At most one pending job per subject and kind,
-- so repeated clicks or worker ticks never queue the same work twice.

-- +goose Up
CREATE UNIQUE INDEX ai_insights_one_pending ON ai_insights
    (organization_id, kind, subject_type, coalesce(subject_id::text, ''), coalesce(subject_key, ''))
    WHERE status = 'pending';
CREATE INDEX ai_insights_pending_idx ON ai_insights (created_at) WHERE status = 'pending';

-- +goose Down
DROP INDEX IF EXISTS ai_insights_pending_idx;
DROP INDEX IF EXISTS ai_insights_one_pending;
