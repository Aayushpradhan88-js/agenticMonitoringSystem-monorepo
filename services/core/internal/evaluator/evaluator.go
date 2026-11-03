// Package evaluator checks enabled alert rules on a schedule, opens and resolves
// incidents for them, and sends notifications to the rules' channels.
//
// Semantics per metric:
//   - downtime: notifies once per monitor incident, after the monitor has been
//     down for duration_seconds. Threshold and cooldown are not used.
//   - p95_response_time (ms), error_spike (events), slow_query (slowest query ms),
//     ssl_expiry (days left): the value over the last max(duration, 5m) is compared
//     with threshold. Firing opens one incident per (rule, project); the incident
//     auto-resolves when the condition clears. cooldown_seconds is the minimum gap
//     before a rule may open a new incident after its last one.
package evaluator

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/incident"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/telemetry"
)

const minWindow = 5 * time.Minute

type Evaluator struct {
	pool      *pgxpool.Pool
	store     telemetry.Store
	incidents *incident.Service
	log       *slog.Logger
	interval  time.Duration
}

func New(pool *pgxpool.Pool, store telemetry.Store, incidents *incident.Service, log *slog.Logger) *Evaluator {
	return &Evaluator{pool: pool, store: store, incidents: incidents, log: log, interval: time.Minute}
}

// Run evaluates all rules every interval until ctx is cancelled.
func (e *Evaluator) Run(ctx context.Context) {
	e.log.Info("alert evaluator started", "interval", e.interval)
	ticker := time.NewTicker(e.interval)
	defer ticker.Stop()
	for {
		e.EvaluateAll(ctx)
		select {
		case <-ctx.Done():
			e.log.Info("alert evaluator stopped")
			return
		case <-ticker.C:
		}
	}
}

func (e *Evaluator) EvaluateAll(ctx context.Context) {
	q := db.New(e.pool)
	rules, err := q.ListEnabledAlertRules(ctx)
	if err != nil {
		if ctx.Err() == nil {
			e.log.Error("list alert rules", "err", err)
		}
		return
	}
	openByOrg := map[uuid.UUID][]db.ListOpenMonitorIncidentsRow{}
	for _, r := range rules {
		if ctx.Err() != nil {
			return
		}
		var triggered bool
		if r.Metric == "downtime" {
			open, ok := openByOrg[r.OrganizationID]
			if !ok {
				open, err = q.ListOpenMonitorIncidents(ctx, r.OrganizationID)
				if err != nil {
					e.log.Error("list open incidents", "err", err)
					continue
				}
				openByOrg[r.OrganizationID] = open
			}
			triggered = e.evaluateDowntime(ctx, r, open)
		} else {
			triggered = e.evaluateMetric(ctx, r)
		}
		if err := q.MarkAlertRuleEvaluated(ctx, db.MarkAlertRuleEvaluatedParams{ID: r.ID, Triggered: triggered}); err != nil {
			e.log.Error("mark rule evaluated", "rule_id", r.ID, "err", err)
		}
	}
}

func (e *Evaluator) evaluateDowntime(ctx context.Context, r db.AlertRule, open []db.ListOpenMonitorIncidentsRow) bool {
	q := db.New(e.pool)
	triggered := false
	for _, inc := range open {
		if r.ProjectID != nil && *r.ProjectID != inc.ProjectID {
			continue
		}
		if r.MonitorID != nil && (inc.MonitorID == nil || *r.MonitorID != *inc.MonitorID) {
			continue
		}
		if time.Since(inc.StartedAt) < time.Duration(r.DurationSeconds)*time.Second {
			continue
		}
		incID := inc.ID
		already, err := q.RuleAlertedIncident(ctx, db.RuleAlertedIncidentParams{AlertRuleID: &r.ID, IncidentID: &incID})
		if err != nil {
			e.log.Error("check alert sent", "rule_id", r.ID, "err", err)
			continue
		}
		if already {
			continue
		}
		text := fmt.Sprintf("Monitor %q is DOWN since %s. Cause: %s", inc.MonitorName, inc.StartedAt.UTC().Format(time.RFC1123), inc.Cause)
		e.incidents.NotifyRule(ctx, r, incidentFromRow(inc), text)
		triggered = true
	}
	return triggered
}

func (e *Evaluator) evaluateMetric(ctx context.Context, r db.AlertRule) bool {
	q := db.New(e.pool)
	var projects []uuid.UUID
	switch {
	case r.MonitorID != nil:
		m, err := q.GetMonitor(ctx, db.GetMonitorParams{OrganizationID: r.OrganizationID, ID: *r.MonitorID})
		if err != nil {
			if !errors.Is(err, pgx.ErrNoRows) {
				e.log.Error("load rule monitor", "rule_id", r.ID, "err", err)
			}
			return false
		}
		projects = []uuid.UUID{m.ProjectID}
	case r.ProjectID != nil:
		projects = []uuid.UUID{*r.ProjectID}
	default:
		all, err := q.ListProjects(ctx, r.OrganizationID)
		if err != nil {
			e.log.Error("list projects", "err", err)
			return false
		}
		for _, p := range all {
			projects = append(projects, p.ID)
		}
	}

	window := max(time.Duration(r.DurationSeconds)*time.Second, minWindow)
	since := time.Now().Add(-window)
	triggered := false
	for _, projectID := range projects {
		value, ok, err := e.measure(ctx, r, projectID, since)
		if err != nil {
			e.log.Error("measure rule", "rule_id", r.ID, "metric", r.Metric, "err", err)
			continue
		}
		if ok && compare(value, r.Operator, r.Threshold) {
			if r.LastTriggeredAt != nil && time.Since(*r.LastTriggeredAt) < time.Duration(r.CooldownSeconds)*time.Second {
				continue // cooling down; an incident from the last firing may still be open
			}
			title := fmt.Sprintf("%s: %s %s", r.Name, metricLabel(r.Metric), formatValue(value, r.Unit))
			cause := fmt.Sprintf("%s is %s (rule: %s %s %s)", metricLabel(r.Metric), formatValue(value, r.Unit),
				r.Operator, formatValue(r.Threshold, r.Unit), "over the last "+window.String())
			inc, err := e.incidents.OpenForRule(ctx, r, projectID, title, cause)
			if err != nil {
				e.log.Error("open rule incident", "rule_id", r.ID, "err", err)
				continue
			}
			if inc != nil {
				e.incidents.NotifyRule(ctx, r, *inc, cause)
				triggered = true
			}
			continue
		}
		detail := "No data in the evaluation window"
		if ok {
			detail = fmt.Sprintf("%s is back to %s", metricLabel(r.Metric), formatValue(value, r.Unit))
		}
		if err := e.incidents.ResolveForRule(ctx, r, projectID, detail); err != nil {
			e.log.Error("resolve rule incident", "rule_id", r.ID, "err", err)
		}
	}
	return triggered
}

// measure returns the rule's current value for a project; ok=false means no data.
func (e *Evaluator) measure(ctx context.Context, r db.AlertRule, projectID uuid.UUID, since time.Time) (float64, bool, error) {
	switch r.Metric {
	case "p95_response_time":
		var v *float64
		var err error
		if r.MonitorID != nil {
			v, err = e.store.MonitorP95(ctx, *r.MonitorID, since)
		} else {
			v, err = e.store.RouteP95(ctx, r.OrganizationID, projectID, since)
		}
		if err != nil || v == nil {
			return 0, false, err
		}
		return *v, true, nil
	case "error_spike":
		n, err := e.store.ErrorEventCount(ctx, r.OrganizationID, projectID, since)
		return float64(n), err == nil, err
	case "slow_query":
		v, err := e.store.MaxQueryMs(ctx, r.OrganizationID, projectID, since)
		if err != nil || v == nil {
			return 0, false, err
		}
		return *v, true, nil
	case "ssl_expiry":
		monitors, err := db.New(e.pool).ListMonitorsForSSLRule(ctx, db.ListMonitorsForSSLRuleParams{
			OrganizationID: r.OrganizationID, ProjectID: projectID, MonitorID: r.MonitorID,
		})
		if err != nil || len(monitors) == 0 {
			return 0, false, err
		}
		minDays := math.Inf(1)
		for _, m := range monitors {
			minDays = math.Min(minDays, math.Floor(time.Until(*m.SslExpiresAt).Hours()/24))
		}
		return minDays, true, nil
	}
	return 0, false, fmt.Errorf("unknown metric %q", r.Metric)
}

func compare(v float64, op string, threshold float64) bool {
	switch op {
	case ">":
		return v > threshold
	case ">=":
		return v >= threshold
	case "<":
		return v < threshold
	case "<=":
		return v <= threshold
	case "==":
		return v == threshold
	}
	return false
}

func metricLabel(m string) string {
	switch m {
	case "p95_response_time":
		return "p95 response time"
	case "error_spike":
		return "error count"
	case "slow_query":
		return "slowest query"
	case "ssl_expiry":
		return "days until certificate expiry"
	}
	return m
}

func formatValue(v float64, unit string) string {
	s := fmt.Sprintf("%.0f", v)
	if v != math.Trunc(v) && math.Abs(v) < 100 {
		s = fmt.Sprintf("%.2f", v)
	}
	if unit != "" {
		s += " " + unit
	}
	return s
}

func incidentFromRow(r db.ListOpenMonitorIncidentsRow) db.Incident {
	return db.Incident{
		ID: r.ID, OrganizationID: r.OrganizationID, ProjectID: r.ProjectID, MonitorID: r.MonitorID,
		AlertRuleID: r.AlertRuleID, Title: r.Title, Cause: r.Cause, Status: r.Status, Severity: r.Severity,
		StartedAt: r.StartedAt, AcknowledgedAt: r.AcknowledgedAt, AcknowledgedBy: r.AcknowledgedBy,
		ResolvedAt: r.ResolvedAt, ResolvedBy: r.ResolvedBy, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}
