// Package httpapi wires the dashboard REST API and OTLP ingest routes.
package httpapi

import (
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/ai"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/alert"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/config"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/incident"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/ingest"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/mail"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/telemetry"
)

// Server holds the dependencies every HTTP handler needs. Handlers are methods
// on it so they share one config, logger and connection pool instead of globals.
type Server struct {
	cfg       config.Config     // CORS origins, timeouts and other env settings
	log       *slog.Logger      // structured logger; request logs and errors go here
	pool      *pgxpool.Pool     // shared Postgres pool; used directly for transactions
	q         *db.Queries       // sqlc queries on the pool
	store     telemetry.Store   // all telemetry reads and writes
	ingest    *ingest.Ingestor  // OTLP → spans, logs, error groups
	incidents *incident.Service // incident lifecycle shared with the worker
	notifier  *alert.Notifier   // channel test messages
	mail      *mail.Sender      // invitation and password reset emails
	ai        *ai.Service       // queues incident summaries and route tips
}

// NewServer is called once from cmd/api with dependencies created at startup.
func NewServer(cfg config.Config, log *slog.Logger, pool *pgxpool.Pool) *Server {
	store := telemetry.NewTimescale(pool)
	mailer := mail.New(cfg)
	notifier := alert.NewNotifier(pool, mailer, log, cfg.AppURL)
	return &Server{
		cfg: cfg, log: log, pool: pool, q: db.New(pool), store: store,
		ingest:    ingest.New(pool, store, log),
		incidents: incident.NewService(pool, notifier, log),
		notifier:  notifier,
		mail:      mailer,
		ai:        ai.New(cfg, pool, store, log),
	}
}

// Routes builds the full HTTP handler: global middleware, health probes,
// and the versioned /api/v1 tree. New endpoints are registered here.
func (s *Server) Routes() http.Handler {
	r := chi.NewRouter()

	r.Use(middleware.RequestID)
	r.Use(middleware.RealIP)
	r.Use(requestLogger(s.log))
	r.Use(recoverer(s.log))
	dashboardCORS := cors.Handler(cors.Options{
		AllowedOrigins:   s.cfg.CORSOrigins,
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "Content-Encoding", "X-Request-ID", "X-DP-Key"},
		AllowCredentials: true,
		MaxAge:           300,
	})
	// Browser SDKs post telemetry from customer sites on any origin. Ingest is
	// authenticated by API key, never by cookie, so it allows any origin without credentials.
	ingestCORS := cors.Handler(cors.Options{
		AllowedOrigins: []string{"*"},
		AllowedMethods: []string{"POST", "OPTIONS"},
		AllowedHeaders: []string{"Content-Type", "Content-Encoding", "Authorization", "X-DP-Key"},
		MaxAge:         3600,
	})
	r.Use(func(next http.Handler) http.Handler {
		dash, ing := dashboardCORS(next), ingestCORS(next)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasPrefix(r.URL.Path, "/otlp/") {
				ing.ServeHTTP(w, r)
				return
			}
			dash.ServeHTTP(w, r)
		})
	})

	// Probes stay outside the timeout and auth stack.
	r.Get("/healthz", s.handleHealth)
	r.Get("/readyz", s.handleReady)

	// Heartbeat pings from cron jobs and workers: the token in the URL is the credential.
	r.Group(func(r chi.Router) {
		r.Use(middleware.Timeout(10 * time.Second))
		r.Get("/hb/{token}", s.handleHeartbeat)
		r.Post("/hb/{token}", s.handleHeartbeat)
		r.Get("/hb/{token}/fail", s.handleHeartbeatFail)
		r.Post("/hb/{token}/fail", s.handleHeartbeatFail)
	})

	// OTLP/HTTP ingest (protobuf or JSON), authenticated by project API key.
	// SDKs set the OTLP endpoint to <api>/otlp; exporters append /v1/traces and /v1/logs.
	r.Route("/otlp/v1", func(r chi.Router) {
		r.Use(middleware.Timeout(30 * time.Second))
		r.Use(s.requireAPIKey)
		r.Post("/traces", s.handleOTLPTraces)
		r.Post("/logs", s.handleOTLPLogs)
	})

	authLimit := newRateLimiter(10, time.Minute)

	r.Route("/api/v1", func(r chi.Router) {
		r.Use(middleware.Timeout(30 * time.Second))
		r.Get("/", func(w http.ResponseWriter, r *http.Request) {
			writeJSON(w, http.StatusOK, map[string]string{"name": "dp-24x7-api", "version": "v1"})
		})

		// Public auth endpoints.
		r.Route("/auth", func(r chi.Router) {
			r.With(authLimit.middleware).Post("/register", s.handleRegister)
			r.With(authLimit.middleware).Post("/login", s.handleLogin)
			r.Post("/logout", s.handleLogout)
			r.With(authLimit.middleware).Post("/forgot-password", s.handleForgotPassword)
			r.With(authLimit.middleware).Post("/reset-password", s.handleResetPassword)
			r.With(authLimit.middleware).Get("/invitations/{token}", s.handleInvitationPreview)
		})

		// Everything else needs a session.
		r.Group(func(r chi.Router) {
			r.Use(s.requireSession)

			// Any role, including viewer.
			r.Get("/me", s.handleMe)
			r.Post("/me/organization", s.handleSwitchOrganization)
			r.Post("/invitations/accept", s.handleAcceptInvitation)

			r.Group(func(r chi.Router) {
				r.Use(writeAccess) // viewers read, members and up write; admin routes tighten this below

				r.Get("/organization", s.handleGetOrganization)
				r.With(requireRole("admin")).Patch("/organization", s.handleUpdateOrganization)

				r.Get("/members", s.handleListMembers)
				r.With(requireRole("admin")).Patch("/members/{userID}", s.handleUpdateMember)
				r.With(requireRole("admin")).Delete("/members/{userID}", s.handleRemoveMember)

				r.With(requireRole("admin")).Get("/invitations", s.handleListInvitations)
				r.With(requireRole("admin")).Post("/invitations", s.handleCreateInvitation)
				r.With(requireRole("admin")).Delete("/invitations/{id}", s.handleRevokeInvitation)

				r.Get("/overview", s.handleOverview)

				r.Route("/projects", func(r chi.Router) {
					r.Get("/", s.handleListProjects)
					r.Post("/", s.handleCreateProject)
					r.Get("/{id}", s.handleGetProject)
					r.Patch("/{id}", s.handleUpdateProject)
					r.With(requireRole("admin")).Delete("/{id}", s.handleDeleteProject)
				})

				r.Route("/api-keys", func(r chi.Router) {
					r.Get("/", s.handleListAPIKeys)
					r.With(requireRole("admin")).Post("/", s.handleCreateAPIKey)
					r.With(requireRole("admin")).Delete("/{id}", s.handleRevokeAPIKey)
				})

				r.Route("/monitors", func(r chi.Router) {
					r.Get("/", s.handleListMonitors)
					r.Post("/", s.handleCreateMonitor)
					r.Get("/{id}", s.handleGetMonitor)
					r.Patch("/{id}", s.handleUpdateMonitor)
					r.Delete("/{id}", s.handleDeleteMonitor)
					r.Post("/{id}/pause", s.handlePauseMonitor(true))
					r.Post("/{id}/resume", s.handlePauseMonitor(false))
					r.Get("/{id}/checks", s.handleMonitorChecks)
					r.Get("/{id}/timeseries", s.handleMonitorTimeSeries)
				})

				r.Route("/incidents", func(r chi.Router) {
					r.Get("/", s.handleListIncidents)
					r.Get("/{id}", s.handleGetIncident)
					r.Post("/{id}/acknowledge", s.handleAcknowledgeIncident)
					r.Post("/{id}/resolve", s.handleResolveIncident)
					r.Post("/{id}/comments", s.handleCommentIncident)
					r.Get("/{id}/ai-summary", s.handleGetIncidentSummary)
					r.Post("/{id}/ai-summary", s.handleQueueIncidentSummary)
				})

				r.Route("/errors", func(r chi.Router) {
					r.Get("/", s.handleListErrors)
					r.Get("/{id}", s.handleGetError)
					r.Get("/{id}/events", s.handleErrorEvents)
					r.Get("/{id}/timeseries", s.handleErrorTimeSeries)
					r.Post("/{id}/resolve", s.handleSetErrorStatus("resolved"))
					r.Post("/{id}/ignore", s.handleSetErrorStatus("ignored"))
					r.Post("/{id}/unresolve", s.handleSetErrorStatus("unresolved"))
					r.Post("/{id}/assign", s.handleAssignError)
				})

				r.Route("/performance", func(r chi.Router) {
					r.Get("/routes", s.handleSlowRoutes)
					r.Get("/queries", s.handleSlowQueries)
					r.Get("/timeseries", s.handlePerformanceTimeSeries)
					r.Get("/tips", s.handleGetRouteTips)
					r.Post("/tips", s.handleQueueRouteTips)
				})

				r.Route("/alert-rules", func(r chi.Router) {
					r.Get("/", s.handleListAlertRules)
					r.Post("/", s.handleCreateAlertRule)
					r.Get("/{id}", s.handleGetAlertRule)
					r.Patch("/{id}", s.handleUpdateAlertRule)
					r.Delete("/{id}", s.handleDeleteAlertRule)
				})

				r.Route("/channels", func(r chi.Router) {
					r.Get("/", s.handleListChannels)
					r.Post("/", s.handleCreateChannel)
					r.Patch("/{id}", s.handleUpdateChannel)
					r.Delete("/{id}", s.handleDeleteChannel)
					r.Post("/{id}/test", s.handleTestChannel)
				})

				r.Get("/llm/usage", s.handleLLMUsage)
				r.Get("/alert-logs", s.handleListAlertLogs)
				r.With(requireRole("admin")).Get("/audit-logs", s.handleListAuditLogs)
			})
		})
	})

	r.NotFound(func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, "not_found", "route not found")
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
	})

	return r
}
