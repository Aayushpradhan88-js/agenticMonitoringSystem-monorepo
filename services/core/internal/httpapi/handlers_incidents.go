package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/incident"
)

// incidentDTO mirrors the frontend Incident type. status may also be
// "acknowledged", which the UI can treat as open.
type incidentDTO struct {
	ID             uuid.UUID          `json:"id"`
	OrgID          uuid.UUID          `json:"orgId"`
	ProjectID      uuid.UUID          `json:"projectId"`
	ProjectName    string             `json:"projectName"`
	MonitorID      *uuid.UUID         `json:"monitorId"`
	MonitorName    *string            `json:"monitorName"`
	RuleID         *uuid.UUID         `json:"ruleId"`
	RuleName       *string            `json:"ruleName"`
	Title          string             `json:"title"`
	Cause          string             `json:"cause"`
	Severity       string             `json:"severity"`
	Status         string             `json:"status"`
	StartedAt      time.Time          `json:"startedAt"`
	AcknowledgedAt *time.Time         `json:"acknowledgedAt"`
	ResolvedAt     *time.Time         `json:"resolvedAt"`
	AutoResolved   bool               `json:"autoResolved"`
	Duration       string             `json:"duration"`
	Timeline       []incidentEventDTO `json:"timeline"`
}

type incidentEventDTO struct {
	ID          uuid.UUID `json:"id"`
	Type        string    `json:"type"`
	Title       string    `json:"title"`
	Description string    `json:"description"`
	Timestamp   time.Time `json:"timestamp"`
	ActorType   string    `json:"actorType"`
	ActorName   *string   `json:"actorName"`
}

func toIncidentDTO(i db.ListIncidentsRow) incidentDTO {
	return incidentDTO{
		ID: i.ID, OrgID: i.OrganizationID, ProjectID: i.ProjectID, ProjectName: i.ProjectName,
		MonitorID: i.MonitorID, MonitorName: i.MonitorName, RuleID: i.AlertRuleID, RuleName: i.RuleName,
		Title: i.Title, Cause: i.Cause, Severity: i.Severity, Status: i.Status, StartedAt: i.StartedAt,
		AcknowledgedAt: i.AcknowledgedAt, ResolvedAt: i.ResolvedAt,
		AutoResolved: i.Status == "resolved" && i.ResolvedBy == nil,
		Duration:     incident.FormatDuration(i.StartedAt, i.ResolvedAt),
		Timeline:     []incidentEventDTO{},
	}
}

// GET /incidents?projectId=&monitorId=&status=&limit=
func (s *Server) handleListIncidents(w http.ResponseWriter, r *http.Request) {
	projectID, err := queryUUID(r, "projectId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	monitorID, err := queryUUID(r, "monitorId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	rows, err := s.q.ListIncidents(r.Context(), db.ListIncidentsParams{
		OrganizationID: me(r).OrgID, ProjectID: projectID, MonitorID: monitorID,
		Status: queryStr(r, "status"), MaxRows: int32(queryLimit(r, 100, 500)),
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]incidentDTO, len(rows))
	for i, row := range rows {
		out[i] = toIncidentDTO(row)
	}
	writeJSON(w, http.StatusOK, out)
}

// GET /incidents/{id}: with the full timeline.
func (s *Server) handleGetIncident(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	dto, err := s.loadIncident(r, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, dto)
}

func (s *Server) loadIncident(r *http.Request, id uuid.UUID) (incidentDTO, error) {
	org := me(r).OrgID
	row, err := s.q.GetIncident(r.Context(), db.GetIncidentParams{OrganizationID: org, ID: id})
	if err != nil {
		return incidentDTO{}, err
	}
	dto := toIncidentDTO(db.ListIncidentsRow(row))
	events, err := s.q.ListIncidentEvents(r.Context(), db.ListIncidentEventsParams{OrganizationID: org, IncidentID: id})
	if err != nil {
		return incidentDTO{}, err
	}
	for _, e := range events {
		dto.Timeline = append(dto.Timeline, incidentEventDTO{
			ID: e.ID, Type: e.Type, Title: e.Title, Description: e.Description, Timestamp: e.CreatedAt,
			ActorType: e.ActorType, ActorName: e.ActorName,
		})
	}
	return dto, nil
}

// POST /incidents/{id}/acknowledge
func (s *Server) handleAcknowledgeIncident(w http.ResponseWriter, r *http.Request) {
	s.incidentAction(w, r, "incident.acknowledged", s.incidents.Acknowledge, "only open incidents can be acknowledged")
}

// POST /incidents/{id}/resolve
func (s *Server) handleResolveIncident(w http.ResponseWriter, r *http.Request) {
	s.incidentAction(w, r, "incident.resolved", s.incidents.Resolve, "this incident is already resolved")
}

func (s *Server) incidentAction(w http.ResponseWriter, r *http.Request, action string,
	fn func(ctx context.Context, orgID, id uuid.UUID, actor incident.Actor) (db.Incident, error), conflictMsg string) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	p := me(r)
	if _, err := s.q.GetIncident(r.Context(), db.GetIncidentParams{OrganizationID: p.OrgID, ID: id}); err != nil {
		s.fail(w, r, err)
		return
	}
	_, err := fn(r.Context(), p.OrgID, id, incident.Actor{Type: "user", UserID: &p.UserID})
	if errors.Is(err, incident.ErrNotFound) {
		writeError(w, http.StatusConflict, "invalid_state", conflictMsg)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.audit(r, action, "incident", &id, nil)
	dto, err := s.loadIncident(r, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, dto)
}

// POST /incidents/{id}/comments {body}
func (s *Server) handleCommentIncident(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	var in struct {
		Body string `json:"body"`
	}
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	in.Body = strings.TrimSpace(in.Body)
	if in.Body == "" || len(in.Body) > 10000 {
		s.fail(w, r, badRequest("body is required (max 10000 characters)"))
		return
	}
	p := me(r)
	row, err := s.q.GetIncident(r.Context(), db.GetIncidentParams{OrganizationID: p.OrgID, ID: id})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	inc := db.Incident{ID: row.ID, OrganizationID: row.OrganizationID}
	if err := s.incidents.Comment(r.Context(), inc, incident.Actor{Type: "user", UserID: &p.UserID}, in.Body); err != nil {
		s.fail(w, r, err)
		return
	}
	dto, err := s.loadIncident(r, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, dto)
}
