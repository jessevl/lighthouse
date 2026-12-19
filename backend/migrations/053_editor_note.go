// @file 053_editor_note.go
// @description Migration 053: the cover's editor's note. Each person's newest edition that Compass already
// wrote lines for is opened again (`ai_done = 0`, a new version), so the worker writes its editor's note and devices pick it
// up; older issues keep what they had and show no note.
// Used by: the migration runner.
// Idempotent (a second run opens the same rows again, which only asks for the note once more); no down migration.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(RunEditorNote, nil)
}

// RunEditorNote applies migration 053.
func RunEditorNote(app core.App) error {
	_, err := app.DB().NewQuery(`UPDATE editions SET ai_done = 0, ai = '', version = version + 1
		WHERE ai != '' AND bound_at = (SELECT MAX(e2.bound_at) FROM editions e2 WHERE e2.user_id = editions.user_id)`).Execute()
	if err != nil {
		return fmt.Errorf("editor's note: %w", err)
	}
	return nil
}
