// @file 001_schema.go
// @description Migration 001: the base schema: one PocketBase collection per table, with its relations and indexes, plus the fields the users collection needs.
// Used by: the migration runner. Idempotent; there is no down migration.
//
// Why these choices (docs/architecture.md, "Data model"):
//   - Ids are PocketBase's own (15 random characters).
//   - API rules are nil (superuser only). The browser talks to /v1, whose handlers scope every query by user.
//   - Column names are snake_case, as the SQL and the API's JSON use them.
//   - PocketBase cannot express SQL defaults: handlers set created_at, changed_at and the like themselves.
//   - Timestamps stay text ("YYYY-MM-DD HH:MM:SS", UTC) because queries compare them as strings.
//   - Tables whose primary key was not an integer id (settings.key, feed_media.feed_id, ...) keep that column with a
//     unique index.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(RunSchema, nil)
}

// PocketBase limits a text field to 5000 characters unless Max says otherwise; that is short for feed text, so the
// default here is generous and the long ones (content, favicons) are set explicitly.
const textMax = 100_000

func text(name string) *core.TextField { return &core.TextField{Name: name, Max: textMax} }
func req(name string) *core.TextField {
	return &core.TextField{Name: name, Required: true, Max: textMax}
}
func boolean(name string) *core.BoolField {
	return &core.BoolField{Name: name}
}
func integer(name string) *core.NumberField { return &core.NumberField{Name: name, OnlyInt: true} }
func real(name string) *core.NumberField    { return &core.NumberField{Name: name} }
func jsonf(name string) *core.JSONField     { return &core.JSONField{Name: name, MaxSize: 5 << 20} }

// rel is a single relation. cascade mirrors ON DELETE CASCADE; a required relation without it blocks the delete of
// its target.
func rel(name, targetName string, required, cascade bool) *core.RelationField {
	return &core.RelationField{Name: name, CollectionId: targetName, Required: required, CascadeDelete: cascade, MaxSelect: 1}
}

type spec struct {
	name    string
	fields  []core.Field
	indexes []index
}

type index struct {
	name, columns, where string
	unique               bool
}

func newCollection(s spec) *core.Collection {
	c := core.NewBaseCollection(s.name)
	c.Fields.Add(s.fields...)
	for _, i := range s.indexes {
		c.AddIndex(i.name, i.unique, i.columns, i.where)
	}
	// All rules stay nil: superusers only.
	return c
}

// RunSchema applies migration 001; it is idempotent (the test runs it twice).
func RunSchema(app core.App) error {
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		return fmt.Errorf("find users: %w", err)
	}
	if err := prepareUsers(app, users); err != nil {
		return err
	}
	ids := map[string]string{"users": users.Id}
	for _, s := range specs() {
		existing, err := app.FindCollectionByNameOrId(s.name)
		if err == nil {
			ids[s.name] = existing.Id
			continue
		}
		c := newCollection(s)
		for _, f := range c.Fields {
			if r, ok := f.(*core.RelationField); ok {
				r.CollectionId = ids[r.CollectionId]
			}
		}
		if err := app.Save(c); err != nil {
			return fmt.Errorf("create collection %s: %w", s.name, err)
		}
		ids[s.name] = c.Id
	}
	return nil
}

// prepareUsers turns PocketBase's stock users collection into Lighthouse's: text ids, no sign-up, no self service,
// and the fields an account needs. Sign-in stays open to every account (authRule ""), the rest is superusers only.
func prepareUsers(app core.App, users *core.Collection) error {
	changed := false
	if users.Fields.GetByName("admin") == nil {
		changed = true
		users.Fields.Add(
			// admin marks a person who may change the server; owner marks the first user (accounts contract) and is hidden from every API.
			boolean("admin"),
			&core.BoolField{Name: "owner", Hidden: true},
			text("last_login_at"),
		)
	}
	empty := ""
	want := [5]*string{nil, nil, nil, nil, nil}
	got := [5]*string{users.ListRule, users.ViewRule, users.CreateRule, users.UpdateRule, users.DeleteRule}
	if got != want || users.AuthRule == nil || *users.AuthRule != empty || users.ManageRule != nil {
		changed = true
		users.ListRule, users.ViewRule, users.CreateRule, users.UpdateRule, users.DeleteRule = nil, nil, nil, nil, nil
		users.ManageRule = nil
		users.AuthRule = &empty
	}
	if !changed {
		return nil
	}
	if err := app.Save(users); err != nil {
		return fmt.Errorf("prepare users: %w", err)
	}
	return nil
}

// specs lists the collections in creation order; relations name their target, RunSchema swaps in its id.
func specs() []spec {
	u := "users"
	return []spec{
		{name: "settings", fields: []core.Field{
			req("key"), jsonf("value"), text("scope"),
		}, indexes: []index{{name: "idx_settings_key", columns: "key", unique: true}}},

		{name: "categories", fields: []core.Field{
			rel("user_id", u, true, true), req("title"), boolean("hide_globally"), integer("position"),
		}, indexes: []index{{name: "idx_categories_user_title", columns: "user_id, title", unique: true}}},

		{name: "icons", fields: []core.Field{
			&core.TextField{Name: "data", Required: true, Max: 4_000_000}, req("mime_type"), req("hash"),
		}, indexes: []index{{name: "idx_icons_hash", columns: "hash", unique: true}}},

		{name: "feeds", fields: []core.Field{
			rel("user_id", u, true, true), rel("category_id", "categories", true, false),
			text("source_type"), jsonf("source_config"), text("feed_url"), text("site_url"), req("title"), text("description"),
			text("checked_at"), text("next_check_at"), text("etag_header"), text("last_modified_header"),
			text("parsing_error_message"), integer("parsing_error_count"),
			boolean("disabled"), boolean("hide_globally"), boolean("crawler"),
			text("scraper_rules"), text("rewrite_rules"), text("blocklist_rules"), text("keeplist_rules"),
			text("user_agent"), text("cookie"), text("username"), text("password"),
			boolean("no_media_player"), boolean("ignore_http_cache"), text("created_at"),
			text("content_fetch_policy"), text("failing_since"), text("kind"), text("artwork_url"), text("content_source"),
		}, indexes: []index{
			{name: "idx_feeds_user_url", columns: "user_id, feed_url", unique: true},
			{name: "idx_feeds_user", columns: "user_id"},
			{name: "idx_feeds_category", columns: "category_id"},
			{name: "idx_feeds_next_check", columns: "next_check_at", where: "disabled = 0"},
		}},

		{name: "feed_icons", fields: []core.Field{
			rel("feed_id", "feeds", true, true), rel("icon_id", "icons", true, false),
		}, indexes: []index{{name: "idx_feed_icons_feed", columns: "feed_id", unique: true}}},

		{name: "feed_media", fields: []core.Field{
			rel("feed_id", "feeds", true, true),
			text("arrival"), text("play_order"), real("speed"), integer("skip_intro"), integer("skip_outro"),
			text("keep_downloads"), boolean("skip_sponsors"), boolean("allow_shorts"), integer("position"), text("start"),
		}, indexes: []index{{name: "idx_feed_media_feed", columns: "feed_id", unique: true}}},

		{name: "entries", fields: []core.Field{
			rel("user_id", u, true, true), rel("feed_id", "feeds", true, true),
			req("hash"), req("title"), text("url"), text("comments_url"), text("author"),
			&core.TextField{Name: "content", Max: 50_000_000},
			&core.SelectField{Name: "status", Required: true, MaxSelect: 1, Values: []string{"unread", "read", "removed"}},
			boolean("starred"), integer("reading_time"), text("share_code"), jsonf("tags"),
			req("published_at"), text("created_at"), text("changed_at"),
			text("image_url"), boolean("content_fetched"), boolean("download_failed"), integer("download_attempts"),
			text("media_state"), integer("arrived_at"), integer("duration"), jsonf("media_meta"),
		}, indexes: []index{
			{name: "idx_entries_feed_hash", columns: "feed_id, hash", unique: true},
			{name: "idx_entries_user_status", columns: "user_id, status"},
			{name: "idx_entries_feed", columns: "feed_id"},
			{name: "idx_entries_published", columns: "user_id, published_at DESC"},
			{name: "idx_entries_starred", columns: "user_id, starred", where: "starred = 1"},
			{name: "idx_entries_feed_status", columns: "user_id, feed_id, status"},
			{name: "idx_entries_changed", columns: "user_id, changed_at DESC"},
			{name: "idx_entries_feed_content_fetched", columns: "feed_id, content_fetched", where: "content_fetched = 0"},
			{name: "idx_entries_user_media_state", columns: "user_id, media_state"},
		}},

		{name: "enclosures", fields: []core.Field{
			rel("user_id", u, true, true), rel("entry_id", "entries", true, true),
			req("url"), text("mime_type"), integer("size"), real("media_progression"),
		}, indexes: []index{{name: "idx_enclosures_entry", columns: "entry_id"}}},

		{name: "books", fields: []core.Field{
			rel("user_id", u, true, true), req("title"), text("author"), text("publisher"), text("language"),
			text("description"), text("cover_path"), text("epub_path"), integer("file_size"), text("isbn"),
			jsonf("tags"), jsonf("metadata"), text("created_at"), text("updated_at"),
		}, indexes: []index{{name: "idx_books_user", columns: "user_id"}}},

		{name: "book_progress", fields: []core.Field{
			rel("user_id", u, true, true), rel("book_id", "books", true, true),
			text("cfi"), real("percentage"), text("chapter"), text("updated_at"),
		}, indexes: []index{{name: "idx_book_progress_user_book", columns: "user_id, book_id", unique: true}}},

		{name: "book_highlights", fields: []core.Field{
			rel("user_id", u, true, true), rel("book_id", "books", true, true),
			req("cfi_range"), req("text"), text("note"), text("color"), text("created_at"),
		}, indexes: []index{{name: "idx_book_highlights_book", columns: "book_id"}}},

		{name: "podcast_artwork", fields: []core.Field{
			rel("feed_id", "feeds", true, true), text("artwork_url"), text("cached_at"),
		}, indexes: []index{{name: "idx_podcast_artwork_feed", columns: "feed_id", unique: true}}},

		{name: "entry_progress", fields: []core.Field{
			rel("user_id", u, true, true), rel("entry_id", "entries", true, true),
			real("fraction"), integer("paragraph"), text("device_id"), text("device_name"),
			integer("updated_at"), real("seconds"), real("duration"),
		}, indexes: []index{
			{name: "idx_entry_progress_user_entry", columns: "user_id, entry_id", unique: true},
			{name: "idx_entry_progress_user_updated", columns: "user_id, updated_at"},
		}},

		{name: "queue_items", fields: []core.Field{
			rel("user_id", u, true, true), req("queue"), req("kind"), rel("entry_id", "entries", false, true),
			text("ref"), text("title"),
			real("position"),
			integer("added_at"),
		}, indexes: []index{
			// An empty relation is '', not NULL.
			{name: "idx_queue_items_entry", columns: "user_id, queue, entry_id", where: "entry_id != ''", unique: true},
			{name: "idx_queue_items_order", columns: "user_id, queue, position"},
		}},

		{name: "media_sweeps", fields: []core.Field{
			rel("user_id", u, true, true), integer("at"), jsonf("entry_ids"), boolean("undone"),
		}},

		{name: "sponsor_cache", fields: []core.Field{
			req("video_id"), jsonf("segments"), integer("fetched_at"),
		}, indexes: []index{{name: "idx_sponsor_cache_video", columns: "video_id", unique: true}}},
	}
}
