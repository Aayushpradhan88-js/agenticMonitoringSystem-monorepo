package dp24x7

import (
	"context"
	"log/slog"

	"go.opentelemetry.io/contrib/bridges/otelslog"
)

// SlogHandler returns an slog.Handler that ships records to DP 24x7 through
// the global LoggerProvider set by Init, correlated with the active trace.
//
// An error-valued attribute (e.g. slog.Any("error", err)) becomes the record's
// exception.type / exception.message, so logging an error creates an error in
// DP 24x7. The user id from SetUser is added as user.id.
//
// To keep console output too, fan out (Go 1.26+):
//
//	slog.SetDefault(slog.New(slog.NewMultiHandler(slog.NewTextHandler(os.Stderr, nil), dp24x7.SlogHandler())))
func SlogHandler() slog.Handler {
	return userHandler{otelslog.NewHandler(scopeName, otelslog.WithVersion(Version))}
}

// userHandler adds the SetUser id to every record.
type userHandler struct{ slog.Handler }

func (h userHandler) Handle(ctx context.Context, r slog.Record) error {
	if id, ok := ctx.Value(userKey{}).(string); ok {
		r = r.Clone()
		r.AddAttrs(slog.String("user.id", id))
	}
	return h.Handler.Handle(ctx, r)
}

func (h userHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return userHandler{h.Handler.WithAttrs(attrs)}
}

func (h userHandler) WithGroup(name string) slog.Handler {
	return userHandler{h.Handler.WithGroup(name)}
}
