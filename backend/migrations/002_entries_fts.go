// @file 002_entries_fts.go
// @description Migration 002: the FTS5 search table over the entries collection's table, and the three triggers that keep it in step. Raw SQL: PocketBase has no search index of its own.
// Used by: the migration runner; internal/feeds searches it. Idempotent (IF NOT EXISTS); there is no down migration.
//
// External-content FTS5 over the rowid of `entries` (PocketBase's tables keep SQLite's implicit rowid). The rowid is not the record id, so searches join back through entries.rowid. VACUUM may
// renumber rowids of a table without an integer primary key; if that is ever run, rebuild with
// INSERT INTO entries_fts(entries_fts) VALUES('rebuild'). Update triggers fire only for the indexed columns,
// because PocketBase rewrites every column on each save.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

var entriesFTS = []string{
	`CREATE VIRTUAL TABLE IF NOT EXISTS entries_fts USING fts5(
		title, content, url, author,
		content='entries', content_rowid='rowid'
	)`,
	`CREATE TRIGGER IF NOT EXISTS entries_fts_ai AFTER INSERT ON entries BEGIN
		INSERT INTO entries_fts(rowid, title, content, url, author)
		VALUES (new.rowid, new.title, new.content, new.url, new.author);
	END`,
	`CREATE TRIGGER IF NOT EXISTS entries_fts_ad AFTER DELETE ON entries BEGIN
		INSERT INTO entries_fts(entries_fts, rowid, title, content, url, author)
		VALUES ('delete', old.rowid, old.title, old.content, old.url, old.author);
	END`,
	`CREATE TRIGGER IF NOT EXISTS entries_fts_au AFTER UPDATE OF title, content, url, author ON entries
	WHEN old.title IS NOT new.title OR old.content IS NOT new.content OR old.url IS NOT new.url OR old.author IS NOT new.author BEGIN
		INSERT INTO entries_fts(entries_fts, rowid, title, content, url, author)
		VALUES ('delete', old.rowid, old.title, old.content, old.url, old.author);
		INSERT INTO entries_fts(rowid, title, content, url, author)
		VALUES (new.rowid, new.title, new.content, new.url, new.author);
	END`,
}

func init() {
	m.Register(RunEntriesFTS, nil)
}

// RunEntriesFTS applies migration 002; it is idempotent (the test runs it twice).
func RunEntriesFTS(app core.App) error {
	for _, stmt := range entriesFTS {
		if _, err := app.DB().NewQuery(stmt).Execute(); err != nil {
			return fmt.Errorf("entries_fts: %w", err)
		}
	}
	return nil
}
