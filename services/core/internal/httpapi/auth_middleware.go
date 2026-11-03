package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/auth"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/ingest"
)

const sessionCookie = "dp_session"

// principal is the authenticated user of a dashboard request, in their active organization.
type principal struct {
	SessionID uuid.UUID
	UserID    uuid.UUID
	OrgID     uuid.UUID
	Email     string
	Name      string
	AvatarURL *string
	Role      string
}

type ctxKey int

const (
	principalKey ctxKey = iota
	ingestTargetKey
)

// me returns the principal set by requireSession. Only call it on authenticated routes.
func me(r *http.Request) principal {
	return r.Context().Value(principalKey).(principal)
}

// requireSession authenticates the session cookie and loads user, active org and role.
func (s *Server) requireSession(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(sessionCookie)
		if err != nil || c.Value == "" {
			writeError(w, http.StatusUnauthorized, "unauthenticated", "log in to continue")
			return
		}
		row, err := s.q.GetSessionAuth(r.Context(), auth.HashToken(c.Value))
		if errors.Is(err, pgx.ErrNoRows) {
			s.clearSessionCookie(w)
			writeError(w, http.StatusUnauthorized, "unauthenticated", "your session has expired, log in again")
			return
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if time.Since(row.LastSeenAt) > time.Minute {
			if err := s.q.TouchSession(r.Context(), row.SessionID); err != nil {
				s.log.Warn("touch session", "err", err)
			}
		}
		p := principal{
			SessionID: row.SessionID, UserID: row.UserID, OrgID: row.OrganizationID,
			Email: row.Email, Name: row.DisplayName, AvatarURL: row.AvatarUrl, Role: row.Role,
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), principalKey, p)))
	})
}

var roleRank = map[string]int{"viewer": 0, "member": 1, "admin": 2, "owner": 3}

// requireRole allows the request only if the user's role is at least min.
// viewer: read only; member: create and edit; admin: members, keys, settings; owner: everything.
func requireRole(min string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if roleRank[me(r).Role] < roleRank[min] {
				writeError(w, http.StatusForbidden, "forbidden", "your role ("+me(r).Role+") cannot do this; "+min+" or higher is required")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// writeAccess lets viewers through for safe methods and requires member for changes.
func writeAccess(next http.Handler) http.Handler {
	member := requireRole("member")(next)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			next.ServeHTTP(w, r)
		default:
			member.ServeHTTP(w, r)
		}
	})
}

func (s *Server) setSessionCookie(w http.ResponseWriter, token string) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookie,
		Value:    token,
		Path:     "/",
		MaxAge:   int(s.cfg.SessionTTL.Seconds()),
		HttpOnly: true,
		Secure:   s.cfg.IsProduction(),
		SameSite: http.SameSiteLaxMode,
	})
}

func (s *Server) clearSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: "", Path: "/", MaxAge: -1,
		HttpOnly: true, Secure: s.cfg.IsProduction(), SameSite: http.SameSiteLaxMode,
	})
}

// requireAPIKey authenticates ingest requests by X-DP-Key (or "Authorization: Bearer <key>").
func (s *Server) requireAPIKey(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := r.Header.Get("X-DP-Key")
		if key == "" {
			key, _ = strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		}
		if !strings.HasPrefix(key, auth.APIKeyPrefix) {
			writeError(w, http.StatusUnauthorized, "invalid_api_key", "missing or invalid X-DP-Key")
			return
		}
		k, err := s.q.GetActiveAPIKeyByHash(r.Context(), auth.HashToken(key))
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusUnauthorized, "invalid_api_key", "API key is unknown, revoked or expired")
			return
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if !hasScope(k.Scopes, "ingest") {
			writeError(w, http.StatusForbidden, "forbidden", "API key lacks the ingest scope")
			return
		}
		if err := s.q.TouchAPIKey(r.Context(), k.ID); err != nil {
			s.log.Warn("touch api key", "err", err)
		}
		t := ingest.Target{OrganizationID: k.OrganizationID, ProjectID: k.ProjectID}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ingestTargetKey, t)))
	})
}

func hasScope(scopes []string, want string) bool {
	for _, s := range scopes {
		if s == want {
			return true
		}
	}
	return false
}

// audit appends an audit log entry for a change made by the current user.
// Failures are logged, never returned: the change itself already succeeded.
func (s *Server) audit(r *http.Request, action, targetType string, targetID *uuid.UUID, meta any) {
	p := me(r)
	metaJSON := []byte("{}")
	if meta != nil {
		if b, err := json.Marshal(meta); err == nil {
			metaJSON = b
		}
	}
	var tt *string
	if targetType != "" {
		tt = &targetType
	}
	id, _ := uuid.NewV7()
	err := s.q.CreateAuditLog(context.WithoutCancel(r.Context()), db.CreateAuditLogParams{
		ID: id, OrganizationID: p.OrgID, ActorType: "user", ActorID: &p.UserID,
		Action: action, TargetType: tt, TargetID: targetID,
		Ip: clientIP(r), UserAgent: userAgent(r), Metadata: metaJSON,
	})
	if err != nil {
		s.log.Error("write audit log", "action", action, "err", err)
	}
}

// rateLimiter is a fixed-window limiter per key (client IP + route), kept in memory.
// Enough for one API instance; protects login and password reset from brute force.
type rateLimiter struct {
	mu     sync.Mutex
	limit  int
	window time.Duration
	hits   map[string]*window
}

type window struct {
	start time.Time
	count int
}

func newRateLimiter(limit int, per time.Duration) *rateLimiter {
	return &rateLimiter{limit: limit, window: per, hits: map[string]*window{}}
}

func (l *rateLimiter) allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if len(l.hits) > 10000 { // drop stale windows so memory stays bounded
		for k, w := range l.hits {
			if now.Sub(w.start) > l.window {
				delete(l.hits, k)
			}
		}
	}
	w, ok := l.hits[key]
	if !ok || now.Sub(w.start) > l.window {
		l.hits[key] = &window{start: now, count: 1}
		return true
	}
	w.count++
	return w.count <= l.limit
}

func (l *rateLimiter) middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ip := ""
		if a := clientIP(r); a != nil {
			ip = a.String()
		}
		if !l.allow(ip + " " + r.URL.Path) {
			w.Header().Set("Retry-After", "60")
			writeError(w, http.StatusTooManyRequests, "rate_limited", "too many attempts, try again in a minute")
			return
		}
		next.ServeHTTP(w, r)
	})
}
