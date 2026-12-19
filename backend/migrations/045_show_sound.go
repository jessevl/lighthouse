// @file 045_show_sound.go
// @description Migration 045: `feed_media.trim_silence` and `feed_media.voice_boost`, a show's own choice for the two sound options in the player ('on', 'off', or "" to follow the user's default in Settings, Listen and Watch). New text fields; existing shows get "" and so follow the default.
// Used by: the migration runner, internal/feeds (rules), internal/media (rules routes). Idempotent; there is no down migration.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(RunShowSound, nil)
}

// RunShowSound applies migration 045; it is idempotent (the test runs it twice).
func RunShowSound(app core.App) error {
	c, err := app.FindCollectionByNameOrId("feed_media")
	if err != nil {
		return fmt.Errorf("find feed_media: %w", err)
	}
	changed := false
	for _, name := range []string{"trim_silence", "voice_boost"} {
		if c.Fields.GetByName(name) == nil {
			c.Fields.Add(text(name))
			changed = true
		}
	}
	if !changed {
		return nil
	}
	if err := app.Save(c); err != nil {
		return fmt.Errorf("add show sound fields: %w", err)
	}
	return nil
}
