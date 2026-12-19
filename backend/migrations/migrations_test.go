// @file migrations_test.go
// @description Tests the schema migrations: every collection exists with its rules closed, unique indexes hold, the FTS table follows the entries, and every migration can run a second time.
package migrations_test

import (
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/testutil"
	"lighthouse/migrations"
)

var wantCollections = []string{
	"users", "settings", "categories", "icons", "feeds", "feed_icons", "feed_media", "entries", "enclosures",
	"books", "book_progress", "book_highlights", "podcast_artwork", "entry_progress", "queue_items",
	"media_sweeps", "sponsor_cache", "book_bookmarks", "entry_highlights",
}

func TestEveryTableIsACollectionWithClosedRules(t *testing.T) {
	app := testutil.NewApp(t)
	for _, name := range wantCollections {
		c, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			t.Fatalf("collection %s: %v", name, err)
		}
		if name == "users" {
			if c.AuthRule == nil || *c.AuthRule != "" {
				t.Errorf("users authRule %v, want empty (anyone with an account may sign in)", c.AuthRule)
			}
			if c.CreateRule != nil || c.ListRule != nil || c.ViewRule != nil || c.UpdateRule != nil || c.DeleteRule != nil || c.ManageRule != nil {
				t.Errorf("users has an open rule")
			}
			for _, f := range []string{"admin", "owner", "last_login_at"} {
				if c.Fields.GetByName(f) == nil {
					t.Errorf("users.%s missing", f)
				}
			}
			if !c.Fields.GetByName("owner").GetHidden() {
				t.Error("users.owner must be hidden")
			}
			continue
		}
		if c.ListRule != nil || c.ViewRule != nil || c.CreateRule != nil || c.UpdateRule != nil || c.DeleteRule != nil {
			t.Errorf("%s has an open rule", name)
		}
	}
	if _, err := app.FindCollectionByNameOrId("setup_claims"); err == nil {
		t.Error("setup_claims must stay a plain table")
	}
	var n int
	if err := app.DB().NewQuery(`SELECT COUNT(*) FROM setup_claims`).Row(&n); err != nil {
		t.Errorf("setup_claims table: %v", err)
	}
}

func TestRecordsGetPocketBaseIds(t *testing.T) {
	app := testutil.NewApp(t)
	col, _ := app.FindCollectionByNameOrId("settings")
	r := core.NewRecord(col)
	r.Set("key", "a")
	if err := app.Save(r); err != nil || len(r.Id) != 15 {
		t.Fatalf("generated id %q: %v", r.Id, err)
	}
}

func TestUniqueIndexesAsInSQLite(t *testing.T) {
	app := testutil.NewApp(t)
	u := testutil.CreateUser(t, app, "a@example.com", "password1234")
	save := func(col string, kv map[string]any) error {
		c, _ := app.FindCollectionByNameOrId(col)
		r := core.NewRecord(c)
		for k, v := range kv {
			r.Set(k, v)
		}
		return app.Save(r)
	}
	if err := save("categories", map[string]any{"user_id": u.Id, "title": "News"}); err != nil {
		t.Fatal(err)
	}
	if err := save("categories", map[string]any{"user_id": u.Id, "title": "News"}); err == nil {
		t.Error("duplicate (user_id, title) allowed")
	}
	cat, _ := app.FindFirstRecordByData("categories", "title", "News")
	feed := map[string]any{"user_id": u.Id, "category_id": cat.Id, "title": "F", "feed_url": "https://x/feed"}
	if err := save("feeds", feed); err != nil {
		t.Fatal(err)
	}
	if err := save("feeds", feed); err == nil {
		t.Error("duplicate (user_id, feed_url) allowed")
	}
}

func TestFullTextSearchFollowsEntries(t *testing.T) {
	app := testutil.NewApp(t)
	u := testutil.CreateUser(t, app, "a@example.com", "password1234")
	run := func(q string, args ...any) {
		t.Helper()
		if _, err := app.DB().NewQuery(q).Bind(argsToParams(args)).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	run(`INSERT INTO categories (id, user_id, title) VALUES ('1', {:a}, 'c')`, "a", u.Id)
	run(`INSERT INTO feeds (id, user_id, category_id, title) VALUES ('1', {:a}, '1', 'f')`, "a", u.Id)
	run(`INSERT INTO entries (id, user_id, feed_id, hash, title, content, status, published_at) VALUES ('1', {:a}, '1', 'h', 'Lighthouse keeper', 'body', 'unread', '2026-01-01 00:00:00')`, "a", u.Id)
	found := func(term string) int {
		var n int
		if err := app.DB().NewQuery(`SELECT COUNT(*) FROM entries_fts WHERE entries_fts MATCH {:t}`).Bind(map[string]any{"t": term}).Row(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if found("keeper") != 1 {
		t.Fatal("insert did not reach the index")
	}
	run(`UPDATE entries SET title = 'Harbour master' WHERE id = '1'`)
	if found("keeper") != 0 || found("harbour") != 1 {
		t.Fatal("update did not reach the index")
	}
	run(`UPDATE entries SET status = 'read' WHERE id = '1'`) // not an indexed column
	if found("harbour") != 1 {
		t.Fatal("an unrelated update broke the index")
	}
	run(`DELETE FROM entries WHERE id = '1'`)
	if found("harbour") != 0 {
		t.Fatal("delete did not reach the index")
	}
}

func argsToParams(args []any) map[string]any {
	p := map[string]any{}
	for i := 0; i+1 < len(args); i += 2 {
		p[args[i].(string)] = args[i+1]
	}
	return p
}

func TestMigrationsRunTwice(t *testing.T) {
	app := testutil.NewApp(t)
	for name, run := range map[string]func(core.App) error{
		"schema": migrations.RunSchema, "fts": migrations.RunEntriesFTS, "claims": migrations.RunSetupClaims,
		"settings scope": migrations.RunSettingsScope, "book bookmarks": migrations.RunBookBookmarks, "highlight chapter": migrations.RunHighlightChapter, "book series": migrations.RunBookSeriesCollections, "accounts": migrations.RunAccounts, "hide podcast items": migrations.RunHidePodcastItems, "compass ai": migrations.RunCompassAI, "editions": migrations.RunEditions, "editor note": migrations.RunEditorNote,
	} {
		if err := run(app); err != nil {
			t.Errorf("second run of %s: %v", name, err)
		}
	}
	for _, name := range wantCollections {
		if _, err := app.FindCollectionByNameOrId(name); err != nil {
			t.Errorf("%s gone after the rerun: %v", name, err)
		}
	}
}

func TestSettingsAreUniquePerScopeAndKey(t *testing.T) {
	app := testutil.NewApp(t)
	col, _ := app.FindCollectionByNameOrId("settings")
	save := func(scope, key string) error {
		r := core.NewRecord(col)
		r.Set("scope", scope)
		r.Set("key", key)
		return app.Save(r)
	}
	if err := save("system", "a.b"); err != nil {
		t.Fatal(err)
	}
	if err := save("user:1", "a.b"); err != nil {
		t.Errorf("the same key in another scope was refused: %v", err)
	}
	if err := save("system", "a.b"); err == nil {
		t.Error("a duplicate (scope, key) was allowed")
	}
}

func TestAccountsMigrationMovesReadingSettingsToTheOwner(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com", "password123")
	run := func(q string, args ...any) {
		t.Helper()
		if _, err := app.DB().NewQuery(q).Bind(argsToParams(args)).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	run(`UPDATE users SET owner = 1`)
	run(`INSERT INTO settings (id, key, value, scope) VALUES ('s1', 'filters.hide_puzzles', 'false', 'system')`)
	run(`INSERT INTO settings (id, key, value, scope) VALUES ('s2', 'retention.max_age_days', '30', 'system')`)
	if err := migrations.RunAccounts(app); err != nil {
		t.Fatal(err)
	}
	var scope string
	if err := app.DB().NewQuery(`SELECT scope FROM settings WHERE key = 'filters.hide_puzzles'`).Row(&scope); err != nil || scope != "user:"+owner.Id {
		t.Errorf("hide_puzzles scope = %q (%v), want the owner's", scope, err)
	}
	if err := app.DB().NewQuery(`SELECT scope FROM settings WHERE key = 'retention.max_age_days'`).Row(&scope); err != nil || scope != "system" {
		t.Errorf("a storage limit left the system scope: %q (%v)", scope, err)
	}
}

func TestMigration049CleansStoredBodies(t *testing.T) {
	app := testutil.NewApp(t)
	col, _ := app.FindCollectionByNameOrId("entries")
	if col == nil {
		t.Fatal("no entries collection")
	}
	if _, err := app.DB().NewQuery(`INSERT INTO entries (id, content) VALUES ('e1', '<p>ok</p><iframe srcdoc="<script>1</script>"></iframe><object data="x"></object>')`).Execute(); err != nil {
		t.Skipf("minimal entry row not insertable: %v", err)
	}
	if err := migrations.RunSanitiseStoredEntries(app); err != nil {
		t.Fatal(err)
	}
	var got string
	if err := app.DB().NewQuery(`SELECT content FROM entries WHERE id = 'e1'`).Row(&got); err != nil || got != "<p>ok</p>" {
		t.Errorf("content = %q, %v", got, err)
	}
}

func TestMigration053OpensTheNewestEditionForItsNote(t *testing.T) {
	app := testutil.NewApp(t)
	if _, err := app.DB().NewQuery(`INSERT INTO editions (user_id, bound_at, period, date, ai, ai_done, version) VALUES
		('u1', 100, 'p', 'd', '{"cover":[{"text":"Old line","ids":["a"]}],"done":true}', 1, 3),
		('u1', 200, 'p', 'd', '{"cover":[{"text":"Old line","ids":["a"]}],"done":true}', 1, 5),
		('u2', 150, 'p', 'd', '', 0, 1)`).Execute(); err != nil {
		t.Fatal(err)
	}
	if err := migrations.RunEditorNote(app); err != nil {
		t.Fatal(err)
	}
	var rows []struct {
		User    string `db:"user_id"`
		BoundAt int64  `db:"bound_at"`
		AI      string `db:"ai"`
		Done    bool   `db:"ai_done"`
		Version int    `db:"version"`
	}
	if err := app.DB().NewQuery(`SELECT user_id, bound_at, ai, ai_done, version FROM editions ORDER BY bound_at`).All(&rows); err != nil {
		t.Fatal(err)
	}
	// u1's older issue keeps its lines; the newest is opened for its note with a new version; u2 had nothing yet.
	if !rows[0].Done || rows[0].AI == "" || rows[0].Version != 3 {
		t.Errorf("older issue: %+v", rows[0])
	}
	if rows[1].User != "u2" || rows[1].Done || rows[1].Version != 1 {
		t.Errorf("unwritten edition: %+v", rows[1])
	}
	if rows[2].Done || rows[2].AI != "" || rows[2].Version != 6 {
		t.Errorf("newest edition: %+v", rows[2])
	}
}

func TestMigration050HidesPodcastItemsOfArticleFeeds(t *testing.T) {
	app := testutil.NewApp(t)
	for _, q := range []string{
		`INSERT INTO feeds (id, feed_url, kind, source_type) VALUES ('news', 'https://news.test/rss', 'articles', 'rss'), ('show', 'https://show.test/rss', 'show', 'rss'), ('saved', 'saved:', 'articles', 'saved')`,
		`INSERT INTO entries (id, hash, feed_id, title, url, status, starred, tags) VALUES
			('audio', 'audio', 'news', 'De Dag', 'https://news.test/a/1', 'unread', 0, '[]'),
			('tagged', 'tagged', 'news', 'Episode 2', 'https://news.test/a/2', 'read', 0, '["Podcasts"]'),
			('linked', 'linked', 'news', 'Episode 3', 'https://news.test/podcast/3', 'unread', 0, '[]'),
			('story', 'story', 'news', 'Why podcasts are booming', 'https://news.test/a/4', 'unread', 0, '[]'),
			('picture', 'picture', 'news', 'A photo story', 'https://news.test/a/5', 'unread', 0, '[]'),
			('later', 'later', 'news', 'Podcast: kept', 'https://news.test/a/6', 'unread', 1, '[]'),
			('marked', 'marked', 'news', 'Podcast: highlighted', 'https://news.test/a/7', 'read', 0, '[]'),
			('episode', 'episode', 'show', 'Episode 8', 'https://show.test/8', 'unread', 0, '[]'),
			('mine', 'mine', 'saved', 'Podcast: saved by hand', 'https://news.test/a/9', 'unread', 0, '[]')`,
		`INSERT INTO entries (id, hash, feed_id, title, url, status, starred, tags, content) VALUES
			('narrated', 'narrated', 'news', 'A long story read aloud', 'https://news.test/a/10', 'unread', 0, '[]', '<p>' || replace(hex(zeroblob(450)), '00', 'word ') || '</p>')`,
		`INSERT INTO enclosures (id, entry_id, url, mime_type) VALUES
			('n1', 'audio', 'https://cdn.test/1.mp3', 'audio/mpeg'),
			('n2', 'picture', 'https://cdn.test/5.jpg', 'image/jpeg'),
			('n3', 'episode', 'https://cdn.test/8.mp3', 'audio/mpeg'),
			('n4', 'narrated', 'https://cdn.test/10.mp3', 'audio/mpeg')`,
		`INSERT INTO entry_highlights (id, entry_id) VALUES ('h1', 'marked')`,
	} {
		if _, err := app.DB().NewQuery(q).Execute(); err != nil {
			t.Fatalf("minimal rows not insertable: %v", err)
		}
	}
	if err := migrations.RunHidePodcastItems(app); err != nil {
		t.Fatal(err)
	}
	if err := migrations.RunHidePodcastItems(app); err != nil {
		t.Fatalf("second run: %v", err)
	}
	want := map[string]string{
		"audio": "removed", "tagged": "removed", "linked": "removed",
		"story": "unread", "picture": "unread", "later": "unread", "marked": "read", "episode": "unread", "mine": "unread", "narrated": "unread",
	}
	for id, status := range want {
		var got string
		if err := app.DB().NewQuery(`SELECT status FROM entries WHERE id = {:id}`).Bind(map[string]any{"id": id}).Row(&got); err != nil || got != status {
			t.Errorf("%s: status %q (%v), want %q", id, got, err, status)
		}
	}
}
