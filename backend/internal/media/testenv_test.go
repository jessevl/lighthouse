// @file testenv_test.go
// @description Test environment of the media package: a wired server (the real routes and the real ingester), users with tokens, and helpers that insert feeds, entries, queue rows and sweeps directly. Nothing touches the network: probes are replaced by a fake and the comments fetches by stubs.
// Used by: the *_test.go files of package media_test.
package media_test

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"

	"lighthouse/internal/accounts"
	"lighthouse/internal/config"
	"lighthouse/internal/feeds"
	"lighthouse/internal/media"
	"lighthouse/internal/server"
	"lighthouse/internal/testutil"
)

// fakeProbes answers the YouTube probes from tables and records the calls.
type fakeProbes struct {
	mu       sync.Mutex
	short    func(id string) (bool, bool)
	watch    func(id string) *media.WatchInfo
	channel  func(feedURL string) *media.ChannelInfo
	calls    []string
	chanAsks []string
}

func (f *fakeProbes) Short(_ context.Context, id string) (bool, bool) {
	f.mu.Lock()
	f.calls = append(f.calls, "short:"+id)
	f.mu.Unlock()
	if f.short == nil {
		return false, true
	}
	return f.short(id)
}

func (f *fakeProbes) Watch(_ context.Context, id string) *media.WatchInfo {
	f.mu.Lock()
	f.calls = append(f.calls, "watch:"+id)
	f.mu.Unlock()
	if f.watch == nil {
		return &media.WatchInfo{Duration: 300}
	}
	return f.watch(id)
}

func (f *fakeProbes) Channel(_ context.Context, feedURL string) *media.ChannelInfo {
	f.mu.Lock()
	f.chanAsks = append(f.chanAsks, feedURL)
	f.mu.Unlock()
	if f.channel == nil {
		return nil
	}
	return f.channel(feedURL)
}

type env struct {
	t      *testing.T
	srv    *testutil.Server
	svc    *feeds.Service
	probes *fakeProbes
	ing    *media.Ingester
	user   *core.Record
	token  string
}

var emailSeq int

func newEnv(t *testing.T, opts ...server.Option) *env {
	t.Helper()
	dataDir := t.TempDir()
	cfg, err := config.Load(func(k string) string {
		return map[string]string{"SECRET_KEY": "test-secret", "LIGHTHOUSE_DEV": "true", "DATA_DIR": dataDir}[k]
	})
	if err != nil {
		t.Fatal(err)
	}
	var svc *feeds.Service
	srv := testutil.NewServer(t, func(app *tests.TestApp) { svc = server.Setup(app, cfg, "test", opts...) })
	svc.FirstTickDelay = time.Hour
	fp := &fakeProbes{}
	ing := &media.Ingester{Probes: fp, Log: srv.App.Logger()}
	svc.Media = ing
	t.Cleanup(svc.Wait)
	e := &env{t: t, srv: srv, svc: svc, probes: fp, ing: ing}
	e.user, e.token = e.newUser()
	return e
}

func (e *env) newUser() (*core.Record, string) {
	emailSeq++
	u := testutil.CreateUser(e.t, e.srv.App, "user"+strings.Repeat("x", emailSeq)+"@example.test", "password123")
	if err := accounts.CreateDefaultFolder(e.srv.App, u.Id); err != nil {
		e.t.Fatal(err)
	}
	return u, "Bearer " + testutil.Token(e.t, u)
}

func (e *env) do(method, url string, body any) *httptest.ResponseRecorder {
	return e.doAs(e.token, method, url, body)
}

func (e *env) doAs(token, method, url string, body any) *httptest.ResponseRecorder {
	e.t.Helper()
	var b string
	switch v := body.(type) {
	case nil:
	case string:
		b = v
	default:
		raw, err := json.Marshal(v)
		if err != nil {
			e.t.Fatal(err)
		}
		b = string(raw)
	}
	return e.srv.Do(testutil.Request{Method: method, URL: url, Token: token, Body: b})
}

func decode(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("not a JSON object (%d): %q", rec.Code, rec.Body.String())
	}
	return out
}

func status(t *testing.T, rec *httptest.ResponseRecorder, want int) {
	t.Helper()
	if rec.Code != want {
		t.Fatalf("status %d, want %d: %s", rec.Code, want, rec.Body.String())
	}
}

func (e *env) folderID(user *core.Record) string {
	e.t.Helper()
	var id string
	if err := e.srv.App.DB().NewQuery(`SELECT id FROM categories WHERE user_id = {:u} LIMIT 1`).Bind(dbx.Params{"u": user.Id}).Row(&id); err != nil {
		e.t.Fatal(err)
	}
	return id
}

const sqlLayout = "2006-01-02 15:04:05"

type opt func(r *core.Record)

func field(k string, v any) opt { return func(r *core.Record) { r.Set(k, v) } }

func (e *env) addFeedFor(user *core.Record, url, kind string, opts ...opt) string {
	e.t.Helper()
	col, _ := e.srv.App.FindCollectionByNameOrId("feeds")
	r := core.NewRecord(col)
	r.Set("user_id", user.Id)
	r.Set("category_id", e.folderID(user))
	r.Set("feed_url", url)
	r.Set("title", url)
	r.Set("source_type", "rss")
	r.Set("source_config", types.JSONRaw("{}"))
	r.Set("kind", kind)
	r.Set("content_fetch_policy", "rss_only")
	r.Set("content_source", "site")
	r.Set("next_check_at", time.Now().Add(24*time.Hour).UTC().Format(sqlLayout))
	r.Set("created_at", time.Now().UTC().Format(sqlLayout))
	for _, o := range opts {
		o(r)
	}
	if err := e.srv.App.Save(r); err != nil {
		e.t.Fatalf("add feed %s: %v", url, err)
	}
	return r.Id
}

func (e *env) addFeed(url, kind string, opts ...opt) string {
	return e.addFeedFor(e.user, url, kind, opts...)
}

func (e *env) addEntryFor(user *core.Record, feedID, hash string, opts ...opt) string {
	e.t.Helper()
	col, _ := e.srv.App.FindCollectionByNameOrId("entries")
	r := core.NewRecord(col)
	r.Set("user_id", user.Id)
	r.Set("feed_id", feedID)
	r.Set("hash", hash)
	r.Set("title", hash)
	r.Set("status", "unread")
	r.Set("published_at", time.Now().UTC().Format("2006-01-02T15:04:05.000Z"))
	r.Set("created_at", time.Now().UTC().Format(sqlLayout))
	r.Set("changed_at", time.Now().UTC().Format(sqlLayout))
	r.Set("tags", types.JSONRaw("[]"))
	r.Set("media_meta", types.JSONRaw("{}"))
	for _, o := range opts {
		o(r)
	}
	if err := e.srv.App.Save(r); err != nil {
		e.t.Fatalf("add entry %s: %v", hash, err)
	}
	return r.Id
}

func (e *env) addEntry(feedID, hash string, opts ...opt) string {
	return e.addEntryFor(e.user, feedID, hash, opts...)
}

func (e *env) addEnclosure(entryID, url, mime string) {
	e.t.Helper()
	col, _ := e.srv.App.FindCollectionByNameOrId("enclosures")
	r := core.NewRecord(col)
	r.Set("user_id", e.user.Id)
	r.Set("entry_id", entryID)
	r.Set("url", url)
	r.Set("mime_type", mime)
	r.Set("size", 1)
	if err := e.srv.App.Save(r); err != nil {
		e.t.Fatal(err)
	}
}

func (e *env) addQueueItem(user *core.Record, queue, kind, entryID string, position float64) string {
	e.t.Helper()
	col, _ := e.srv.App.FindCollectionByNameOrId("queue_items")
	r := core.NewRecord(col)
	r.Set("user_id", user.Id)
	r.Set("queue", queue)
	r.Set("kind", kind)
	r.Set("entry_id", entryID)
	r.Set("position", position)
	r.Set("added_at", 1)
	if err := e.srv.App.Save(r); err != nil {
		e.t.Fatal(err)
	}
	return r.Id
}

func (e *env) count(sql string, p ...dbx.Params) int {
	e.t.Helper()
	params := dbx.Params{}
	if len(p) > 0 {
		params = p[0]
	}
	var n int
	if err := e.srv.App.DB().NewQuery(sql).Bind(params).Row(&n); err != nil {
		e.t.Fatalf("%s: %v", sql, err)
	}
	return n
}

func (e *env) str(sql string, p ...dbx.Params) string {
	e.t.Helper()
	params := dbx.Params{}
	if len(p) > 0 {
		params = p[0]
	}
	var s string
	if err := e.srv.App.DB().NewQuery(sql).Bind(params).Row(&s); err != nil {
		e.t.Fatalf("%s: %v", sql, err)
	}
	return s
}

func (e *env) state(entryID string) string {
	return e.str(`SELECT media_state FROM entries WHERE id = {:id}`, dbx.Params{"id": entryID})
}

func (e *env) feed(id string) *feeds.Feed {
	e.t.Helper()
	f, err := e.svc.LoadFeed(id)
	if err != nil {
		e.t.Fatal(err)
	}
	return f
}
