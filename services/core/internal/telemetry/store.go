// Package telemetry stores and queries checks, spans, error events and logs.
// All telemetry access goes through the Store interface so the TimescaleDB
// implementation can be swapped for ClickHouse later (see project.md).
package telemetry

import (
	"context"
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

// Store is the only way the rest of the code reads or writes telemetry tables.
// Implementations must keep org scoping: every read takes the organization id.
type Store interface {
	// Writes
	InsertCheckResult(ctx context.Context, c CheckResult) error
	InsertSpans(ctx context.Context, spans []Span) error
	InsertLogs(ctx context.Context, logs []LogRecord) error
	InsertErrorEvents(ctx context.Context, events []ErrorEvent) error

	// Uptime
	RecentChecks(ctx context.Context, orgID, monitorID uuid.UUID, limit int) ([]CheckResult, error)
	MonitorStats(ctx context.Context, orgID uuid.UUID, monitorIDs []uuid.UUID) (map[uuid.UUID]MonitorStats, error)
	MonitorResponseSeries(ctx context.Context, orgID, monitorID uuid.UUID, since time.Time, bucket time.Duration) ([]ResponsePoint, error)
	MonitorP95(ctx context.Context, monitorID uuid.UUID, since time.Time) (*float64, error)

	// Performance
	SlowRoutes(ctx context.Context, orgID uuid.UUID, projectID *uuid.UUID, since time.Time, limit int) ([]RouteStat, error)
	SlowQueries(ctx context.Context, orgID uuid.UUID, projectID *uuid.UUID, since time.Time, limit int) ([]QueryStat, error)
	RequestSeries(ctx context.Context, orgID uuid.UUID, projectID *uuid.UUID, since time.Time, bucket time.Duration) ([]RequestPoint, error)
	RouteP95(ctx context.Context, orgID, projectID uuid.UUID, since time.Time) (*float64, error)
	MaxQueryMs(ctx context.Context, orgID, projectID uuid.UUID, since time.Time) (*float64, error)
	// RouteProfile is one route's latency plus the slowest child operations inside its
	// slowest requests; nil when the route has no server spans in the window.
	RouteProfile(ctx context.Context, orgID, projectID uuid.UUID, method, route string, since time.Time) (*RouteProfile, error)

	// LLM & agents: spans carrying OpenTelemetry GenAI attributes (gen_ai.*)
	LLMModels(ctx context.Context, orgID uuid.UUID, projectID *uuid.UUID, since time.Time) ([]LLMModelStat, error)
	LLMCalls(ctx context.Context, orgID uuid.UUID, projectID *uuid.UUID, since time.Time, limit int) ([]LLMCall, error)

	// Errors
	ErrorEvents(ctx context.Context, orgID, groupID uuid.UUID, limit int) ([]ErrorEvent, error)
	ErrorEventSeries(ctx context.Context, orgID, groupID uuid.UUID, since time.Time, bucket time.Duration) ([]CountPoint, error)
	ErrorGroupUserCount(ctx context.Context, groupID uuid.UUID) (int64, error)
	ErrorEventCount(ctx context.Context, orgID, projectID uuid.UUID, since time.Time) (int64, error)
	// TopErrors groups a project's error events in [from, to) by error group, most frequent first.
	TopErrors(ctx context.Context, orgID, projectID uuid.UUID, from, to time.Time, limit int) ([]ErrorCount, error)
}

// CheckResult is one uptime check run by the worker.
type CheckResult struct {
	ID             uuid.UUID `json:"id"`
	Ts             time.Time `json:"ts"`
	OrganizationID uuid.UUID `json:"-"`
	ProjectID      uuid.UUID `json:"-"`
	MonitorID      uuid.UUID `json:"monitorId"`
	Status         string    `json:"status"` // up | slow | down
	ResponseMs     *int32    `json:"responseMs"`
	StatusCode     *int32    `json:"statusCode"`
	Error          *string   `json:"error"`
}

// Span is one OpenTelemetry span with the attributes dashboards filter on promoted to fields.
type Span struct {
	ID                 uuid.UUID
	Ts                 time.Time
	OrganizationID     uuid.UUID
	ProjectID          uuid.UUID
	TraceID            string
	SpanID             string
	ParentSpanID       *string
	ServiceName        string
	Name               string
	Kind               string // internal | server | client | producer | consumer
	DurationMs         float64
	StatusCode         string // unset | ok | error
	StatusMessage      *string
	HTTPMethod         *string
	HTTPRoute          *string
	HTTPStatusCode     *int32
	DBSystem           *string
	DBStatement        *string
	Attributes         json.RawMessage
	ResourceAttributes json.RawMessage
}

// LogRecord is one OpenTelemetry log record.
type LogRecord struct {
	ID                 uuid.UUID
	Ts                 time.Time
	OrganizationID     uuid.UUID
	ProjectID          uuid.UUID
	ServiceName        string
	SeverityNumber     int16
	SeverityText       *string
	Body               string
	TraceID            *string
	SpanID             *string
	Attributes         json.RawMessage
	ResourceAttributes json.RawMessage
}

// ErrorEvent is a single occurrence of an application error.
type ErrorEvent struct {
	ID             uuid.UUID       `json:"id"`
	Ts             time.Time       `json:"timestamp"`
	OrganizationID uuid.UUID       `json:"-"`
	ProjectID      uuid.UUID       `json:"-"`
	ErrorGroupID   uuid.UUID       `json:"groupId"`
	Fingerprint    string          `json:"-"`
	ExceptionType  string          `json:"exceptionType"`
	Message        string          `json:"message"`
	Level          string          `json:"level"`
	Stacktrace     json.RawMessage `json:"stacktrace"`
	Environment    string          `json:"environment"`
	Release        *string         `json:"release"`
	TraceID        *string         `json:"traceId"`
	SpanID         *string         `json:"spanId"`
	UserID         *string         `json:"user"`
	Context        json.RawMessage `json:"context"`
}

// MonitorStats are the uptime figures shown on monitor cards.
type MonitorStats struct {
	Uptime24h       *float64 // percent; nil when there were no checks in the window
	Uptime7d        *float64
	Uptime30d       *float64
	AvgResponseMs24 *float64
}

type ResponsePoint struct {
	Ts         time.Time
	AvgMs      *float64
	MaxMs      *float64
	Checks     int64
	DownChecks int64
}

type RouteStat struct {
	ProjectID uuid.UUID
	Method    string
	Route     string
	Requests  int64
	Errors    int64
	P50       float64
	P95       float64
	P99       float64
}

type QueryStat struct {
	ProjectID uuid.UUID
	DBSystem  string
	Statement string
	Count     int64
	AvgMs     float64
	MaxMs     float64
	Route     string // most common parent route name, "" if unknown
}

type RouteProfile struct {
	Service  string
	Requests int64
	Errors   int64
	P50      float64
	P95      float64
	P99      float64
	Children []ChildStat
}

// ChildStat aggregates one kind of child span (same name and statement) across slow requests.
type ChildStat struct {
	Name        string
	Kind        string
	DBStatement *string
	AvgMs       float64
	Count       int64
}

type LLMModelStat struct {
	ProjectID    uuid.UUID
	System       string
	Model        string
	Calls        int64
	Errors       int64
	InputTokens  int64
	OutputTokens int64
	AvgMs        float64
	P95Ms        float64
}

type LLMCall struct {
	Ts           time.Time
	ProjectID    uuid.UUID
	Service      string
	TraceID      string
	System       string
	Model        string
	Operation    string
	DurationMs   float64
	InputTokens  *int64
	OutputTokens *int64
	Error        bool
}

type ErrorCount struct {
	GroupID       uuid.UUID
	ExceptionType string
	Message       string
	Count         int64
}

type RequestPoint struct {
	Ts       time.Time
	Requests int64
	Errors   int64
	AvgMs    float64
	P95Ms    float64
}

type CountPoint struct {
	Ts    time.Time
	Count int64
}
