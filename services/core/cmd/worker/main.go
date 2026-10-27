// Command worker runs background jobs: monitor checks, incident lifecycle,
// alert evaluation, notifications and rollups.
package main

import (
	"context"
	"fmt"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/config"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/database"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/logging"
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

	log.Info("worker started", "env", cfg.Env)

	// Heartbeat until the scheduler, alert evaluator and notifiers are added (weeks 1–3).
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			log.Info("worker stopped")
			return nil
		case <-ticker.C:
			if err := pool.Ping(ctx); err != nil {
				log.Warn("database ping failed", "err", err)
			}
		}
	}
}
