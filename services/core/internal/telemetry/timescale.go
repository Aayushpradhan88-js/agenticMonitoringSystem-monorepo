package telemetry

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Timescale is the TimescaleDB implementation of Store. It is the only code
// allowed to use TimescaleDB-specific SQL (time_bucket, continuous aggregates).
type Timescale struct {
	pool *pgxpool.Pool
}

func NewTimescale(pool *pgxpool.Pool) *Timescale { return &Timescale{pool: pool} }

var _ Store = (*Timescale)(nil)

// --- writes ---

func (t *Timescale) InsertCheckResult(ctx context.Context, c CheckResult) error {
	_, err := t.pool.Exec(ctx, `
		INSERT INTO check_results (id, ts, organization_id, project_id, monitor_id, status, response_ms, status_code, error)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
		c.ID, c.Ts, c.OrganizationID, c.ProjectID, c.MonitorID, c.Status, c.ResponseMs, c.StatusCode, c.Error)
	return err
}

func (t *Timescale) InsertSpans(ctx context.Context, spans []Span) error {
	if len(spans) == 0 {
		return nil
	}
	_, err := t.pool.CopyFrom(ctx, pgx.Identifier{"spans"},
		[]string{"id", "ts", "organization_id", "project_id", "trace_id", "span_id", "parent_span_id",
			"service_name", "name", "kind", "duration_ms", "status_code", "status_message",
			"http_method", "http_route", "http_status_code", "db_system", "db_statement",
			"attributes", "resource_attributes"},
		pgx.CopyFromSlice(len(spans), func(i int) ([]any, error) {
			s := spans[i]
			return []any{s.ID, s.Ts, s.OrganizationID, s.ProjectID, s.TraceID, s.SpanID, s.ParentSpanID,
				s.ServiceName, s.Name, s.Kind, s.DurationMs, s.StatusCode, s.StatusMessage,
				s.HTTPMethod, s.HTTPRoute, s.HTTPStatusCode, s.DBSystem, s.DBStatement,
				jsonOrEmpty(s.Attributes, "{}"), jsonOrEmpty(s.ResourceAttributes, "{}")}, nil
		}))
	if err != nil {
		return fmt.Errorf("copy spans: %w", err)
	}
	return nil
}

func (t *Timescale) InsertLogs(ctx context.Context, logs []LogRecord) error {
	if len(logs) == 0 {
		return nil
	}
	_, err := t.pool.CopyFrom(ctx, pgx.Identifier{"logs"},
		[]string{"id", "ts", "organization_id", "project_id", "service_name", "severity_number", "severity_text",
			"body", "trace_id", "span_id", "attributes", "resource_attributes"},
		pgx.CopyFromSlice(len(logs), func(i int) ([]any, error) {
			l := logs[i]
			return []any{l.ID, l.Ts, l.OrganizationID, l.ProjectID, l.ServiceName, l.SeverityNumber, l.SeverityText,
				l.Body, l.TraceID, l.SpanID, jsonOrEmpty(l.Attributes, "{}"), jsonOrEmpty(l.ResourceAttributes, "{}")}, nil
		}))
	if err != nil {
		return fmt.Errorf("copy logs: %w", err)
	}
	return nil
}

func (t *Timescale) InsertErrorEvents(ctx context.Context, events []ErrorEvent) error {
	if len(events) == 0 {
		return nil
	}
	_, err := t.pool.CopyFrom(ctx, pgx.Identifier{"error_events"},
		[]string{"id", "ts", "organization_id", "project_id", "error_group_id", "fingerprint", "exception_type",
			"message", "level", "stacktrace", "environment", "release", "trace_id", "span_id", "user_id", "context"},
		pgx.CopyFromSlice(len(events), func(i int) ([]any, error) {
			e := events[i]
			return []any{e.ID, e.Ts, e.OrganizationID, e.ProjectID, e.ErrorGroupID, e.Fingerprint, e.ExceptionType,
				e.Message, e.Level, jsonOrEmpty(e.Stacktrace, "[]"), e.Environment, e.Release, e.TraceID, e.SpanID,
				e.UserID, jsonOrEmpty(e.Context, "{}")}, nil
		}))
	if err != nil {
		return fmt.Errorf("copy error events: %w", err)
	}
	return nil
}

// jsonOrEmpty returns the JSON as a string (pgx encodes it as jsonb) or the empty default.
func jsonOrEmpty(b []byte, empty string) string {
	if len(b) == 0 {
		return empty
	}
	return string(b)
}

// --- uptime ---

func (t *Timescale) RecentChecks(ctx context.Context, orgID, monitorID uuid.UUID, limit int) ([]CheckResult, error) {
	rows, err := t.pool.Query(ctx, `
		SELECT id, ts, organization_id, project_id, monitor_id, status, response_ms, status_code, error
		FROM check_results
		WHERE organization_id = $1 AND monitor_id = $2 AND ts > now() - interval '30 days'
		ORDER BY ts DESC LIMIT $3`, orgID, monitorID, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (CheckResult, error) {
		var c CheckResult
		err := r.Scan(&c.ID, &c.Ts, &c.OrganizationID, &c.ProjectID, &c.MonitorID, &c.Status, &c.ResponseMs, &c.StatusCode, &c.Error)
		return c, err
	})
}

// MonitorStats reads the hourly rollup (real-time, so the current hour is included).
// Average response time is weighted by check count across hours.
func (t *Timescale) MonitorStats(ctx context.Context, orgID uuid.UUID, monitorIDs []uuid.UUID) (map[uuid.UUID]MonitorStats, error) {
	out := make(map[uuid.UUID]MonitorStats, len(monitorIDs))
	if len(monitorIDs) == 0 {
		return out, nil
	}
	rows, err := t.pool.Query(ctx, `
		SELECT monitor_id,
		       100.0 * (1 - sum(down_checks) FILTER (WHERE bucket >= now() - interval '24 hours')::float8
		                  / nullif(sum(checks) FILTER (WHERE bucket >= now() - interval '24 hours'), 0)),
		       100.0 * (1 - sum(down_checks) FILTER (WHERE bucket >= now() - interval '7 days')::float8
		                  / nullif(sum(checks) FILTER (WHERE bucket >= now() - interval '7 days'), 0)),
		       100.0 * (1 - sum(down_checks)::float8 / nullif(sum(checks), 0)),
		       sum(avg_response_ms * checks) FILTER (WHERE bucket >= now() - interval '24 hours' AND avg_response_ms IS NOT NULL)
		         / nullif(sum(checks) FILTER (WHERE bucket >= now() - interval '24 hours' AND avg_response_ms IS NOT NULL), 0)
		FROM check_results_hourly
		WHERE organization_id = $1 AND monitor_id = ANY($2) AND bucket >= now() - interval '30 days'
		GROUP BY monitor_id`, orgID, monitorIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id uuid.UUID
		var s MonitorStats
		if err := rows.Scan(&id, &s.Uptime24h, &s.Uptime7d, &s.Uptime30d, &s.AvgResponseMs24); err != nil {
			return nil, err
		}
		out[id] = s
	}
	return out, rows.Err()
}

func (t *Timescale) MonitorResponseSeries(ctx context.Context, orgID, monitorID uuid.UUID, since time.Time, bucket time.Duration) ([]ResponsePoint, error) {
	rows, err := t.pool.Query(ctx, `
		SELECT time_bucket(make_interval(secs => $4), ts) AS b,
		       avg(response_ms)::float8, max(response_ms)::float8,
		       count(*), count(*) FILTER (WHERE status = 'down')
		FROM check_results
		WHERE organization_id = $1 AND monitor_id = $2 AND ts >= $3
		GROUP BY b ORDER BY b`, orgID, monitorID, since, bucket.Seconds())
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (ResponsePoint, error) {
		var p ResponsePoint
		err := r.Scan(&p.Ts, &p.AvgMs, &p.MaxMs, &p.Checks, &p.DownChecks)
		return p, err
	})
}

func (t *Timescale) MonitorP95(ctx context.Context, monitorID uuid.UUID, since time.Time) (*float64, error) {
	var v *float64
	err := t.pool.QueryRow(ctx, `
		SELECT percentile_cont(0.95) WITHIN GROUP (ORDER BY response_ms)
		FROM check_results WHERE monitor_id = $1 AND ts >= $2 AND response_ms IS NOT NULL`,
		monitorID, since).Scan(&v)
	return v, err
}

// --- performance ---

// SlowRoutes reads spans_route_hourly. Percentiles across several hours are the
// request-weighted average of the hourly percentiles: an approximation that is
// close for dashboards and avoids scanning raw spans.
func (t *Timescale) SlowRoutes(ctx context.Context, orgID uuid.UUID, projectID *uuid.UUID, since time.Time, limit int) ([]RouteStat, error) {
	rows, err := t.pool.Query(ctx, `
		SELECT project_id, coalesce(http_method, ''), http_route,
		       sum(requests)::bigint, sum(errors)::bigint,
		       sum(p50_ms * requests) / nullif(sum(requests), 0),
		       sum(p95_ms * requests) / nullif(sum(requests), 0),
		       sum(p99_ms * requests) / nullif(sum(requests), 0)
		FROM spans_route_hourly
		WHERE organization_id = $1 AND ($2::uuid IS NULL OR project_id = $2) AND bucket >= time_bucket(interval '1 hour', $3::timestamptz)
		GROUP BY project_id, http_method, http_route
		ORDER BY 7 DESC NULLS LAST
		LIMIT $4`, orgID, projectID, since, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (RouteStat, error) {
		var s RouteStat
		var p50, p95, p99 *float64
		err := r.Scan(&s.ProjectID, &s.Method, &s.Route, &s.Requests, &s.Errors, &p50, &p95, &p99)
		s.P50, s.P95, s.P99 = deref(p50), deref(p95), deref(p99)
		return s, err
	})
}

func (t *Timescale) SlowQueries(ctx context.Context, orgID uuid.UUID, projectID *uuid.UUID, since time.Time, limit int) ([]QueryStat, error) {
	rows, err := t.pool.Query(ctx, `
		WITH q AS (
		    SELECT project_id, db_system, db_statement,
		           count(*) AS n, avg(duration_ms) AS avg_ms, max(duration_ms) AS max_ms,
		           (array_agg(trace_id ORDER BY duration_ms DESC))[1] AS sample_trace
		    FROM spans
		    WHERE organization_id = $1 AND ($2::uuid IS NULL OR project_id = $2) AND ts >= $3
		      AND db_system IS NOT NULL AND db_statement IS NOT NULL
		    GROUP BY project_id, db_system, db_statement
		    ORDER BY avg(duration_ms) DESC
		    LIMIT $4
		)
		SELECT q.project_id, q.db_system, q.db_statement, q.n, q.avg_ms, q.max_ms,
		       coalesce((SELECT concat_ws(' ', s.http_method, s.http_route) FROM spans s
		                 WHERE s.trace_id = q.sample_trace AND s.kind = 'server' AND s.http_route IS NOT NULL
		                 LIMIT 1), '')
		FROM q ORDER BY q.avg_ms DESC`, orgID, projectID, since, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (QueryStat, error) {
		var s QueryStat
		err := r.Scan(&s.ProjectID, &s.DBSystem, &s.Statement, &s.Count, &s.AvgMs, &s.MaxMs, &s.Route)
		return s, err
	})
}

// RequestSeries returns server-request throughput, error count and latency per bucket.
// Buckets of an hour or more read the rollup; shorter buckets read raw spans.
func (t *Timescale) RequestSeries(ctx context.Context, orgID uuid.UUID, projectID *uuid.UUID, since time.Time, bucket time.Duration) ([]RequestPoint, error) {
	var sql string
	if bucket >= time.Hour {
		sql = `
		SELECT time_bucket(make_interval(secs => $4), bucket) AS b,
		       sum(requests)::bigint, sum(errors)::bigint,
		       coalesce(sum(avg_ms * requests) / nullif(sum(requests), 0), 0),
		       coalesce(sum(p95_ms * requests) / nullif(sum(requests), 0), 0)
		FROM spans_route_hourly
		WHERE organization_id = $1 AND ($2::uuid IS NULL OR project_id = $2) AND bucket >= time_bucket(interval '1 hour', $3::timestamptz)
		GROUP BY b ORDER BY b`
	} else {
		sql = `
		SELECT time_bucket(make_interval(secs => $4), ts) AS b,
		       count(*), count(*) FILTER (WHERE status_code = 'error' OR http_status_code >= 500),
		       avg(duration_ms), percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms)
		FROM spans
		WHERE organization_id = $1 AND ($2::uuid IS NULL OR project_id = $2) AND ts >= $3
		  AND kind = 'server' AND http_route IS NOT NULL
		GROUP BY b ORDER BY b`
	}
	rows, err := t.pool.Query(ctx, sql, orgID, projectID, since, bucket.Seconds())
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (RequestPoint, error) {
		var p RequestPoint
		err := r.Scan(&p.Ts, &p.Requests, &p.Errors, &p.AvgMs, &p.P95Ms)
		return p, err
	})
}

func (t *Timescale) RouteP95(ctx context.Context, orgID, projectID uuid.UUID, since time.Time) (*float64, error) {
	var v *float64
	err := t.pool.QueryRow(ctx, `
		SELECT percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms)
		FROM spans
		WHERE organization_id = $1 AND project_id = $2 AND ts >= $3 AND kind = 'server' AND http_route IS NOT NULL`,
		orgID, projectID, since).Scan(&v)
	return v, err
}

func (t *Timescale) MaxQueryMs(ctx context.Context, orgID, projectID uuid.UUID, since time.Time) (*float64, error) {
	var v *float64
	err := t.pool.QueryRow(ctx, `
		SELECT max(duration_ms) FROM spans
		WHERE organization_id = $1 AND project_id = $2 AND ts >= $3 AND db_system IS NOT NULL`,
		orgID, projectID, since).Scan(&v)
	return v, err
}

// --- errors ---

func (t *Timescale) ErrorEvents(ctx context.Context, orgID, groupID uuid.UUID, limit int) ([]ErrorEvent, error) {
	rows, err := t.pool.Query(ctx, `
		SELECT id, ts, organization_id, project_id, error_group_id, fingerprint, exception_type, message, level,
		       stacktrace, environment, release, trace_id, span_id, user_id, context
		FROM error_events
		WHERE organization_id = $1 AND error_group_id = $2
		ORDER BY ts DESC LIMIT $3`, orgID, groupID, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (ErrorEvent, error) {
		var e ErrorEvent
		err := r.Scan(&e.ID, &e.Ts, &e.OrganizationID, &e.ProjectID, &e.ErrorGroupID, &e.Fingerprint, &e.ExceptionType,
			&e.Message, &e.Level, &e.Stacktrace, &e.Environment, &e.Release, &e.TraceID, &e.SpanID, &e.UserID, &e.Context)
		return e, err
	})
}

func (t *Timescale) ErrorEventSeries(ctx context.Context, orgID, groupID uuid.UUID, since time.Time, bucket time.Duration) ([]CountPoint, error) {
	rows, err := t.pool.Query(ctx, `
		SELECT time_bucket(make_interval(secs => $4), ts) AS b, count(*)
		FROM error_events
		WHERE organization_id = $1 AND error_group_id = $2 AND ts >= $3
		GROUP BY b ORDER BY b`, orgID, groupID, since, bucket.Seconds())
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (CountPoint, error) {
		var p CountPoint
		err := r.Scan(&p.Ts, &p.Count)
		return p, err
	})
}

func (t *Timescale) ErrorGroupUserCount(ctx context.Context, groupID uuid.UUID) (int64, error) {
	var n int64
	err := t.pool.QueryRow(ctx, `
		SELECT count(DISTINCT user_id) FROM error_events WHERE error_group_id = $1 AND user_id IS NOT NULL`,
		groupID).Scan(&n)
	return n, err
}

func (t *Timescale) ErrorEventCount(ctx context.Context, orgID, projectID uuid.UUID, since time.Time) (int64, error) {
	var n int64
	err := t.pool.QueryRow(ctx, `
		SELECT count(*) FROM error_events WHERE organization_id = $1 AND project_id = $2 AND ts >= $3`,
		orgID, projectID, since).Scan(&n)
	return n, err
}

func deref(p *float64) float64 {
	if p == nil {
		return 0
	}
	return *p
}

func (t *Timescale) RouteProfile(ctx context.Context, orgID, projectID uuid.UUID, method, route string, since time.Time) (*RouteProfile, error) {
	var p RouteProfile
	var p50, p95, p99 *float64
	err := t.pool.QueryRow(ctx, `
		SELECT coalesce(mode() WITHIN GROUP (ORDER BY service_name), ''), count(*), count(*) FILTER (WHERE status_code = 'error'),
		       percentile_cont(0.5) WITHIN GROUP (ORDER BY duration_ms),
		       percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms),
		       percentile_cont(0.99) WITHIN GROUP (ORDER BY duration_ms)
		FROM spans
		WHERE organization_id = $1 AND project_id = $2 AND ts >= $3 AND kind = 'server'
		  AND http_route = $4 AND coalesce(http_method, '') = $5`,
		orgID, projectID, since, route, method).Scan(&p.Service, &p.Requests, &p.Errors, &p50, &p95, &p99)
	if err != nil {
		return nil, err
	}
	if p.Requests == 0 {
		return nil, nil
	}
	p.P50, p.P95, p.P99 = deref(p50), deref(p95), deref(p99)

	// Children of the 20 slowest requests: where the time actually goes.
	rows, err := t.pool.Query(ctx, `
		WITH slow AS (
		    SELECT trace_id FROM spans
		    WHERE organization_id = $1 AND project_id = $2 AND ts >= $3 AND kind = 'server'
		      AND http_route = $4 AND coalesce(http_method, '') = $5
		    ORDER BY duration_ms DESC
		    LIMIT 20
		)
		SELECT s.name, s.kind, s.db_statement, avg(s.duration_ms), count(*)
		FROM spans s
		WHERE s.organization_id = $1 AND s.project_id = $2 AND s.ts >= $3
		  AND s.trace_id IN (SELECT trace_id FROM slow) AND s.kind <> 'server'
		GROUP BY s.name, s.kind, s.db_statement
		ORDER BY sum(s.duration_ms) DESC
		LIMIT 15`, orgID, projectID, since, route, method)
	if err != nil {
		return nil, err
	}
	p.Children, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (ChildStat, error) {
		var c ChildStat
		return c, r.Scan(&c.Name, &c.Kind, &c.DBStatement, &c.AvgMs, &c.Count)
	})
	return &p, err
}

func (t *Timescale) TopErrors(ctx context.Context, orgID, projectID uuid.UUID, from, to time.Time, limit int) ([]ErrorCount, error) {
	rows, err := t.pool.Query(ctx, `
		SELECT error_group_id, min(exception_type), min(message), count(*)
		FROM error_events
		WHERE organization_id = $1 AND project_id = $2 AND ts >= $3 AND ts < $4
		GROUP BY error_group_id
		ORDER BY count(*) DESC
		LIMIT $5`, orgID, projectID, from, to, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (ErrorCount, error) {
		var e ErrorCount
		return e, r.Scan(&e.GroupID, &e.ExceptionType, &e.Message, &e.Count)
	})
}

// llmSpans selects GenAI spans; tokens use the current semconv names with the older ones as fallback.
const llmSpans = `
	SELECT ts, project_id, service_name, trace_id, duration_ms, status_code = 'error' AS failed,
	       coalesce(attributes->>'gen_ai.provider.name', attributes->>'gen_ai.system', '') AS system,
	       coalesce(attributes->>'gen_ai.request.model', attributes->>'gen_ai.response.model', '') AS model,
	       coalesce(attributes->>'gen_ai.operation.name', '') AS operation,
	       coalesce(attributes->>'gen_ai.usage.input_tokens', attributes->>'gen_ai.usage.prompt_tokens')::bigint AS input_tokens,
	       coalesce(attributes->>'gen_ai.usage.output_tokens', attributes->>'gen_ai.usage.completion_tokens')::bigint AS output_tokens
	FROM spans
	WHERE organization_id = $1 AND ($2::uuid IS NULL OR project_id = $2) AND ts >= $3
	  AND (attributes ? 'gen_ai.request.model' OR attributes ? 'gen_ai.response.model')`

func (t *Timescale) LLMModels(ctx context.Context, orgID uuid.UUID, projectID *uuid.UUID, since time.Time) ([]LLMModelStat, error) {
	rows, err := t.pool.Query(ctx, `
		SELECT project_id, system, model, count(*), count(*) FILTER (WHERE failed),
		       coalesce(sum(input_tokens), 0)::bigint, coalesce(sum(output_tokens), 0)::bigint,
		       avg(duration_ms), percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms)
		FROM (`+llmSpans+`) s
		GROUP BY project_id, system, model
		ORDER BY count(*) DESC`, orgID, projectID, since)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (LLMModelStat, error) {
		var m LLMModelStat
		return m, r.Scan(&m.ProjectID, &m.System, &m.Model, &m.Calls, &m.Errors, &m.InputTokens, &m.OutputTokens, &m.AvgMs, &m.P95Ms)
	})
}

func (t *Timescale) LLMCalls(ctx context.Context, orgID uuid.UUID, projectID *uuid.UUID, since time.Time, limit int) ([]LLMCall, error) {
	rows, err := t.pool.Query(ctx, llmSpans+` ORDER BY ts DESC LIMIT $4`, orgID, projectID, since, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (LLMCall, error) {
		var c LLMCall
		return c, r.Scan(&c.Ts, &c.ProjectID, &c.Service, &c.TraceID, &c.DurationMs, &c.Error, &c.System, &c.Model, &c.Operation, &c.InputTokens, &c.OutputTokens)
	})
}
