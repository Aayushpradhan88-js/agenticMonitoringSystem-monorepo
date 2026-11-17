package httpapi

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/ai"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
)

// aiInsightDTO is the latest AI result for a subject. Insight is nil when nothing was generated yet.
type aiInsightDTO struct {
	Enabled bool            `json:"enabled"`
	Insight *aiInsightEntry `json:"insight"`
}

type aiInsightEntry struct {
	ID           uuid.UUID  `json:"id"`
	Kind         string     `json:"kind"`
	Status       string     `json:"status"` // pending | completed | failed
	Content      *string    `json:"content"`
	Error        *string    `json:"error"`
	Model        string     `json:"model"`
	InputTokens  *int32     `json:"inputTokens"`
	OutputTokens *int32     `json:"outputTokens"`
	LatencyMs    *int32     `json:"latencyMs"`
	CreatedAt    time.Time  `json:"createdAt"`
	CompletedAt  *time.Time `json:"completedAt"`
}

func (s *Server) writeInsight(w http.ResponseWriter, r *http.Request, status int, p db.LatestAIInsightParams) {
	out := aiInsightDTO{Enabled: s.ai.Enabled()}
	row, err := s.q.LatestAIInsight(r.Context(), p)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
	case err != nil:
		s.fail(w, r, err)
		return
	default:
		out.Insight = &aiInsightEntry{
			ID: row.ID, Kind: row.Kind, Status: row.Status, Content: row.Content, Error: row.Error, Model: row.Model,
			InputTokens: row.InputTokens, OutputTokens: row.OutputTokens, LatencyMs: row.LatencyMs,
			CreatedAt: row.CreatedAt, CompletedAt: row.CompletedAt,
		}
	}
	writeJSON(w, status, out)
}

func (s *Server) aiDisabled(w http.ResponseWriter) {
	writeError(w, http.StatusServiceUnavailable, "ai_disabled", ai.ErrDisabled.Error())
}

// GET /incidents/{id}/ai-summary
func (s *Server) handleGetIncidentSummary(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	s.writeInsight(w, r, http.StatusOK, db.LatestAIInsightParams{OrganizationID: me(r).OrgID, Kind: ai.KindIncidentSummary, SubjectID: &id})
}

// POST /incidents/{id}/ai-summary: (re)generate. The worker picks the job up within seconds.
func (s *Server) handleQueueIncidentSummary(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	if !s.ai.Enabled() {
		s.aiDisabled(w)
		return
	}
	org := me(r).OrgID
	inc, err := s.q.GetIncident(r.Context(), db.GetIncidentParams{OrganizationID: org, ID: id})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.ai.QueueIncidentSummary(r.Context(), org, inc.ProjectID, inc.ID); err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeInsight(w, r, http.StatusAccepted, db.LatestAIInsightParams{OrganizationID: org, Kind: ai.KindIncidentSummary, SubjectID: &id})
}

type routeTipsInput struct {
	ProjectID uuid.UUID `json:"projectId"`
	Method    string    `json:"method"`
	Route     string    `json:"route"`
}

// GET /performance/tips?projectId=&method=&route=
func (s *Server) handleGetRouteTips(w http.ResponseWriter, r *http.Request) {
	projectID, err := queryUUID(r, "projectId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	route := strings.TrimSpace(r.URL.Query().Get("route"))
	if projectID == nil || route == "" {
		s.fail(w, r, badRequest("projectId and route are required"))
		return
	}
	key := ai.RouteKey(strings.ToUpper(r.URL.Query().Get("method")), route)
	s.writeInsight(w, r, http.StatusOK, db.LatestAIInsightParams{OrganizationID: me(r).OrgID, Kind: ai.KindRouteTips, ProjectID: projectID, SubjectKey: &key})
}

// POST /performance/tips {projectId, method, route}
func (s *Server) handleQueueRouteTips(w http.ResponseWriter, r *http.Request) {
	var in routeTipsInput
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	in.Method, in.Route = strings.ToUpper(strings.TrimSpace(in.Method)), strings.TrimSpace(in.Route)
	if in.ProjectID == uuid.Nil || in.Route == "" || len(in.Route) > 500 {
		s.fail(w, r, badRequest("projectId and route are required"))
		return
	}
	if !s.ai.Enabled() {
		s.aiDisabled(w)
		return
	}
	org := me(r).OrgID
	if _, err := s.q.GetProject(r.Context(), db.GetProjectParams{OrganizationID: org, ID: in.ProjectID}); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.ai.QueueRouteTips(r.Context(), org, in.ProjectID, in.Method, in.Route); err != nil {
		s.fail(w, r, err)
		return
	}
	key := ai.RouteKey(in.Method, in.Route)
	s.writeInsight(w, r, http.StatusAccepted, db.LatestAIInsightParams{OrganizationID: org, Kind: ai.KindRouteTips, ProjectID: &in.ProjectID, SubjectKey: &key})
}
