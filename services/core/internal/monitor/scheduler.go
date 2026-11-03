package monitor

import (
	"context"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/incident"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/telemetry"
)

// Scheduler finds due monitors, runs their checks and applies the results:
// a check_results row, the monitor's current status, and incident open/resolve.
type Scheduler struct {
	pool        *pgxpool.Pool
	store       telemetry.Store
	incidents   *incident.Service
	log         *slog.Logger
	concurrency int
	tick        time.Duration
}

func NewScheduler(pool *pgxpool.Pool, store telemetry.Store, incidents *incident.Service, log *slog.Logger, concurrency int) *Scheduler {
	if concurrency <= 0 {
		concurrency = 20
	}
	return &Scheduler{pool: pool, store: store, incidents: incidents, log: log, concurrency: concurrency, tick: 5 * time.Second}
}

// Run blocks until ctx is cancelled, then waits for in-flight checks to finish.
func (s *Scheduler) Run(ctx context.Context) {
	sem := make(chan struct{}, s.concurrency)
	var wg sync.WaitGroup
	ticker := time.NewTicker(s.tick)
	defer ticker.Stop()

	s.log.Info("monitor scheduler started", "concurrency", s.concurrency)
	for {
		s.claimAndRun(ctx, sem, &wg)
		s.checkHeartbeats(ctx)
		select {
		case <-ctx.Done():
			wg.Wait()
			s.log.Info("monitor scheduler stopped")
			return
		case <-ticker.C:
		}
	}
}

func (s *Scheduler) claimAndRun(ctx context.Context, sem chan struct{}, wg *sync.WaitGroup) {
	// Claim only as many as there are free slots, so claimed monitors start right away.
	free := cap(sem) - len(sem)
	if free == 0 {
		return
	}
	due, err := db.New(s.pool).ClaimDueMonitors(ctx, int32(free))
	if err != nil {
		if ctx.Err() == nil {
			s.log.Error("claim due monitors", "err", err)
		}
		return
	}
	for _, m := range due {
		sem <- struct{}{}
		wg.Add(1)
		go func() {
			defer func() { <-sem; wg.Done() }()
			// Checks finish even during shutdown so their results are not lost.
			s.check(context.WithoutCancel(ctx), m)
		}()
	}
}

func (s *Scheduler) check(ctx context.Context, m db.Monitor) {
	res := Run(ctx, m)
	s.Apply(ctx, m, res)
}

// Apply records a check result and drives the incident lifecycle. Heartbeat pings
// and missed-heartbeat detection use it too.
func (s *Scheduler) Apply(ctx context.Context, m db.Monitor, res Result) {
	Apply(ctx, s.pool, s.store, s.incidents, s.log, m, res)
}

// Apply is also used by the API's heartbeat endpoint, which has no scheduler.
func Apply(ctx context.Context, pool *pgxpool.Pool, store telemetry.Store, incidents *incident.Service, log *slog.Logger, m db.Monitor, res Result) {
	id, _ := uuid.NewV7()
	var errText *string
	if res.Error != "" {
		errText = &res.Error
	}
	if err := store.InsertCheckResult(ctx, telemetry.CheckResult{
		ID: id, Ts: time.Now().UTC(), OrganizationID: m.OrganizationID, ProjectID: m.ProjectID, MonitorID: m.ID,
		Status: res.Status, ResponseMs: res.ResponseMs, StatusCode: res.StatusCode, Error: errText,
	}); err != nil {
		log.Error("insert check result", "monitor_id", m.ID, "err", err)
	}

	prev, err := db.New(pool).RecordMonitorCheck(ctx, db.RecordMonitorCheckParams{
		ID: m.ID, Status: res.Status, LastResponseMs: res.ResponseMs, SslExpiresAt: res.SSLExpiresAt,
	})
	if err != nil {
		log.Error("record monitor check", "monitor_id", m.ID, "err", err)
		return
	}
	if prev != res.Status {
		log.Info("monitor status changed", "monitor_id", m.ID, "name", m.Name, "from", prev, "to", res.Status, "error", res.Error)
	}

	switch {
	case res.Status == "down":
		// Idempotent: does nothing if an incident is already open.
		if _, err := incidents.OpenForMonitor(ctx, m, res.Error); err != nil {
			log.Error("open incident", "monitor_id", m.ID, "err", err)
		}
	case prev == "down":
		detail := "Check passed"
		if res.ResponseMs != nil {
			detail = fmt.Sprintf("Check passed in %d ms", *res.ResponseMs)
		}
		if err := incidents.ResolveForMonitor(ctx, m, detail); err != nil {
			log.Error("resolve incident", "monitor_id", m.ID, "err", err)
		}
	}
}

// checkHeartbeats marks heartbeat monitors down when their ping is overdue.
func (s *Scheduler) checkHeartbeats(ctx context.Context) {
	overdue, err := db.New(s.pool).ListOverdueHeartbeats(ctx)
	if err != nil {
		if ctx.Err() == nil {
			s.log.Error("list overdue heartbeats", "err", err)
		}
		return
	}
	for _, m := range overdue {
		s.Apply(ctx, m, Result{Status: "down", Error: "no heartbeat received within the expected interval"})
	}
}
