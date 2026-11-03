// Package incident owns the incident lifecycle: open, acknowledge, resolve,
// timeline events and the notifications that go with them. The worker and the
// API both go through it so every path writes the same timeline.
package incident

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/alert"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
)

type Service struct {
	pool     *pgxpool.Pool
	notifier *alert.Notifier
	log      *slog.Logger
}

func NewService(pool *pgxpool.Pool, notifier *alert.Notifier, log *slog.Logger) *Service {
	return &Service{pool: pool, notifier: notifier, log: log}
}

// Actor says who caused a change; UserID is nil for the system.
type Actor struct {
	Type   string // user | agent | system
	UserID *uuid.UUID
}

var System = Actor{Type: "system"}

// ErrNotFound means no incident matched (wrong org, wrong id or wrong state).
var ErrNotFound = errors.New("incident not found")

// OpenForMonitor opens an incident for a monitor that just went down. If the monitor
// already has an unresolved incident it does nothing and returns false.
func (s *Service) OpenForMonitor(ctx context.Context, m db.Monitor, cause string) (bool, error) {
	id, _ := uuid.NewV7()
	monitorID := m.ID
	var opened bool
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		inc, err := q.OpenMonitorIncident(ctx, db.OpenMonitorIncidentParams{
			ID:             id,
			OrganizationID: m.OrganizationID,
			ProjectID:      m.ProjectID,
			MonitorID:      &monitorID,
			Title:          m.Name + " is down",
			Cause:          cause,
			Severity:       "critical",
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return nil // already open
		}
		if err != nil {
			return err
		}
		opened = true
		if err := addEvent(ctx, q, inc, "failed", "Check failed", cause, System, nil); err != nil {
			return err
		}
		return addEvent(ctx, q, inc, "opened", "Incident opened", m.Name+" is down: "+cause, System, nil)
	})
	return opened, err
}

// ResolveForMonitor auto-resolves the monitor's open incident after recovery, if any.
func (s *Service) ResolveForMonitor(ctx context.Context, m db.Monitor, detail string) error {
	monitorID := m.ID
	inc, err := db.New(s.pool).GetOpenMonitorIncident(ctx, &monitorID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	_, err = s.resolve(ctx, inc.OrganizationID, inc.ID, System, "recovered", m.Name+" recovered", detail)
	return err
}

// OpenForRule opens an incident for a metric rule on a project and returns it, or
// returns nil if the rule already has an open incident there.
func (s *Service) OpenForRule(ctx context.Context, rule db.AlertRule, projectID uuid.UUID, title, cause string) (*db.Incident, error) {
	id, _ := uuid.NewV7()
	ruleID := rule.ID
	var out *db.Incident
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		inc, err := q.OpenRuleIncident(ctx, db.OpenRuleIncidentParams{
			ID:             id,
			OrganizationID: rule.OrganizationID,
			ProjectID:      projectID,
			AlertRuleID:    &ruleID,
			Title:          title,
			Cause:          cause,
			Severity:       rule.Severity,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = &inc
		return addEvent(ctx, q, inc, "opened", "Incident opened", cause, System, map[string]any{"rule_id": rule.ID})
	})
	return out, err
}

// ResolveForRule auto-resolves a rule's open incident on a project once the condition clears.
func (s *Service) ResolveForRule(ctx context.Context, rule db.AlertRule, projectID uuid.UUID, detail string) error {
	inc, err := db.New(s.pool).GetOpenRuleIncident(ctx, db.GetOpenRuleIncidentParams{AlertRuleID: &rule.ID, ProjectID: projectID})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	_, err = s.resolve(ctx, inc.OrganizationID, inc.ID, System, "recovered", "Condition cleared", detail)
	return err
}

// Resolve is the manual "resolve" action from the dashboard.
func (s *Service) Resolve(ctx context.Context, orgID, id uuid.UUID, actor Actor) (db.Incident, error) {
	return s.resolve(ctx, orgID, id, actor, "", "", "")
}

func (s *Service) resolve(ctx context.Context, orgID, id uuid.UUID, actor Actor, preType, preTitle, preDetail string) (db.Incident, error) {
	var inc db.Incident
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		var err error
		inc, err = q.ResolveIncident(ctx, db.ResolveIncidentParams{ResolvedBy: actor.UserID, OrganizationID: orgID, ID: id})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if preType != "" {
			if err := addEvent(ctx, q, inc, preType, preTitle, preDetail, actor, nil); err != nil {
				return err
			}
		}
		title := "Incident resolved"
		if actor.UserID == nil {
			title = "Incident auto-resolved"
		}
		return addEvent(ctx, q, inc, "resolved", title, "Duration: "+FormatDuration(inc.StartedAt, inc.ResolvedAt), actor, nil)
	})
	if err != nil {
		return inc, err
	}
	s.notifyResolved(inc)
	return inc, nil
}

// Acknowledge marks an open incident as being handled by a user.
func (s *Service) Acknowledge(ctx context.Context, orgID, id uuid.UUID, actor Actor) (db.Incident, error) {
	var inc db.Incident
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		var err error
		inc, err = q.AcknowledgeIncident(ctx, db.AcknowledgeIncidentParams{OrganizationID: orgID, ID: id, AcknowledgedBy: actor.UserID})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		return addEvent(ctx, q, inc, "acknowledged", "Incident acknowledged", "", actor, nil)
	})
	return inc, err
}

// Comment adds a user comment to the timeline.
func (s *Service) Comment(ctx context.Context, inc db.Incident, actor Actor, text string) error {
	return addEvent(ctx, db.New(s.pool), inc, "comment", "Comment", text, actor, nil)
}

// NotifyRule sends an "incident opened" alert for a rule to all its channels and
// adds an "alert" event to the timeline. Delivery runs in the background.
func (s *Service) NotifyRule(ctx context.Context, rule db.AlertRule, inc db.Incident, text string) {
	channels, err := db.New(s.pool).ListRuleChannels(ctx, rule.ID)
	if err != nil {
		s.log.Error("list rule channels", "rule_id", rule.ID, "err", err)
		return
	}
	if len(channels) == 0 {
		return
	}
	names := make([]string, len(channels))
	for i, c := range channels {
		names[i] = c.Name
	}
	_ = addEvent(ctx, db.New(s.pool), inc, "alert", "Alert sent: "+rule.Name, fmt.Sprintf("Notified %v", names), System,
		map[string]any{"rule_id": rule.ID})

	msg := s.message("incident.opened", inc, rule.ID, "["+strings.ToUpper(inc.Severity)+"] "+inc.Title, text)
	s.deliverAll(channels, msg)
}

// notifyResolved tells every rule that alerted about this incident that it is over.
func (s *Service) notifyResolved(inc db.Incident) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		q := db.New(s.pool)
		rules, err := q.ListRulesThatAlertedIncident(ctx, &inc.ID)
		if err != nil {
			s.log.Error("list alerting rules", "incident_id", inc.ID, "err", err)
			return
		}
		for _, r := range rules {
			channels, err := q.ListRuleChannels(ctx, r.ID)
			if err != nil {
				s.log.Error("list rule channels", "rule_id", r.ID, "err", err)
				continue
			}
			text := fmt.Sprintf("%s is resolved after %s.", inc.Title, FormatDuration(inc.StartedAt, inc.ResolvedAt))
			s.deliverAll(channels, s.message("incident.resolved", inc, r.ID, "[RESOLVED] "+inc.Title, text))
		}
	}()
}

func (s *Service) message(event string, inc db.Incident, ruleID uuid.UUID, title, text string) alert.Message {
	projectID, incID := inc.ProjectID, inc.ID
	return alert.Message{
		Event: event, Title: title, Text: text, Severity: inc.Severity,
		ProjectID: &projectID, IncidentID: &incID, RuleID: &ruleID,
		URL: s.notifier.IncidentURL(inc.ID), Timestamp: time.Now().UTC(),
	}
}

func (s *Service) deliverAll(channels []db.NotificationChannel, msg alert.Message) {
	for _, ch := range channels {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
			defer cancel()
			_ = s.notifier.Deliver(ctx, ch, msg)
		}()
	}
}

func addEvent(ctx context.Context, q *db.Queries, inc db.Incident, typ, title, desc string, actor Actor, meta map[string]any) error {
	id, _ := uuid.NewV7()
	metaJSON := []byte("{}")
	if meta != nil {
		metaJSON, _ = json.Marshal(meta)
	}
	actorType := actor.Type
	if actorType == "" {
		actorType = "system"
	}
	return q.CreateIncidentEvent(ctx, db.CreateIncidentEventParams{
		ID: id, OrganizationID: inc.OrganizationID, IncidentID: inc.ID,
		Type: typ, Title: title, Description: desc,
		ActorType: actorType, ActorUserID: actor.UserID, Metadata: metaJSON,
	})
}

// FormatDuration renders an incident duration like "3m", "1h 5m" or "2d 4h".
// An open incident (end nil) is measured until now.
func FormatDuration(start time.Time, end *time.Time) string {
	stop := time.Now()
	if end != nil {
		stop = *end
	}
	d := stop.Sub(start)
	if d < time.Minute {
		return fmt.Sprintf("%ds", int(d.Seconds()))
	}
	days := int(d.Hours()) / 24
	hours := int(d.Hours()) % 24
	mins := int(d.Minutes()) % 60
	switch {
	case days > 0:
		return fmt.Sprintf("%dd %dh", days, hours)
	case hours > 0:
		return fmt.Sprintf("%dh %dm", hours, mins)
	default:
		return fmt.Sprintf("%dm", mins)
	}
}
