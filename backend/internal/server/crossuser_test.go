// @file crossuser_test.go
// @description The cross-user matrix: person A owns one of everything (folder, feed, entry, progress, highlight, queue item, book with its progress, highlight and bookmark, collection, mute rule, saved view, icon); person B calls every /v1 route that takes an id with A's ids and every list route. Id routes must answer 404 (or refuse the body), lists must not show A's rows, and after the whole walk A's rows are byte for byte what they were. A second test walks the route sources, so a new /v1 route cannot be added without joining the matrix or the short list of routes that hold no person's data.
package server_test

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/dbx"
)

// leakMarker is in the title or text of every row person A owns; a response to B must never carry it.
const leakMarker = "A-PRIVATE"

type matrixRoute struct {
	method, path, body string
	// want is the status B must get; 0 means "any answer, but A's data stays out and unchanged" (lists, own-scope routes).
	want int
}

// matrixRoutes uses {c} folder, {f} feed, {e} entry, {en} enclosure, {h} entry highlight, {q} queue item, {b} book,
// {bh} book highlight, {bm} bookmark, {col} collection, {m} mute rule, {v} saved view, {ic} icon, all A's; {eb} and
// {bb}, {colb} are B's own entry, book and collection, for the routes that take two ids.
var matrixRoutes = []matrixRoute{
	{"GET", "/v1/categories", "", 0},
	{"PUT", "/v1/categories/order", `{"ids":["{c}"]}`, 0},
	{"PUT", "/v1/categories/{c}", `{"title":"hijack"}`, 404},
	{"DELETE", "/v1/categories/{c}", "", 404},
	{"PUT", "/v1/categories/{c}/mark-all-as-read", "", 404},
	{"GET", "/v1/categories/{c}/entries", "", 404},
	{"GET", "/v1/feeds", "", 0},
	{"GET", "/v1/feeds/counters", "", 0},
	{"PUT", "/v1/feeds/refresh", "", 0},
	{"PUT", "/v1/feeds/content-fetch-policy", `{"policy":"rss_only"}`, 0},
	{"POST", "/v1/feeds", `{"feed_url":"https://example.com/b.xml","category_id":"{c}","title":"x"}`, 0},
	{"GET", "/v1/feeds/{f}", "", 404},
	{"PUT", "/v1/feeds/{f}", `{"title":"hijack"}`, 404},
	{"DELETE", "/v1/feeds/{f}", "", 404},
	{"PUT", "/v1/feeds/{f}/refresh", "", 404},
	{"PUT", "/v1/feeds/{f}/mark-all-as-read", "", 404},
	{"GET", "/v1/feeds/{f}/icon", "", 404},
	{"GET", "/v1/feeds/{f}/stats", "", 404},
	{"GET", "/v1/feeds/{f}/entries", "", 404},
	{"GET", "/v1/feeds/{f}/media", "", 404},
	{"PUT", "/v1/feeds/{f}/media", `{"arrival":"queue"}`, 404},
	{"GET", "/v1/icons/{ic}", "", 404},
	{"GET", "/v1/podcast-artwork/{f}", "", 404},
	{"GET", "/v1/entries", "", 0},
	{"GET", "/v1/entries?feed_id={f}", "", 0},
	{"GET", "/v1/entries/progress", "", 0},
	{"PUT", "/v1/entries/{e}/progress", `{"fraction":0.5,"updated_at":9999999999999}`, 404},
	{"GET", "/v1/entries/{e}", "", 404},
	{"POST", "/v1/entries/{e}/translate", `{"to":"nl"}`, 404},
	{"GET", "/v1/today?tz=Europe/Amsterdam", "", 0},
	{"POST", "/v1/today/add", "", 0},
	{"POST", "/v1/today/bind", "", 0},
	{"POST", "/v1/today/lead", `{"id":"{e}"}`, 404},
	{"POST", "/v1/today/hold", `{"id":"{e}"}`, 404},
	{"POST", "/v1/today/unhold", `{"id":"{e}"}`, 0},
	{"PUT", "/v1/today/weights", `{"feed_id":"{f}","bump":true}`, 404},
	{"DELETE", "/v1/today/weights", "", 0},
	{"PUT", "/v1/today/options", `{"evening":true,"weekend":true}`, 0},
	{"GET", "/v1/today/issues", "", 0},
	{"GET", "/v1/today/issues/{e}", "", 404},
	{"PUT", "/v1/entries", `{"entry_ids":["{e}"],"status":"read"}`, 0},
	{"PUT", "/v1/entries/{e}/bookmark", "", 404},
	{"GET", "/v1/entries/{e}/fetch-content", "", 404},
	{"GET", "/v1/entries/{e}/chapters", "", 404},
	{"GET", "/v1/entries/{e}/transcript", "", 404},
	{"GET", "/v1/entries/{e}/highlights", "", 404},
	{"POST", "/v1/entries/{e}/highlights", `{"text":"x","paragraph":0,"start":0,"end":1}`, 404},
	{"PUT", "/v1/entries/{e}/highlights/{h}", `{"note":"hijack"}`, 404},
	{"DELETE", "/v1/entries/{e}/highlights/{h}", "", 404},
	{"PUT", "/v1/entries/{eb}/highlights/{h}", `{"note":"hijack"}`, 404},
	{"DELETE", "/v1/entries/{eb}/highlights/{h}", "", 404},
	{"GET", "/v1/highlights", "", 0},
	{"GET", "/v1/mute-rules", "", 0},
	{"DELETE", "/v1/mute-rules/{m}", "", 404},
	{"GET", "/v1/views", "", 0},
	{"PUT", "/v1/views/order", `{"ids":["{v}"]}`, 0},
	{"PUT", "/v1/views/{v}", `{"name":"hijack"}`, 404},
	{"DELETE", "/v1/views/{v}", "", 404},
	{"GET", "/v1/export", "", 0},
	{"GET", "/v1/search/reddit?q=A-PRIVATE", "", 0},
	{"GET", "/v1/queue", "", 0},
	{"POST", "/v1/queue", `{"queue":"up_next","kind":"episode","at":"last","entry_id":"{e}"}`, 404},
	{"PUT", "/v1/queue/order", `{"ids":["{q}"]}`, 0},
	{"DELETE", "/v1/queue/{q}", "", 404},
	{"DELETE", "/v1/queue", "", 0},
	{"GET", "/v1/media/summary", "", 0},
	{"POST", "/v1/media/sweep/undo", "", 0},
	{"PUT", "/v1/entries/media-state", `{"entry_ids":["{e}"],"state":"library"}`, 0},
	{"PUT", "/v1/entries/{e}/media-state", `{"state":"library"}`, 404},
	{"PUT", "/v1/enclosures/{en}", `{"media_progression":1}`, 404},
	{"GET", "/v1/enclosures/{en}/file", "", 404},
	{"GET", "/v1/books", "", 0},
	{"GET", "/v1/books/{b}", "", 404},
	{"PUT", "/v1/books/{b}", `{"title":"hijack"}`, 404},
	{"DELETE", "/v1/books/{b}", "", 404},
	{"GET", "/v1/books/{b}/file", "", 404},
	{"GET", "/v1/books/{b}/cover", "", 404},
	{"PUT", "/v1/books/{b}/cover", "x", 404},
	{"GET", "/v1/books/{b}/progress", "", 404},
	{"PUT", "/v1/books/{b}/progress", `{"cfi":"x","percentage":1}`, 404},
	{"GET", "/v1/books/{b}/highlights", "", 404},
	{"POST", "/v1/books/{b}/highlights", `{"cfi_range":"x","text":"x"}`, 404},
	{"PUT", "/v1/books/{b}/highlights/{bh}", `{"note":"hijack"}`, 404},
	{"DELETE", "/v1/books/{b}/highlights/{bh}", "", 404},
	{"PUT", "/v1/books/{bb}/highlights/{bh}", `{"note":"hijack"}`, 404},
	{"DELETE", "/v1/books/{bb}/highlights/{bh}", "", 404},
	{"GET", "/v1/books/{b}/bookmarks", "", 404},
	{"POST", "/v1/books/{b}/bookmarks", `{"cfi":"x"}`, 404},
	{"DELETE", "/v1/books/{b}/bookmarks/{bm}", "", 404},
	{"DELETE", "/v1/books/{bb}/bookmarks/{bm}", "", 404},
	{"GET", "/v1/book-collections", "", 0},
	{"PUT", "/v1/book-collections/{col}", `{"name":"hijack"}`, 404},
	{"DELETE", "/v1/book-collections/{col}", "", 404},
	{"PUT", "/v1/book-collections/{col}/books/{bb}", "", 404},
	{"PUT", "/v1/book-collections/{colb}/books/{b}", "", 404},
	{"DELETE", "/v1/book-collections/{col}/books/{b}", "", 404},
	{"DELETE", "/v1/book-collections/{colb}/books/{b}", "", 0}, // idempotent: nothing of B's is there to remove
	{"GET", "/v1/book-opds", "", 0},
	{"GET", "/v1/settings", "", 0},
	{"GET", "/v1/settings/stats", "", 0},
	{"GET", "/v1/me", "", 0},
}

// noPersonalData are the /v1 routes that read or write nothing a person owns: outside services and the server's own
// numbers. Each has its reason; a route not here and not in matrixRoutes fails TestEveryV1RouteIsInTheMatrix.
var noPersonalData = map[string]string{
	"POST /discover":                            "fetches a public URL",
	"POST /resolve":                             "fetches a public URL",
	"GET /search/youtube":                       "outside search",
	"GET /podcasts/search":                      "iTunes search",
	"GET /podcasts/top":                         "iTunes chart (subscribed marks are the caller's)",
	"GET /youtube/search":                       "outside search",
	"GET /youtube-avatar/{channelId}":           "public avatar",
	"GET /youtube/{videoId}/comments":           "public comments",
	"GET /youtube/{videoId}/storyboard":         "public",
	"GET /youtube/{videoId}/captions":           "public",
	"GET /youtube/{videoId}/captions/{lang}":    "public",
	"POST /youtube/open":                        "creates the caller's own entry",
	"POST /save":                                "creates the caller's own entry",
	"POST /import":                              "creates the caller's own feeds",
	"POST /categories":                          "creates the caller's own folder",
	"POST /mute-rules":                          "creates the caller's own rule",
	"POST /views":                               "creates the caller's own view",
	"POST /books":                               "uploads into the caller's own library",
	"POST /book-collections":                    "creates the caller's own collection",
	"POST /book-opds/rotate":                    "rotates the caller's own token",
	"GET /sponsorblock/{videoId}":               "public cache by video",
	"GET /comments/hn/{id}":                     "outside service",
	"GET /comments/reddit/{subreddit}/{postId}": "outside service",
	"GET /dictionary/{lang}/{word}":             "outside service",
	"GET /tv/channels":                          "public lineup",
	"GET /tv/guide":                             "public guide",
	"PUT /settings":                             "the caller's own scope; admin-only for the system (settings tests)",
	"GET /settings/{key}":                       "the caller's own scope (settings tests)",
	"PUT /settings/{key}":                       "the caller's own scope (settings tests)",
	"POST /settings/cache/clear":                "admin-only server cache",
	"POST /settings/cleanup":                    "admin-only server retention",
	"POST /settings/cleanup/older-than":         "the caller's own articles (settings tests)",
	"PUT /me/password":                          "the caller's own password",
	"GET /people":                               "admin-only (people tests)",
	"POST /people":                              "admin-only (people tests)",
	"PUT /people/{id}":                          "admin-only (people tests)",
	"DELETE /people/{id}":                       "admin-only (people tests)",
	"GET /ai":                                   "the caller's own AI choices (compass tests)",
	"POST /ai/test":                             "admin-only check of a Compass address",
	"GET /ai/usage":                             "admin-only counts of the app's Compass use (compass tests)",
	"POST /ai/digest":                           "the caller's own stories (compass tests)",
	"GET /entries/{id}/speech":                  "503 without Compass; another person's story is a 404 (compass tests)",
	"GET /entries/{id}/speech/{n}":              "503 without Compass; another person's story is a 404 (compass tests)",
	"GET /speech/preview":                       "a fixed sentence",
}

type seeded struct{ ids map[string]string }

func seed(t *testing.T, a *actors) (A, B seeded) {
	t.Helper()
	run := func(q string, p map[string]any) {
		t.Helper()
		if _, err := a.s.App.DB().NewQuery(q).Bind(p).Execute(); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	build := func(who, tag, marker string) seeded {
		p := func(extra ...any) map[string]any {
			m := map[string]any{"u": who, "mk": marker}
			for i := 0; i+1 < len(extra); i += 2 {
				m[extra[i].(string)] = extra[i+1]
			}
			return m
		}
		id := func(k string) string { return (tag + k + "xxxxxxxxxxxxxxx")[:15] }
		run(`INSERT INTO categories (id, user_id, title) VALUES ({:id}, {:u}, {:mk})`, p("id", id("c")))
		run(`INSERT INTO feeds (id, user_id, category_id, title, feed_url, source_type, kind, disabled) VALUES ({:id}, {:u}, {:c}, {:mk}, {:url}, 'rss', 'show', 1)`, p("id", id("f"), "c", id("c"), "url", "https://"+tag+".example/feed.xml"))
		run(`INSERT INTO entries (id, user_id, feed_id, hash, title, content, status, published_at, url) VALUES ({:id}, {:u}, {:f}, {:id}, {:mk}, {:mk}, 'unread', '2024-05-01 00:00:00', 'https://x.example/a')`, p("id", id("e"), "f", id("f")))
		run(`INSERT INTO enclosures (id, user_id, entry_id, url) VALUES ({:id}, {:u}, {:e}, 'https://x.example/a.mp3')`, p("id", id("en"), "e", id("e")))
		run(`INSERT INTO entry_progress (id, user_id, entry_id, fraction, updated_at) VALUES ({:id}, {:u}, {:e}, 0.25, 1)`, p("id", id("p"), "e", id("e")))
		run(`INSERT INTO entry_highlights (id, user_id, entry_id, text, note) VALUES ({:id}, {:u}, {:e}, {:mk}, {:mk})`, p("id", id("h"), "e", id("e")))
		run(`INSERT INTO queue_items (id, user_id, queue, kind, entry_id, position, title) VALUES ({:id}, {:u}, 'a', 'entry', {:e}, 1, {:mk})`, p("id", id("q"), "e", id("e")))
		run(`INSERT INTO books (id, user_id, title, author, publisher, language, description, cover_path, epub_path, isbn, series, series_index, tags, metadata, created_at, updated_at) VALUES ({:id}, {:u}, {:mk}, {:mk}, '', '', '', '', '', '', '', 0, '[]', '{}', '2024-01-01 00:00:00', '2024-01-01 00:00:00')`, p("id", id("b")))
		run(`INSERT INTO book_progress (id, user_id, book_id, cfi, percentage) VALUES ({:id}, {:u}, {:b}, 'cfi', 0.5)`, p("id", id("bp"), "b", id("b")))
		run(`INSERT INTO book_highlights (id, user_id, book_id, cfi_range, text, note) VALUES ({:id}, {:u}, {:b}, 'r', {:mk}, {:mk})`, p("id", id("bh"), "b", id("b")))
		run(`INSERT INTO book_bookmarks (id, user_id, book_id, cfi, snippet) VALUES ({:id}, {:u}, {:b}, 'cfi', {:mk})`, p("id", id("bm"), "b", id("b")))
		run(`INSERT INTO book_collections (id, user_id, name) VALUES ({:id}, {:u}, {:mk})`, p("id", id("col")))
		run(`INSERT INTO book_collection_items (id, user_id, collection_id, book_id) VALUES ({:id}, {:u}, {:col}, {:b})`, p("id", id("ci"), "col", id("col"), "b", id("b")))
		run(`INSERT INTO mute_rules (id, user_id, pattern, scope, match, action) VALUES ({:id}, {:u}, {:mk}, 'all', 'contains', 'hide')`, p("id", id("m")))
		run(`INSERT INTO saved_views (id, user_id, name, query, position) VALUES ({:id}, {:u}, {:mk}, {:mk}, 1)`, p("id", id("v")))
		run(`INSERT INTO icons (id, data, mime_type, hash) VALUES ({:id}, 'data:x', 'image/png', {:id})`, p("id", id("ic")))
		run(`INSERT INTO feed_icons (id, feed_id, icon_id) VALUES ({:id}, {:f}, {:ic})`, p("id", id("fi"), "f", id("f"), "ic", id("ic")))
		run(`INSERT INTO settings (id, key, value, scope) VALUES ({:id}, 'marker', {:v}, {:s})`, p("id", id("s"), "v", `"`+marker+`"`, "s", "user:"+who))
		return seeded{ids: map[string]string{
			"c": id("c"), "f": id("f"), "e": id("e"), "en": id("en"), "h": id("h"), "q": id("q"), "b": id("b"), "bh": id("bh"),
			"bm": id("bm"), "col": id("col"), "m": id("m"), "v": id("v"), "ic": id("ic"),
		}}
	}
	return build(a.adminRec.Id, "a", leakMarker), build(a.userRec.Id, "b", "B-OWN")
}

var snapshotTables = []string{"categories", "feeds", "entries", "enclosures", "entry_progress", "entry_highlights", "queue_items", "books",
	"book_progress", "book_highlights", "book_bookmarks", "book_collections", "book_collection_items", "mute_rules", "saved_views", "feed_icons"}

// snapshot is a hash of every row the person owns.
func snapshot(t *testing.T, a *actors, owner string) map[string]string {
	t.Helper()
	out := map[string]string{}
	for _, tbl := range snapshotTables {
		h := sha256.New()
		cond := `user_id = {:u}`
		if tbl == "feed_icons" {
			cond = `feed_id IN (SELECT id FROM feeds WHERE user_id = {:u})`
		}
		var rows []dbx.NullStringMap
		if err := a.s.App.DB().NewQuery(`SELECT * FROM ` + tbl + ` WHERE ` + cond + ` ORDER BY id`).Bind(dbx.Params{"u": owner}).All(&rows); err != nil {
			t.Fatal(err)
		}
		for _, r := range rows {
			keys := make([]string, 0, len(r))
			for k := range r {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			for _, k := range keys {
				fmt.Fprintf(h, "%s|%s=%v\n", tbl, k, r[k].String)
			}
		}
		out[tbl] = hex.EncodeToString(h.Sum(nil))
	}
	return out
}

func TestPersonBCannotReachPersonAThroughAnyRoute(t *testing.T) {
	a := newActors(t) // adminRec is person A, userRec person B; neither is the owner
	A, B := seed(t, a)
	tokenB := a.user
	before := snapshot(t, a, a.adminRec.Id)
	subst := func(s string) string {
		for k, v := range A.ids {
			s = strings.ReplaceAll(s, "{"+k+"}", v)
		}
		for k, v := range map[string]string{"eb": B.ids["e"], "bb": B.ids["b"], "colb": B.ids["col"]} {
			s = strings.ReplaceAll(s, "{"+k+"}", v)
		}
		return s
	}
	for _, r := range matrixRoutes {
		url := subst(r.path)
		rec := a.do(r.method, url, tokenB, subst(r.body))
		if r.want != 0 && rec.Code != r.want {
			t.Errorf("B %s %s: %d %s, want %d", r.method, url, rec.Code, rec.Body.String(), r.want)
		}
		if rec.Code == 500 {
			t.Errorf("B %s %s: 500 %s", r.method, url, rec.Body.String())
		}
		if strings.Contains(rec.Body.String(), leakMarker) {
			t.Errorf("B %s %s shows A's data: %s", r.method, url, rec.Body.String())
		}
	}
	after := snapshot(t, a, a.adminRec.Id)
	for tbl := range before {
		if after[tbl] != before[tbl] {
			t.Errorf("the walk changed person A's rows in %s", tbl)
		}
	}
	// And B's own rows are reachable, so the 404s above are about ownership and not a broken fixture.
	for _, p := range []string{"/v1/feeds/" + B.ids["f"], "/v1/entries/" + B.ids["e"], "/v1/books/" + B.ids["b"], "/v1/categories/" + B.ids["c"] + "/entries"} {
		if rec := a.do("GET", p, tokenB, ""); rec.Code != 200 {
			t.Errorf("B's own %s: %d %s", p, rec.Code, rec.Body)
		}
	}
}

func TestPersonAArtAndOPDSLinksAreNotBsToUse(t *testing.T) {
	a := newActors(t)
	A, _ := seed(t, a)
	// B's art key cannot open A's pictures; A's OPDS token is A's alone and the folder is not open without it.
	keyB := decode(t, a.do("GET", "/v1/me", a.user, ""))["art_key"].(string)
	for _, kind := range []string{"entry", "feed", "book"} {
		if rec := a.s.Get("/art/"+keyB+"/"+kind+"/"+A.ids["e"], ""); rec.Code == 200 {
			t.Errorf("B's art key opened A's %s: %d", kind, rec.Code)
		}
	}
	if rec := a.s.Get("/opds/not-a-token", ""); rec.Code == 200 {
		t.Errorf("OPDS without a token: %d", rec.Code)
	}
}

func TestPersonBCannotUseAnExportOrSearchToSeeA(t *testing.T) {
	a := newActors(t)
	seed(t, a)
	for _, p := range []string{"/v1/export", "/v1/entries?search=" + leakMarker, "/v1/entries?q=" + leakMarker, "/v1/highlights", "/v1/books?search=" + leakMarker} {
		if rec := a.do("GET", p, a.user, ""); strings.Contains(rec.Body.String(), leakMarker) {
			t.Errorf("%s shows A's data: %s", p, rec.Body)
		}
	}
}

// routeSource finds `g.METHOD("/path"` registrations on the /v1 group in the route files.
var routeSource = regexp.MustCompile(`\bg\.(GET|POST|PUT|DELETE)\("([^"]+)"`)

func TestEveryV1RouteIsInTheMatrix(t *testing.T) {
	covered := map[string]bool{}
	norm := func(method, path string) string {
		path = strings.TrimPrefix(path, "/v1")
		path = regexp.MustCompile(`\{[A-Za-z]+\}`).ReplaceAllString(path, "{}")
		if i := strings.Index(path, "?"); i >= 0 {
			path = path[:i]
		}
		return method + " " + path
	}
	for _, r := range matrixRoutes {
		covered[norm(r.method, regexp.MustCompile(`\{(c|f|e|en|h|q|b|bh|bm|col|m|v|ic|eb|bb|colb)\}`).ReplaceAllString(r.path, "{x}"))] = true
	}
	for k := range noPersonalData {
		covered[norm(strings.Fields(k)[0], strings.Fields(k)[1])] = true
	}
	files, _ := filepath.Glob("../*/*.go")
	more, _ := filepath.Glob("./*.go")
	files = append(files, more...)
	found := 0
	for _, f := range files {
		if strings.HasSuffix(f, "_test.go") {
			continue
		}
		src, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range routeSource.FindAllStringSubmatch(string(src), -1) {
			found++
			if !covered[norm(m[1], m[2])] {
				t.Errorf("%s: route %s %s is in neither the cross-user matrix nor the list of routes without personal data", filepath.Base(f), m[1], m[2])
			}
		}
	}
	if found < 100 {
		t.Fatalf("only %d routes found: the route sources moved?", found)
	}
}

// Removing a person takes every table's rows with them (feeds, entries, progress, highlights, queue, books, collections,
// rules, views, settings) and leaves the other person's rows as they were.
func TestRemovingAPersonLeavesNoRowsAndTouchesNoOneElse(t *testing.T) {
	a := newActors(t)
	seed(t, a)
	before := snapshot(t, a, a.adminRec.Id)
	if rec := a.do("DELETE", "/v1/people/"+a.userRec.Id, a.admin, ""); rec.Code != 204 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	after := snapshot(t, a, a.userRec.Id)
	for tbl, h := range after {
		if h != snapshot(t, &actors{s: a.s}, "nobody")[tbl] {
			t.Errorf("rows of the removed person are left in %s", tbl)
		}
	}
	var n int
	a.s.App.DB().NewQuery(`SELECT COUNT(*) FROM settings WHERE scope = {:s}`).Bind(dbx.Params{"s": "user:" + a.userRec.Id}).Row(&n)
	if n != 0 {
		t.Errorf("%d settings of the removed person are left", n)
	}
	for tbl, h := range snapshot(t, a, a.adminRec.Id) {
		if before[tbl] != h {
			t.Errorf("removing a person changed the other person's %s", tbl)
		}
	}
}
