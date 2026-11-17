// Package ai queues and runs AI jobs (incident summaries, slow-route tips).
//
// The ai_insights table is the queue: the API and the worker insert 'pending' rows,
// the worker gathers context from the database, calls services/ai (which talks to
// Ollama) and stores the answer on the same row.
package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/config"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/telemetry"
)

const (
	KindIncidentSummary = "incident_summary"
	KindRouteTips       = "route_tips"
)

// ErrDisabled is returned when AI_SERVICE_URL is not configured.
var ErrDisabled = errors.New("AI is not configured (set AI_SERVICE_URL)")

type Service struct {
	pool  *pgxpool.Pool
	store telemetry.Store
	log   *slog.Logger
	url   string
	token string
	model string
	http  *http.Client
}

func New(cfg config.Config, pool *pgxpool.Pool, store telemetry.Store, log *slog.Logger) *Service {
	return &Service{
		pool: pool, store: store, log: log,
		url: strings.TrimRight(cfg.AIServiceURL, "/"), token: cfg.AIServiceToken, model: cfg.AIModel,
		// Small local models on a CPU-only server can take a minute or more.
		http: &http.Client{Timeout: 3 * time.Minute},
	}
}

func (s *Service) Enabled() bool { return s.url != "" }

// QueueIncidentSummary queues a summary of an incident. A job already pending for it is reused.
func (s *Service) QueueIncidentSummary(ctx context.Context, orgID, projectID, incidentID uuid.UUID) error {
	return s.queue(ctx, db.QueueAIInsightParams{
		OrganizationID: orgID, ProjectID: &projectID, SubjectType: "incident", SubjectID: &incidentID, Kind: KindIncidentSummary,
	})
}

// RouteKey identifies a route insight, e.g. "GET /courses/:id".
func RouteKey(method, route string) string { return strings.TrimSpace(method + " " + route) }

// QueueRouteTips queues optimisation tips for one route of a project.
func (s *Service) QueueRouteTips(ctx context.Context, orgID, projectID uuid.UUID, method, route string) error {
	key := RouteKey(method, route)
	meta, _ := json.Marshal(map[string]string{"method": method, "route": route})
	return s.queue(ctx, db.QueueAIInsightParams{
		OrganizationID: orgID, ProjectID: &projectID, SubjectType: "route", SubjectKey: &key, Kind: KindRouteTips, Metadata: meta,
	})
}

func (s *Service) queue(ctx context.Context, p db.QueueAIInsightParams) error {
	if !s.Enabled() {
		return ErrDisabled
	}
	p.ID, _ = uuid.NewV7()
	p.Model = s.model
	if p.Metadata == nil {
		p.Metadata = []byte("{}")
	}
	_, err := db.New(s.pool).QueueAIInsight(ctx, p)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // already pending
	}
	return err
}

// Run queues summaries for newly resolved incidents and works through pending jobs.
// One job runs at a time: a local model can only serve one request efficiently.
func (s *Service) Run(ctx context.Context) {
	if !s.Enabled() {
		s.log.Info("AI jobs disabled: AI_SERVICE_URL is empty")
		return
	}
	s.log.Info("AI job runner started", "service", s.url)
	ticker := time.NewTicker(10 * time.Second)
	defer ticker.Stop()
	for {
		s.tick(ctx)
		select {
		case <-ctx.Done():
			s.log.Info("AI job runner stopped")
			return
		case <-ticker.C:
		}
	}
}

func (s *Service) tick(ctx context.Context) {
	q := db.New(s.pool)
	resolved, err := q.ListIncidentsNeedingSummary(ctx, 20)
	if err != nil {
		if ctx.Err() == nil {
			s.log.Error("list incidents needing summary", "err", err)
		}
		return
	}
	for _, inc := range resolved {
		if err := s.QueueIncidentSummary(ctx, inc.OrganizationID, inc.ProjectID, inc.ID); err != nil {
			s.log.Error("queue incident summary", "incident_id", inc.ID, "err", err)
		}
	}
	jobs, err := q.ListPendingAIInsights(ctx, 5)
	if err != nil {
		s.log.Error("list pending AI jobs", "err", err)
		return
	}
	for _, job := range jobs {
		if ctx.Err() != nil {
			return
		}
		s.process(ctx, job)
	}
}

// insight is the AI service's answer.
type insight struct {
	Content      string `json:"content"`
	Model        string `json:"model"`
	InputTokens  *int32 `json:"inputTokens"`
	OutputTokens *int32 `json:"outputTokens"`
	LatencyMs    int32  `json:"latencyMs"`
}

func (s *Service) process(ctx context.Context, job db.AiInsight) {
	var (
		path    string
		payload any
		err     error
	)
	switch job.Kind {
	case KindIncidentSummary:
		path = "/v1/incident-summary"
		payload, err = s.incidentInput(ctx, job)
	case KindRouteTips:
		path = "/v1/route-tips"
		payload, err = s.routeInput(ctx, job)
	default:
		err = fmt.Errorf("unknown AI job kind %q", job.Kind)
	}
	var out insight
	if err == nil {
		out, err = s.call(ctx, path, payload)
	}
	q := db.New(s.pool)
	if err != nil {
		if ctx.Err() != nil {
			return // shutting down; the job stays pending and runs next time
		}
		s.log.Warn("AI job failed", "id", job.ID, "kind", job.Kind, "err", err)
		if ferr := q.FailAIInsight(ctx, db.FailAIInsightParams{ID: job.ID, Error: ptr(truncate(err.Error(), 1000))}); ferr != nil {
			s.log.Error("mark AI job failed", "id", job.ID, "err", ferr)
		}
		return
	}
	latency := out.LatencyMs
	if err := q.CompleteAIInsight(ctx, db.CompleteAIInsightParams{
		ID: job.ID, Content: &out.Content, Model: out.Model,
		InputTokens: out.InputTokens, OutputTokens: out.OutputTokens, LatencyMs: &latency,
	}); err != nil {
		s.log.Error("store AI result", "id", job.ID, "err", err)
		return
	}
	s.log.Info("AI job completed", "id", job.ID, "kind", job.Kind, "model", out.Model, "latency_ms", out.LatencyMs)
}

func (s *Service) call(ctx context.Context, path string, payload any) (insight, error) {
	body, err := json.Marshal(payload)
	if err != nil {
		return insight{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.url+path, bytes.NewReader(body))
	if err != nil {
		return insight{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	if s.token != "" {
		req.Header.Set("X-AI-Token", s.token)
	}
	res, err := s.http.Do(req)
	if err != nil {
		return insight{}, fmt.Errorf("AI service unreachable: %w", err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode != http.StatusOK {
		var e struct {
			Detail any `json:"detail"`
		}
		if json.Unmarshal(raw, &e) == nil && e.Detail != nil {
			return insight{}, fmt.Errorf("AI service: %v", e.Detail)
		}
		return insight{}, fmt.Errorf("AI service returned %d", res.StatusCode)
	}
	var out insight
	if err := json.Unmarshal(raw, &out); err != nil || out.Content == "" {
		return insight{}, fmt.Errorf("AI service returned an invalid answer")
	}
	return out, nil
}

// --- context gathering ---

type timelineEvent struct {
	Type    string    `json:"type"`
	Message string    `json:"message"`
	At      time.Time `json:"at"`
}

type recentError struct {
	ExceptionType string `json:"exceptionType"`
	Message       string `json:"message"`
	Count         int64  `json:"count"`
	Culprit       string `json:"culprit,omitempty"`
}

type incidentInput struct {
	Title        string          `json:"title"`
	Cause        string          `json:"cause"`
	Severity     string          `json:"severity"`
	Status       string          `json:"status"`
	StartedAt    time.Time       `json:"startedAt"`
	ResolvedAt   *time.Time      `json:"resolvedAt"`
	Project      string          `json:"project"`
	Monitor      string          `json:"monitor"`
	MonitorURL   string          `json:"monitorUrl"`
	Timeline     []timelineEvent `json:"timeline"`
	RecentErrors []recentError   `json:"recentErrors"`
}

func (s *Service) incidentInput(ctx context.Context, job db.AiInsight) (incidentInput, error) {
	if job.SubjectID == nil {
		return incidentInput{}, errors.New("incident job without subject id")
	}
	q := db.New(s.pool)
	inc, err := q.GetIncident(ctx, db.GetIncidentParams{OrganizationID: job.OrganizationID, ID: *job.SubjectID})
	if err != nil {
		return incidentInput{}, fmt.Errorf("load incident: %w", err)
	}
	in := incidentInput{
		Title: inc.Title, Cause: inc.Cause, Severity: inc.Severity, Status: inc.Status,
		StartedAt: inc.StartedAt, ResolvedAt: inc.ResolvedAt, Project: inc.ProjectName, Monitor: deref(inc.MonitorName),
		Timeline: []timelineEvent{}, RecentErrors: []recentError{},
	}
	if inc.MonitorID != nil {
		if m, err := q.GetMonitor(ctx, db.GetMonitorParams{OrganizationID: inc.OrganizationID, ID: *inc.MonitorID}); err == nil {
			in.MonitorURL = deref(m.Url)
		}
	}
	events, err := q.ListIncidentEvents(ctx, db.ListIncidentEventsParams{OrganizationID: inc.OrganizationID, IncidentID: inc.ID})
	if err != nil {
		return incidentInput{}, fmt.Errorf("load timeline: %w", err)
	}
	for _, e := range events {
		msg := e.Title
		if e.Description != "" {
			msg += ": " + e.Description
		}
		in.Timeline = append(in.Timeline, timelineEvent{Type: e.Type, Message: truncate(msg, 500), At: e.CreatedAt})
	}
	// Errors from 15 minutes before the start until the end are the most likely related.
	end := time.Now()
	if inc.ResolvedAt != nil {
		end = *inc.ResolvedAt
	}
	errs, err := s.store.TopErrors(ctx, inc.OrganizationID, inc.ProjectID, inc.StartedAt.Add(-15*time.Minute), end.Add(time.Minute), 10)
	if err != nil {
		return incidentInput{}, fmt.Errorf("load errors: %w", err)
	}
	for _, e := range errs {
		re := recentError{ExceptionType: e.ExceptionType, Message: e.Message, Count: e.Count}
		if g, err := q.GetErrorGroup(ctx, db.GetErrorGroupParams{OrganizationID: inc.OrganizationID, ID: e.GroupID}); err == nil {
			re.Culprit = g.Culprit
		}
		in.RecentErrors = append(in.RecentErrors, re)
	}
	return in, nil
}

type slowSpan struct {
	Name        string  `json:"name"`
	Kind        string  `json:"kind"`
	DurationMs  float64 `json:"durationMs"`
	DBStatement *string `json:"dbStatement"`
	Count       int64   `json:"count"`
}

type routeInput struct {
	Method    string     `json:"method"`
	Route     string     `json:"route"`
	Service   string     `json:"service"`
	Count     int64      `json:"count"`
	P50Ms     float64    `json:"p50Ms"`
	P95Ms     float64    `json:"p95Ms"`
	P99Ms     float64    `json:"p99Ms"`
	ErrorRate float64    `json:"errorRate"`
	SlowSpans []slowSpan `json:"slowSpans"`
}

func (s *Service) routeInput(ctx context.Context, job db.AiInsight) (routeInput, error) {
	var meta struct {
		Method string `json:"method"`
		Route  string `json:"route"`
	}
	if err := json.Unmarshal(job.Metadata, &meta); err != nil || meta.Route == "" || job.ProjectID == nil {
		return routeInput{}, errors.New("route job without method/route metadata")
	}
	p, err := s.store.RouteProfile(ctx, job.OrganizationID, *job.ProjectID, meta.Method, meta.Route, time.Now().Add(-24*time.Hour))
	if err != nil {
		return routeInput{}, fmt.Errorf("load route profile: %w", err)
	}
	if p == nil {
		return routeInput{}, errors.New("no requests to this route in the last 24 hours")
	}
	in := routeInput{
		Method: meta.Method, Route: meta.Route, Service: p.Service, Count: p.Requests,
		P50Ms: p.P50, P95Ms: p.P95, P99Ms: p.P99, ErrorRate: 100 * float64(p.Errors) / float64(p.Requests),
		SlowSpans: []slowSpan{},
	}
	for _, c := range p.Children {
		in.SlowSpans = append(in.SlowSpans, slowSpan{Name: c.Name, Kind: c.Kind, DurationMs: c.AvgMs, DBStatement: c.DBStatement, Count: c.Count})
	}
	return in, nil
}

func ptr[T any](v T) *T { return &v }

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
