package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
)

// errorGroupDTO mirrors the frontend ErrorGroup type.
type errorGroupDTO struct {
	ID            uuid.UUID       `json:"id"`
	OrgID         uuid.UUID       `json:"orgId"`
	ProjectID     uuid.UUID       `json:"projectId"`
	ProjectName   string          `json:"projectName"`
	Environment   string          `json:"environment"`
	Message       string          `json:"message"`
	ExceptionType string          `json:"exceptionType"`
	Culprit       string          `json:"culprit"`
	Level         string          `json:"level"`
	Occurrences   int64           `json:"occurrences"`
	UsersAffected int64           `json:"usersAffected"`
	FirstSeenAt   time.Time       `json:"firstSeenAt"`
	LastSeenAt    time.Time       `json:"lastSeenAt"`
	FirstRelease  *string         `json:"firstRelease"`
	LastRelease   *string         `json:"lastRelease"`
	Status        string          `json:"status"`
	AssignedTo    *uuid.UUID      `json:"assignedTo"`
	AssigneeName  *string         `json:"assigneeName"`
	StackTrace    string          `json:"stackTrace"`
	Frames        json.RawMessage `json:"frames"`
	Request       errorRequestDTO `json:"request"`
}

type errorRequestDTO struct {
	Method    string            `json:"method"`
	URL       string            `json:"url"`
	Headers   map[string]string `json:"headers"`
	UserAgent string            `json:"userAgent,omitempty"`
}

// lastEvent is the shape ingest writes into error_groups.last_event.
type lastEvent struct {
	StackTrace string          `json:"stackTrace"`
	Frames     json.RawMessage `json:"frames"`
	Request    errorRequestDTO `json:"request"`
}

func toErrorGroupDTO(g db.ListErrorGroupsRow) errorGroupDTO {
	var le lastEvent
	_ = json.Unmarshal(g.LastEvent, &le)
	if le.Request.Headers == nil {
		le.Request.Headers = map[string]string{}
	}
	if len(le.Frames) == 0 || string(le.Frames) == "null" {
		le.Frames = json.RawMessage("[]")
	}
	return errorGroupDTO{
		ID: g.ID, OrgID: g.OrganizationID, ProjectID: g.ProjectID, ProjectName: g.ProjectName,
		Environment: g.Environment, Message: g.Message, ExceptionType: g.ExceptionType, Culprit: g.Culprit,
		Level: g.Level, Occurrences: g.EventCount, UsersAffected: g.UserCount,
		FirstSeenAt: g.FirstSeenAt, LastSeenAt: g.LastSeenAt, FirstRelease: g.FirstRelease, LastRelease: g.LastRelease,
		Status: g.Status, AssignedTo: g.AssignedTo, AssigneeName: g.AssigneeName,
		StackTrace: le.StackTrace, Frames: le.Frames, Request: le.Request,
	}
}

// GET /errors?projectId=&status=&limit=
func (s *Server) handleListErrors(w http.ResponseWriter, r *http.Request) {
	projectID, err := queryUUID(r, "projectId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	rows, err := s.q.ListErrorGroups(r.Context(), db.ListErrorGroupsParams{
		OrganizationID: me(r).OrgID, ProjectID: projectID, Status: queryStr(r, "status"), MaxRows: int32(queryLimit(r, 100, 500)),
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]errorGroupDTO, len(rows))
	for i, g := range rows {
		out[i] = toErrorGroupDTO(g)
	}
	writeJSON(w, http.StatusOK, out)
}

// GET /errors/{id}
func (s *Server) handleGetError(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	g, err := s.q.GetErrorGroup(r.Context(), db.GetErrorGroupParams{OrganizationID: me(r).OrgID, ID: id})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, toErrorGroupDTO(db.ListErrorGroupsRow(g)))
}

// GET /errors/{id}/events?limit=: latest occurrences (frontend ErrorEvent plus details).
func (s *Server) handleErrorEvents(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	org := me(r).OrgID
	if _, err := s.q.GetErrorGroup(r.Context(), db.GetErrorGroupParams{OrganizationID: org, ID: id}); err != nil {
		s.fail(w, r, err)
		return
	}
	events, err := s.store.ErrorEvents(r.Context(), org, id, queryLimit(r, 50, 500))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	type eventDTO struct {
		ID        uuid.UUID       `json:"id"`
		GroupID   uuid.UUID       `json:"groupId"`
		Timestamp time.Time       `json:"timestamp"`
		Release   string          `json:"release"`
		User      string          `json:"user"`
		Browser   string          `json:"browser"`
		Message   string          `json:"message"`
		TraceID   *string         `json:"traceId"`
		Frames    json.RawMessage `json:"frames"`
		Context   json.RawMessage `json:"context"`
	}
	out := make([]eventDTO, len(events))
	for i, e := range events {
		var c struct {
			Context struct {
				Browser string `json:"browser"`
			} `json:"context"`
		}
		_ = json.Unmarshal(e.Context, &c)
		out[i] = eventDTO{ID: e.ID, GroupID: e.ErrorGroupID, Timestamp: e.Ts, Release: deref(e.Release),
			User: deref(e.UserID), Browser: c.Context.Browser, Message: e.Message, TraceID: e.TraceID,
			Frames: e.Stacktrace, Context: e.Context}
	}
	writeJSON(w, http.StatusOK, out)
}

// GET /errors/{id}/timeseries?range=: occurrences per bucket → [{timestamp, occurrences}]
func (s *Server) handleErrorTimeSeries(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	org := me(r).OrgID
	if _, err := s.q.GetErrorGroup(r.Context(), db.GetErrorGroupParams{OrganizationID: org, ID: id}); err != nil {
		s.fail(w, r, err)
		return
	}
	since, bucket := timeRange(r)
	points, err := s.store.ErrorEventSeries(r.Context(), org, id, since, bucket)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]map[string]any, len(points))
	for i, p := range points {
		out[i] = map[string]any{"timestamp": p.Ts, "occurrences": p.Count}
	}
	writeJSON(w, http.StatusOK, out)
}

// POST /errors/{id}/resolve | /ignore | /unresolve
func (s *Server) handleSetErrorStatus(status string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := urlUUID(w, r, "id")
		if !ok {
			return
		}
		p := me(r)
		n, err := s.q.SetErrorGroupStatus(r.Context(), db.SetErrorGroupStatusParams{
			OrganizationID: p.OrgID, ID: id, Status: status, ActorID: &p.UserID,
		})
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if n == 0 {
			notFound(w, "error")
			return
		}
		s.audit(r, "error_group."+status, "error_group", &id, nil)
		s.respondErrorGroup(w, r, id)
	}
}

// POST /errors/{id}/assign {userId}: null unassigns.
func (s *Server) handleAssignError(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	var in struct {
		UserID *uuid.UUID `json:"userId"`
	}
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	p := me(r)
	if in.UserID != nil {
		_, err := s.q.GetMembership(r.Context(), db.GetMembershipParams{OrganizationID: p.OrgID, UserID: *in.UserID})
		if errors.Is(err, pgx.ErrNoRows) {
			s.fail(w, r, badRequest("userId is not a member of this organization"))
			return
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
	}
	n, err := s.q.AssignErrorGroup(r.Context(), db.AssignErrorGroupParams{OrganizationID: p.OrgID, ID: id, AssignedTo: in.UserID})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if n == 0 {
		notFound(w, "error")
		return
	}
	s.audit(r, "error_group.assigned", "error_group", &id, map[string]any{"user_id": in.UserID})
	s.respondErrorGroup(w, r, id)
}

func (s *Server) respondErrorGroup(w http.ResponseWriter, r *http.Request, id uuid.UUID) {
	g, err := s.q.GetErrorGroup(r.Context(), db.GetErrorGroupParams{OrganizationID: me(r).OrgID, ID: id})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, toErrorGroupDTO(db.ListErrorGroupsRow(g)))
}
