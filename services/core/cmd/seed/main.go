// Command seed makes a fresh install usable: one organization, an owner account,
// a demo project with an API key, a sample monitor and an email alert channel.
// It is idempotent: anything that already exists is left alone, so it is safe to
// run on every deploy. Settings come from SEED_* environment variables.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/signal"
	"syscall"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/auth"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/config"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/database"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/logging"
)

const demoProjectSlug = "demo"

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "seed:", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	log := logging.New(cfg.Env, cfg.LogLevel, "seed")

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := database.Connect(ctx, cfg, log)
	if err != nil {
		return err
	}
	defer pool.Close()

	if err := database.Migrate(ctx, pool, log); err != nil {
		return err
	}

	var report []string
	err = pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		q := db.New(tx)

		// Organization
		org, err := q.GetOrganizationBySlug(ctx, cfg.SeedOrgSlug)
		if errors.Is(err, pgx.ErrNoRows) {
			org, err = q.CreateOrganization(ctx, db.CreateOrganizationParams{ID: newID(), Name: cfg.SeedOrgName, Slug: cfg.SeedOrgSlug})
			report = append(report, fmt.Sprintf("organization  created  %s (%s)", org.Name, org.Slug))
		} else if err == nil {
			report = append(report, fmt.Sprintf("organization  exists   %s (%s)", org.Name, org.Slug))
		}
		if err != nil {
			return fmt.Errorf("organization: %w", err)
		}

		// Owner
		owner, err := q.GetUserByEmail(ctx, cfg.SeedOwnerEmail)
		if errors.Is(err, pgx.ErrNoRows) {
			password, generated := cfg.SeedOwnerPassword, false
			if password == "" {
				password, generated = auth.NewToken()[:20], true
			}
			if len(password) < auth.MinPasswordLength {
				return fmt.Errorf("SEED_OWNER_PASSWORD must be at least %d characters", auth.MinPasswordLength)
			}
			hash, err := auth.HashPassword(password)
			if err != nil {
				return err
			}
			owner, err = q.CreateUser(ctx, db.CreateUserParams{ID: newID(), Email: cfg.SeedOwnerEmail, PasswordHash: hash, DisplayName: cfg.SeedOwnerName})
			if err != nil {
				return fmt.Errorf("owner: %w", err)
			}
			line := fmt.Sprintf("owner         created  %s", owner.Email)
			if generated {
				line += fmt.Sprintf("  password: %s  (shown once; change it after logging in)", password)
			}
			report = append(report, line)
		} else if err != nil {
			return fmt.Errorf("owner: %w", err)
		} else {
			report = append(report, fmt.Sprintf("owner         exists   %s (password unchanged)", owner.Email))
		}

		if _, err := q.GetMembership(ctx, db.GetMembershipParams{OrganizationID: org.ID, UserID: owner.ID}); errors.Is(err, pgx.ErrNoRows) {
			if err := q.AddMember(ctx, db.AddMemberParams{OrganizationID: org.ID, UserID: owner.ID, Role: "owner"}); err != nil {
				return fmt.Errorf("membership: %w", err)
			}
		} else if err != nil {
			return err
		}

		// Demo project with an API key, a monitor and an email channel + downtime rule.
		_, err = q.GetProjectBySlug(ctx, db.GetProjectBySlugParams{OrganizationID: org.ID, Slug: demoProjectSlug})
		if err == nil {
			report = append(report, "demo project  exists   (left unchanged)")
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		project, err := q.CreateProject(ctx, db.CreateProjectParams{
			ID: newID(), OrganizationID: org.ID, Name: "Demo Project", Slug: demoProjectSlug,
			Description: "Sample project created by the seed command. Safe to delete.",
			Platform:    ptr("other"), Environment: "development", CreatedBy: &owner.ID,
		})
		if err != nil {
			return fmt.Errorf("project: %w", err)
		}

		key, prefix := auth.NewAPIKey()
		if _, err := q.CreateAPIKey(ctx, db.CreateAPIKeyParams{
			ID: newID(), OrganizationID: org.ID, ProjectID: project.ID, Name: "Demo key",
			KeyPrefix: prefix, KeyHash: auth.HashToken(key), CreatedBy: &owner.ID,
		}); err != nil {
			return fmt.Errorf("api key: %w", err)
		}

		monitor, err := q.CreateMonitor(ctx, db.CreateMonitorParams{
			ID: newID(), OrganizationID: org.ID, ProjectID: project.ID, Name: "Example.com homepage", Type: "http",
			Url: ptr("https://example.com"), Method: "GET", Headers: []byte("[]"), ExpectedStatusCode: 200,
			IntervalSeconds: 300, TimeoutMs: 10000, SlowThresholdMs: 2000, Config: []byte("{}"), CreatedBy: &owner.ID,
		})
		if err != nil {
			return fmt.Errorf("monitor: %w", err)
		}

		channelCfg, _ := json.Marshal(map[string][]string{"to": {owner.Email}})
		channel, err := q.CreateChannel(ctx, db.CreateChannelParams{
			ID: newID(), OrganizationID: org.ID, Name: "Owner email", Type: "email", Config: channelCfg, IsEnabled: true, CreatedBy: &owner.ID,
		})
		if err != nil {
			return fmt.Errorf("channel: %w", err)
		}
		rule, err := q.CreateAlertRule(ctx, db.CreateAlertRuleParams{
			ID: newID(), OrganizationID: org.ID, Name: "Any monitor down", Metric: "downtime", Operator: "==",
			Threshold: 1, Unit: "failed check", DurationSeconds: 60, CooldownSeconds: 900, Severity: "critical",
			IsEnabled: true, CreatedBy: &owner.ID,
		})
		if err != nil {
			return fmt.Errorf("alert rule: %w", err)
		}
		if err := q.AddAlertRuleChannel(ctx, db.AddAlertRuleChannelParams{OrganizationID: org.ID, AlertRuleID: rule.ID, ChannelID: channel.ID}); err != nil {
			return fmt.Errorf("alert rule channel: %w", err)
		}

		report = append(report,
			fmt.Sprintf("demo project  created  %s", project.Name),
			fmt.Sprintf("api key       created  %s  (shown once)", key),
			fmt.Sprintf("monitor       created  %s → %s", monitor.Name, *monitor.Url),
			fmt.Sprintf("alert rule    created  %q → email %s", rule.Name, owner.Email),
		)
		return nil
	})
	if err != nil {
		return err
	}

	fmt.Println()
	for _, line := range report {
		fmt.Println("  " + line)
	}
	fmt.Println()
	return nil
}

func newID() uuid.UUID {
	id, _ := uuid.NewV7()
	return id
}

func ptr[T any](v T) *T { return &v }
