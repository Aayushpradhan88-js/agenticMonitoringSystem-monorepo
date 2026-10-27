// Package telemetry stores and queries checks, spans, error events and logs.
// All telemetry access goes through the TelemetryStore interface so the
// TimescaleDB implementation can be swapped for ClickHouse later (see project.md).
package telemetry
