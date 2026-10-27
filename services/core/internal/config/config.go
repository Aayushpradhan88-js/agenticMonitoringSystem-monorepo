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

	SessionSecret string `env:"SESSION_SECRET,required"`

	SMTPHost string `env:"SMTP_HOST" envDefault:"localhost"`
	SMTPPort int    `env:"SMTP_PORT" envDefault:"1025"`
	SMTPFrom string `env:"SMTP_FROM" envDefault:"DP 24x7 <alerts@dp24x7.local>"`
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
