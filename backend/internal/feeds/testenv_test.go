// @file testenv_test.go
// @description Test environment of the feeds package's external tests: a wired server with a user and a fake web instead of the network, plus helpers that insert feeds, entries and settings directly (because POST /v1/feeds starts a background fetch that would race the assertions).
// Used by: the *_test.go files of package feeds_test.
package feeds_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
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
	"lighthouse/internal/server"
	"lighthouse/internal/testutil"
)

// reply is a canned answer of the fake web.
type reply struct {
	status  int
	body    string
	headers map[string]string
}

// fakeWeb answers every request from a table and records what was asked. An unknown URL is a 404.
type fakeWeb struct {
	mu     sync.Mutex
	routes map[string]reply
	asked  []string
	hdrs   []http.Header
}

func (w *fakeWeb) on(url string, r reply) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.routes == nil {
		w.routes = map[string]reply{}
	}
	w.routes[url] = r
}

func (w *fakeWeb) requests() []string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return append([]string(nil), w.asked...)
}

func (w *fakeWeb) RoundTrip(r *http.Request) (*http.Response, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.asked = append(w.asked, r.URL.String())
	w.hdrs = append(w.hdrs, r.Header.Clone())
	rp, ok := w.routes[r.URL.String()]
	if !ok {
		rp = reply{status: 404}
	}
	if rp.status == 0 {
		rp.status = 200
	}
	h := http.Header{}
	for k, v := range rp.headers {
		h.Set(k, v)
	}
	return &http.Response{StatusCode: rp.status, Header: h, Body: io.NopCloser(strings.NewReader(rp.body)), Request: r}, nil
}

type env struct {
	t     *testing.T
	srv   *testutil.Server
	svc   *feeds.Service
	web   *fakeWeb
	user  *core.Record
	token string
}

var emailSeq int

func newEnv(t *testing.T) *env { return newEnvWith(t, nil) }

// newEnvWith builds the server, then lets tune adjust the service before anything runs.
func newEnvWith(t *testing.T, tune func(*feeds.Service)) *env {
	t.Helper()
	dataDir := t.TempDir()
	cfg, err := config.Load(func(k string) string {
		return map[string]string{"SECRET_KEY": "test-secret", "LIGHTHOUSE_DEV": "true", "DATA_DIR": dataDir}[k]
	})
	if err != nil {
		t.Fatal(err)
	}
	var svc *feeds.Service
	srv := testutil.NewServer(t, func(app *tests.TestApp) { svc = server.Setup(app, cfg, "test") })
	web := &fakeWeb{}
	svc.HTTP.Transport = web
	svc.HTTP.Resolver = func(context.Context, string) ([]string, error) { return []string{"93.184.215.14"}, nil }
	svc.HTTP.DisableThrottle = true
	svc.FirstTickDelay = time.Hour
	if tune != nil {
		tune(svc)
	}
	// Registered after the app's own cleanup, so it runs first: background work ends before the database closes.
	t.Cleanup(svc.Wait)
	e := &env{t: t, srv: srv, svc: svc, web: web}
	e.user, e.token = e.newUser()
	if err := accounts.CreateDefaultFolder(srv.App, e.user.Id); err != nil {
		t.Fatal(err)
	}
	return e
}

func (e *env) newUser() (*core.Record, string) {
	emailSeq++
	u := testutil.CreateUser(e.t, e.srv.App, "user"+string(rune('a'+emailSeq%26))+strings.Repeat("x", emailSeq/26)+"@example.test", "password123")
	return u, "Bearer " + testutil.Token(e.t, u)
}

// do runs a request as the env's user (token "" signs in as that user; use doAs for another one).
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

func (e *env) doRaw(method, url, contentType, body string) *httptest.ResponseRecorder {
	e.t.Helper()
	return e.srv.Do(testutil.Request{Method: method, URL: url, Token: e.token, Body: body, Headers: map[string]string{"Content-Type": contentType}})
}

// json decodes a response body.
func decode(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("not a JSON object (%d): %q", rec.Code, rec.Body.String())
	}
	return out
}

func decodeList(t *testing.T, rec *httptest.ResponseRecorder) []map[string]any {
	t.Helper()
	var out []map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("not a JSON array (%d): %q", rec.Code, rec.Body.String())
	}
	return out
}

func status(t *testing.T, rec *httptest.ResponseRecorder, want int) {
	t.Helper()
	if rec.Code != want {
		t.Fatalf("status %d, want %d: %s", rec.Code, want, rec.Body.String())
	}
}

// ids and rows ------------------------------------------------------------------

func (e *env) folderID(title string) string {
	e.t.Helper()
	var id string
	err := e.srv.App.DB().NewQuery(`SELECT id FROM categories WHERE user_id = {:u} AND title = {:t}`).Bind(dbx.Params{"u": e.user.Id, "t": title}).Row(&id)
	if err != nil {
		e.t.Fatalf("no folder %q: %v", title, err)
	}
	return id
}

type feedOpt func(r *core.Record)

func withField(k string, v any) feedOpt { return func(r *core.Record) { r.Set(k, v) } }

// addFeed inserts a feed of user, due in a day (so no tick picks it up), and returns its id.
func (e *env) addFeedFor(user *core.Record, folder, url string, opts ...feedOpt) string {
	e.t.Helper()
	col, _ := e.srv.App.FindCollectionByNameOrId("feeds")
	r := core.NewRecord(col)
	r.Set("user_id", user.Id)
	r.Set("category_id", folder)
	r.Set("feed_url", url)
	r.Set("title", url)
	r.Set("source_type", "rss")
	r.Set("source_config", types.JSONRaw("{}"))
	r.Set("kind", "articles")
	r.Set("content_fetch_policy", "rss_only")
	r.Set("content_source", "site")
	r.Set("next_check_at", time.Now().Add(24*time.Hour).UTC().Format("2006-01-02 15:04:05"))
	r.Set("created_at", time.Now().UTC().Format("2006-01-02 15:04:05"))
	for _, o := range opts {
		o(r)
	}
	if err := e.srv.App.Save(r); err != nil {
		e.t.Fatalf("add feed %s: %v", url, err)
	}
	return r.Id
}

func (e *env) addFeed(url string, opts ...feedOpt) string {
	return e.addFeedFor(e.user, e.folderID("Feeds"), url, opts...)
}

type entryOpt func(r *core.Record)

// addEntry inserts an entry of the feed's owner.
func (e *env) addEntry(feedID, hash string, published time.Time, opts ...entryOpt) string {
	e.t.Helper()
	var uid string
	if err := e.srv.App.DB().NewQuery(`SELECT user_id FROM feeds WHERE id = {:f}`).Bind(dbx.Params{"f": feedID}).Row(&uid); err != nil {
		e.t.Fatal(err)
	}
	col, _ := e.srv.App.FindCollectionByNameOrId("entries")
	r := core.NewRecord(col)
	r.Set("user_id", uid)
	r.Set("feed_id", feedID)
	r.Set("hash", hash)
	r.Set("title", hash)
	r.Set("status", "unread")
	r.Set("published_at", published.UTC().Format("2006-01-02T15:04:05.000Z"))
	r.Set("created_at", time.Now().UTC().Format("2006-01-02 15:04:05"))
	r.Set("changed_at", time.Now().UTC().Format("2006-01-02 15:04:05"))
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

func entryField(k string, v any) entryOpt { return func(r *core.Record) { r.Set(k, v) } }

func (e *env) setSetting(key string, value any) {
	e.t.Helper()
	raw, _ := json.Marshal(value)
	col, _ := e.srv.App.FindCollectionByNameOrId("settings")
	r, err := e.srv.App.FindFirstRecordByData("settings", "key", key)
	if err != nil {
		r = core.NewRecord(col)
		r.Set("key", key)
		r.Set("scope", "system")
	}
	r.Set("value", types.JSONRaw(raw))
	if err := e.srv.App.Save(r); err != nil {
		e.t.Fatal(err)
	}
}

// query helpers

func (e *env) count(sql string, args ...dbx.Params) int {
	e.t.Helper()
	p := dbx.Params{}
	if len(args) > 0 {
		p = args[0]
	}
	var n int
	if err := e.srv.App.DB().NewQuery(sql).Bind(p).Row(&n); err != nil {
		e.t.Fatalf("%s: %v", sql, err)
	}
	return n
}

func (e *env) str(sql string, args ...dbx.Params) string {
	e.t.Helper()
	p := dbx.Params{}
	if len(args) > 0 {
		p = args[0]
	}
	var s string
	if err := e.srv.App.DB().NewQuery(sql).Bind(p).Row(&s); err != nil {
		e.t.Fatalf("%s: %v", sql, err)
	}
	return s
}

func (e *env) feedRow(id string) dbx.NullStringMap {
	e.t.Helper()
	var rows []dbx.NullStringMap
	if err := e.srv.App.DB().NewQuery(`SELECT * FROM feeds WHERE id = {:id}`).Bind(dbx.Params{"id": id}).All(&rows); err != nil || len(rows) != 1 {
		e.t.Fatalf("feed %s: %v", id, err)
	}
	return rows[0]
}

func (e *env) feed(id string) *feeds.Feed {
	e.t.Helper()
	f, err := e.svc.LoadFeed(id)
	if err != nil {
		e.t.Fatal(err)
	}
	return f
}

func daysAgo(n float64) time.Time { return time.Now().Add(-time.Duration(n * 24 * float64(time.Hour))) }
