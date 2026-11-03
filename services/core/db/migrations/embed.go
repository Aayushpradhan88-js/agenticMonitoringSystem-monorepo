// Package migrations embeds the goose SQL migrations so every binary ships with its schema.
package migrations

import "embed"

//go:embed *.sql
var FS embed.FS
