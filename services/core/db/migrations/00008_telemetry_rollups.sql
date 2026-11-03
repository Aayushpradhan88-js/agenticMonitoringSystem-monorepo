-- Hourly rollups (TimescaleDB continuous aggregates) for dashboards and alert
-- rules. Raw telemetry is dropped after 30 days; these are kept for a year.
-- Real-time mode (materialized_only = false) adds the not-yet-refreshed
-- latest hour from raw data, so charts are never behind.
-- Continuous aggregates cannot be created inside a transaction.

-- +goose NO TRANSACTION
-- +goose Up
CREATE MATERIALIZED VIEW check_results_hourly
WITH (timescaledb.continuous, timescaledb.materialized_only = false) AS
SELECT time_bucket(INTERVAL '1 hour', ts)                         AS bucket,
       organization_id,
       project_id,
       monitor_id,
       count(*)                                                   AS checks,
       count(*) FILTER (WHERE status = 'down')                    AS down_checks,
       count(*) FILTER (WHERE status = 'slow')                    AS slow_checks,
       avg(response_ms)                                           AS avg_response_ms,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY response_ms)  AS p95_response_ms,
       max(response_ms)                                           AS max_response_ms
FROM check_results
GROUP BY bucket, organization_id, project_id, monitor_id
WITH NO DATA;

CREATE MATERIALIZED VIEW spans_route_hourly
WITH (timescaledb.continuous, timescaledb.materialized_only = false) AS
SELECT time_bucket(INTERVAL '1 hour', ts)                         AS bucket,
       organization_id,
       project_id,
       service_name,
       http_method,
       http_route,
       count(*)                                                   AS requests,
       count(*) FILTER (WHERE status_code = 'error' OR http_status_code >= 500) AS errors,
       avg(duration_ms)                                           AS avg_ms,
       percentile_cont(0.50) WITHIN GROUP (ORDER BY duration_ms)  AS p50_ms,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms)  AS p95_ms,
       percentile_cont(0.99) WITHIN GROUP (ORDER BY duration_ms)  AS p99_ms
FROM spans
WHERE kind = 'server' AND http_route IS NOT NULL
GROUP BY bucket, organization_id, project_id, service_name, http_method, http_route
WITH NO DATA;

CREATE MATERIALIZED VIEW error_events_hourly
WITH (timescaledb.continuous, timescaledb.materialized_only = false) AS
SELECT time_bucket(INTERVAL '1 hour', ts)                         AS bucket,
       organization_id,
       project_id,
       error_group_id,
       count(*)                                                   AS events
FROM error_events
GROUP BY bucket, organization_id, project_id, error_group_id
WITH NO DATA;

-- Refresh the last 3 hours every 15 minutes (late data within 3 hours is picked up).
SELECT add_continuous_aggregate_policy('check_results_hourly',
    start_offset => INTERVAL '3 hours', end_offset => INTERVAL '1 hour', schedule_interval => INTERVAL '15 minutes');
SELECT add_continuous_aggregate_policy('spans_route_hourly',
    start_offset => INTERVAL '3 hours', end_offset => INTERVAL '1 hour', schedule_interval => INTERVAL '15 minutes');
SELECT add_continuous_aggregate_policy('error_events_hourly',
    start_offset => INTERVAL '3 hours', end_offset => INTERVAL '1 hour', schedule_interval => INTERVAL '15 minutes');

SELECT add_retention_policy('check_results_hourly', INTERVAL '365 days');
SELECT add_retention_policy('spans_route_hourly',   INTERVAL '365 days');
SELECT add_retention_policy('error_events_hourly',  INTERVAL '365 days');

-- +goose Down
DROP MATERIALIZED VIEW IF EXISTS error_events_hourly;
DROP MATERIALIZED VIEW IF EXISTS spans_route_hourly;
DROP MATERIALIZED VIEW IF EXISTS check_results_hourly;
