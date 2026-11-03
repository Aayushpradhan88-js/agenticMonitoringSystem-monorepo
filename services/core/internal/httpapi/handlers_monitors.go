package httpapi

import (
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/auth"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/monitor"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/telemetry"
)

// monitorDTO mirrors the frontend Monitor type, plus the fields the edit form needs.
type monitorDTO struct {
	ID                 uuid.UUID        `json:"id"`
	OrgID              uuid.UUID        `json:"orgId"`
	ProjectID          uuid.UUID        `json:"projectId"`
	ProjectName        string           `json:"projectName"`
	Name               string           `json:"name"`
	Type               string           `json:"type"`
	URL                string           `json:"url"`
	Method             string           `json:"method"`
	IntervalSeconds    int32            `json:"intervalSeconds"`
	IntervalMinutes    float64          `json:"intervalMinutes"`
	TimeoutSeconds     float64          `json:"timeoutSeconds"`
	ExpectedStatusCode int32            `json:"expectedStatusCode"`
	SlowThresholdMs    int32            `json:"slowThresholdMs"`
	Keyword            *string          `json:"keyword"`
	Body               *string          `json:"body"`
	Headers            []monitor.Header `json:"headers"`
	Config             rawJSONField     `json:"config"`
	Status             string           `json:"status"` // up | slow | down | pending | paused
	IsPaused           bool             `json:"isPaused"`
	Uptime30d          *float64         `json:"uptime30d"`
	Uptime7d           *float64         `json:"uptime7d"`
	Uptime24h          *float64         `json:"uptime24h"`
	AvgResponseTime    *float64         `json:"avgResponseTime"`
	LastResponseMs     *int32           `json:"lastResponseMs"`
	SSLExpiryDays      *int             `json:"sslExpiryDays"`
	LastCheckedAt      *time.Time       `json:"lastCheckedAt"`
	LastStatusChangeAt *time.Time       `json:"lastStatusChangeAt"`
	HeartbeatURL       *string          `json:"heartbeatUrl"`
	CreatedAt          time.Time        `json:"createdAt"`
}

func (s *Server) toMonitorDTO(m db.Monitor, projectName string, stats telemetry.MonitorStats) monitorDTO {
	headers := []monitor.Header{}
	_ = json.Unmarshal(m.Headers, &headers)
	status := m.Status
	if m.IsPaused {
		status = "paused"
	}
	d := monitorDTO{
		ID: m.ID, OrgID: m.OrganizationID, ProjectID: m.ProjectID, ProjectName: projectName, Name: m.Name,
		Type: m.Type, URL: deref(m.Url), Method: m.Method,
		IntervalSeconds: m.IntervalSeconds, IntervalMinutes: float64(m.IntervalSeconds) / 60,
		TimeoutSeconds: float64(m.TimeoutMs) / 1000, ExpectedStatusCode: m.ExpectedStatusCode,
		SlowThresholdMs: m.SlowThresholdMs, Keyword: m.Keyword, Body: m.Body, Headers: headers,
		Config: rawJSONField(m.Config), Status: status, IsPaused: m.IsPaused,
		Uptime30d: round2(stats.Uptime30d), Uptime7d: round2(stats.Uptime7d), Uptime24h: round2(stats.Uptime24h),
		AvgResponseTime: round2(stats.AvgResponseMs24), LastResponseMs: m.LastResponseMs,
		LastCheckedAt: m.LastCheckedAt, LastStatusChangeAt: m.LastStatusChangeAt, CreatedAt: m.CreatedAt,
	}
	if m.SslExpiresAt != nil {
		days := int(math.Floor(time.Until(*m.SslExpiresAt).Hours() / 24))
		d.SSLExpiryDays = &days
	}
	if m.Type == "heartbeat" && m.HeartbeatToken != nil {
		d.HeartbeatURL = ptr(strings.TrimRight(s.cfg.PublicAPIURL, "/") + "/hb/" + *m.HeartbeatToken)
	}
	return d
}

func round2(v *float64) *float64 {
	if v == nil {
		return nil
	}
	r := math.Round(*v*100) / 100
	return &r
}

// GET /monitors?projectId=&status=
func (s *Server) handleListMonitors(w http.ResponseWriter, r *http.Request) {
	projectID, err := queryUUID(r, "projectId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	org := me(r).OrgID
	rows, err := s.q.ListMonitors(r.Context(), db.ListMonitorsParams{OrganizationID: org, ProjectID: projectID, Status: queryStr(r, "status")})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	ids := make([]uuid.UUID, len(rows))
	for i, m := range rows {
		ids[i] = m.ID
	}
	stats, err := s.store.MonitorStats(r.Context(), org, ids)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]monitorDTO, len(rows))
	for i, m := range rows {
		out[i] = s.toMonitorDTO(monitorFromList(m), m.ProjectName, stats[m.ID])
	}
	writeJSON(w, http.StatusOK, out)
}

// GET /monitors/{id}
func (s *Server) handleGetMonitor(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	dto, err := s.loadMonitorDTO(r, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, dto)
}

func (s *Server) loadMonitorDTO(r *http.Request, id uuid.UUID) (monitorDTO, error) {
	org := me(r).OrgID
	m, err := s.q.GetMonitor(r.Context(), db.GetMonitorParams{OrganizationID: org, ID: id})
	if err != nil {
		return monitorDTO{}, err
	}
	stats, err := s.store.MonitorStats(r.Context(), org, []uuid.UUID{id})
	if err != nil {
		return monitorDTO{}, err
	}
	return s.toMonitorDTO(monitorFromGet(m), m.ProjectName, stats[id]), nil
}

// monitorInput is the create/update body. Interval and timeout can be given in
// either unit (the frontend uses minutes and seconds).
type monitorInput struct {
	ProjectID          *uuid.UUID        `json:"projectId"`
	Name               *string           `json:"name"`
	Type               *string           `json:"type"`
	URL                *string           `json:"url"`
	Method             *string           `json:"method"`
	Headers            *[]monitor.Header `json:"headers"`
	Body               *string           `json:"body"`
	Keyword            *string           `json:"keyword"`
	ExpectedStatusCode *int32            `json:"expectedStatusCode"`
	IntervalSeconds    *int32            `json:"intervalSeconds"`
	IntervalMinutes    *float64          `json:"intervalMinutes"`
	TimeoutMs          *int32            `json:"timeoutMs"`
	TimeoutSeconds     *float64          `json:"timeoutSeconds"`
	SlowThresholdMs    *int32            `json:"slowThresholdMs"`
	Config             json.RawMessage   `json:"config"`
	AlertRuleID        *string           `json:"alertRuleId"` // accepted for frontend compatibility; rules link to monitors, not the reverse
}

// normalize converts units, trims strings and validates ranges. typ is the monitor type
// after the change (needed to know which fields are required).
func (in *monitorInput) normalize(typ string, creating bool) error {
	in.Name, in.URL, in.Keyword = trimPtr(in.Name), trimPtr(in.URL), trimPtr(in.Keyword)
	if in.IntervalSeconds == nil && in.IntervalMinutes != nil {
		in.IntervalSeconds = ptr(int32(math.Round(*in.IntervalMinutes * 60)))
	}
	if in.TimeoutMs == nil && in.TimeoutSeconds != nil {
		in.TimeoutMs = ptr(int32(math.Round(*in.TimeoutSeconds * 1000)))
	}
	if in.Method != nil {
		in.Method = ptr(strings.ToUpper(*in.Method))
		switch *in.Method {
		case "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD":
		default:
			return badRequest("method must be GET, POST, PUT, PATCH, DELETE or HEAD")
		}
	}
	switch typ {
	case "http", "keyword", "ssl", "heartbeat":
	default:
		return badRequest("type must be http, keyword, ssl or heartbeat")
	}
	if creating && in.Name == nil {
		return badRequest("name is required")
	}
	if in.URL != nil {
		u, err := url.Parse(*in.URL)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return badRequest("url must be an absolute http(s) URL")
		}
	} else if creating && typ != "heartbeat" {
		return badRequest("url is required for %s monitors", typ)
	}
	if creating && typ == "keyword" && in.Keyword == nil {
		return badRequest("keyword is required for keyword monitors")
	}
	if v := in.IntervalSeconds; v != nil && (*v < 30 || *v > 86400) {
		return badRequest("interval must be between 30 seconds and 24 hours")
	}
	if v := in.TimeoutMs; v != nil && (*v < 1000 || *v > 60000) {
		return badRequest("timeout must be between 1 and 60 seconds")
	}
	if v := in.ExpectedStatusCode; v != nil && (*v < 100 || *v > 599) {
		return badRequest("expectedStatusCode must be between 100 and 599")
	}
	if v := in.SlowThresholdMs; v != nil && *v <= 0 {
		return badRequest("slowThresholdMs must be positive")
	}
	if len(in.Config) > 0 {
		var obj map[string]any
		if err := json.Unmarshal(in.Config, &obj); err != nil {
			return badRequest("config must be a JSON object")
		}
	}
	return nil
}

// POST /monitors
func (s *Server) handleCreateMonitor(w http.ResponseWriter, r *http.Request) {
	var in monitorInput
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	typ := firstNonEmpty(deref(in.Type), "http")
	if in.Keyword != nil && strings.TrimSpace(*in.Keyword) != "" && in.Type == nil {
		typ = "keyword" // the frontend form has no type selector; a keyword makes it a keyword monitor
	}
	if err := in.normalize(typ, true); err != nil {
		s.fail(w, r, err)
		return
	}
	if in.ProjectID == nil {
		s.fail(w, r, badRequest("projectId is required"))
		return
	}
	p := me(r)
	if _, err := s.q.GetProject(r.Context(), db.GetProjectParams{OrganizationID: p.OrgID, ID: *in.ProjectID}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			s.fail(w, r, badRequest("projectId does not match a project"))
			return
		}
		s.fail(w, r, err)
		return
	}
	headers := []byte("[]")
	if in.Headers != nil {
		headers, _ = json.Marshal(*in.Headers)
	}
	config := []byte("{}")
	if len(in.Config) > 0 {
		config = in.Config
	}
	var hbToken *string
	if typ == "heartbeat" {
		hbToken = ptr(auth.NewToken())
		in.URL = nil
	}
	id, _ := uuid.NewV7()
	m, err := s.q.CreateMonitor(r.Context(), db.CreateMonitorParams{
		ID: id, OrganizationID: p.OrgID, ProjectID: *in.ProjectID, Name: *in.Name, Type: typ, Url: in.URL,
		Method: firstNonEmpty(deref(in.Method), "GET"), Headers: headers, Body: in.Body, Keyword: in.Keyword,
		ExpectedStatusCode: valueOr(in.ExpectedStatusCode, 200), IntervalSeconds: valueOr(in.IntervalSeconds, 60),
		TimeoutMs: valueOr(in.TimeoutMs, 10000), SlowThresholdMs: valueOr(in.SlowThresholdMs, 2000),
		Config: config, HeartbeatToken: hbToken, CreatedBy: &p.UserID,
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.audit(r, "monitor.created", "monitor", &m.ID, map[string]any{"name": m.Name, "type": m.Type, "url": m.Url})
	dto, err := s.loadMonitorDTO(r, m.ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, dto)
}

// PATCH /monitors/{id}. The monitor type cannot change; create a new monitor instead.
func (s *Server) handleUpdateMonitor(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	var in monitorInput
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	org := me(r).OrgID
	cur, err := s.q.GetMonitor(r.Context(), db.GetMonitorParams{OrganizationID: org, ID: id})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if in.Type != nil && *in.Type != cur.Type {
		s.fail(w, r, badRequest("the monitor type cannot be changed"))
		return
	}
	if in.ProjectID != nil && *in.ProjectID != cur.ProjectID {
		s.fail(w, r, badRequest("a monitor cannot be moved to another project"))
		return
	}
	if err := in.normalize(cur.Type, false); err != nil {
		s.fail(w, r, err)
		return
	}
	var headers []byte
	if in.Headers != nil {
		headers, _ = json.Marshal(*in.Headers)
	}
	var config []byte
	if len(in.Config) > 0 {
		config = in.Config
	}
	if cur.Type == "heartbeat" {
		in.URL = nil
	}
	if _, err := s.q.UpdateMonitor(r.Context(), db.UpdateMonitorParams{
		OrganizationID: org, ID: id, Name: in.Name, Url: in.URL, Method: in.Method, Headers: headers,
		Body: in.Body, Keyword: in.Keyword, ExpectedStatusCode: in.ExpectedStatusCode,
		IntervalSeconds: in.IntervalSeconds, TimeoutMs: in.TimeoutMs, SlowThresholdMs: in.SlowThresholdMs, Config: config,
	}); err != nil {
		s.fail(w, r, err)
		return
	}
	s.audit(r, "monitor.updated", "monitor", &id, in)
	dto, err := s.loadMonitorDTO(r, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, dto)
}

// DELETE /monitors/{id} (soft delete)
func (s *Server) handleDeleteMonitor(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	n, err := s.q.SoftDeleteMonitor(r.Context(), db.SoftDeleteMonitorParams{OrganizationID: me(r).OrgID, ID: id})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if n == 0 {
		notFound(w, "monitor")
		return
	}
	s.audit(r, "monitor.deleted", "monitor", &id, nil)
	noContent(w)
}

// POST /monitors/{id}/pause and /resume
func (s *Server) handlePauseMonitor(paused bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := urlUUID(w, r, "id")
		if !ok {
			return
		}
		n, err := s.q.SetMonitorPaused(r.Context(), db.SetMonitorPausedParams{OrganizationID: me(r).OrgID, ID: id, IsPaused: paused})
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if n == 0 {
			notFound(w, "monitor")
			return
		}
		action := "monitor.resumed"
		if paused {
			action = "monitor.paused"
		}
		s.audit(r, action, "monitor", &id, nil)
		dto, err := s.loadMonitorDTO(r, id)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, dto)
	}
}

// checkDTO mirrors the frontend Check type.
type checkDTO struct {
	ID           uuid.UUID `json:"id"`
	MonitorID    uuid.UUID `json:"monitorId"`
	Timestamp    time.Time `json:"timestamp"`
	Status       string    `json:"status"`
	ResponseTime *int32    `json:"responseTime"`
	StatusCode   *int32    `json:"statusCode"`
	ErrorMessage *string   `json:"errorMessage"`
}

// GET /monitors/{id}/checks?limit=
func (s *Server) handleMonitorChecks(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	org := me(r).OrgID
	if _, err := s.q.GetMonitor(r.Context(), db.GetMonitorParams{OrganizationID: org, ID: id}); err != nil {
		s.fail(w, r, err)
		return
	}
	checks, err := s.store.RecentChecks(r.Context(), org, id, queryLimit(r, 50, 500))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]checkDTO, len(checks))
	for i, c := range checks {
		out[i] = checkDTO{ID: c.ID, MonitorID: c.MonitorID, Timestamp: c.Ts, Status: c.Status,
			ResponseTime: c.ResponseMs, StatusCode: c.StatusCode, ErrorMessage: c.Error}
	}
	writeJSON(w, http.StatusOK, out)
}

// GET /monitors/{id}/timeseries?range=24h → [{timestamp, responseTime, maxResponseTime, uptime}]
func (s *Server) handleMonitorTimeSeries(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	org := me(r).OrgID
	if _, err := s.q.GetMonitor(r.Context(), db.GetMonitorParams{OrganizationID: org, ID: id}); err != nil {
		s.fail(w, r, err)
		return
	}
	since, bucket := timeRange(r)
	points, err := s.store.MonitorResponseSeries(r.Context(), org, id, since, bucket)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]map[string]any, len(points))
	for i, p := range points {
		uptime := 100 * float64(p.Checks-p.DownChecks) / float64(max(p.Checks, 1))
		out[i] = map[string]any{
			"timestamp": p.Ts, "responseTime": round2(p.AvgMs), "maxResponseTime": round2(p.MaxMs),
			"uptime": math.Round(uptime*100) / 100, "checks": p.Checks,
		}
	}
	writeJSON(w, http.StatusOK, out)
}

// GET|POST /hb/{token}: a heartbeat ping marks the monitor up.
func (s *Server) handleHeartbeat(w http.ResponseWriter, r *http.Request) {
	s.heartbeat(w, r, monitor.Result{Status: "up"})
}

// GET|POST /hb/{token}/fail: the job reports its own failure, marking the monitor down now.
func (s *Server) handleHeartbeatFail(w http.ResponseWriter, r *http.Request) {
	s.heartbeat(w, r, monitor.Result{Status: "down", Error: "job reported failure"})
}

func (s *Server) heartbeat(w http.ResponseWriter, r *http.Request, res monitor.Result) {
	token := chi.URLParam(r, "token")
	m, err := s.q.GetMonitorByHeartbeatToken(r.Context(), &token)
	if errors.Is(err, pgx.ErrNoRows) {
		notFound(w, "heartbeat")
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if m.IsPaused {
		writeJSON(w, http.StatusOK, map[string]string{"status": "paused"})
		return
	}
	monitor.Apply(r.Context(), s.pool, s.store, s.incidents, s.log, m, res)
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func valueOr[T any](p *T, def T) T {
	if p == nil {
		return def
	}
	return *p
}

func monitorFromList(m db.ListMonitorsRow) db.Monitor {
	return db.Monitor{
		ID: m.ID, OrganizationID: m.OrganizationID, ProjectID: m.ProjectID, Name: m.Name, Type: m.Type, Url: m.Url,
		Method: m.Method, Headers: m.Headers, Body: m.Body, Keyword: m.Keyword, ExpectedStatusCode: m.ExpectedStatusCode,
		IntervalSeconds: m.IntervalSeconds, TimeoutMs: m.TimeoutMs, SlowThresholdMs: m.SlowThresholdMs, Config: m.Config,
		HeartbeatToken: m.HeartbeatToken, IsPaused: m.IsPaused, Status: m.Status, LastCheckedAt: m.LastCheckedAt,
		LastStatusChangeAt: m.LastStatusChangeAt, LastResponseMs: m.LastResponseMs, SslExpiresAt: m.SslExpiresAt,
		CreatedBy: m.CreatedBy, CreatedAt: m.CreatedAt, UpdatedAt: m.UpdatedAt, DeletedAt: m.DeletedAt,
	}
}

func monitorFromGet(m db.GetMonitorRow) db.Monitor {
	return monitorFromList(db.ListMonitorsRow(m))
}
