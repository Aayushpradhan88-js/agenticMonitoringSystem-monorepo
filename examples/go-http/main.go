// Command go-http is a small net/http service instrumented with the DP 24x7 Go SDK.
//
//	DP_API_KEY=dp_live_... go run .
package main

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"log/slog"
	"math/rand/v2"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"time"

	"github.com/XSAM/otelsql"
	"go.opentelemetry.io/otel/attribute"
	_ "modernc.org/sqlite"

	dp24x7 "github.com/Aayushpradhan88-js/dp-internal-24x7/packages/sdk-go"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	shutdown, err := dp24x7.Init(ctx, dp24x7.Config{Service: "go-http-example", Release: "1.0.0", Debug: os.Getenv("DP_DEBUG") != ""})
	if err != nil {
		log.Fatal(err)
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := shutdown(ctx); err != nil {
			log.Printf("flush telemetry: %v", err)
		}
	}()
	slog.SetDefault(slog.New(slog.NewMultiHandler(slog.NewTextHandler(os.Stderr, nil), dp24x7.SlogHandler())))

	// otelsql emits db.query.text; db.system.name must be supplied.
	db, err := otelsql.Open("sqlite", "file::memory:?cache=shared",
		otelsql.WithAttributes(attribute.String("db.system.name", "sqlite")))
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	if _, err := db.ExecContext(ctx, `CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT);
		INSERT INTO users (name) VALUES ('ada'), ('grace'), ('linus');`); err != nil {
		log.Fatal(err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintln(w, "hello from go-http-example")
	})
	mux.HandleFunc("GET /slow", func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(time.Duration(300+rand.IntN(400)) * time.Millisecond)
		fmt.Fprintln(w, "done, slowly")
	})
	mux.HandleFunc("GET /panic", func(w http.ResponseWriter, r *http.Request) {
		var cfg map[string]string
		cfg["mode"] = "boom" // assignment to entry in nil map
	})
	mux.HandleFunc("GET /error", func(w http.ResponseWriter, r *http.Request) {
		ctx := dp24x7.SetUser(r.Context(), "user-42")
		if err := chargeCard(ctx, 1999); err != nil {
			dp24x7.CaptureError(ctx, err)
			slog.ErrorContext(ctx, "checkout failed", "error", err, "amount", 1999)
			http.Error(w, "payment failed", http.StatusBadGateway)
		}
	})
	mux.HandleFunc("GET /users/{id}", func(w http.ResponseWriter, r *http.Request) {
		id, _ := strconv.Atoi(r.PathValue("id"))
		var name string
		err := db.QueryRowContext(r.Context(), "SELECT name FROM users WHERE id = ?", id).Scan(&name)
		if errors.Is(err, sql.ErrNoRows) {
			http.NotFound(w, r)
			return
		} else if err != nil {
			dp24x7.CaptureError(r.Context(), err)
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		fmt.Fprintln(w, name)
	})
	mux.HandleFunc("GET /llm", func(w http.ResponseWriter, r *http.Request) {
		answer, err := fakeLLM(r.Context(), "Why is the sky blue?")
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadGateway)
			return
		}
		fmt.Fprintln(w, answer)
	})
	mux.HandleFunc("GET /background", func(w http.ResponseWriter, r *http.Request) {
		go func(ctx context.Context) {
			defer dp24x7.Recover(ctx)
			panic("background job exploded")
		}(context.WithoutCancel(r.Context()))
		fmt.Fprintln(w, "job started")
	})

	addr := ":" + cmp.Or(os.Getenv("PORT"), "3001")
	srv := &http.Server{Addr: addr, Handler: dp24x7.Middleware(mux)}
	go func() {
		<-ctx.Done()
		_ = srv.Shutdown(context.Background())
	}()
	slog.Info("listening", "addr", addr)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Print(err)
	}
}

var errDeclined = errors.New("card declined by issuer")

func chargeCard(ctx context.Context, cents int) error {
	return fmt.Errorf("charge %d cents: %w", cents, errDeclined)
}

// fakeLLM pretends to call a model and reports the call as a GenAI span.
func fakeLLM(ctx context.Context, prompt string) (string, error) {
	_, llm := dp24x7.StartLLMSpan(ctx, "llama3.2", "ollama")
	time.Sleep(time.Duration(100+rand.IntN(200)) * time.Millisecond)
	answer := "Rayleigh scattering."
	llm.RecordUsage(len(prompt)/4, len(answer)/4)
	llm.End(nil)
	return answer, nil
}
