package httpapi

import (
	"net/http"
	"time"

	"github.com/google/uuid"
)

type llmModelDTO struct {
	ProjectID    uuid.UUID `json:"projectId"`
	ProjectName  string    `json:"projectName"`
	System       string    `json:"system"`
	Model        string    `json:"model"`
	Calls        int64     `json:"calls"`
	ErrorRate    float64   `json:"errorRate"`
	InputTokens  int64     `json:"inputTokens"`
	OutputTokens int64     `json:"outputTokens"`
	AvgMs        float64   `json:"avgMs"`
	P95Ms        float64   `json:"p95Ms"`
}

type llmCallDTO struct {
	Timestamp    time.Time `json:"timestamp"`
	ProjectName  string    `json:"projectName"`
	Service      string    `json:"service"`
	TraceID      string    `json:"traceId"`
	System       string    `json:"system"`
	Model        string    `json:"model"`
	Operation    string    `json:"operation"`
	DurationMs   float64   `json:"durationMs"`
	InputTokens  *int64    `json:"inputTokens"`
	OutputTokens *int64    `json:"outputTokens"`
	Error        bool      `json:"error"`
}

// GET /llm/usage?projectId=&range=: per-model usage and the latest calls, from GenAI spans.
func (s *Server) handleLLMUsage(w http.ResponseWriter, r *http.Request) {
	projectID, err := queryUUID(r, "projectId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	since, _ := timeRange(r)
	org := me(r).OrgID
	models, err := s.store.LLMModels(r.Context(), org, projectID, since)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	calls, err := s.store.LLMCalls(r.Context(), org, projectID, since, queryLimit(r, 50, 500))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	names, err := s.projectNames(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := struct {
		Models []llmModelDTO `json:"models"`
		Calls  []llmCallDTO  `json:"calls"`
	}{Models: []llmModelDTO{}, Calls: []llmCallDTO{}}
	for _, m := range models {
		name, ok := names[m.ProjectID]
		if !ok {
			continue // deleted project
		}
		out.Models = append(out.Models, llmModelDTO{
			ProjectID: m.ProjectID, ProjectName: name, System: m.System, Model: m.Model, Calls: m.Calls,
			ErrorRate: round(100 * float64(m.Errors) / float64(m.Calls)), InputTokens: m.InputTokens,
			OutputTokens: m.OutputTokens, AvgMs: round(m.AvgMs), P95Ms: round(m.P95Ms),
		})
	}
	for _, c := range calls {
		name, ok := names[c.ProjectID]
		if !ok {
			continue
		}
		out.Calls = append(out.Calls, llmCallDTO{
			Timestamp: c.Ts, ProjectName: name, Service: c.Service, TraceID: c.TraceID, System: c.System, Model: c.Model,
			Operation: c.Operation, DurationMs: round(c.DurationMs), InputTokens: c.InputTokens, OutputTokens: c.OutputTokens, Error: c.Error,
		})
	}
	writeJSON(w, http.StatusOK, out)
}
