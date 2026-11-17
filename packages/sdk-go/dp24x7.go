// Package dp24x7 is the Go SDK for DP 24x7. It is a thin layer over the
// OpenTelemetry Go SDK: Init wires OTLP/HTTP trace and log exporters to the
// DP 24x7 ingest API, and the helpers in this package (HTTP middleware, error
// capture, slog handler, LLM spans) emit the attributes the server understands.
package dp24x7

import (
	"context"
	"errors"
	"log"
	"os"
	"runtime"
	"strings"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/exporters/otlp/otlplog/otlploghttp"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	"go.opentelemetry.io/otel/log/global"
	"go.opentelemetry.io/otel/propagation"
	sdklog "go.opentelemetry.io/otel/sdk/log"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/trace"
)

const (
	// Version is the SDK version, reported as the instrumentation scope version.
	Version = "0.1.0"

	scopeName       = "github.com/Aayushpradhan88-js/dp-internal-24x7/packages/sdk-go"
	defaultEndpoint = "http://localhost:8080"
)

// logger writes SDK diagnostics straight to stderr, bypassing the standard logger
// (which slog.SetDefault may route back into DP 24x7).
var logger = log.New(os.Stderr, "dp24x7: ", log.LstdFlags)

// Config configures Init. Empty fields fall back to environment variables.
type Config struct {
	APIKey      string  // DP_API_KEY; without a key Init is a no-op.
	Endpoint    string  // DP_ENDPOINT, default http://localhost:8080.
	Service     string  // DP_SERVICE or OTEL_SERVICE_NAME.
	Environment string  // DP_ENVIRONMENT, default "production".
	Release     string  // DP_RELEASE; sent as service.version.
	SampleRate  float64 // Fraction of traces to keep, (0,1]; 0 means 1.
	Debug       bool    // Log configuration, every finished span and export errors.
}

// Init configures the global OpenTelemetry TracerProvider, LoggerProvider and
// propagators to export to DP 24x7. Call the returned shutdown before exit to
// flush buffered telemetry. Init never fails the app for a missing API key: it
// logs a warning and returns a no-op shutdown.
func Init(ctx context.Context, cfg Config) (shutdown func(context.Context) error, err error) {
	cfg = cfg.withDefaults()
	otel.SetTextMapPropagator(propagation.NewCompositeTextMapPropagator(propagation.TraceContext{}, propagation.Baggage{}))
	noop := func(context.Context) error { return nil }
	otel.SetErrorHandler(otel.ErrorHandlerFunc(func(err error) { logger.Printf("%v", err) }))
	if cfg.APIKey == "" {
		logger.Printf("no API key (set Config.APIKey or DP_API_KEY); telemetry is disabled")
		return noop, nil
	}

	res, err := resource.New(ctx,
		resource.WithFromEnv(),
		resource.WithTelemetrySDK(),
		resource.WithAttributes(
			attribute.String("service.name", cfg.Service),
			attribute.String("deployment.environment.name", cfg.Environment),
			attribute.String("process.runtime.name", "go"),
			attribute.String("process.runtime.version", runtime.Version()),
		),
	)
	if err != nil && res == nil { // Partial resources (e.g. a bad env var) are still usable.
		return noop, err
	}
	if cfg.Release != "" {
		res, _ = resource.Merge(res, resource.NewSchemaless(attribute.String("service.version", cfg.Release)))
	}

	headers := map[string]string{"X-DP-Key": cfg.APIKey}
	traceExp, err := otlptracehttp.New(ctx,
		otlptracehttp.WithEndpointURL(cfg.Endpoint+"/otlp/v1/traces"),
		otlptracehttp.WithHeaders(headers),
		otlptracehttp.WithCompression(otlptracehttp.GzipCompression))
	if err != nil {
		return noop, err
	}
	logExp, err := otlploghttp.New(ctx,
		otlploghttp.WithEndpointURL(cfg.Endpoint+"/otlp/v1/logs"),
		otlploghttp.WithHeaders(headers),
		otlploghttp.WithCompression(otlploghttp.GzipCompression))
	if err != nil {
		return noop, err
	}

	tpOpts := []sdktrace.TracerProviderOption{
		sdktrace.WithResource(res),
		sdktrace.WithBatcher(traceExp),
		sdktrace.WithSampler(sdktrace.ParentBased(sdktrace.TraceIDRatioBased(cfg.SampleRate))),
	}
	if cfg.Debug {
		tpOpts = append(tpOpts, sdktrace.WithSpanProcessor(debugProcessor{}))
		logger.Printf("exporting service=%q env=%q release=%q to %s (sample rate %g)",
			cfg.Service, cfg.Environment, cfg.Release, cfg.Endpoint, cfg.SampleRate)
	}
	tp := sdktrace.NewTracerProvider(tpOpts...)
	lp := sdklog.NewLoggerProvider(sdklog.WithResource(res), sdklog.WithProcessor(sdklog.NewBatchProcessor(logExp)))
	otel.SetTracerProvider(tp)
	global.SetLoggerProvider(lp)

	return func(ctx context.Context) error {
		return errors.Join(tp.Shutdown(ctx), lp.Shutdown(ctx))
	}, nil
}

func (c Config) withDefaults() Config {
	c.APIKey = first(c.APIKey, os.Getenv("DP_API_KEY"))
	c.Endpoint = first(c.Endpoint, os.Getenv("DP_ENDPOINT"), defaultEndpoint)
	c.Endpoint = strings.TrimSuffix(strings.TrimRight(c.Endpoint, "/"), "/otlp")
	c.Service = first(c.Service, os.Getenv("DP_SERVICE"), os.Getenv("OTEL_SERVICE_NAME"), "unknown_service:go")
	c.Environment = first(c.Environment, os.Getenv("DP_ENVIRONMENT"), "production")
	c.Release = first(c.Release, os.Getenv("DP_RELEASE"))
	if c.SampleRate <= 0 || c.SampleRate > 1 {
		c.SampleRate = 1
	}
	return c
}

func first(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}

func tracer() trace.Tracer {
	return otel.Tracer(scopeName, trace.WithInstrumentationVersion(Version))
}

// debugProcessor logs every finished span when Config.Debug is set.
type debugProcessor struct{}

func (debugProcessor) OnStart(context.Context, sdktrace.ReadWriteSpan) {}
func (debugProcessor) OnEnd(s sdktrace.ReadOnlySpan) {
	logger.Printf("span %q trace=%s status=%s duration=%s",
		s.Name(), s.SpanContext().TraceID(), s.Status().Code, s.EndTime().Sub(s.StartTime()))
}
func (debugProcessor) Shutdown(context.Context) error   { return nil }
func (debugProcessor) ForceFlush(context.Context) error { return nil }
