// @file 047_entry_highlights.go
// @description Migration 047: the collection `entry_highlights`, one row per passage a reader marked in a story: the colour, an optional note, the quoted text and where it sits (`paragraph`, the block it starts in, and `start`/`end`, offsets into the story's text), so the client can draw it again and, when the story's HTML changed, find it by its quote. Per user and entry; deleting the entry deletes them, which is why retention keeps a story that has highlights. Rules stay closed (superusers only); the routes are in internal/feeds.
// Used by: the migration runner, internal/feeds. Idempotent; there is no down migration. New collection, so nothing to backfill.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(RunEntryHighlights, nil)
}

// RunEntryHighlights applies migration 047; it is idempotent (the test runs it twice).
func RunEntryHighlights(app core.App) error {
	if _, err := app.FindCollectionByNameOrId("entry_highlights"); err == nil {
		return nil
	}
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		return fmt.Errorf("find users: %w", err)
	}
	entries, err := app.FindCollectionByNameOrId("entries")
	if err != nil {
		return fmt.Errorf("find entries: %w", err)
	}
	c := newCollection(spec{name: "entry_highlights", fields: []core.Field{
		rel("user_id", users.Id, true, true), rel("entry_id", entries.Id, true, true),
		integer("paragraph"), integer("start"), integer("end"),
		req("text"), text("note"), text("color"), text("created_at"),
	}, indexes: []index{{name: "idx_entry_highlights_user_entry", columns: "user_id, entry_id"}}})
	if err := app.Save(c); err != nil {
		return fmt.Errorf("create collection entry_highlights: %w", err)
	}
	return nil
}
