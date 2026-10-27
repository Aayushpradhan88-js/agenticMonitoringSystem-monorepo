-- +goose Up
-- TimescaleDB: hypertables, compression, retention and continuous aggregates for telemetry.
CREATE EXTENSION IF NOT EXISTS timescaledb;
-- citext: case-insensitive text, used for emails and slugs.
CREATE EXTENSION IF NOT EXISTS citext;

-- Shared trigger function: keeps updated_at current on every UPDATE.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION IF EXISTS set_updated_at();
DROP EXTENSION IF EXISTS citext;
DROP EXTENSION IF EXISTS timescaledb;
