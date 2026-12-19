// @file 040_settings_scope.go
// @description Migration 040: settings are unique per (scope, key), not per key alone. With a key alone, two users could not hold the same user-scoped key, and one user's write would replace the system value of that key.
// Used by: the migration runner, internal/settings. Idempotent; there is no down migration.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(RunSettingsScope, nil)
}

// RunSettingsScope applies migration 040; it is idempotent (the test runs it twice).
func RunSettingsScope(app core.App) error {
	c, err := app.FindCollectionByNameOrId("settings")
	if err != nil {
		return fmt.Errorf("find settings: %w", err)
	}
	changed := false
	if c.GetIndex("idx_settings_key") != "" {
		c.RemoveIndex("idx_settings_key")
		changed = true
	}
	if c.GetIndex("idx_settings_scope_key") == "" {
		c.AddIndex("idx_settings_scope_key", true, "scope, key", "")
		changed = true
	}
	if !changed {
		return nil
	}
	if err := app.Save(c); err != nil {
		return fmt.Errorf("save settings: %w", err)
	}
	return nil
}
