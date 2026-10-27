// Package db embeds the SQL migrations so every binary ships with its schema.
package db

import (
	"embed"
	"io/fs"
)

//go:embed migrations/*.sql
var migrationFiles embed.FS

// Migrations is the migrations directory as an fs.FS rooted at migrations/.
var Migrations, _ = fs.Sub(migrationFiles, "migrations")
