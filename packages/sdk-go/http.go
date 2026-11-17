package dp24x7

import (
	"net/http"
	"strings"

	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

// MiddlewareOption configures Middleware.
type MiddlewareOption func(*middlewareConfig)

type middlewareConfig struct {
	repanic  bool
	otelOpts []otelhttp.Option
}

// WithRepanic makes Middleware re-panic after recording a panic instead of
// answering 500, so an outer recovery layer (or net/http) can handle it.
func WithRepanic(repanic bool) MiddlewareOption {
	return func(c *middlewareConfig) { c.repanic = repanic }
}

// WithOtelHTTPOptions passes options through to otelhttp.NewHandler.
func WithOtelHTTPOptions(opts ...otelhttp.Option) MiddlewareOption {
	return func(c *middlewareConfig) { c.otelOpts = append(c.otelOpts, opts...) }
}

// Middleware traces every request with otelhttp and recovers panics: a panic
// is recorded as an exception (with stack trace) on the server span, the span
// is marked as failed and the client gets a 500. Wrap the whole router; for a
// Go 1.22+ http.ServeMux the matched pattern becomes http.route and the span name.
//
//	http.ListenAndServe(":3000", dp24x7.Middleware(mux))
func Middleware(h http.Handler, opts ...MiddlewareOption) http.Handler {
	var c middlewareConfig
	for _, o := range opts {
		o(&c)
	}
	inner := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			span := trace.SpanFromContext(r.Context())
			// ServeMux sets r.Pattern on the request it was given, i.e. this one.
			if route := routeOf(r.Pattern); route != "" {
				span.SetAttributes(attribute.String("http.route", route))
				span.SetName(r.Method + " " + route)
			}
			p := recover()
			if p == nil {
				return
			}
			if p == http.ErrAbortHandler { // net/http's sentinel for aborting a response quietly.
				panic(p)
			}
			recordPanic(span, p)
			span.SetAttributes(attribute.Int("http.response.status_code", http.StatusInternalServerError))
			if c.repanic {
				panic(p)
			}
			http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
		}()
		h.ServeHTTP(w, r)
	})
	return otelhttp.NewHandler(inner, "http.server", c.otelOpts...)
}

// HandlerFunc is Middleware for a single handler function.
func HandlerFunc(fn http.HandlerFunc, opts ...MiddlewareOption) http.Handler {
	return Middleware(fn, opts...)
}

// routeOf strips the method and host from a ServeMux pattern: "GET /users/{id}" -> "/users/{id}".
func routeOf(pattern string) string {
	if i := strings.IndexByte(pattern, '/'); i >= 0 {
		return pattern[i:]
	}
	return ""
}
