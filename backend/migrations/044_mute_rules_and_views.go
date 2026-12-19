// @file 044_mute_rules_and_views.go
// @description Migration 044: two small per-user tables. mute_rules holds the mute words and rules (a word, phrase
// or /regex/, where it applies, what it matches, and whether it hides or marks read) that the feed engine applies at
// ingest and to unread stories when a rule is saved. saved_views holds the saved searches shown under Views in the
// Feeds pane (a name, the search query as typed tokens, and a position).
// Used by: the migration runner, internal/feeds (mutes.go, views.go). Idempotent; there is no down migration.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(RunMuteRulesAndViews, nil)
}

// RunMuteRulesAndViews applies migration 044; it is idempotent (the test runs it twice).
func RunMuteRulesAndViews(app core.App) error {
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		return fmt.Errorf("find users: %w", err)
	}
	specs := []spec{
		{name: "mute_rules", fields: []core.Field{
			rel("user_id", users.Id, true, true), req("pattern"), text("scope"), text("scope_id"),
			text("match"), text("action"), text("created_at"),
		}, indexes: []index{{name: "idx_mute_rules_user", columns: "user_id"}}},
		{name: "saved_views", fields: []core.Field{
			rel("user_id", users.Id, true, true), req("name"), text("query"), integer("position"), text("created_at"),
		}, indexes: []index{{name: "idx_saved_views_user", columns: "user_id, position"}}},
	}
	for _, s := range specs {
		if _, err := app.FindCollectionByNameOrId(s.name); err == nil {
			continue
		}
		if err := app.Save(newCollection(s)); err != nil {
			return fmt.Errorf("create collection %s: %w", s.name, err)
		}
	}
	return nil
}
