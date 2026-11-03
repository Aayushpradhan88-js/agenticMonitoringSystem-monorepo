package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"math"
	"net/http"

	"github.com/google/uuid"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
)

// slowRouteDTO mirrors the frontend SlowRoute type.
type slowRouteDTO struct {
	ID           string    `json:"id"`
	OrgID        uuid.UUID `json:"orgId"`
	ProjectID    uuid.UUID `json:"projectId"`
	ProjectName  string    `json:"projectName"`
	Method       string    `json:"method"`
	Route        string    `json:"route"`
	RequestCount int64     `json:"requestCount"`
	P50          float64   `json:"p50"`
	P95          float64   `json:"p95"`
	P99          float64   `json:"p99"`
	ErrorRate    float64   `json:"errorRate"` // percent
}

// slowQueryDTO mirrors the frontend SlowQuery type.
type slowQueryDTO struct {
	ID          string    `json:"id"`
	OrgID       uuid.UUID `json:"orgId"`
	ProjectID   uuid.UUID `json:"projectId"`
	ProjectName string    `json:"projectName"`
	DBSystem    string    `json:"dbSystem"`
	Query       string    `json:"query"`
	AvgDuration float64   `json:"avgDuration"`
	MaxDuration float64   `json:"maxDuration"`
	Count       int64     `json:"count"`
	Route       string    `json:"route"`
}

// projectNames maps project ids to names for rows that come from telemetry.
func (s *Server) projectNames(r *http.Request) (map[uuid.UUID]string, error) {
	projects, err := s.q.ListProjects(r.Context(), me(r).OrgID)
	if err != nil {
		return nil, err
	}
	m := make(map[uuid.UUID]string, len(projects))
	for _, p := range projects {
		m[p.ID] = p.Name
	}
	return m, nil
}

// stableID gives telemetry aggregates (which have no row id) a deterministic id.
func stableID(parts ...string) string {
	h := sha256.New()
	for _, p := range parts {
		h.Write([]byte(p))
		h.Write([]byte{0})
	}
	return hex.EncodeToString(h.Sum(nil))[:16]
}

// GET /performance/routes?projectId=&range=&limit=: slowest routes by p95.
func (s *Server) handleSlowRoutes(w http.ResponseWriter, r *http.Request) {
	projectID, err := queryUUID(r, "projectId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	since, _ := timeRange(r)
	org := me(r).OrgID
	routes, err := s.store.SlowRoutes(r.Context(), org, projectID, since, queryLimit(r, 50, 500))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	names, err := s.projectNames(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]slowRouteDTO, 0, len(routes))
	for _, rt := range routes {
		name, ok := names[rt.ProjectID]
		if !ok {
			continue // deleted project
		}
		out = append(out, slowRouteDTO{
			ID: stableID(rt.ProjectID.String(), rt.Method, rt.Route), OrgID: org, ProjectID: rt.ProjectID, ProjectName: name,
			Method: rt.Method, Route: rt.Route, RequestCount: rt.Requests,
			P50: round(rt.P50), P95: round(rt.P95), P99: round(rt.P99),
			ErrorRate: round(100 * float64(rt.Errors) / float64(max(rt.Requests, 1))),
		})
	}
	writeJSON(w, http.StatusOK, out)
}

// GET /performance/queries?projectId=&range=&limit=: slowest DB statements by average duration.
func (s *Server) handleSlowQueries(w http.ResponseWriter, r *http.Request) {
	projectID, err := queryUUID(r, "projectId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	since, _ := timeRange(r)
	org := me(r).OrgID
	queries, err := s.store.SlowQueries(r.Context(), org, projectID, since, queryLimit(r, 50, 500))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	names, err := s.projectNames(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]slowQueryDTO, 0, len(queries))
	for _, q := range queries {
		name, ok := names[q.ProjectID]
		if !ok {
			continue
		}
		out = append(out, slowQueryDTO{
			ID: stableID(q.ProjectID.String(), q.Statement), OrgID: org, ProjectID: q.ProjectID, ProjectName: name,
			DBSystem: q.DBSystem, Query: q.Statement, AvgDuration: round(q.AvgMs), MaxDuration: round(q.MaxMs),
			Count: q.Count, Route: q.Route,
		})
	}
	writeJSON(w, http.StatusOK, out)
}

// GET /performance/timeseries?projectId=&range= → [{timestamp, responseTime, p95, throughput, errorRate}]
func (s *Server) handlePerformanceTimeSeries(w http.ResponseWriter, r *http.Request) {
	projectID, err := queryUUID(r, "projectId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	since, bucket := timeRange(r)
	points, err := s.store.RequestSeries(r.Context(), me(r).OrgID, projectID, since, bucket)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]map[string]any, len(points))
	for i, p := range points {
		out[i] = map[string]any{
			"timestamp": p.Ts, "responseTime": round(p.AvgMs), "p95": round(p.P95Ms),
			"throughput": p.Requests, "errorRate": round(100 * float64(p.Errors) / float64(max(p.Requests, 1))),
		}
	}
	writeJSON(w, http.StatusOK, out)
}

// GET /overview?projectId=: the dashboard home counters.
func (s *Server) handleOverview(w http.ResponseWriter, r *http.Request) {
	projectID, err := queryUUID(r, "projectId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	org := me(r).OrgID
	counts, err := s.q.CountMonitorsByStatus(r.Context(), db.CountMonitorsByStatusParams{OrganizationID: org, ProjectID: projectID})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	open, err := s.q.CountOpenIncidents(r.Context(), db.CountOpenIncidentsParams{OrganizationID: org, ProjectID: projectID})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	unresolved, err := s.q.CountUnresolvedErrorGroups(r.Context(), db.CountUnresolvedErrorGroupsParams{OrganizationID: org, ProjectID: projectID})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"totalMonitors": counts.Total, "upMonitors": counts.Up, "downMonitors": counts.Down,
		"slowMonitors": counts.Slow, "pausedMonitors": counts.Paused,
		"openIncidents": open, "unresolvedErrors": unresolved,
	})
}

func round(v float64) float64 { return math.Round(v*100) / 100 }
