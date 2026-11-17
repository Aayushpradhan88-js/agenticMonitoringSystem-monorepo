// Package config loads service configuration from environment variables.
package config

import (
	"fmt"
	"time"

	"github.com/caarlos0/env/v11"
	"github.com/joho/godotenv"
)

type Config struct {
	Env      string `env:"APP_ENV" envDefault:"development"` // development | production
	LogLevel string `env:"LOG_LEVEL" envDefault:"info"`      // debug | info | warn | error

	DatabaseURL    string        `env:"DATABASE_URL,required"`
	DBMaxConns     int32         `env:"DB_MAX_CONNS" envDefault:"10"`
	DBMinConns     int32         `env:"DB_MIN_CONNS" envDefault:"1"`
	DBConnTimeout  time.Duration `env:"DB_CONNECT_TIMEOUT" envDefault:"10s"`
	MigrateOnStart bool          `env:"MIGRATE_ON_START" envDefault:"false"`

	APIAddr         string        `env:"API_ADDR" envDefault:":8080"`
	ShutdownTimeout time.Duration `env:"SHUTDOWN_TIMEOUT" envDefault:"15s"`
	CORSOrigins     []string      `env:"CORS_ORIGINS" envSeparator:"," envDefault:"http://localhost:3000"`

	SessionSecret string        `env:"SESSION_SECRET,required"`
	SessionTTL    time.Duration `env:"SESSION_TTL" envDefault:"720h"` // 30 days

	// AppURL is the dashboard origin, used for links in emails (invites, password reset).
	AppURL string `env:"APP_URL" envDefault:"http://localhost:3000"`
	// PublicAPIURL is how monitored apps reach this API, used to build heartbeat ping URLs.
	PublicAPIURL string `env:"PUBLIC_API_URL" envDefault:"http://localhost:8080"`

	SMTPHost     string `env:"SMTP_HOST" envDefault:"localhost"`
	SMTPPort     int    `env:"SMTP_PORT" envDefault:"1025"`
	SMTPUsername string `env:"SMTP_USERNAME"` // empty = no auth (mailpit)
	SMTPPassword string `env:"SMTP_PASSWORD"`
	SMTPFrom     string `env:"SMTP_FROM" envDefault:"DP 24x7 <alerts@dp24x7.local>"`

	// Worker
	MonitorConcurrency int `env:"MONITOR_CONCURRENCY" envDefault:"20"` // checks running at once

	// AI service (services/ai). Empty URL disables incident summaries and route tips.
	AIServiceURL   string `env:"AI_SERVICE_URL"`
	AIServiceToken string `env:"AI_SERVICE_TOKEN"`
	AIModel        string `env:"OLLAMA_MODEL" envDefault:"llama3.1:8b"` // recorded on queued jobs until the service reports the real one

	// Seed (cmd/seed): the first organization and owner created on a fresh install.
	SeedOrgName       string `env:"SEED_ORG_NAME" envDefault:"Digital Pathshala"`
	SeedOrgSlug       string `env:"SEED_ORG_SLUG" envDefault:"digital-pathshala"`
	SeedOwnerEmail    string `env:"SEED_OWNER_EMAIL" envDefault:"admin@dp24x7.local"`
	SeedOwnerName     string `env:"SEED_OWNER_NAME" envDefault:"Admin"`
	SeedOwnerPassword string `env:"SEED_OWNER_PASSWORD"` // empty = a random one is generated and printed
}

func (c Config) IsProduction() bool { return c.Env == "production" }

// Load parses the environment and validates values that env tags can't express.
// For local development it first reads a .env file from the current directory or
// the repo root; variables already set in the environment are never overridden.
func Load() (Config, error) {
	for _, path := range []string{".env", "../../.env"} {
		if godotenv.Load(path) == nil {
			break
		}
	}

	cfg, err := env.ParseAs[Config]()
	if err != nil {
		return Config{}, fmt.Errorf("config: %w", err)
	}
	if cfg.IsProduction() && len(cfg.SessionSecret) < 32 {
		return Config{}, fmt.Errorf("config: SESSION_SECRET must be at least 32 characters in production")
	}
	return cfg, nil
}
