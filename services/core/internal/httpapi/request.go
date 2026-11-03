package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/netip"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// maxJSONBody caps dashboard request bodies; OTLP has its own larger limit.
const maxJSONBody = 1 << 20

// errBadRequest carries a message that is safe to show to the client.
type errBadRequest struct{ msg string }

func (e errBadRequest) Error() string { return e.msg }

func badRequest(format string, args ...any) error { return errBadRequest{fmt.Sprintf(format, args...)} }

// decodeJSON reads a JSON body into v, rejecting unknown fields.
func decodeJSON(r *http.Request, v any) error {
	body, err := readBody(r)
	if err != nil {
		return err
	}
	return strictUnmarshal(body, v)
}

// readBody reads a JSON request body with a size cap. Requiring application/json
// also blocks cross-site form posts (CSRF), which can only send form or text content types.
func readBody(r *http.Request) ([]byte, error) {
	ct, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if ct != "application/json" {
		return nil, badRequest("Content-Type must be application/json")
	}
	body, err := io.ReadAll(http.MaxBytesReader(nil, r.Body, maxJSONBody))
	var maxErr *http.MaxBytesError
	switch {
	case errors.As(err, &maxErr):
		return nil, badRequest("request body too large")
	case err != nil:
		return nil, badRequest("could not read request body")
	case len(bytes.TrimSpace(body)) == 0:
		return nil, badRequest("request body is empty")
	}
	return body, nil
}

func strictUnmarshal(body []byte, v any) error {
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return badRequest("invalid JSON: %s", err.Error())
	}
	return nil
}

// fail maps an error to the API's error shape. Unknown errors are logged and
// reported as 500 without details.
func (s *Server) fail(w http.ResponseWriter, r *http.Request, err error) {
	var br errBadRequest
	var pgErr *pgconn.PgError
	switch {
	case errors.As(err, &br):
		writeError(w, http.StatusBadRequest, "bad_request", br.msg)
	case errors.Is(err, pgx.ErrNoRows):
		writeError(w, http.StatusNotFound, "not_found", "not found")
	case errors.As(err, &pgErr) && pgErr.Code == "23505": // unique_violation
		writeError(w, http.StatusConflict, "conflict", conflictMessage(pgErr))
	case errors.As(err, &pgErr) && (pgErr.Code == "23514" || pgErr.Code == "23503" || pgErr.Code == "22P02" || pgErr.Code == "23502"):
		// check / foreign key / invalid text / not null: the input was invalid
		writeError(w, http.StatusBadRequest, "invalid_input", "invalid value for "+firstNonEmpty(pgErr.ColumnName, pgErr.ConstraintName, "a field"))
	default:
		s.log.Error("request failed", "err", err, "path", r.URL.Path, "request_id", middleware.GetReqID(r.Context()))
		writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
	}
}

func conflictMessage(e *pgconn.PgError) string {
	switch {
	case strings.Contains(e.ConstraintName, "slug"):
		return "this slug is already in use"
	case strings.Contains(e.ConstraintName, "email"):
		return "an account with this email already exists"
	case strings.Contains(e.ConstraintName, "invitations"):
		return "an invitation for this email is already pending"
	case strings.HasPrefix(e.ConstraintName, "organization_members"):
		return "this user is already a member"
	}
	return "already exists"
}

func notFound(w http.ResponseWriter, what string) {
	writeError(w, http.StatusNotFound, "not_found", what+" not found")
}

func noContent(w http.ResponseWriter) { w.WriteHeader(http.StatusNoContent) }

// urlUUID reads a uuid path parameter; ok=false means a 404 was already written.
func urlUUID(w http.ResponseWriter, r *http.Request, name string) (uuid.UUID, bool) {
	id, err := uuid.Parse(chi.URLParam(r, name))
	if err != nil {
		notFound(w, name)
		return uuid.Nil, false
	}
	return id, true
}

// queryUUID reads an optional uuid query parameter. "", "all" → nil.
func queryUUID(r *http.Request, name string) (*uuid.UUID, error) {
	v := r.URL.Query().Get(name)
	if v == "" || v == "all" {
		return nil, nil
	}
	id, err := uuid.Parse(v)
	if err != nil {
		return nil, badRequest("%s must be a uuid", name)
	}
	return &id, nil
}

// queryStr reads an optional string query parameter. "", "all" → nil.
func queryStr(r *http.Request, name string) *string {
	v := r.URL.Query().Get(name)
	if v == "" || v == "all" {
		return nil
	}
	return &v
}

func queryLimit(r *http.Request, def, max int) int {
	n, err := strconv.Atoi(r.URL.Query().Get("limit"))
	if err != nil || n <= 0 {
		return def
	}
	return min(n, max)
}

// timeRange maps ?range= (1h, 24h, 7d, 30d) to a start time and a chart bucket size.
func timeRange(r *http.Request) (since time.Time, bucket time.Duration) {
	now := time.Now()
	switch r.URL.Query().Get("range") {
	case "1h":
		return now.Add(-time.Hour), time.Minute
	case "7d":
		return now.Add(-7 * 24 * time.Hour), 3 * time.Hour
	case "30d":
		return now.Add(-30 * 24 * time.Hour), 24 * time.Hour
	default: // 24h
		return now.Add(-24 * time.Hour), 30 * time.Minute
	}
}

// clientIP returns the caller's address (RealIP middleware already applied proxy headers).
func clientIP(r *http.Request) *netip.Addr {
	if ap, err := netip.ParseAddrPort(r.RemoteAddr); err == nil {
		a := ap.Addr().Unmap()
		return &a
	}
	if a, err := netip.ParseAddr(r.RemoteAddr); err == nil {
		a = a.Unmap()
		return &a
	}
	return nil
}

func userAgent(r *http.Request) *string {
	ua := r.UserAgent()
	if ua == "" {
		return nil
	}
	if len(ua) > 500 {
		ua = ua[:500]
	}
	return &ua
}

var slugInvalid = regexp.MustCompile(`[^a-z0-9]+`)
var slugValid = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$`)

// slugify derives a URL slug from a display name ("LMS Frontend" → "lms-frontend").
func slugify(name string) string {
	s := strings.Trim(slugInvalid.ReplaceAllString(strings.ToLower(name), "-"), "-")
	if len(s) > 50 {
		s = strings.Trim(s[:50], "-")
	}
	for len(s) < 3 {
		s += "x"
	}
	return s
}

func validEmail(e string) bool {
	at := strings.LastIndex(e, "@")
	return len(e) >= 3 && len(e) <= 254 && at > 0 && at < len(e)-1 && !strings.ContainsAny(e, " \t\r\n<>")
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}

func ptr[T any](v T) *T { return &v }

// trimPtr trims a string pointer; an empty result becomes nil.
func trimPtr(s *string) *string {
	if s == nil {
		return nil
	}
	t := strings.TrimSpace(*s)
	if t == "" {
		return nil
	}
	return &t
}
