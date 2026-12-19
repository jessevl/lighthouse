// @file 051_compass_ai.go
// @description Migration 051: the two plain tables of the Compass features. `ai_texts` keeps
// what Compass wrote, keyed by what it was written from (a story's summary under the hash of its title and text, so one
// summary serves every person who follows the story; a
// translation under the text and the language). `entry_ai` is one row per story the background work has looked at: the
// key of its summary (or a state saying why there is none), its text embedding and the group of stories that tell the
// same news.
// Used by: the migration runner, internal/compass, internal/feeds (the entry listing joins both), internal/entrystore.
// Idempotent; there is no down migration.
//
// Plain tables, not collections: they hold derived data (vectors as blobs, machine text keyed by hashes) that the
// dashboard has no reason to edit, and no foreign keys: PocketBase rebuilds a collection's table on some schema changes,
// and with foreign keys on a rebuild of `entries` would cascade into these rows. entrystore.Delete removes `entry_ai`
// with its entries; the retention cleanup removes the rows of entries that went another way and unused texts.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(RunCompassAI, nil)
}

// RunCompassAI applies migration 051; it is idempotent (the test runs it twice).
func RunCompassAI(app core.App) error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS ai_texts (
			key        TEXT PRIMARY KEY,
			task       TEXT NOT NULL,
			output     TEXT NOT NULL,
			model      TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_ai_texts_task ON ai_texts (task, created_at)`,
		`CREATE TABLE IF NOT EXISTS entry_ai (
			entry_id     TEXT PRIMARY KEY,
			user_id      TEXT NOT NULL,
			feed_id      TEXT NOT NULL,
			published_ms INTEGER NOT NULL DEFAULT 0,
			summary_key  TEXT NOT NULL DEFAULT '',
			summary_state TEXT NOT NULL DEFAULT '',
			vec          BLOB,
			vec_model    TEXT NOT NULL DEFAULT '',
			grp          TEXT NOT NULL DEFAULT ''
		)`,
		`CREATE INDEX IF NOT EXISTS idx_entry_ai_user_time ON entry_ai (user_id, published_ms)`,
		`CREATE INDEX IF NOT EXISTS idx_entry_ai_grp ON entry_ai (user_id, grp) WHERE grp != ''`,
		`CREATE INDEX IF NOT EXISTS idx_entry_ai_summary ON entry_ai (summary_key) WHERE summary_key != ''`,
	}
	for _, s := range stmts {
		if _, err := app.DB().NewQuery(s).Execute(); err != nil {
			return fmt.Errorf("compass tables: %w", err)
		}
	}
	return nil
}
