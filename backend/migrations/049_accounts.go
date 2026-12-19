// @file 049_accounts.go
// @description Migration 049: several accounts. `users.sub` (Yard's person id, "" for an account that is not linked, unique when set), `users.disabled` (no access, data kept), plus two reading settings that are a person's own, not the server's (`feeds.default_content_fetch_policy`, `filters.hide_puzzles`): their system rows move to the owner's scope.
// Used by: the migration runner, internal/accounts, internal/settings. Idempotent; there is no down migration.
//
// A new install has no rows to move.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(RunAccounts, nil)
}

// personalKeys are the settings that belong to a person, not to the system scope.
var personalKeys = []string{"feeds.default_content_fetch_policy", "filters.hide_puzzles"}

// RunAccounts applies migration 049; it is idempotent (the test runs it twice).
func RunAccounts(app core.App) error {
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		return fmt.Errorf("find users: %w", err)
	}
	changed := false
	if users.Fields.GetByName("sub") == nil {
		users.Fields.Add(&core.TextField{Name: "sub", Hidden: true, Max: 64})
		changed = true
	}
	if users.Fields.GetByName("disabled") == nil {
		users.Fields.Add(&core.BoolField{Name: "disabled", Hidden: true})
		changed = true
	}
	if users.GetIndex("idx_users_sub") == "" {
		users.AddIndex("idx_users_sub", true, "sub", "sub != ''")
		changed = true
	}
	if changed {
		if err := app.Save(users); err != nil {
			return fmt.Errorf("save users: %w", err)
		}
	}
	return moveReadingSettings(app)
}

// moveReadingSettings copies the system rows of personalKeys to the owner's scope and drops them from the system's.
func moveReadingSettings(app core.App) error {
	var owner string
	if err := app.DB().NewQuery(`SELECT id FROM users WHERE owner = 1 LIMIT 1`).Row(&owner); err != nil || owner == "" {
		return nil // no owner yet: nothing was ever set
	}
	for _, key := range personalKeys {
		p := dbx.Params{"k": key, "s": "user:" + owner}
		if _, err := app.DB().NewQuery(`UPDATE settings SET scope = {:s} WHERE scope = 'system' AND key = {:k}
			AND NOT EXISTS (SELECT 1 FROM settings x WHERE x.scope = {:s} AND x.key = {:k})`).Bind(p).Execute(); err != nil {
			return fmt.Errorf("move %s: %w", key, err)
		}
		if _, err := app.DB().NewQuery(`DELETE FROM settings WHERE scope = 'system' AND key = {:k}`).Bind(p).Execute(); err != nil {
			return fmt.Errorf("drop %s: %w", key, err)
		}
	}
	return nil
}
