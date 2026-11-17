// Command worker runs background jobs: monitor checks, incident lifecycle,
// alert evaluation, notifications and AI jobs.
package main

import (
	"context"
	"fmt"
	"os"
	"os/signal"
	"sync"
	"syscall"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/ai"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/alert"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/config"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/database"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/evaluator"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/incident"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/logging"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/mail"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/monitor"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/telemetry"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "worker:", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	log := logging.New(cfg.Env, cfg.LogLevel, "worker")

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := database.Connect(ctx, cfg, log)
	if err != nil {
		return err
	}
	defer pool.Close()

	store := telemetry.NewTimescale(pool)
	notifier := alert.NewNotifier(pool, mail.New(cfg), log, cfg.AppURL)
	incidents := incident.NewService(pool, notifier, log)

	log.Info("worker started", "env", cfg.Env)

	var wg sync.WaitGroup
	wg.Go(func() { monitor.NewScheduler(pool, store, incidents, log, cfg.MonitorConcurrency).Run(ctx) })
	wg.Go(func() { evaluator.New(pool, store, incidents, log).Run(ctx) })
	wg.Go(func() { ai.New(cfg, pool, store, log).Run(ctx) })
	wg.Wait()

	log.Info("worker stopped")
	return nil
}
