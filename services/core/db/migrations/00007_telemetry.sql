-- Telemetry: high-volume, append-only data that machines send.
-- TimescaleDB hypertables split each table into 1-day chunks; chunks are
-- compressed after 7 days and dropped after 30 (rollups in 00008 keep a year).
--
-- Rules for these tables:
--   * Column names follow OpenTelemetry so they map 1:1 to ClickHouse later.
--   * No foreign keys: they slow down bulk inserts and ClickHouse has none.
--     organization_id + project_id come from the API key that sent the data.
--   * id is a UUIDv7 generated in Go. The primary key is (id, ts) because
--     TimescaleDB requires the time column in every unique index.
--   * Only Go's TelemetryStore reads or writes these tables.

-- +goose Up
CREATE TABLE check_results (
    id               uuid        NOT NULL,
    ts               timestamptz NOT NULL,
    organization_id  uuid        NOT NULL,
    project_id       uuid        NOT NULL,
    monitor_id       uuid        NOT NULL,
    status           text        NOT NULL CHECK (status IN ('up', 'slow', 'down')),
    response_ms      int,
    status_code      int,
    error            text,
    PRIMARY KEY (id, ts)
);
SELECT create_hypertable('check_results', by_range('ts', INTERVAL '1 day'));
CREATE INDEX check_results_monitor_ts_idx ON check_results (monitor_id, ts DESC);

CREATE TABLE spans (
    id                   uuid             NOT NULL,
    ts                   timestamptz      NOT NULL, -- span start time
    organization_id      uuid             NOT NULL,
    project_id           uuid             NOT NULL,
    trace_id             text             NOT NULL, -- 32 hex chars
    span_id              text             NOT NULL, -- 16 hex chars
    parent_span_id       text,
    service_name         text             NOT NULL,
    name                 text             NOT NULL,
    kind                 text             NOT NULL CHECK (kind IN ('internal', 'server', 'client', 'producer', 'consumer')),
    duration_ms          double precision NOT NULL,
    status_code          text             NOT NULL DEFAULT 'unset' CHECK (status_code IN ('unset', 'ok', 'error')),
    status_message       text,
    -- Promoted from attributes because dashboards and rollups filter on them.
    http_method          text,
    http_route           text,
    http_status_code     int,
    db_system            text,
    db_statement         text,
    attributes           jsonb            NOT NULL DEFAULT '{}', -- includes gen_ai.* for LLM calls
    resource_attributes  jsonb            NOT NULL DEFAULT '{}',
    PRIMARY KEY (id, ts)
);
SELECT create_hypertable('spans', by_range('ts', INTERVAL '1 day'));
CREATE INDEX spans_project_ts_idx ON spans (project_id, ts DESC);
CREATE INDEX spans_trace_idx ON spans (trace_id);
CREATE INDEX spans_route_idx ON spans (project_id, http_route, ts DESC) WHERE http_route IS NOT NULL;
CREATE INDEX spans_db_idx ON spans (project_id, ts DESC) WHERE db_system IS NOT NULL;

CREATE TABLE error_events (
    id               uuid        NOT NULL,
    ts               timestamptz NOT NULL,
    organization_id  uuid        NOT NULL,
    project_id       uuid        NOT NULL,
    error_group_id   uuid        NOT NULL,
    fingerprint      text        NOT NULL,
    exception_type   text        NOT NULL,
    message          text        NOT NULL,
    level            text        NOT NULL DEFAULT 'error' CHECK (level IN ('fatal', 'error', 'warning', 'info')),
    stacktrace       jsonb       NOT NULL DEFAULT '[]', -- [{"file", "function", "line", "column", "in_app"}]
    environment      text        NOT NULL DEFAULT 'production',
    release          text,
    trace_id         text,
    span_id          text,
    user_id          text,       -- end user of the monitored app, not a dp user
    context          jsonb       NOT NULL DEFAULT '{}', -- request, browser, os, runtime
    PRIMARY KEY (id, ts)
);
SELECT create_hypertable('error_events', by_range('ts', INTERVAL '1 day'));
CREATE INDEX error_events_group_ts_idx ON error_events (error_group_id, ts DESC);
CREATE INDEX error_events_project_ts_idx ON error_events (project_id, ts DESC);

CREATE TABLE logs (
    id                   uuid        NOT NULL,
    ts                   timestamptz NOT NULL,
    organization_id      uuid        NOT NULL,
    project_id           uuid        NOT NULL,
    service_name         text        NOT NULL,
    severity_number      smallint    NOT NULL DEFAULT 0, -- OTel 1-24: 1-4 trace, 5-8 debug, 9-12 info, 13-16 warn, 17-20 error, 21-24 fatal
    severity_text        text,
    body                 text        NOT NULL,
    trace_id             text,
    span_id              text,
    attributes           jsonb       NOT NULL DEFAULT '{}',
    resource_attributes  jsonb       NOT NULL DEFAULT '{}',
    PRIMARY KEY (id, ts)
);
SELECT create_hypertable('logs', by_range('ts', INTERVAL '1 day'));
CREATE INDEX logs_project_ts_idx ON logs (project_id, ts DESC);
CREATE INDEX logs_trace_idx ON logs (trace_id) WHERE trace_id IS NOT NULL;

-- Compression: segmentby groups rows that are queried together, so reading one
-- monitor or project from a compressed chunk stays fast.
ALTER TABLE check_results SET (timescaledb.compress, timescaledb.compress_segmentby = 'monitor_id', timescaledb.compress_orderby = 'ts DESC');
ALTER TABLE spans         SET (timescaledb.compress, timescaledb.compress_segmentby = 'project_id', timescaledb.compress_orderby = 'ts DESC');
ALTER TABLE error_events  SET (timescaledb.compress, timescaledb.compress_segmentby = 'project_id', timescaledb.compress_orderby = 'ts DESC');
ALTER TABLE logs          SET (timescaledb.compress, timescaledb.compress_segmentby = 'project_id', timescaledb.compress_orderby = 'ts DESC');

SELECT add_compression_policy('check_results', INTERVAL '7 days');
SELECT add_compression_policy('spans',         INTERVAL '7 days');
SELECT add_compression_policy('error_events',  INTERVAL '7 days');
SELECT add_compression_policy('logs',          INTERVAL '7 days');

SELECT add_retention_policy('check_results', INTERVAL '30 days');
SELECT add_retention_policy('spans',         INTERVAL '30 days');
SELECT add_retention_policy('error_events',  INTERVAL '30 days');
SELECT add_retention_policy('logs',          INTERVAL '30 days');

-- Documentation (copied into internal/db/models.go by sqlc).
COMMENT ON TABLE check_results IS 'One row per uptime check run by the worker. Source for uptime %, response-time charts and downtime alerts. Kept 30 days; check_results_hourly keeps the long-term history.';
COMMENT ON COLUMN check_results.ts IS 'When the check ran.';
COMMENT ON COLUMN check_results.monitor_id IS 'Monitor that was checked.';
COMMENT ON COLUMN check_results.status IS 'Result of this check: up, slow or down.';
COMMENT ON COLUMN check_results.response_ms IS 'Response time. NULL when no response arrived (timeout, DNS or connection error).';
COMMENT ON COLUMN check_results.status_code IS 'HTTP status returned. NULL when no response arrived.';
COMMENT ON COLUMN check_results.error IS 'Why the check failed, e.g. "timeout after 10s" or "keyword not found".';

COMMENT ON TABLE spans IS 'OpenTelemetry spans sent by SDKs: one timed operation (HTTP request, DB query, LLM call) inside a trace. Source for APM, slow queries and LLM monitoring.';
COMMENT ON COLUMN spans.ts IS 'Span start time.';
COMMENT ON COLUMN spans.trace_id IS 'Groups all spans of one request across services.';
COMMENT ON COLUMN spans.span_id IS 'Id of this span within the trace.';
COMMENT ON COLUMN spans.parent_span_id IS 'Span that started this one. NULL for the root span; used to draw the trace waterfall.';
COMMENT ON COLUMN spans.service_name IS 'OTel service.name of the app that produced the span, e.g. "lms-api".';
COMMENT ON COLUMN spans.name IS 'Operation name, e.g. "GET /api/courses/:id" or "SELECT courses".';
COMMENT ON COLUMN spans.kind IS 'OTel span kind. server spans are incoming requests and drive route performance.';
COMMENT ON COLUMN spans.duration_ms IS 'How long the operation took.';
COMMENT ON COLUMN spans.status_code IS 'OTel status: unset, ok or error.';
COMMENT ON COLUMN spans.status_message IS 'Error description when status_code is error.';
COMMENT ON COLUMN spans.http_method IS 'From attribute http.request.method. Promoted for route grouping.';
COMMENT ON COLUMN spans.http_route IS 'From attribute http.route, the route template (/api/courses/:id), so requests group per endpoint.';
COMMENT ON COLUMN spans.http_status_code IS 'From attribute http.response.status_code.';
COMMENT ON COLUMN spans.db_system IS 'From attribute db.system (postgresql, mysql...). Set means this span is a database query.';
COMMENT ON COLUMN spans.db_statement IS 'From attribute db.query.text / db.statement. Used to find slow queries.';
COMMENT ON COLUMN spans.attributes IS 'All other span attributes, including gen_ai.* (model, token usage) for LLM calls.';
COMMENT ON COLUMN spans.resource_attributes IS 'Attributes of the process that sent the span: service.version, deployment.environment, host, SDK.';

COMMENT ON TABLE error_events IS 'Every single occurrence of an application error. error_groups holds the summary per fingerprint; this table holds the individual events for the detail page and charts.';
COMMENT ON COLUMN error_events.ts IS 'When the error happened.';
COMMENT ON COLUMN error_events.error_group_id IS 'Group this event was assigned to by fingerprint.';
COMMENT ON COLUMN error_events.fingerprint IS 'Same fingerprint as the error group, kept so events can be regrouped.';
COMMENT ON COLUMN error_events.exception_type IS 'Exception class, e.g. TypeError.';
COMMENT ON COLUMN error_events.message IS 'Error message.';
COMMENT ON COLUMN error_events.level IS 'fatal, error, warning or info.';
COMMENT ON COLUMN error_events.stacktrace IS 'Stack frames as JSON, top frame first.';
COMMENT ON COLUMN error_events.environment IS 'Environment the app runs in, e.g. production.';
COMMENT ON COLUMN error_events.release IS 'App version that raised the error.';
COMMENT ON COLUMN error_events.trace_id IS 'Trace the error happened in, linking it to its request spans.';
COMMENT ON COLUMN error_events.span_id IS 'Span the error was recorded on.';
COMMENT ON COLUMN error_events.user_id IS 'End user of the monitored app who hit the error. Used for affected-user counts.';
COMMENT ON COLUMN error_events.context IS 'Request, browser, OS and runtime details as JSON.';

COMMENT ON TABLE logs IS 'OpenTelemetry log records sent by SDKs. Linked to traces through trace_id so a slow request can show its logs.';
COMMENT ON COLUMN logs.ts IS 'When the log line was written.';
COMMENT ON COLUMN logs.service_name IS 'OTel service.name of the app that wrote the log.';
COMMENT ON COLUMN logs.severity_number IS 'OTel severity 1-24 (9-12 info, 13-16 warn, 17-20 error). Numeric so "warn and above" is a simple filter.';
COMMENT ON COLUMN logs.severity_text IS 'Severity as written by the app, e.g. "ERROR".';
COMMENT ON COLUMN logs.body IS 'The log message.';
COMMENT ON COLUMN logs.trace_id IS 'Trace the log was written in, if any.';
COMMENT ON COLUMN logs.span_id IS 'Span the log was written in, if any.';
COMMENT ON COLUMN logs.attributes IS 'Structured fields of the log record.';
COMMENT ON COLUMN logs.resource_attributes IS 'Attributes of the process that wrote the log.';

-- +goose Down
DROP TABLE IF EXISTS logs;
DROP TABLE IF EXISTS error_events;
DROP TABLE IF EXISTS spans;
DROP TABLE IF EXISTS check_results;
