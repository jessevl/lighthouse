// @file 052_editions.go
// @description Migration 052: `editions`, Today's editions as the server binds them. One row
// per edition: the person, its bind time (the issue's id), its period and kind, the sections with their story ids in
// reading order, the stories held from the day before, the reader's chosen lead, the seed the device lays pages out
// with, and the machine lines Compass wrote for it. `version` goes up with every change, so a device re-checks with an
// ETag. The current edition is a person's newest row; the earlier rows are the Issues menu (14 are kept). And
// `edition_prefs`, one row per person: the time zone their device reports (editions bind at 06:00 there), the optional
// evening and weekend editions, the weights of "Fewer like this" and the stories held for tomorrow.
// Used by: the migration runner, internal/edition, internal/compass (it writes the lines).
// Idempotent; there is no down migration.
//
// A plain table without foreign keys, like 051's: the rows are rebuilt from the entries every morning, and a rebuild
// of `users` must never cascade into them. internal/edition removes a person's rows with the person.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(RunEditions, nil)
}

// RunEditions applies migration 052; it is idempotent (the test runs it twice).
func RunEditions(app core.App) error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS editions (
			user_id   TEXT NOT NULL,
			bound_at  INTEGER NOT NULL,
			period    TEXT NOT NULL,
			date      TEXT NOT NULL,
			kind      TEXT NOT NULL DEFAULT 'morning',
			manual    INTEGER NOT NULL DEFAULT 0,
			since     INTEGER NOT NULL DEFAULT 0,
			added_at  INTEGER NOT NULL DEFAULT 0,
			seed      INTEGER NOT NULL DEFAULT 0,
			sections  TEXT NOT NULL DEFAULT '[]',
			held      TEXT NOT NULL DEFAULT '[]',
			lead      TEXT NOT NULL DEFAULT '',
			ai        TEXT NOT NULL DEFAULT '',
			ai_done   INTEGER NOT NULL DEFAULT 0,
			version   INTEGER NOT NULL DEFAULT 1,
			PRIMARY KEY (user_id, bound_at)
		)`,
		`CREATE INDEX IF NOT EXISTS idx_editions_ai ON editions (bound_at) WHERE ai_done = 0`,
		`CREATE TABLE IF NOT EXISTS edition_prefs (
			user_id TEXT PRIMARY KEY,
			tz      TEXT NOT NULL DEFAULT '',
			evening INTEGER NOT NULL DEFAULT 0,
			weekend INTEGER NOT NULL DEFAULT 0,
			weights TEXT NOT NULL DEFAULT '{}',
			held    TEXT NOT NULL DEFAULT '[]'
		)`,
	}
	for _, s := range stmts {
		if _, err := app.DB().NewQuery(s).Execute(); err != nil {
			return fmt.Errorf("editions table: %w", err)
		}
	}
	return nil
}
