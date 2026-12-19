// @file settings_routes_test.go
// @description Tests /v1/settings through the real router: nested reads with the user's own scope, admin gating of system keys, masked NRC password, single-key routes, stats, cache clear and the cleanup routes.
package server_test

import (
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/server"
	"lighthouse/internal/testutil"
)

type actors struct {
	s           *testutil.Server
	admin, user string // Authorization headers
	adminRec    *core.Record
	userRec     *core.Record
	dataDir     string
}

func newActors(t *testing.T, opts ...server.Option) *actors { return newActorsWith(t, nil, opts...) }

// newActorsWith is newActors with more environment (managed mode).
func newActorsWith(t *testing.T, env map[string]string, opts ...server.Option) *actors {
	t.Helper()
	dir := t.TempDir()
	e := map[string]string{"DATA_DIR": dir}
	for k, v := range env {
		e[k] = v
	}
	cfg := cfgFrom(t, e)
	s := testutil.NewServer(t, func(app *tests.TestApp) { server.Setup(app, cfg, "1.2.3-test", opts...) })
	a := &actors{s: s, dataDir: dir}
	a.adminRec = testutil.CreateUser(t, s.App, "admin@example.com", goodPassword)
	a.adminRec.Set("admin", true)
	if err := s.App.Save(a.adminRec); err != nil {
		t.Fatal(err)
	}
	a.userRec = testutil.CreateUser(t, s.App, "user@example.com", goodPassword)
	a.admin = bearer(testutil.Token(t, a.adminRec))
	a.user = bearer(testutil.Token(t, a.userRec))
	return a
}

func (a *actors) do(method, url, token, body string) *httptest.ResponseRecorder {
	return a.s.Do(testutil.Request{Method: method, URL: url, Token: token, Body: body})
}

func TestGetSettingsReturnsNestedSettings(t *testing.T) {
	a := newActors(t)
	rec := a.do("GET", "/v1/settings", a.admin, "")
	if rec.Code != 200 {
		t.Fatal(rec.Code, rec.Body)
	}
	body := decode(t, rec)
	sched := body["scheduler"].(map[string]any)
	if sched["interval_minutes"] != float64(60) {
		t.Fatalf("scheduler = %v", sched)
	}
	if body["user"].(map[string]any) == nil {
		t.Fatal("missing user scope")
	}
	if body["modules"].(map[string]any)["books"].(map[string]any)["enabled"] != true {
		t.Fatalf("modules = %v", body["modules"])
	}
}

// A member reads their own scope and the module switches, and nothing that is the server's: no schedule, storage
// limit, crawler number or NRC sign-in.
func TestMemberReadsOnlyTheirScopeAndTheModuleSwitches(t *testing.T) {
	a := newActors(t)
	a.do("PUT", "/v1/settings", a.admin, `{"modules.nrc.email":"a@b.nl","modules.nrc.password":"hunter22"}`)
	body := decode(t, a.do("GET", "/v1/settings", a.user, ""))
	for _, k := range []string{"scheduler", "retention", "crawler", "cache", "database"} {
		if _, ok := body[k]; ok {
			t.Errorf("a member sees %q", k)
		}
	}
	mods := body["modules"].(map[string]any)
	if mods["books"].(map[string]any)["enabled"] != true {
		t.Errorf("a member does not see the Books switch: %v", mods)
	}
	if nrc := mods["nrc"].(map[string]any); nrc["email"] != nil || nrc["password"] != nil {
		t.Errorf("a member sees the NRC sign-in: %v", nrc)
	}
	if rec := a.do("GET", "/v1/settings/modules.nrc.email", a.user, ""); rec.Code != 404 {
		t.Errorf("a member read modules.nrc.email: %d %s", rec.Code, rec.Body)
	}
	if rec := a.do("GET", "/v1/settings/scheduler.interval_minutes", a.user, ""); rec.Code != 404 {
		t.Errorf("a member read the scheduler: %d", rec.Code)
	}
	if rec := a.do("GET", "/v1/settings/scheduler.interval_minutes", a.admin, ""); rec.Code != 200 {
		t.Errorf("an admin cannot read the scheduler: %d", rec.Code)
	}
}

func TestPutSettingsUpdatesAsAdmin(t *testing.T) {
	a := newActors(t)
	rec := a.do("PUT", "/v1/settings", a.admin, `{"scheduler.interval_minutes": 30}`)
	if rec.Code != 200 {
		t.Fatal(rec.Code, rec.Body)
	}
	if decode(t, rec)["scheduler"].(map[string]any)["interval_minutes"] != float64(30) {
		t.Fatalf("body %s", rec.Body)
	}
}

func TestSystemKeysNeedAnAdminAndNothingIsStoredFromARefusedRequest(t *testing.T) {
	a := newActors(t)
	rec := a.do("PUT", "/v1/settings", a.user, `{"user.theme": "dark", "scheduler.interval_minutes": 5}`)
	if rec.Code != 403 || decode(t, rec)["error_message"] != "Admin access required for system settings" {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	body := decode(t, a.do("GET", "/v1/settings", a.admin, ""))
	if body["scheduler"].(map[string]any)["interval_minutes"] != float64(60) || len(decode(t, a.do("GET", "/v1/settings", a.user, ""))["user"].(map[string]any)) != 0 {
		t.Fatalf("partial write: %v", body)
	}
	if rec := a.do("PUT", "/v1/settings/scheduler.interval_minutes", a.user, `{"value": 5}`); rec.Code != 403 {
		t.Fatalf("single key: %d", rec.Code)
	}
}

func TestUserScopeIsPerUserAndDoesNotTouchSystemKeys(t *testing.T) {
	a := newActors(t)
	// The same key as a system setting, in the user's own scope.
	if rec := a.do("PUT", "/v1/settings", a.user, `{"user.scheduler.concurrency": 9}`); rec.Code != 200 {
		t.Fatal(rec.Code, rec.Body)
	}
	if rec := a.do("PUT", "/v1/settings/user.pref.x", a.admin, `{"value": "admin's"}`); rec.Code != 200 {
		t.Fatal(rec.Code, rec.Body)
	}
	u := decode(t, a.do("GET", "/v1/settings", a.user, ""))
	if sys := decode(t, a.do("GET", "/v1/settings", a.admin, "")); sys["scheduler"].(map[string]any)["concurrency"] != float64(4) {
		t.Fatalf("system value changed: %v", sys["scheduler"])
	}
	if _, ok := u["scheduler"]; ok {
		t.Fatal("a member sees the system scheduler")
	}
	if u["user"].(map[string]any)["scheduler"].(map[string]any)["concurrency"] != float64(9) {
		t.Fatalf("user value missing: %v", u["user"])
	}
	if _, ok := u["user"].(map[string]any)["pref"]; ok {
		t.Fatal("saw another user's setting")
	}
	one := decode(t, a.do("GET", "/v1/settings/scheduler.concurrency", a.user, ""))
	if one["key"] != "scheduler.concurrency" || one["value"] != float64(9) {
		t.Fatalf("single read prefers the user's scope: %v", one)
	}
	one = decode(t, a.do("GET", "/v1/settings/scheduler.interval_minutes", a.admin, ""))
	if one["value"] != float64(60) {
		t.Fatalf("admin read: %v", one)
	}
	one = decode(t, a.do("GET", "/v1/settings/scheduler.concurrency", a.admin, ""))
	if one["value"] != float64(4) {
		t.Fatalf("admin read: %v", one)
	}
}

func TestSingleKeyReadsAndErrors(t *testing.T) {
	a := newActors(t)
	if rec := a.do("GET", "/v1/settings/no.such.key", a.user, ""); rec.Code != 404 || decode(t, rec)["error_message"] != "Setting not found: no.such.key" {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if rec := a.do("GET", "/v1/settings/modules", a.user, ""); rec.Code != 200 {
		t.Fatalf("a prefix returns the object: %d", rec.Code)
	}
	if rec := a.do("PUT", "/v1/settings/x.y", a.admin, `{"nope": 1}`); rec.Code != 400 {
		t.Fatalf("missing value: %d", rec.Code)
	}
	if rec := a.do("PUT", "/v1/settings", a.admin, `[1,2]`); rec.Code != 400 {
		t.Fatalf("array body: %d", rec.Code)
	}
	if rec := a.do("PUT", "/v1/settings", a.admin, `not json`); rec.Code != 400 {
		t.Fatalf("bad json: %d", rec.Code)
	}
	if rec := a.do("PUT", "/v1/settings", a.admin, `{"bad key!": 1}`); rec.Code != 400 {
		t.Fatalf("bad key: %d %s", rec.Code, rec.Body)
	}
	if rec := a.do("GET", "/v1/settings", "", ""); rec.Code != 401 {
		t.Fatalf("anonymous: %d", rec.Code)
	}
}

// A body that is not a JSON object answers 400 with the error alone. Before the kit's settings routes, the whole
// settings answer followed the error body.
func TestPutSettingsWithANonObjectBodyAnswersTheErrorOnly(t *testing.T) {
	a := newActors(t)
	for _, body := range []string{`[1,2]`, `null`} {
		rec := a.do("PUT", "/v1/settings", a.admin, body)
		if rec.Code != 400 || strings.TrimSpace(rec.Body.String()) != `{"error_message":"Request body must be a JSON object"}` {
			t.Fatalf("%s: %d %s", body, rec.Code, rec.Body)
		}
	}
}

func TestNRCPasswordIsMaskedEverywhere(t *testing.T) {
	a := newActors(t)
	rec := a.do("PUT", "/v1/settings", a.admin, `{"modules.nrc.email": "me@example.com", "modules.nrc.password": "hunter2"}`)
	if rec.Code != 200 || contains(rec.Body.String(), "hunter2") {
		t.Fatalf("bulk put: %d %s", rec.Code, rec.Body)
	}
	pw := decode(t, rec)["modules"].(map[string]any)["nrc"].(map[string]any)["password"]
	if pw != "••••••••" {
		t.Fatalf("password = %v", pw)
	}
	for _, url := range []string{"/v1/settings", "/v1/settings/modules.nrc.password"} {
		if body := a.do("GET", url, a.user, "").Body.String(); contains(body, "hunter2") {
			t.Fatalf("%s leaks the password: %s", url, body)
		}
	}
	rec = a.do("PUT", "/v1/settings/modules.nrc.password", a.admin, `{"value": "again"}`)
	if rec.Code != 200 || contains(rec.Body.String(), "again") {
		t.Fatalf("single put echoes the secret: %s", rec.Body)
	}
}

func TestStatsCacheClearAndAdminGating(t *testing.T) {
	a := newActors(t)
	covers := filepath.Join(a.dataDir, "cache", "covers")
	os.MkdirAll(covers, 0o755)
	os.WriteFile(filepath.Join(covers, "a.jpg"), make([]byte, 100), 0o644)
	os.WriteFile(filepath.Join(covers, "b.jpg"), make([]byte, 50), 0o644)

	st := decode(t, a.do("GET", "/v1/settings/stats", a.user, ""))
	if st["cache"].(map[string]any)["covers_bytes"] != float64(150) || st["cache"].(map[string]any)["total_bytes"] != float64(150) {
		t.Fatalf("stats = %v", st)
	}
	db := st["database"].(map[string]any)
	if db["size_bytes"].(float64) != 0 {
		t.Fatalf("a member sees the server's database size: %v", db)
	}
	if adminDB := decode(t, a.do("GET", "/v1/settings/stats", a.admin, ""))["database"].(map[string]any); adminDB["size_bytes"].(float64) <= 0 {
		t.Fatalf("admin database = %v", adminDB)
	}
	if db["entry_count"] != float64(0) || db["feed_count"] != float64(0) {
		t.Fatalf("database = %v", db)
	}

	if rec := a.do("POST", "/v1/settings/cache/clear", a.user, ""); rec.Code != 403 {
		t.Fatalf("non-admin clear: %d", rec.Code)
	}
	rec := a.do("POST", "/v1/settings/cache/clear", a.admin, "")
	if rec.Code != 200 || decode(t, rec)["deleted"] != float64(2) {
		t.Fatalf("clear: %d %s", rec.Code, rec.Body)
	}
	if left, _ := os.ReadDir(covers); len(left) != 0 {
		t.Fatalf("%d files left", len(left))
	}
}

func TestRetentionCleanupUsesTheSchedulersHook(t *testing.T) {
	calls := 0
	a := newActors(t, server.WithRetention(func() error { calls++; return nil }))
	if rec := a.do("POST", "/v1/settings/cleanup", a.user, ""); rec.Code != 403 {
		t.Fatalf("non-admin: %d", rec.Code)
	}
	rec := a.do("POST", "/v1/settings/cleanup", a.admin, "")
	if rec.Code != 200 || decode(t, rec)["success"] != true || calls != 1 {
		t.Fatalf("%d %s calls %d", rec.Code, rec.Body, calls)
	}
}

// The library statistics are the person's own: followed feeds by kind (not the Saved source), stories, unread and Read
// later, episodes, videos, Up next, books, and the stories their feeds brought on each of the last 14 days, today last
// (not saved links, not hidden stories).
func TestStatsCountThePersonsOwnLibrary(t *testing.T) {
	a := newActors(t)
	app := a.s.App
	today := time.Now().UTC().Format("2006-01-02 15:04:05")
	twoDaysAgo := time.Now().UTC().AddDate(0, 0, -2).Format("2006-01-02 15:04:05")
	run := func(q string) {
		t.Helper()
		if _, err := app.NonconcurrentDB().NewQuery(q).Bind(map[string]any{"u": a.userRec.Id, "o": a.adminRec.Id, "today": today, "before": twoDaysAgo}).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	run(`INSERT INTO categories (id, user_id, title) VALUES ('c1', {:u}, 'c'), ('c2', {:o}, 'c')`)
	run(`INSERT INTO feeds (id, user_id, category_id, title, feed_url, kind, source_type, failing_since) VALUES
		('a1', {:u}, 'c1', 'a', 'https://a.test/1', 'articles', '', ''), ('a2', {:u}, 'c1', 'b', 'https://a.test/2', 'articles', '', '2026-01-01 00:00:00'),
		('sv', {:u}, 'c1', 'Saved', 'https://a.test/saved', 'articles', 'saved', ''), ('s1', {:u}, 'c1', 's', 'https://a.test/show', 'show', '', ''),
		('ch', {:u}, 'c1', 'v', 'https://a.test/ch', 'channel', '', ''), ('ox', {:o}, 'c2', 'x', 'https://a.test/1', 'articles', '', '')`)
	run(`INSERT INTO entries (id, user_id, feed_id, hash, title, status, starred, published_at, created_at) VALUES
		('e1', {:u}, 'a1', 'h1', 't', 'unread', 0, '2026-01-01T00:00:00Z', {:today}),
		('e2', {:u}, 'a1', 'h2', 't', 'read', 1, '2026-01-01T00:00:00Z', {:before}),
		('e3', {:u}, 'sv', 'h3', 't', 'unread', 1, '2026-01-01T00:00:00Z', {:today}),
		('e4', {:u}, 'a2', 'h4', 't', 'removed', 0, '2026-01-01T00:00:00Z', {:today}),
		('p1', {:u}, 's1', 'h5', 't', 'unread', 0, '2026-01-01T00:00:00Z', {:today}),
		('v1', {:u}, 'ch', 'h6', 't', 'unread', 0, '2026-01-01T00:00:00Z', {:today}),
		('x1', {:o}, 'ox', 'h7', 't', 'unread', 0, '2026-01-01T00:00:00Z', {:today})`)
	run(`INSERT INTO queue_items (id, user_id, queue, kind, entry_id, title, position) VALUES ('q1', {:u}, 'up_next', 'episode', 'p1', 't', 1)`)
	run(`INSERT INTO books (id, user_id, title, file_size) VALUES ('b1', {:u}, 'B', 1000), ('b2', {:u}, 'C', 500)`)
	run(`INSERT INTO book_progress (id, user_id, book_id, percentage) VALUES ('bp', {:u}, 'b1', 1)`)

	st := decode(t, a.do("GET", "/v1/settings/stats", a.user, ""))
	lib := st["library"].(map[string]any)
	want := map[string]float64{"feeds": 2, "shows": 1, "channels": 1, "failing": 1, "stories": 3, "unread": 2, "read_later": 2, "episodes": 1, "videos": 1, "up_next": 1, "books": 2, "books_bytes": 1500, "books_finished": 1}
	for k, v := range want {
		if lib[k] != v {
			t.Errorf("%s = %v, want %v (%v)", k, lib[k], v, lib)
		}
	}
	arrived := lib["arrived"].([]any)
	if len(arrived) != 14 || arrived[13] != float64(1) || arrived[11] != float64(1) || arrived[12] != float64(0) {
		t.Errorf("arrived = %v", arrived)
	}
	if st["cache"].(map[string]any)["speech_bytes"] != float64(0) {
		t.Errorf("a member sees the speech cache: %v", st["cache"])
	}
	os.MkdirAll(filepath.Join(a.dataDir, "cache", "speech"), 0o755)
	os.WriteFile(filepath.Join(a.dataDir, "cache", "speech", "a.mp3"), make([]byte, 70), 0o644)
	if c := decode(t, a.do("GET", "/v1/settings/stats", a.admin, ""))["cache"].(map[string]any); c["speech_bytes"] != float64(70) {
		t.Errorf("admin speech cache = %v", c)
	}
}

// Without an override the route runs the feed engine's own retention (feeds.Service.RunRetentionCleanup).
func TestRetentionCleanupDefaultsToTheFeedEngine(t *testing.T) {
	b := newActors(t)
	app := b.s.App
	run := func(q string) {
		t.Helper()
		if _, err := app.NonconcurrentDB().NewQuery(q).Bind(map[string]any{"u": b.userRec.Id}).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	run(`INSERT INTO categories (id, user_id, title) VALUES ('c1', {:u}, 'c')`)
	run(`INSERT INTO feeds (id, user_id, category_id, title) VALUES ('f1', {:u}, 'c1', 'f')`)
	run(`INSERT INTO entries (id, user_id, feed_id, hash, title, status, published_at) VALUES ('old', {:u}, 'f1', 'h1', 't', 'unread', '2020-01-01 00:00:00'), ('new', {:u}, 'f1', 'h2', 't', 'unread', '2999-01-01 00:00:00')`)
	run(`INSERT INTO entry_progress (id, user_id, entry_id) VALUES ('p1', {:u}, 'old')`)
	if rec := b.do("POST", "/v1/settings/cleanup", b.admin, ""); rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	var ids []string
	app.DB().NewQuery(`SELECT id FROM entries`).Column(&ids)
	var prog int
	app.DB().NewQuery(`SELECT COUNT(*) FROM entry_progress`).Row(&prog)
	if len(ids) != 1 || ids[0] != "new" || prog != 0 {
		t.Fatalf("entries left %v, progress rows %d", ids, prog)
	}
}

func TestCleanupOlderThan(t *testing.T) {
	a := newActors(t)
	app := a.s.App
	run := func(q string, args map[string]any) {
		t.Helper()
		if _, err := app.DB().NewQuery(q).Bind(args).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	run(`INSERT INTO categories (id, user_id, title) VALUES ('c1', {:u}, 'c')`, map[string]any{"u": a.userRec.Id})
	run(`INSERT INTO feeds (id, user_id, category_id, title) VALUES ('f1', {:u}, 'c1', 'f')`, map[string]any{"u": a.userRec.Id})
	entry := func(id, published string, starred int) {
		run(`INSERT INTO entries (id, user_id, feed_id, hash, title, status, starred, published_at) VALUES ({:id}, {:u}, 'f1', {:id}, 't', 'unread', {:s}, {:p})`,
			map[string]any{"id": id, "u": a.userRec.Id, "s": starred, "p": published})
	}
	entry("old", "2020-01-01 00:00:00", 0)
	entry("oldstar", "2020-01-01 00:00:00", 1)
	entry("new", "2999-01-01 00:00:00", 0)
	run(`INSERT INTO enclosures (id, user_id, entry_id, url) VALUES ('en1', {:u}, 'old', 'https://x/a.mp3')`, map[string]any{"u": a.userRec.Id})
	run(`INSERT INTO entry_progress (id, user_id, entry_id) VALUES ('p1', {:u}, 'old')`, map[string]any{"u": a.userRec.Id})
	run(`INSERT INTO queue_items (id, user_id, queue, kind, entry_id) VALUES ('q1', {:u}, 'a', 'entry', 'old')`, map[string]any{"u": a.userRec.Id})

	// Everyone cleans their own library only: an admin's call leaves another person's articles alone.
	if rec := a.do("POST", "/v1/settings/cleanup/older-than", a.admin, `{"days": 30}`); rec.Code != 200 || decode(t, rec)["deleted"] != float64(0) {
		t.Fatalf("an admin cleaned another person's library: %d %s", rec.Code, rec.Body)
	}
	for _, body := range []string{`{}`, `{"days": 0}`, `{"days": -3}`, `nope`} {
		if rec := a.do("POST", "/v1/settings/cleanup/older-than", a.user, body); rec.Code != 400 {
			t.Errorf("%s: %d", body, rec.Code)
		}
	}
	rec := a.do("POST", "/v1/settings/cleanup/older-than", a.user, `{"days": 30}`)
	if rec.Code != 200 || decode(t, rec)["deleted"] != float64(1) {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	var left []string
	app.DB().NewQuery(`SELECT id FROM entries ORDER BY id`).Column(&left)
	if len(left) != 2 || left[0] != "new" || left[1] != "oldstar" {
		t.Fatalf("left %v (starred are kept by default)", left)
	}
	var enc int
	app.DB().NewQuery(`SELECT (SELECT COUNT(*) FROM enclosures) + (SELECT COUNT(*) FROM entry_progress) + (SELECT COUNT(*) FROM queue_items)`).Row(&enc)
	if enc != 0 {
		t.Fatal("the entry's enclosure, progress or queue rows were not deleted with it")
	}

	a.do("PUT", "/v1/settings/retention.keep_starred", a.admin, `{"value": false}`)
	rec = a.do("POST", "/v1/settings/cleanup/older-than", a.user, `{"days": 30}`)
	if decode(t, rec)["deleted"] != float64(1) {
		t.Fatalf("with keep_starred off: %s", rec.Body)
	}
}

// published_at is ISO text, so the cutoff must be too: with a space-separated cutoff, entries published hours
// before it on the cutoff day were kept.
func TestCleanupOlderThanCutoffDayBoundary(t *testing.T) {
	a := newActors(t)
	app := a.s.App
	run := func(q string, args map[string]any) {
		t.Helper()
		if _, err := app.DB().NewQuery(q).Bind(args).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	run(`INSERT INTO categories (id, user_id, title) VALUES ('c1', {:u}, 'c')`, map[string]any{"u": a.userRec.Id})
	run(`INSERT INTO feeds (id, user_id, category_id, title) VALUES ('f1', {:u}, 'c1', 'f')`, map[string]any{"u": a.userRec.Id})
	cutoff := time.Now().Add(-30 * 24 * time.Hour)
	for id, at := range map[string]time.Time{"before": cutoff.Add(-time.Hour), "after": cutoff.Add(time.Hour)} {
		run(`INSERT INTO entries (id, user_id, feed_id, hash, title, status, published_at) VALUES ({:id}, {:u}, 'f1', {:id}, 't', 'unread', {:p})`,
			map[string]any{"id": id, "u": a.userRec.Id, "p": feedkit.ToISO(at)})
	}
	if rec := a.do("POST", "/v1/settings/cleanup/older-than", a.user, `{"days": 30}`); rec.Code != 200 || decode(t, rec)["deleted"] != float64(1) {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	var left []string
	app.DB().NewQuery(`SELECT id FROM entries`).Column(&left)
	if len(left) != 1 || left[0] != "after" {
		t.Fatalf("left %v", left)
	}
}

func TestHealthReadsSeededModulesAndCoverCache(t *testing.T) {
	a := newActors(t)
	covers := filepath.Join(a.dataDir, "cache", "covers")
	os.MkdirAll(covers, 0o755)
	os.WriteFile(filepath.Join(covers, "a.jpg"), make([]byte, 1<<20), 0o644)
	rec := a.do("GET", "/health", "", "")
	body := decode(t, rec)
	mods := body["modules"].(map[string]any)
	if mods["books"].(map[string]any)["enabled"] != true || mods["nrc"].(map[string]any)["enabled"] != false {
		t.Fatalf("modules = %v", mods)
	}
	cache := body["cache"].(map[string]any)
	if cache["covers"] != float64(1) || cache["size_mb"] != float64(1) {
		t.Fatalf("cache = %v", cache)
	}
	a.do("PUT", "/v1/settings", a.admin, `{"modules.books.enabled": false, "modules.nrc.enabled": true}`)
	mods = decode(t, a.do("GET", "/health", "", ""))["modules"].(map[string]any)
	if mods["books"].(map[string]any)["enabled"] != false || mods["nrc"].(map[string]any)["enabled"] != true {
		t.Fatalf("modules after = %v", mods)
	}
}
