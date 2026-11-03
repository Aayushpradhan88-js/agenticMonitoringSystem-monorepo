// Package ingest converts OTLP traces and logs into telemetry rows and turns
// recorded exceptions into error groups and error events.
package ingest

import (
	"context"
	"encoding/json"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.opentelemetry.io/collector/pdata/pcommon"
	"go.opentelemetry.io/collector/pdata/plog"
	"go.opentelemetry.io/collector/pdata/ptrace"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/telemetry"
)

// Target is the organization and project an API key sends data to.
type Target struct {
	OrganizationID uuid.UUID
	ProjectID      uuid.UUID
}

type Ingestor struct {
	pool  *pgxpool.Pool
	store telemetry.Store
	log   *slog.Logger
}

func New(pool *pgxpool.Pool, store telemetry.Store, log *slog.Logger) *Ingestor {
	return &Ingestor{pool: pool, store: store, log: log}
}

// Stats summarise what one export request produced.
type Stats struct {
	Spans  int
	Logs   int
	Errors int
}

// Traces stores every span and records "exception" span events as errors.
func (in *Ingestor) Traces(ctx context.Context, t Target, td ptrace.Traces) (Stats, error) {
	var spans []telemetry.Span
	var errs []pendingError
	// Instrumentations record one thrown exception on several spans of the same request
	// (route handler, framework layer, HTTP server span). Count it once per trace,
	// preferring the server span because it carries the request details. A request's
	// spans end within milliseconds, so they arrive in the same export batch.
	seen := map[string]int{}
	rss := td.ResourceSpans()
	for i := 0; i < rss.Len(); i++ {
		rs := rss.At(i)
		res := newResourceInfo(rs.Resource().Attributes())
		sss := rs.ScopeSpans()
		for j := 0; j < sss.Len(); j++ {
			ss := sss.At(j).Spans()
			for k := 0; k < ss.Len(); k++ {
				sp := ss.At(k)
				row := in.spanRow(t, res, sp)
				spans = append(spans, row)

				events := sp.Events()
				for e := 0; e < events.Len(); e++ {
					ev := events.At(e)
					if ev.Name() != "exception" {
						continue
					}
					pe := exceptionFrom(ev.Attributes(), sp.Attributes(), res, ev.Timestamp().AsTime(),
						&row.TraceID, &row.SpanID, "error")
					key := row.TraceID + "\x00" + pe.excType + "\x00" + pe.message
					if idx, dup := seen[key]; dup {
						if sp.Kind() == ptrace.SpanKindServer {
							errs[idx] = pe
						}
						continue
					}
					seen[key] = len(errs)
					errs = append(errs, pe)
				}
			}
		}
	}
	if err := in.store.InsertSpans(ctx, spans); err != nil {
		return Stats{}, err
	}
	n, err := in.recordErrors(ctx, t, errs)
	if err != nil {
		return Stats{}, err
	}
	in.touch(ctx, t, len(spans) > 0)
	return Stats{Spans: len(spans), Errors: n}, nil
}

// Logs stores every log record. Records carrying exception.* attributes (what OTel
// logging bridges emit for logged exceptions) are also recorded as errors.
func (in *Ingestor) Logs(ctx context.Context, t Target, ld plog.Logs) (Stats, error) {
	var rows []telemetry.LogRecord
	var errs []pendingError
	rls := ld.ResourceLogs()
	for i := 0; i < rls.Len(); i++ {
		rl := rls.At(i)
		res := newResourceInfo(rl.Resource().Attributes())
		sls := rl.ScopeLogs()
		for j := 0; j < sls.Len(); j++ {
			lrs := sls.At(j).LogRecords()
			for k := 0; k < lrs.Len(); k++ {
				lr := lrs.At(k)
				ts := lr.Timestamp().AsTime()
				if lr.Timestamp() == 0 {
					ts = lr.ObservedTimestamp().AsTime()
				}
				if lr.Timestamp() == 0 && lr.ObservedTimestamp() == 0 {
					ts = time.Now()
				}
				id, _ := uuid.NewV7()
				row := telemetry.LogRecord{
					ID: id, Ts: ts.UTC(), OrganizationID: t.OrganizationID, ProjectID: t.ProjectID,
					ServiceName: res.service, SeverityNumber: int16(lr.SeverityNumber()),
					SeverityText: optStr(lr.SeverityText()), Body: lr.Body().AsString(),
					TraceID: optID(lr.TraceID().String()), SpanID: optID(lr.SpanID().String()),
					Attributes: rawJSON(lr.Attributes()), ResourceAttributes: res.raw,
				}
				rows = append(rows, row)

				attrs := lr.Attributes()
				_, hasType := attrs.Get("exception.type")
				_, hasMsg := attrs.Get("exception.message")
				if hasType || hasMsg {
					level := "error"
					if lr.SeverityNumber() >= plog.SeverityNumberFatal {
						level = "fatal"
					}
					errs = append(errs, exceptionFrom(attrs, attrs, res, ts, row.TraceID, row.SpanID, level))
				}
			}
		}
	}
	if err := in.store.InsertLogs(ctx, rows); err != nil {
		return Stats{}, err
	}
	n, err := in.recordErrors(ctx, t, errs)
	if err != nil {
		return Stats{}, err
	}
	in.touch(ctx, t, len(rows) > 0)
	return Stats{Logs: len(rows), Errors: n}, nil
}

func (in *Ingestor) spanRow(t Target, res resourceInfo, sp ptrace.Span) telemetry.Span {
	attrs := sp.Attributes()
	id, _ := uuid.NewV7()
	start, end := sp.StartTimestamp().AsTime(), sp.EndTimestamp().AsTime()
	dur := float64(end.Sub(start).Microseconds()) / 1000
	if dur < 0 {
		dur = 0
	}
	s := telemetry.Span{
		ID: id, Ts: start.UTC(), OrganizationID: t.OrganizationID, ProjectID: t.ProjectID,
		TraceID: sp.TraceID().String(), SpanID: sp.SpanID().String(), ParentSpanID: optID(sp.ParentSpanID().String()),
		ServiceName: res.service, Name: sp.Name(), Kind: spanKind(sp.Kind()), DurationMs: dur,
		StatusCode: statusCode(sp.Status().Code()), StatusMessage: optStr(sp.Status().Message()),
		HTTPMethod:     firstStr(attrs, "http.request.method", "http.method"),
		HTTPRoute:      firstStr(attrs, "http.route"),
		HTTPStatusCode: firstInt(attrs, "http.response.status_code", "http.status_code"),
		DBSystem:       firstStr(attrs, "db.system.name", "db.system"),
		DBStatement:    firstStr(attrs, "db.query.text", "db.statement"),
		Attributes:     rawJSON(attrs), ResourceAttributes: res.raw,
	}
	if s.Ts.IsZero() || start.Unix() <= 0 {
		s.Ts = time.Now().UTC()
	}
	return s
}

// touch bumps "last seen" on the project (throttled in SQL).
func (in *Ingestor) touch(ctx context.Context, t Target, any bool) {
	if !any {
		return
	}
	if err := db.New(in.pool).TouchProjectLastEvent(ctx, t.ProjectID); err != nil {
		in.log.Warn("touch project", "project_id", t.ProjectID, "err", err)
	}
}

// --- errors ---

type pendingError struct {
	ts          time.Time
	excType     string
	message     string
	rawStack    string
	frames      []Frame
	level       string
	environment string
	release     *string
	traceID     *string
	spanID      *string
	userID      *string
	request     map[string]any
	context     map[string]any
}

func exceptionFrom(excAttrs, spanAttrs pcommon.Map, res resourceInfo, ts time.Time, traceID, spanID *string, level string) pendingError {
	excType := deref(firstStr(excAttrs, "exception.type"))
	message := deref(firstStr(excAttrs, "exception.message"))
	if excType == "" {
		excType = "Error"
	}
	stack := deref(firstStr(excAttrs, "exception.stacktrace"))
	if ts.IsZero() || ts.Unix() <= 0 {
		ts = time.Now()
	}

	req := map[string]any{}
	if v := firstStr(spanAttrs, "http.request.method", "http.method"); v != nil {
		req["method"] = *v
	}
	if v := firstStr(spanAttrs, "url.full", "http.url", "http.target", "url.path"); v != nil {
		req["url"] = *v
	}
	if v := firstStr(spanAttrs, "user_agent.original", "http.user_agent"); v != nil {
		req["userAgent"] = *v
	}
	req["headers"] = map[string]string{}

	ctxInfo := map[string]any{"service": res.service}
	if ua, ok := req["userAgent"].(string); ok {
		ctxInfo["browser"] = browserName(ua)
	}
	if res.runtime != "" {
		ctxInfo["runtime"] = res.runtime
	}

	frames := ParseStack(stack)
	return pendingError{
		ts: ts.UTC(), excType: excType, message: message, rawStack: stack, frames: frames, level: level,
		environment: res.environment, release: res.release, traceID: traceID, spanID: spanID,
		userID:  firstStr(spanAttrs, "enduser.id", "user.id"),
		request: req, context: ctxInfo,
	}
}

// recordErrors upserts the error group for each exception, then bulk-inserts the events.
func (in *Ingestor) recordErrors(ctx context.Context, t Target, errs []pendingError) (int, error) {
	if len(errs) == 0 {
		return 0, nil
	}
	q := db.New(in.pool)
	events := make([]telemetry.ErrorEvent, 0, len(errs))
	withUsers := map[uuid.UUID]bool{}
	for _, e := range errs {
		fp := Fingerprint(e.excType, e.message, e.frames)
		lastEvent, _ := json.Marshal(map[string]any{
			"stackTrace": e.rawStack, "frames": e.frames, "request": e.request,
			"release": e.release, "user": e.userID, "traceId": e.traceID, "context": e.context,
		})
		gid, _ := uuid.NewV7()
		groupID, err := q.UpsertErrorGroup(ctx, db.UpsertErrorGroupParams{
			ID: gid, OrganizationID: t.OrganizationID, ProjectID: t.ProjectID, Fingerprint: fp,
			ExceptionType: truncate(e.excType, 200), Message: truncate(e.message, 2000), Culprit: truncate(Culprit(e.frames), 500),
			Level: e.level, Environment: e.environment, LastEvent: lastEvent, SeenAt: e.ts, Release: e.release,
		})
		if err != nil {
			return 0, err
		}
		if e.userID != nil {
			withUsers[groupID] = true
		}
		framesJSON, _ := json.Marshal(e.frames)
		if len(e.frames) == 0 {
			framesJSON = []byte("[]")
		}
		ctxJSON, _ := json.Marshal(map[string]any{"request": e.request, "context": e.context})
		id, _ := uuid.NewV7()
		events = append(events, telemetry.ErrorEvent{
			ID: id, Ts: e.ts, OrganizationID: t.OrganizationID, ProjectID: t.ProjectID, ErrorGroupID: groupID,
			Fingerprint: fp, ExceptionType: truncate(e.excType, 200), Message: truncate(e.message, 2000), Level: e.level,
			Stacktrace: framesJSON, Environment: e.environment, Release: e.release, TraceID: e.traceID, SpanID: e.spanID,
			UserID: e.userID, Context: ctxJSON,
		})
	}
	if err := in.store.InsertErrorEvents(ctx, events); err != nil {
		return 0, err
	}
	for gid := range withUsers {
		n, err := in.store.ErrorGroupUserCount(ctx, gid)
		if err == nil {
			err = q.SetErrorGroupUserCount(ctx, db.SetErrorGroupUserCountParams{ID: gid, UserCount: n})
		}
		if err != nil {
			in.log.Warn("update error user count", "group_id", gid, "err", err)
		}
	}
	return len(events), nil
}

// --- attribute helpers ---

type resourceInfo struct {
	service     string
	environment string
	release     *string
	runtime     string
	raw         json.RawMessage
}

func newResourceInfo(attrs pcommon.Map) resourceInfo {
	r := resourceInfo{service: "unknown_service", environment: "production", raw: rawJSON(attrs)}
	if v := firstStr(attrs, "service.name"); v != nil && *v != "" {
		r.service = *v
	}
	if v := firstStr(attrs, "deployment.environment.name", "deployment.environment"); v != nil && *v != "" {
		r.environment = *v
	}
	r.release = firstStr(attrs, "service.version")
	if v := firstStr(attrs, "process.runtime.name"); v != nil {
		r.runtime = strings.TrimSpace(*v + " " + deref(firstStr(attrs, "process.runtime.version")))
	}
	return r
}

func firstStr(attrs pcommon.Map, keys ...string) *string {
	for _, k := range keys {
		if v, ok := attrs.Get(k); ok {
			s := v.AsString()
			if s != "" {
				return &s
			}
		}
	}
	return nil
}

func firstInt(attrs pcommon.Map, keys ...string) *int32 {
	for _, k := range keys {
		if v, ok := attrs.Get(k); ok {
			switch v.Type() {
			case pcommon.ValueTypeInt:
				n := int32(v.Int())
				return &n
			case pcommon.ValueTypeDouble:
				n := int32(v.Double())
				return &n
			}
		}
	}
	return nil
}

func rawJSON(attrs pcommon.Map) json.RawMessage {
	b, err := json.Marshal(attrs.AsRaw())
	if err != nil {
		return json.RawMessage("{}")
	}
	return b
}

func spanKind(k ptrace.SpanKind) string {
	switch k {
	case ptrace.SpanKindServer:
		return "server"
	case ptrace.SpanKindClient:
		return "client"
	case ptrace.SpanKindProducer:
		return "producer"
	case ptrace.SpanKindConsumer:
		return "consumer"
	}
	return "internal"
}

func statusCode(c ptrace.StatusCode) string {
	switch c {
	case ptrace.StatusCodeOk:
		return "ok"
	case ptrace.StatusCodeError:
		return "error"
	}
	return "unset"
}

// optID returns nil for empty or all-zero trace/span ids.
func optID(s string) *string {
	if s == "" || strings.Trim(s, "0") == "" {
		return nil
	}
	return &s
}

func optStr(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n]
}

func browserName(ua string) string {
	switch {
	case strings.Contains(ua, "Edg/"):
		return "Edge"
	case strings.Contains(ua, "Chrome/"):
		return "Chrome"
	case strings.Contains(ua, "Firefox/"):
		return "Firefox"
	case strings.Contains(ua, "Safari/"):
		return "Safari"
	}
	return ""
}
