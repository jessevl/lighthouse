// @file 049_sanitise_stored_entries.go
// @description Migration 049: runs every stored entry body through the allowlist sanitiser (htmlx.SanitizeHTML), once. The reader renders stored bodies as HTML, so none may hold an iframe srcdoc, object, embed, form or SVG animation. Only rows the sanitiser changes are written.
// Used by: the migration runner. Idempotent (a clean body comes out unchanged); there is no down migration.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"

	"lighthouse/internal/htmlx"
)

func init() {
	m.Register(RunSanitiseStoredEntries, nil)
}

// RunSanitiseStoredEntries applies migration 049.
func RunSanitiseStoredEntries(app core.App) error {
	type row struct {
		ID      string `db:"id"`
		Content string `db:"content"`
	}
	const batch = 200
	last := ""
	for {
		var rows []row
		err := app.DB().NewQuery(`SELECT id, content FROM entries WHERE id > {:last} AND content != '' ORDER BY id LIMIT {:n}`).
			Bind(dbx.Params{"last": last, "n": batch}).All(&rows)
		if err != nil {
			return fmt.Errorf("read entries: %w", err)
		}
		if len(rows) == 0 {
			return nil
		}
		for _, r := range rows {
			last = r.ID
			if clean := htmlx.SanitizeHTML(r.Content); clean != r.Content {
				if _, err := app.DB().NewQuery(`UPDATE entries SET content = {:c} WHERE id = {:id}`).
					Bind(dbx.Params{"c": clean, "id": r.ID}).Execute(); err != nil {
					return fmt.Errorf("clean entry %s: %w", r.ID, err)
				}
			}
		}
	}
}
