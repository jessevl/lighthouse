// @file routes_entries_test.go
// @description Tests of the entry routes: the listing and its filters, one entry, bulk status, Read later, reading progress, search with FTS5 and its bad-syntax rule, ordering, paging, kind and media_state filters, fetch-content through the Extractor seam and the entry JSON shape.
package feeds_test

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/feeds"
	"lighthouse/internal/testutil"
)

// ─── Listing and one entry ───

func seedEntries(e *env) (feed string, ids []string) {
	feed = e.addFeed("https://example.com/entries-test-feed.xml")
	in := []feeds.NewEntry{
		{Hash: "entry-ops-1", Title: "Test Entry One", URL: "https://example.com/entry-1", Author: "Alice", Content: "<p>First entry content with enough words to generate reading time</p>", PublishedAt: "2026-03-14T10:00:00Z"},
		// A video, not audio: an article feed stores an item with audio as a podcast episode, hidden (feedkit.IsPodcastItem).
		{Hash: "entry-ops-2", Title: "Test Entry Two", URL: "https://example.com/entry-2", Author: "Bob", Content: "<p>Second entry content</p>", PublishedAt: "2026-03-14T11:00:00Z",
			Enclosures: []feeds.Enclosure{{URL: "https://example.com/clip.mp4", MimeType: "video/mp4", Size: 5000}}},
		{Hash: "entry-ops-3", Title: "Test Entry Three", URL: "https://example.com/entry-3", Author: "Charlie", Content: "<p>Third entry</p>", PublishedAt: "2026-03-14T12:00:00Z"},
	}
	if _, err := e.svc.UpsertEntries(e.feed(feed), in); err != nil {
		e.t.Fatal(err)
	}
	for _, h := range []string{"entry-ops-1", "entry-ops-2", "entry-ops-3"} {
		ids = append(ids, e.str(`SELECT id FROM entries WHERE hash = {:h}`, dbx.Params{"h": h}))
	}
	return feed, ids
}

func TestEntriesList(t *testing.T) {
	e := newEnv(t)
	feed, ids := seedEntries(e)
	b := decode(t, e.do("GET", "/v1/entries", nil))
	if b["total"] != float64(3) || len(b["entries"].([]any)) != 3 {
		t.Fatalf("list %v", b)
	}
	// Newest first by default.
	if b["entries"].([]any)[0].(map[string]any)["id"] != ids[2] {
		t.Error("not newest first")
	}
	if got := decode(t, e.do("GET", "/v1/entries?direction=asc", nil))["entries"].([]any)[0].(map[string]any)["id"]; got != ids[0] {
		t.Error("direction=asc")
	}
	// status, limit and offset.
	e.do("PUT", "/v1/entries", map[string]any{"entry_ids": []any{ids[0]}, "status": "read"})
	for _, x := range decode(t, e.do("GET", "/v1/entries?status=unread", nil))["entries"].([]any) {
		if x.(map[string]any)["status"] != "unread" {
			t.Error("status filter")
		}
	}
	b = decode(t, e.do("GET", "/v1/entries?limit=1&offset=1", nil))
	if len(b["entries"].([]any)) != 1 || b["total"] != float64(3) || b["entries"].([]any)[0].(map[string]any)["id"] != ids[1] {
		t.Errorf("paging %v", b)
	}
	if len(decode(t, e.do("GET", "/v1/entries?limit=0", nil))["entries"].([]any)) != 0 {
		t.Error("limit=0")
	}
	// A feed's entries.
	b = decode(t, e.do("GET", "/v1/feeds/"+feed+"/entries", nil))
	if b["total"] != float64(3) {
		t.Errorf("feed entries %v", b)
	}
	status(t, e.do("GET", "/v1/feeds/nosuchfeed00001/entries", nil), 404)
	// Malformed numeric parameters are a 400, never a 500.
	for _, q := range []string{"limit=abc", "offset=x", "before=yesterday", "after=1.5"} {
		if rec := e.do("GET", "/v1/entries?"+q, nil); rec.Code != 400 {
			t.Errorf("%s: %d", q, rec.Code)
		}
	}
}

func TestEntryShape(t *testing.T) {
	e := newEnv(t)
	_, ids := seedEntries(e)
	rec := e.do("GET", "/v1/entries/"+ids[1], nil)
	status(t, rec, 200)
	b := decode(t, rec)
	if b["id"] != ids[1] || b["title"] != "Test Entry Two" || b["status"] != "unread" || b["author"] != "" && b["author"] != "Bob" {
		t.Errorf("entry %v", b)
	}
	feed, _ := b["feed"].(map[string]any)
	if feed == nil || feed["kind"] != "articles" || feed["source_type"] != "rss" || feed["category"].(map[string]any)["title"] != "Feeds" || feed["icon"] != nil {
		t.Errorf("feed %v", feed)
	}
	encl := b["enclosures"].([]any)
	if len(encl) != 1 || encl[0].(map[string]any)["mime_type"] != "video/mp4" || encl[0].(map[string]any)["size"] != float64(5000) || encl[0].(map[string]any)["entry_id"] != ids[1] {
		t.Errorf("enclosures %v", encl)
	}
	// Articles carry no media state; absent things are null, not 0 or "".
	one := decode(t, e.do("GET", "/v1/entries/"+ids[0], nil))
	if one["enclosures"] != nil || one["media_state"] != nil || one["arrived_at"] != nil || one["progress"] != nil || one["duration"] != float64(0) {
		t.Errorf("nulls: %v", one)
	}
	for _, k := range []string{"id", "user_id", "feed_id", "status", "hash", "title", "url", "comments_url", "published_at", "created_at", "changed_at", "content", "author", "share_code",
		"starred", "reading_time", "image_url", "download_failed", "media_state", "arrived_at", "duration", "media_meta", "progress", "enclosures", "tags", "feed"} {
		if _, ok := one[k]; !ok {
			t.Errorf("entry lacks %q", k)
		}
	}
	if m, ok := one["media_meta"].(map[string]any); !ok || len(m) != 0 {
		t.Errorf("media_meta %v", one["media_meta"])
	}
	if tags, ok := one["tags"].([]any); !ok || len(tags) != 0 {
		t.Errorf("tags %v", one["tags"])
	}
	// Inline tags are stripped from titles.
	e.srv.App.NonconcurrentDB().NewQuery(`UPDATE entries SET title = 'A <em>fine</em> day' WHERE id = {:id}`).Bind(dbx.Params{"id": ids[0]}).Execute()
	if decode(t, e.do("GET", "/v1/entries/"+ids[0], nil))["title"] != "A fine day" {
		t.Error("title tags not stripped")
	}
	rec = e.do("GET", "/v1/entries/nosuchentry0001", nil)
	if rec.Code != 404 || decode(t, rec)["error_message"] == nil {
		t.Errorf("missing: %d %s", rec.Code, rec.Body.String())
	}
}

func TestEntryMediaFieldsAreReturnedAsStored(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://show.example/feed.xml", withField("kind", "show"), withField("artwork_url", "https://show.example/a.jpg"))
	id := e.addEntry(feed, "ep1", daysAgo(1), entryField("media_state", "queued"), entryField("arrived_at", 1700000000000), entryField("duration", 3723),
		entryField("media_meta", []byte(`{"video_id":"abc","chapters":[{"t":0,"title":"Intro"}]}`)))
	e.srv.App.NonconcurrentDB().NewQuery(`INSERT INTO entry_progress (id, user_id, entry_id, fraction, paragraph, seconds, duration, device_id, device_name, updated_at)
		VALUES ('progress0000001', {:u}, {:e}, 0.25, 0, 900, 3600, 'd', 'n', 1700000001000)`).Bind(dbx.Params{"u": e.user.Id, "e": id}).Execute()
	b := decode(t, e.do("GET", "/v1/entries/"+id, nil))
	if b["media_state"] != "queued" || b["arrived_at"] != float64(1700000000000) || b["duration"] != float64(3723) {
		t.Errorf("media fields %v", b)
	}
	if b["media_meta"].(map[string]any)["video_id"] != "abc" || b["feed"].(map[string]any)["kind"] != "show" || b["feed"].(map[string]any)["artwork_url"] != "https://show.example/a.jpg" {
		t.Errorf("meta/feed %v", b)
	}
	p := b["progress"].(map[string]any)
	if p["seconds"] != float64(900) || p["fraction"] != 0.25 || p["duration"] != float64(3600) || p["updated_at"] != float64(1700000001000) {
		t.Errorf("progress %v", p)
	}
	// The listing filters on kind and media_state.
	e.addEntry(e.addFeed("https://news.example/feed.xml"), "art", daysAgo(1))
	if n := decode(t, e.do("GET", "/v1/entries?kind=show", nil))["total"]; n != float64(1) {
		t.Errorf("kind=show %v", n)
	}
	if n := decode(t, e.do("GET", "/v1/entries?kind=articles,show", nil))["total"]; n != float64(2) {
		t.Errorf("kind=articles,show %v", n)
	}
	if n := decode(t, e.do("GET", "/v1/entries?media_state=queued,library", nil))["total"]; n != float64(1) {
		t.Errorf("media_state %v", n)
	}
	for _, q := range []string{"kind=podcast", "kind=,", "media_state=unknown"} {
		if rec := e.do("GET", "/v1/entries?"+q, nil); rec.Code != 400 {
			t.Errorf("%s: %d", q, rec.Code)
		}
	}
}

func TestEntriesBeforeAndAfter(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://ba.example/feed.xml")
	a := e.addEntry(feed, "a", time.Unix(1_700_000_000, 0))
	b := e.addEntry(feed, "b", time.Unix(1_700_100_000, 0))
	c := e.addEntry(feed, "c", time.Unix(1_700_200_000, 0))
	list := func(q string) []string {
		var out []string
		for _, x := range decode(t, e.do("GET", "/v1/entries?direction=asc&"+q, nil))["entries"].([]any) {
			out = append(out, x.(map[string]any)["hash"].(string))
		}
		return out
	}
	if got := list("before=1700150000"); strings.Join(got, "") != "ab" {
		t.Errorf("before: %v", got)
	}
	if got := list("after=1700050000"); strings.Join(got, "") != "bc" {
		t.Errorf("after: %v", got)
	}
	// The id bounds compare insertion order (ids are random text now).
	if got := list("before_entry_id=" + c); strings.Join(got, "") != "ab" {
		t.Errorf("before_entry_id: %v", got)
	}
	if got := list("after_entry_id=" + a); strings.Join(got, "") != "bc" {
		t.Errorf("after_entry_id: %v", got)
	}
	if got := list("order=id"); strings.Join(got, "") != "abc" {
		t.Errorf("order=id: %v", got)
	}
	_ = b
}

func TestBulkStatus(t *testing.T) {
	e := newEnv(t)
	_, ids := seedEntries(e)
	status(t, e.do("PUT", "/v1/entries", map[string]any{"entry_ids": []any{ids[0], ids[1]}, "status": "read"}), 204)
	if e.count(`SELECT COUNT(*) FROM entries WHERE status = 'read'`) != 2 {
		t.Error("not read")
	}
	status(t, e.do("PUT", "/v1/entries", map[string]any{"entry_ids": []any{ids[0]}, "status": "removed"}), 204)
	if e.str(`SELECT status FROM entries WHERE id = {:i}`, dbx.Params{"i": ids[0]}) != "removed" {
		t.Error("not removed")
	}
	if e.str(`SELECT changed_at FROM entries WHERE id = {:i}`, dbx.Params{"i": ids[0]}) < time.Now().UTC().Add(-time.Minute).Format("2006-01-02 15:04:05") {
		t.Error("changed_at not set")
	}
	for name, body := range map[string]map[string]any{
		"invalid status": {"entry_ids": []any{ids[0]}, "status": "invalid"},
		"no ids":         {"entry_ids": []any{}, "status": "read"},
		"no status":      {"entry_ids": []any{ids[0]}},
		"no body":        {},
	} {
		if rec := e.do("PUT", "/v1/entries", body); rec.Code != 400 {
			t.Errorf("%s: %d", name, rec.Code)
		}
	}
}

// ─── Read later ───

func TestBookmark(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://rl.example/f")
	var ids []string
	for i := 0; i < 3; i++ {
		ids = append(ids, e.addEntry(feed, fmt.Sprintf("rl-%d", i), daysAgo(float64(i)/10)))
	}
	foreignUser, _ := e.newUser()
	foreign := e.addEntry(e.addFeedFor(foreignUser, mustFolder(t, e, foreignUser.Id), "https://rl.example/o"), "rl-foreign", daysAgo(0))
	starred := func(id string) int {
		return e.count(`SELECT starred FROM entries WHERE id = {:i}`, dbx.Params{"i": id})
	}
	put := func(id string, body any) int { return e.do("PUT", "/v1/entries/"+id+"/bookmark", body).Code }

	t.Run("starred true is idempotent", func(t *testing.T) {
		if put(ids[0], map[string]any{"starred": true}) != 204 || put(ids[0], map[string]any{"starred": true}) != 204 || starred(ids[0]) != 1 {
			t.Error("not set")
		}
	})
	t.Run("starred false clears the flag", func(t *testing.T) {
		if put(ids[0], map[string]any{"starred": false}) != 204 || starred(ids[0]) != 0 || put(ids[0], map[string]any{"starred": false}) != 204 || starred(ids[0]) != 0 {
			t.Error("not cleared")
		}
	})
	t.Run("no body toggles", func(t *testing.T) {
		if put(ids[1], nil) != 204 || starred(ids[1]) != 1 || put(ids[1], nil) != 204 || starred(ids[1]) != 0 {
			t.Error("no toggle")
		}
	})
	t.Run("a malformed or irrelevant body falls back to the toggle", func(t *testing.T) {
		if put(ids[2], "{nope") != 204 || starred(ids[2]) != 1 || put(ids[2], map[string]any{}) != 204 || starred(ids[2]) != 0 {
			t.Error("no fallback")
		}
	})
	t.Run("another user's entry cannot be flagged", func(t *testing.T) {
		if put(foreign, map[string]any{"starred": true}) != 404 || starred(foreign) != 0 {
			t.Error("flagged")
		}
	})
}

func TestEntryIDsFilter(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://rl.example/f")
	a := e.addEntry(feed, "a", daysAgo(3))
	b := e.addEntry(feed, "b", daysAgo(2))
	c := e.addEntry(feed, "c", daysAgo(1))
	foreignUser, _ := e.newUser()
	foreign := e.addEntry(e.addFeedFor(foreignUser, mustFolder(t, e, foreignUser.Id), "https://rl.example/o"), "foreign", daysAgo(0))
	body := decode(t, e.do("GET", "/v1/entries?entry_ids="+a+","+c, nil))
	if body["total"] != float64(2) {
		t.Fatalf("%v", body)
	}
	got := map[any]bool{}
	for _, x := range body["entries"].([]any) {
		got[x.(map[string]any)["id"]] = true
	}
	if !got[a] || !got[c] || got[b] {
		t.Errorf("got %v", got)
	}
	if decode(t, e.do("GET", "/v1/entries?entry_ids="+foreign, nil))["total"] != float64(0) {
		t.Error("another user's entry listed")
	}
	many := make([]string, 501)
	for i := range many {
		many[i] = fmt.Sprintf("%015d", i)
	}
	for name, q := range map[string]string{"not an id": "entry_ids=1,abc", "empty": "entry_ids=", "too many": "entry_ids=" + strings.Join(many, ","), "injection": "entry_ids=" + a + "'--"} {
		if rec := e.do("GET", "/v1/entries?"+q, nil); rec.Code != 400 {
			t.Errorf("%s: %d", name, rec.Code)
		}
	}
}

// ─── Search ───

func TestSearch(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://s.example/f")
	e.addEntry(feed, "1", daysAgo(1), entryField("title", "Rust async runtimes"), entryField("content", "<p>Tokio and friends</p>"), entryField("author", "Ferris"))
	e.addEntry(feed, "2", daysAgo(2), entryField("title", "Baking sourdough"), entryField("content", "<p>Flour, water, salt. C++ is not involved</p>"), entryField("url", "https://bread.example/loaf"))
	e.addEntry(feed, "3", daysAgo(3), entryField("title", "foo-bar baz"))
	search := func(q string) (int, float64) {
		rec := e.do("GET", "/v1/entries?search="+urlEscape(q), nil)
		if rec.Code != 200 {
			return rec.Code, 0
		}
		return 200, decode(t, rec)["total"].(float64)
	}
	for q, want := range map[string]float64{
		"rust": 1, "sourdough": 1, "tokio": 1, "ferris": 1, "bread": 1, // title, content, author, url
		"rust OR bread": 2, "rust AND tokio": 1, "rust NOT tokio": 0, "ru*": 1, "nothingmatches": 0,
		`"flour, water"`: 1,
	} {
		if code, n := search(q); code != 200 || n != want {
			t.Errorf("%q: %d %v, want %v", q, code, n, want)
		}
	}
	// Bad syntax is never a 500: it is searched for as plain terms, and only a query with nothing to search is a 400.
	for q, want := range map[string]float64{
		`"unclosed`: 0, "C++": 1, "foo-bar": 1, "foo:bar": 1, "rust (": 1, "AND": 1, "rust OR": 0, "*": 0,
	} {
		if code, n := search(q); code != 200 || n != want {
			t.Errorf("bad syntax %q: %d %v, want 200 %v", q, code, n, want)
		}
	}
	// Anything else on the query still applies, and other users' entries never appear.
	other, _ := e.newUser()
	e.addEntry(e.addFeedFor(other, mustFolder(t, e, other.Id), "https://s.example/o"), "x", daysAgo(1), entryField("title", "Rust for others"))
	if _, n := search("rust"); n != 1 {
		t.Errorf("another user's entry found: %v", n)
	}
	b := decode(t, e.do("GET", "/v1/entries?status=read&search=rust", nil))
	if b["total"] != float64(0) {
		t.Error("search ignored the status filter")
	}
	// The index follows updates and deletes.
	e.srv.App.NonconcurrentDB().NewQuery(`UPDATE entries SET title = 'Zig comptime' WHERE hash = '1'`).Execute()
	if _, n := search("zig"); n != 1 {
		t.Error("an update was not indexed")
	}
	if _, n := search("rust"); n != 0 {
		t.Error("the old title is still indexed")
	}
}

func urlEscape(s string) string {
	return strings.NewReplacer(" ", "%20", `"`, "%22", "+", "%2B", "&", "%26", "#", "%23", "*", "%2A", "(", "%28", ")", "%29").Replace(s)
}

// ─── Progress ───

func TestEntryProgress(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://ep.example/f")
	mine := e.addEntry(feed, "ep-1", daysAgo(1))
	mine2 := e.addEntry(feed, "ep-2", daysAgo(2))
	other, _ := e.newUser()
	foreign := e.addEntry(e.addFeedFor(other, mustFolder(t, e, other.Id), "https://ep.example/o"), "ep-foreign", daysAgo(1))
	put := func(id string, body any) (int, map[string]any) {
		rec := e.do("PUT", "/v1/entries/"+id+"/progress", body)
		var b map[string]any
		if rec.Code == 200 {
			b = decode(t, rec)
		}
		return rec.Code, b
	}
	if rec := e.doAs("", "GET", "/v1/entries/progress", nil); rec.Code != 401 {
		t.Errorf("unauthenticated: %d", rec.Code)
	}

	t.Run("upserts, and the newer write wins", func(t *testing.T) {
		if code, _ := put(mine, map[string]any{"fraction": 0.3, "paragraph": 4, "device_id": "d1", "device_name": "your phone"}); code != 200 {
			t.Fatal(code)
		}
		time.Sleep(5 * time.Millisecond)
		code, b := put(mine, map[string]any{"fraction": 0.6, "paragraph": 9, "device_id": "d2", "device_name": "your computer"})
		if code != 200 || b["fraction"] != 0.6 || b["paragraph"] != float64(9) || b["seconds"] != nil || b["duration"] != nil {
			t.Fatalf("%d %v", code, b)
		}
		if e.count(`SELECT COUNT(*) FROM entry_progress WHERE entry_id = {:e}`, dbx.Params{"e": mine}) != 1 || e.str(`SELECT device_id FROM entry_progress WHERE entry_id = {:e}`, dbx.Params{"e": mine}) != "d2" ||
			e.count(`SELECT paragraph FROM entry_progress WHERE entry_id = {:e}`, dbx.Params{"e": mine}) != 9 {
			t.Error("row not updated in place")
		}
	})
	t.Run("clamps the fraction and rejects a missing one", func(t *testing.T) {
		time.Sleep(5 * time.Millisecond)
		code, b := put(mine2, map[string]any{"fraction": 7, "device_id": "d1", "device_name": "x"})
		if code != 200 || b["fraction"] != float64(1) || b["paragraph"] != nil {
			t.Errorf("%d %v", code, b)
		}
		if code, _ := put(mine2, map[string]any{"device_id": "d1"}); code != 400 {
			t.Errorf("missing fraction: %d", code)
		}
		if code, _ := put(mine2, "{nope"); code != 400 {
			t.Errorf("bad body: %d", code)
		}
	})
	t.Run("media sends seconds and duration, the fraction follows", func(t *testing.T) {
		code, b := put(mine2, map[string]any{"seconds": 30, "duration": 120})
		if code != 200 || b["fraction"] != 0.25 || b["seconds"] != float64(30) || b["duration"] != float64(120) {
			t.Errorf("%d %v", code, b)
		}
		if code, b := put(mine2, map[string]any{"fraction": 0.5, "seconds": -1, "paragraph": 1.5, "device_id": strings.Repeat("x", 100)}); code != 200 || b["seconds"] != nil || b["paragraph"] != nil || len(b["device_id"].(string)) != 64 {
			t.Errorf("bad optional fields: %d %v", code, b)
		}
	})
	t.Run("404 for another user's entry or none", func(t *testing.T) {
		if c, _ := put(foreign, map[string]any{"fraction": 0.5}); c != 404 {
			t.Error(c)
		}
		if c, _ := put("nosuchentry0001", map[string]any{"fraction": 0.5}); c != 404 {
			t.Error(c)
		}
	})
	t.Run("lists newest first, filtered by since and limit, and only my own", func(t *testing.T) {
		put(mine, map[string]any{"fraction": 0.7, "device_id": "d3", "device_name": "x"})
		time.Sleep(5 * time.Millisecond)
		put(mine2, map[string]any{"fraction": 0.2, "device_id": "d3", "device_name": "x"})
		e.doAs(mustToken(t, e, other), "PUT", "/v1/entries/"+foreign+"/progress", map[string]any{"fraction": 0.9})
		all := decodeList(t, e.do("GET", "/v1/entries/progress", nil))
		if len(all) != 2 || all[0]["entry_id"] != mine2 || all[1]["entry_id"] != mine || all[0]["device_name"] != "x" {
			t.Fatalf("list %v", all)
		}
		if got := decodeList(t, e.do("GET", fmt.Sprintf("/v1/entries/progress?since=%.0f", all[0]["updated_at"]), nil)); len(got) != 0 {
			t.Errorf("since: %v", got)
		}
		if got := decodeList(t, e.do("GET", "/v1/entries/progress?limit=1", nil)); len(got) != 1 {
			t.Errorf("limit: %v", got)
		}
		if got := decodeList(t, e.do("GET", "/v1/entries/progress?limit=99999", nil)); len(got) != 2 {
			t.Errorf("limit cap: %v", got)
		}
	})
	t.Run("rows go with their entry", func(t *testing.T) {
		if err := deleteEntry(e, mine2); err != nil {
			t.Fatal(err)
		}
		all := decodeList(t, e.do("GET", "/v1/entries/progress", nil))
		if len(all) != 1 || all[0]["entry_id"] != mine {
			t.Errorf("list %v", all)
		}
	})
}

func mustToken(t *testing.T, e *env, u *core.Record) string {
	t.Helper()
	return "Bearer " + testutil.Token(t, u)
}

func deleteEntry(e *env, id string) error {
	rec, err := e.srv.App.FindRecordById("entries", id)
	if err != nil {
		return err
	}
	return e.srv.App.Delete(rec)
}

// ─── Fetch content (the Extractor seam) ───

func TestFetchContent(t *testing.T) {
	ex := &fakeExtractor{results: map[string]*feeds.Extracted{
		"https://fc.example/story": {Content: "<p>The extracted article</p>", ImageURL: "https://fc.example/pic.jpg"},
	}, errs: map[string]error{"https://fc.example/err": fmt.Errorf("blocked")}}
	e := newEnvWith(t, func(s *feeds.Service) { s.Extractor = ex })
	feed := e.addFeed("https://fc.example/feed.xml", withField("scraper_rules", "main"), withField("cookie", "a=b"))
	get := func(id, q string) (int, map[string]any) {
		rec := e.do("GET", "/v1/entries/"+id+"/fetch-content"+q, nil)
		if rec.Code != 200 {
			return rec.Code, nil
		}
		return 200, decode(t, rec)
	}
	story := e.addEntry(feed, "story", daysAgo(1), entryField("url", "https://fc.example/story"), entryField("content", "<p>teaser</p>"))
	code, b := get(story, "")
	if code != 200 || b["content"] != "<p>The extracted article</p>" || b["url"] != "https://fc.example/story" || b["image_url"] != "https://fc.example/pic.jpg" {
		t.Fatalf("%d %v", code, b)
	}
	if e.count(`SELECT content_fetched FROM entries WHERE id = {:i}`, dbx.Params{"i": story}) != 1 || e.str(`SELECT content FROM entries WHERE id = {:i}`, dbx.Params{"i": story}) != "<p>The extracted article</p>" {
		t.Error("not stored")
	}
	if ex.opts[0].ScraperRules != "main" || ex.opts[0].Cookie != "a=b" {
		t.Errorf("options %+v", ex.opts[0])
	}
	// Stored full text is returned without another extraction, unless forced.
	n := len(ex.asked)
	get(story, "")
	if len(ex.asked) != n {
		t.Error("extracted again")
	}
	get(story, "?force=true")
	if len(ex.asked) != n+1 {
		t.Error("force did not extract")
	}
	// A failed extraction returns what is stored and marks nothing fetched.
	bad := e.addEntry(feed, "bad", daysAgo(1), entryField("url", "https://fc.example/err"), entryField("content", "<p>teaser</p>"))
	if code, b := get(bad, ""); code != 200 || b["content"] != "<p>teaser</p>" || e.count(`SELECT content_fetched FROM entries WHERE id = {:i}`, dbx.Params{"i": bad}) != 0 {
		t.Errorf("%d %v", code, b)
	}
	// A page the extractor found nothing in, whose feed text is already a whole article, is marked fetched.
	whole := e.addEntry(feed, "whole", daysAgo(1), entryField("url", "https://fc.example/none"), entryField("content", "<p>"+strings.Repeat("word ", 600)+"</p>"))
	get(whole, "")
	if e.count(`SELECT content_fetched FROM entries WHERE id = {:i}`, dbx.Params{"i": whole}) != 1 {
		t.Error("whole feed article not marked fetched")
	}
	// Hacker News: the article its feed text names is read, the HN page becomes the comments link; Ask HN keeps its text.
	hnEntry := e.addEntry(feed, "hn", daysAgo(1), entryField("url", hn), entryField("content", hnrss("https://fc.example/story")))
	ex.results["https://fc.example/story"] = &feeds.Extracted{Content: "<p>HN article</p>"}
	code, b = get(hnEntry, "")
	if code != 200 || b["url"] != "https://fc.example/story" || b["comments_url"] != hn || b["content"] != "<p>HN article</p>" {
		t.Errorf("hn %d %v", code, b)
	}
	ask := e.addEntry(feed, "ask", daysAgo(1), entryField("url", "https://news.ycombinator.com/item?id=9"), entryField("content", "<p>Ask HN text</p>"))
	asked := len(ex.asked)
	code, b = get(ask, "")
	if code != 200 || b["content"] != "<p>Ask HN text</p>" || b["comments_url"] != "https://news.ycombinator.com/item?id=9" || len(ex.asked) != asked {
		t.Errorf("ask %d %v", code, b)
	}
	// An entry without a URL, and another user's entry.
	none := e.addEntry(feed, "nourl", daysAgo(1), entryField("content", "<p>x</p>"))
	if code, b := get(none, ""); code != 200 || b["content"] != "<p>x</p>" {
		t.Errorf("no url: %d %v", code, b)
	}
	other, _ := e.newUser()
	foreign := e.addEntry(e.addFeedFor(other, mustFolder(t, e, other.Id), "https://fc.example/o"), "foreign", daysAgo(1), entryField("url", "https://fc.example/story"))
	if code, _ := get(foreign, ""); code != 404 {
		t.Errorf("foreign: %d", code)
	}
}

func TestFetchContentWithoutAnExtractorKeepsTheFeedText(t *testing.T) {
	e := newEnv(t) // the default no-op extractor
	feed := e.addFeed("https://fc.example/feed.xml")
	id := e.addEntry(feed, "s", daysAgo(1), entryField("url", "https://fc.example/s"), entryField("content", "<p>feed text</p>"))
	rec := e.do("GET", "/v1/entries/"+id+"/fetch-content", nil)
	status(t, rec, 200)
	if decode(t, rec)["content"] != "<p>feed text</p>" || e.count(`SELECT content_fetched FROM entries WHERE id = {:i}`, dbx.Params{"i": id}) != 0 {
		t.Error("the feed text changed")
	}
}
