package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/alert"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
)

// alertRuleDTO mirrors the frontend AlertRule type. projectId is "all" for org-wide rules.
type alertRuleDTO struct {
	ID              uuid.UUID   `json:"id"`
	OrgID           uuid.UUID   `json:"orgId"`
	ProjectID       string      `json:"projectId"`
	MonitorID       *uuid.UUID  `json:"monitorId"`
	Name            string      `json:"name"`
	Metric          string      `json:"metric"`
	Operator        string      `json:"operator"`
	Threshold       float64     `json:"threshold"`
	Unit            string      `json:"unit"`
	DurationMinutes float64     `json:"durationMinutes"`
	CooldownMinutes float64     `json:"cooldownMinutes"`
	Severity        string      `json:"severity"`
	Channels        []uuid.UUID `json:"channels"`
	Enabled         bool        `json:"enabled"`
	LastTriggeredAt *time.Time  `json:"lastTriggeredAt"`
	CreatedAt       time.Time   `json:"createdAt"`
}

func toAlertRuleDTO(r db.AlertRule, channels []uuid.UUID) alertRuleDTO {
	project := "all"
	if r.ProjectID != nil {
		project = r.ProjectID.String()
	}
	if channels == nil {
		channels = []uuid.UUID{}
	}
	return alertRuleDTO{
		ID: r.ID, OrgID: r.OrganizationID, ProjectID: project, MonitorID: r.MonitorID, Name: r.Name,
		Metric: r.Metric, Operator: r.Operator, Threshold: r.Threshold, Unit: r.Unit,
		DurationMinutes: float64(r.DurationSeconds) / 60, CooldownMinutes: float64(r.CooldownSeconds) / 60,
		Severity: r.Severity, Channels: channels, Enabled: r.IsEnabled, LastTriggeredAt: r.LastTriggeredAt, CreatedAt: r.CreatedAt,
	}
}

// GET /alert-rules?projectId=
func (s *Server) handleListAlertRules(w http.ResponseWriter, r *http.Request) {
	projectID, err := queryUUID(r, "projectId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	rows, err := s.q.ListAlertRules(r.Context(), db.ListAlertRulesParams{OrganizationID: me(r).OrgID, ProjectID: projectID})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]alertRuleDTO, len(rows))
	for i, row := range rows {
		out[i] = toAlertRuleDTO(alertRuleFromList(row), row.ChannelIds)
	}
	writeJSON(w, http.StatusOK, out)
}

// GET /alert-rules/{id}
func (s *Server) handleGetAlertRule(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	s.respondAlertRule(w, r, id, http.StatusOK)
}

func (s *Server) respondAlertRule(w http.ResponseWriter, r *http.Request, id uuid.UUID, status int) {
	row, err := s.q.GetAlertRule(r.Context(), db.GetAlertRuleParams{OrganizationID: me(r).OrgID, ID: id})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, status, toAlertRuleDTO(alertRuleFromList(db.ListAlertRulesRow(row)), row.ChannelIds))
}

// alertRuleInput accepts minutes (frontend) or seconds for duration and cooldown.
type alertRuleInput struct {
	ProjectID       *string      `json:"projectId"` // uuid, "all" or null
	MonitorID       *string      `json:"monitorId"`
	Name            *string      `json:"name"`
	Metric          *string      `json:"metric"`
	Operator        *string      `json:"operator"`
	Threshold       *float64     `json:"threshold"`
	Unit            *string      `json:"unit"`
	DurationMinutes *float64     `json:"durationMinutes"`
	DurationSeconds *int32       `json:"durationSeconds"`
	CooldownMinutes *float64     `json:"cooldownMinutes"`
	CooldownSeconds *int32       `json:"cooldownSeconds"`
	Severity        *string      `json:"severity"`
	Enabled         *bool        `json:"enabled"`
	Channels        *[]uuid.UUID `json:"channels"`
}

func (in *alertRuleInput) normalize() error {
	in.Name = trimPtr(in.Name)
	if in.DurationSeconds == nil && in.DurationMinutes != nil {
		in.DurationSeconds = ptr(int32(*in.DurationMinutes * 60))
	}
	if in.CooldownSeconds == nil && in.CooldownMinutes != nil {
		in.CooldownSeconds = ptr(int32(*in.CooldownMinutes * 60))
	}
	if in.Metric != nil {
		switch *in.Metric {
		case "downtime", "p95_response_time", "slow_query", "error_spike", "ssl_expiry":
		default:
			return badRequest("metric must be downtime, p95_response_time, slow_query, error_spike or ssl_expiry")
		}
	}
	if in.Operator != nil {
		switch *in.Operator {
		case ">", ">=", "<", "<=", "==":
		default:
			return badRequest("operator must be one of > >= < <= ==")
		}
	}
	if in.Severity != nil && *in.Severity != "critical" && *in.Severity != "warning" && *in.Severity != "info" {
		return badRequest("severity must be critical, warning or info")
	}
	if (in.DurationSeconds != nil && *in.DurationSeconds < 0) || (in.CooldownSeconds != nil && *in.CooldownSeconds < 0) {
		return badRequest("duration and cooldown cannot be negative")
	}
	return nil
}

// scope parses projectId/monitorId: nil means "all".
func parseScopeID(v *string, field string) (*uuid.UUID, error) {
	if v == nil || *v == "" || *v == "all" {
		return nil, nil
	}
	id, err := uuid.Parse(*v)
	if err != nil {
		return nil, badRequest("%s must be a uuid or \"all\"", field)
	}
	return &id, nil
}

// checkScope verifies project and monitor belong to the org, and the monitor to the project.
func (s *Server) checkScope(r *http.Request, projectID, monitorID *uuid.UUID) error {
	org := me(r).OrgID
	if projectID != nil {
		if _, err := s.q.GetProject(r.Context(), db.GetProjectParams{OrganizationID: org, ID: *projectID}); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return badRequest("projectId does not match a project")
			}
			return err
		}
	}
	if monitorID != nil {
		m, err := s.q.GetMonitor(r.Context(), db.GetMonitorParams{OrganizationID: org, ID: *monitorID})
		if errors.Is(err, pgx.ErrNoRows) {
			return badRequest("monitorId does not match a monitor")
		}
		if err != nil {
			return err
		}
		if projectID != nil && m.ProjectID != *projectID {
			return badRequest("the monitor belongs to a different project")
		}
	}
	return nil
}

func (s *Server) setRuleChannels(r *http.Request, q *db.Queries, ruleID uuid.UUID, channels []uuid.UUID) error {
	org := me(r).OrgID
	if err := q.ClearAlertRuleChannels(r.Context(), ruleID); err != nil {
		return err
	}
	for _, ch := range channels {
		if _, err := q.GetChannel(r.Context(), db.GetChannelParams{OrganizationID: org, ID: ch}); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return badRequest("channel %s does not exist", ch)
			}
			return err
		}
		if err := q.AddAlertRuleChannel(r.Context(), db.AddAlertRuleChannelParams{OrganizationID: org, AlertRuleID: ruleID, ChannelID: ch}); err != nil {
			return err
		}
	}
	return nil
}

// POST /alert-rules
func (s *Server) handleCreateAlertRule(w http.ResponseWriter, r *http.Request) {
	var in alertRuleInput
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := in.normalize(); err != nil {
		s.fail(w, r, err)
		return
	}
	if in.Name == nil || in.Metric == nil {
		s.fail(w, r, badRequest("name and metric are required"))
		return
	}
	projectID, err := parseScopeID(in.ProjectID, "projectId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	monitorID, err := parseScopeID(in.MonitorID, "monitorId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.checkScope(r, projectID, monitorID); err != nil {
		s.fail(w, r, err)
		return
	}
	p := me(r)
	id, _ := uuid.NewV7()
	err = pgx.BeginFunc(r.Context(), s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if _, err := q.CreateAlertRule(r.Context(), db.CreateAlertRuleParams{
			ID: id, OrganizationID: p.OrgID, ProjectID: projectID, MonitorID: monitorID, Name: *in.Name,
			Metric: *in.Metric, Operator: valueOr(in.Operator, ">"), Threshold: valueOr(in.Threshold, 0),
			Unit: valueOr(in.Unit, ""), DurationSeconds: valueOr(in.DurationSeconds, 0),
			CooldownSeconds: valueOr(in.CooldownSeconds, 900), Severity: valueOr(in.Severity, "critical"),
			IsEnabled: valueOr(in.Enabled, true), CreatedBy: &p.UserID,
		}); err != nil {
			return err
		}
		if in.Channels != nil {
			return s.setRuleChannels(r, q, id, *in.Channels)
		}
		return nil
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.audit(r, "alert_rule.created", "alert_rule", &id, map[string]any{"name": *in.Name, "metric": *in.Metric})
	s.respondAlertRule(w, r, id, http.StatusCreated)
}

// PATCH /alert-rules/{id}. Omitted fields keep their value; projectId/monitorId
// keep theirs unless sent ("all" or null widens the scope).
func (s *Server) handleUpdateAlertRule(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	var raw map[string]json.RawMessage
	var in alertRuleInput
	body, err := readBody(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := json.Unmarshal(body, &raw); err != nil {
		s.fail(w, r, badRequest("invalid JSON"))
		return
	}
	if err := strictUnmarshal(body, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := in.normalize(); err != nil {
		s.fail(w, r, err)
		return
	}
	org := me(r).OrgID
	cur, err := s.q.GetAlertRule(r.Context(), db.GetAlertRuleParams{OrganizationID: org, ID: id})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	projectID, monitorID := cur.ProjectID, cur.MonitorID
	if _, sent := raw["projectId"]; sent {
		if projectID, err = parseScopeID(in.ProjectID, "projectId"); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	if _, sent := raw["monitorId"]; sent {
		if monitorID, err = parseScopeID(in.MonitorID, "monitorId"); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	if err := s.checkScope(r, projectID, monitorID); err != nil {
		s.fail(w, r, err)
		return
	}
	err = pgx.BeginFunc(r.Context(), s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if _, err := q.UpdateAlertRule(r.Context(), db.UpdateAlertRuleParams{
			OrganizationID: org, ID: id, ProjectID: projectID, MonitorID: monitorID, Name: in.Name, Metric: in.Metric,
			Operator: in.Operator, Threshold: in.Threshold, Unit: in.Unit, DurationSeconds: in.DurationSeconds,
			CooldownSeconds: in.CooldownSeconds, Severity: in.Severity, IsEnabled: in.Enabled,
		}); err != nil {
			return err
		}
		if in.Channels != nil {
			return s.setRuleChannels(r, q, id, *in.Channels)
		}
		return nil
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.audit(r, "alert_rule.updated", "alert_rule", &id, raw)
	s.respondAlertRule(w, r, id, http.StatusOK)
}

// DELETE /alert-rules/{id}
func (s *Server) handleDeleteAlertRule(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	n, err := s.q.SoftDeleteAlertRule(r.Context(), db.SoftDeleteAlertRuleParams{OrganizationID: me(r).OrgID, ID: id})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if n == 0 {
		notFound(w, "alert rule")
		return
	}
	s.audit(r, "alert_rule.deleted", "alert_rule", &id, nil)
	noContent(w)
}

// channelDTO mirrors the frontend Channel type. Secrets in config are masked.
type channelDTO struct {
	ID          uuid.UUID      `json:"id"`
	OrgID       uuid.UUID      `json:"orgId"`
	Name        string         `json:"name"`
	Type        string         `json:"type"`
	Destination string         `json:"destination"`
	Status      string         `json:"status"` // active (tested) | unverified | disabled
	Enabled     bool           `json:"enabled"`
	Config      map[string]any `json:"config"`
	VerifiedAt  *time.Time     `json:"verifiedAt"`
	CreatedAt   time.Time      `json:"createdAt"`
}

func toChannelDTO(c db.NotificationChannel) channelDTO {
	d := channelDTO{ID: c.ID, OrgID: c.OrganizationID, Name: c.Name, Type: c.Type, Enabled: c.IsEnabled,
		VerifiedAt: c.VerifiedAt, CreatedAt: c.CreatedAt, Status: "unverified", Config: map[string]any{}}
	switch {
	case !c.IsEnabled:
		d.Status = "disabled"
	case c.VerifiedAt != nil:
		d.Status = "active"
	}
	switch c.Type {
	case "email":
		var cfg alert.EmailConfig
		_ = json.Unmarshal(c.Config, &cfg)
		d.Destination = strings.Join(cfg.To, ", ")
		d.Config["to"] = cfg.To
	case "slack":
		var cfg alert.SlackConfig
		_ = json.Unmarshal(c.Config, &cfg)
		d.Destination = maskURL(cfg.WebhookURL)
		d.Config["webhook_url"] = d.Destination
	case "webhook":
		var cfg alert.WebhookConfig
		_ = json.Unmarshal(c.Config, &cfg)
		d.Destination = cfg.URL
		d.Config["url"] = cfg.URL
		d.Config["has_secret"] = cfg.Secret != ""
	}
	return d
}

// maskURL hides the secret path of a Slack webhook: https://hooks.slack.com/services/T0…
func maskURL(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return ""
	}
	path := u.Path
	if len(path) > 12 {
		path = path[:12] + "…"
	}
	return u.Scheme + "://" + u.Host + path
}

// channelInput accepts either a full config object or a "destination" shortcut
// (comma-separated emails, or the Slack/webhook URL).
type channelInput struct {
	Name        *string         `json:"name"`
	Type        *string         `json:"type"`
	Destination *string         `json:"destination"`
	Secret      *string         `json:"secret"`
	Config      json.RawMessage `json:"config"`
	Enabled     *bool           `json:"enabled"`
}

// buildConfig validates and returns the JSON config to store, or nil if unchanged.
func (in channelInput) buildConfig(typ string, current []byte) ([]byte, error) {
	if len(in.Config) == 0 && in.Destination == nil && in.Secret == nil {
		return nil, nil
	}
	switch typ {
	case "email":
		var cfg alert.EmailConfig
		if len(in.Config) > 0 {
			if err := json.Unmarshal(in.Config, &cfg); err != nil {
				return nil, badRequest("config must be {\"to\": [emails]}")
			}
		}
		if in.Destination != nil {
			cfg.To = nil
			for _, e := range strings.Split(*in.Destination, ",") {
				if e = strings.TrimSpace(e); e != "" {
					cfg.To = append(cfg.To, e)
				}
			}
		}
		if len(cfg.To) == 0 {
			return nil, badRequest("an email channel needs at least one address")
		}
		for _, e := range cfg.To {
			if !validEmail(e) {
				return nil, badRequest("%q is not a valid email", e)
			}
		}
		return json.Marshal(cfg)
	case "slack":
		var cfg alert.SlackConfig
		if len(in.Config) > 0 {
			if err := json.Unmarshal(in.Config, &cfg); err != nil {
				return nil, badRequest("config must be {\"webhook_url\": \"...\"}")
			}
		}
		if in.Destination != nil {
			cfg.WebhookURL = strings.TrimSpace(*in.Destination)
		}
		if !isHTTPURL(cfg.WebhookURL) {
			return nil, badRequest("a Slack channel needs an https webhook URL")
		}
		return json.Marshal(cfg)
	case "webhook":
		var cfg alert.WebhookConfig
		_ = json.Unmarshal(current, &cfg) // keep the existing secret unless replaced
		if len(in.Config) > 0 {
			if err := json.Unmarshal(in.Config, &cfg); err != nil {
				return nil, badRequest("config must be {\"url\": \"...\", \"secret\": \"...\"}")
			}
		}
		if in.Destination != nil {
			cfg.URL = strings.TrimSpace(*in.Destination)
		}
		if in.Secret != nil {
			cfg.Secret = *in.Secret
		}
		if !isHTTPURL(cfg.URL) {
			return nil, badRequest("a webhook channel needs an http(s) URL")
		}
		return json.Marshal(cfg)
	}
	return nil, badRequest("type must be email, slack or webhook")
}

func isHTTPURL(s string) bool {
	u, err := url.Parse(s)
	return err == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Host != ""
}

// GET /channels
func (s *Server) handleListChannels(w http.ResponseWriter, r *http.Request) {
	rows, err := s.q.ListChannels(r.Context(), me(r).OrgID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]channelDTO, len(rows))
	for i, c := range rows {
		out[i] = toChannelDTO(c)
	}
	writeJSON(w, http.StatusOK, out)
}

// POST /channels
func (s *Server) handleCreateChannel(w http.ResponseWriter, r *http.Request) {
	var in channelInput
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	in.Name = trimPtr(in.Name)
	if in.Name == nil || in.Type == nil {
		s.fail(w, r, badRequest("name and type are required"))
		return
	}
	cfg, err := in.buildConfig(*in.Type, nil)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if cfg == nil {
		s.fail(w, r, badRequest("destination or config is required"))
		return
	}
	p := me(r)
	id, _ := uuid.NewV7()
	c, err := s.q.CreateChannel(r.Context(), db.CreateChannelParams{
		ID: id, OrganizationID: p.OrgID, Name: *in.Name, Type: *in.Type, Config: cfg,
		IsEnabled: valueOr(in.Enabled, true), CreatedBy: &p.UserID,
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.audit(r, "channel.created", "channel", &c.ID, map[string]string{"name": c.Name, "type": c.Type})
	writeJSON(w, http.StatusCreated, toChannelDTO(c))
}

// PATCH /channels/{id}. The type cannot change.
func (s *Server) handleUpdateChannel(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	var in channelInput
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	org := me(r).OrgID
	cur, err := s.q.GetChannel(r.Context(), db.GetChannelParams{OrganizationID: org, ID: id})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if in.Type != nil && *in.Type != cur.Type {
		s.fail(w, r, badRequest("the channel type cannot be changed"))
		return
	}
	cfg, err := in.buildConfig(cur.Type, cur.Config)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	c, err := s.q.UpdateChannel(r.Context(), db.UpdateChannelParams{
		OrganizationID: org, ID: id, Name: trimPtr(in.Name), Config: cfg, IsEnabled: in.Enabled,
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.audit(r, "channel.updated", "channel", &id, map[string]any{"name": in.Name, "enabled": in.Enabled, "config_changed": cfg != nil})
	writeJSON(w, http.StatusOK, toChannelDTO(c))
}

// DELETE /channels/{id}
func (s *Server) handleDeleteChannel(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	org := me(r).OrgID
	if _, err := s.q.GetChannel(r.Context(), db.GetChannelParams{OrganizationID: org, ID: id}); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := s.q.SoftDeleteChannel(r.Context(), db.SoftDeleteChannelParams{OrganizationID: org, ID: id}); err != nil {
		s.fail(w, r, err)
		return
	}
	s.audit(r, "channel.deleted", "channel", &id, nil)
	noContent(w)
}

// POST /channels/{id}/test: sends a test message now; success marks the channel verified.
func (s *Server) handleTestChannel(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	c, err := s.q.GetChannel(r.Context(), db.GetChannelParams{OrganizationID: me(r).OrgID, ID: id})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.notifier.SendTest(r.Context(), c); err != nil {
		writeJSON(w, http.StatusOK, map[string]any{"delivered": false, "error": err.Error()})
		return
	}
	if err := s.q.MarkChannelVerified(r.Context(), c.ID); err != nil {
		s.fail(w, r, err)
		return
	}
	s.audit(r, "channel.tested", "channel", &id, nil)
	writeJSON(w, http.StatusOK, map[string]any{"delivered": true})
}

// alertLogDTO mirrors the frontend AlertLog type.
type alertLogDTO struct {
	ID             uuid.UUID  `json:"id"`
	OrgID          uuid.UUID  `json:"orgId"`
	RuleID         *uuid.UUID `json:"ruleId"`
	RuleName       string     `json:"ruleName"`
	ProjectID      *uuid.UUID `json:"projectId"`
	ProjectName    string     `json:"projectName"`
	IncidentID     *uuid.UUID `json:"incidentId"`
	Channel        string     `json:"channel"`
	ChannelType    string     `json:"channelType"`
	DeliveryStatus string     `json:"deliveryStatus"`
	Message        string     `json:"message"`
	Error          *string    `json:"error"`
	Attempt        int32      `json:"attempt"`
	Timestamp      time.Time  `json:"timestamp"`
}

// GET /alert-logs?projectId=&limit=
func (s *Server) handleListAlertLogs(w http.ResponseWriter, r *http.Request) {
	projectID, err := queryUUID(r, "projectId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	rows, err := s.q.ListAlertLogs(r.Context(), db.ListAlertLogsParams{
		OrganizationID: me(r).OrgID, ProjectID: projectID, MaxRows: int32(queryLimit(r, 100, 500)),
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]alertLogDTO, len(rows))
	for i, l := range rows {
		ruleName := deref(l.RuleName)
		if l.AlertRuleID == nil {
			ruleName = "Test message"
		}
		out[i] = alertLogDTO{
			ID: l.ID, OrgID: l.OrganizationID, RuleID: l.AlertRuleID, RuleName: ruleName,
			ProjectID: l.ProjectID, ProjectName: deref(l.ProjectName), IncidentID: l.IncidentID,
			Channel: firstNonEmpty(deref(l.ChannelName), l.ChannelType), ChannelType: l.ChannelType,
			DeliveryStatus: l.DeliveryStatus, Message: l.Message, Error: l.Error, Attempt: l.Attempt, Timestamp: l.SentAt,
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func alertRuleFromList(r db.ListAlertRulesRow) db.AlertRule {
	return db.AlertRule{
		ID: r.ID, OrganizationID: r.OrganizationID, ProjectID: r.ProjectID, MonitorID: r.MonitorID, Name: r.Name,
		Metric: r.Metric, Operator: r.Operator, Threshold: r.Threshold, Unit: r.Unit, DurationSeconds: r.DurationSeconds,
		CooldownSeconds: r.CooldownSeconds, Severity: r.Severity, IsEnabled: r.IsEnabled, LastEvaluatedAt: r.LastEvaluatedAt,
		LastTriggeredAt: r.LastTriggeredAt, CreatedBy: r.CreatedBy, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt, DeletedAt: r.DeletedAt,
	}
}
