// @file routes_feeds_test.go
// @description Tests of the feed and folder routes: feed operations, SSRF, the error format, health, secrets, stats, the fetch policy and content-source, plus the refresh endpoints and the media rules of POST /v1/feeds.
package feeds_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"

	"lighthouse/internal/feeds"
)

func TestRequiresASignedInUser(t *testing.T) {
	e := newEnv(t)
	for _, path := range []string{"/v1/feeds", "/v1/categories", "/v1/entries", "/v1/export", "/v1/entries/progress"} {
		rec := e.doAs("", "GET", path, nil)
		if rec.Code != 401 || decode(t, rec)["error_message"] != "Access Unauthorized" {
			t.Errorf("%s: %d %s", path, rec.Code, rec.Body.String())
		}
	}
	if rec := e.do("GET", "/v1/nonexistent", nil); rec.Code != 404 || decode(t, rec)["error_message"] == nil {
		t.Errorf("unknown route: %d %s", rec.Code, rec.Body.String())
	}
}

// ─── Folders ───

func TestCategoriesCRUD(t *testing.T) {
	e := newEnv(t)
	list := decodeList(t, e.do("GET", "/v1/categories", nil))
	if len(list) != 1 || list[0]["title"] != "Feeds" || list[0]["is_system"] != nil {
		t.Fatalf("seeded folder: %v", list)
	}
	rec := e.do("POST", "/v1/categories", map[string]any{"title": "Tech"})
	status(t, rec, 201)
	created := decode(t, rec)
	if created["title"] != "Tech" || created["id"] == "" || created["position"] != float64(1) || created["hide_globally"] != false {
		t.Errorf("created %v", created)
	}
	id := created["id"].(string)
	rec = e.do("PUT", "/v1/categories/"+id, map[string]any{"title": "Updated", "hide_globally": true})
	status(t, rec, 200)
	if b := decode(t, rec); b["title"] != "Updated" || b["hide_globally"] != true {
		t.Errorf("updated %v", b)
	}
	status(t, e.do("DELETE", "/v1/categories/"+id, nil), 204)
	status(t, e.do("DELETE", "/v1/categories/"+id, nil), 404)
	// A duplicate title and a missing one.
	if rec := e.do("POST", "/v1/categories", map[string]any{"title": "Feeds"}); rec.Code != 409 || !strings.Contains(decode(t, rec)["error_message"].(string), "already exists") {
		t.Errorf("duplicate: %d %s", rec.Code, rec.Body.String())
	}
	status(t, e.do("POST", "/v1/categories", map[string]any{}), 400)
	status(t, e.do("POST", "/v1/categories", "not json"), 400)
}

func TestFoldersAreAllOrdinary(t *testing.T) {
	e := newEnv(t)
	first := decodeList(t, e.do("GET", "/v1/categories", nil))[0]["id"].(string)
	rec := e.do("PUT", "/v1/categories/"+first, map[string]any{"title": "Reading"})
	status(t, rec, 200)
	if decode(t, rec)["title"] != "Reading" {
		t.Error("rename")
	}
	status(t, e.do("DELETE", "/v1/categories/"+first, nil), 204)
	if len(decodeList(t, e.do("GET", "/v1/categories", nil))) != 0 {
		t.Error("the default folder could not be deleted")
	}
}

func TestDeletingAFolderWithFeedsIs409(t *testing.T) {
	e := newEnv(t)
	first := e.folderID("Feeds")
	e.addFeed("https://example.com/a.xml")
	rec := e.do("DELETE", "/v1/categories/"+first, nil)
	if rec.Code != 409 || !strings.Contains(decode(t, rec)["error_message"].(string), "Move its feeds") {
		t.Errorf("%d %s", rec.Code, rec.Body.String())
	}
}

func TestEveryFeedGetsAParentFolder(t *testing.T) {
	t.Run("with no folders POST /v1/feeds creates Feeds", func(t *testing.T) {
		e := newEnv(t)
		e.srv.App.NonconcurrentDB().NewQuery(`DELETE FROM categories`).Execute()
		rec := e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://example.com/a.xml"})
		status(t, rec, 201)
		folders := decodeList(t, e.do("GET", "/v1/categories", nil))
		if len(folders) != 1 || folders[0]["title"] != "Feeds" || decode(t, rec)["category"].(map[string]any)["id"] != folders[0]["id"] {
			t.Errorf("folders %v", folders)
		}
	})
	t.Run("without category_id the first folder by title is used", func(t *testing.T) {
		e := newEnv(t)
		e.do("POST", "/v1/categories", map[string]any{"title": "alpha"})
		rec := e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://example.com/b.xml"})
		status(t, rec, 201)
		if decode(t, rec)["category"].(map[string]any)["title"] != "alpha" || len(decodeList(t, e.do("GET", "/v1/categories", nil))) != 2 {
			t.Error("not the first folder by title, case-insensitively")
		}
	})
	t.Run("OPML import of unfoldered feeds lands in a folder", func(t *testing.T) {
		e := newEnv(t)
		e.srv.App.NonconcurrentDB().NewQuery(`DELETE FROM categories`).Execute()
		rec := e.doRaw("POST", "/v1/import", "text/xml", `<?xml version="1.0"?><opml version="2.0"><head/><body>
      <outline type="rss" text="One" title="One" xmlUrl="https://example.com/one.xml"/></body></opml>`)
		status(t, rec, 200)
		folders := decodeList(t, e.do("GET", "/v1/categories", nil))
		if len(folders) != 1 || folders[0]["title"] != "Feeds" {
			t.Fatalf("folders %v", folders)
		}
		if e.str(`SELECT category_id FROM feeds`) != folders[0]["id"] {
			t.Error("feed not in the folder")
		}
	})
}

func TestFolderOrder(t *testing.T) {
	e := newEnv(t)
	for _, f := range decodeList(t, e.do("GET", "/v1/categories", nil)) {
		if _, ok := f["position"].(float64); !ok {
			t.Fatal("no position")
		}
	}
	e.do("POST", "/v1/categories", map[string]any{"title": "Alpha"})
	e.do("POST", "/v1/categories", map[string]any{"title": "Zulu"})
	var ids []any
	for _, f := range decodeList(t, e.do("GET", "/v1/categories", nil)) {
		ids = append([]any{f["id"]}, ids...) // reversed
	}
	rec := e.do("PUT", "/v1/categories/order", map[string]any{"ids": ids})
	status(t, rec, 200)
	for i, f := range decodeList(t, e.do("GET", "/v1/categories", nil)) {
		if f["id"] != ids[i] || f["position"] != float64(i) {
			t.Errorf("after the reorder: %v", f)
		}
	}
	// 400 on a missing, unknown, duplicate or foreign id.
	other, _ := e.newUser()
	e.srv.App.NonconcurrentDB().NewQuery(`INSERT INTO categories (id, user_id, title, position) VALUES ('foreigncat00001', {:u}, 'Theirs', 0)`).Bind(dbx.Params{"u": other.Id}).Execute()
	for name, body := range map[string]any{
		"missing":   map[string]any{"ids": ids[1:]},
		"unknown":   map[string]any{"ids": append(append([]any{}, ids...), "nosuchfolder0001")},
		"duplicate": map[string]any{"ids": []any{ids[0], ids[0], ids[1]}},
		"foreign":   map[string]any{"ids": []any{ids[0], ids[1], "foreigncat00001"}},
		"no ids":    map[string]any{},
		"numbers":   map[string]any{"ids": []any{1, 2, 3}},
	} {
		if rec := e.do("PUT", "/v1/categories/order", body); rec.Code != 400 {
			t.Errorf("%s: %d", name, rec.Code)
		}
	}
}

func TestMarkFolderRead(t *testing.T) {
	e := newEnv(t)
	other := decode(t, e.do("POST", "/v1/categories", map[string]any{"title": "Other"}))["id"].(string)
	in := e.addFeed("https://a.example/f")
	out := e.addFeedFor(e.user, other, "https://b.example/f")
	e.addEntry(in, "i1", daysAgo(1))
	e.addEntry(out, "o1", daysAgo(1))
	status(t, e.do("PUT", "/v1/categories/"+e.folderID("Feeds")+"/mark-all-as-read", nil), 204)
	if e.str(`SELECT status FROM entries WHERE hash = 'i1'`) != "read" || e.str(`SELECT status FROM entries WHERE hash = 'o1'`) != "unread" {
		t.Error("only the folder's entries should be read")
	}
	rec := e.do("GET", "/v1/categories/"+other+"/entries", nil)
	status(t, rec, 200)
	if b := decode(t, rec); b["total"] != float64(1) {
		t.Errorf("folder entries %v", b)
	}
}

// ─── Feeds ───

func TestFeedsCRUD(t *testing.T) {
	e := newEnv(t)
	rec := e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://example.com/feed.xml", "category_id": e.folderID("Feeds")})
	status(t, rec, 201)
	created := decode(t, rec)
	id, _ := created["feed_id"].(string)
	if id == "" || created["id"] != id || created["feed_url"] != "https://example.com/feed.xml" || created["title"] != "https://example.com/feed.xml" {
		t.Fatalf("created %v", created)
	}
	if created["content_fetch_policy"] != "always" || created["kind"] != "articles" || created["source_type"] != "rss" || created["content_source"] != "site" {
		t.Errorf("defaults %v", created)
	}
	e.svc.Wait() // the first refresh and the icon fetch run in the background

	// A duplicate, and an unknown folder.
	rec = e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://example.com/feed.xml", "category_id": e.folderID("Feeds")})
	if rec.Code != 409 || !strings.Contains(decode(t, rec)["error_message"].(string), "already exists") {
		t.Errorf("duplicate: %d %s", rec.Code, rec.Body.String())
	}
	status(t, e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://example.com/other.xml", "category_id": "nosuchfolder0001"}), 404)
	status(t, e.do("POST", "/v1/feeds", map[string]any{}), 400)

	list := decodeList(t, e.do("GET", "/v1/feeds", nil))
	if len(list) != 1 || list[0]["id"] != id {
		t.Errorf("list %v", list)
	}
	got := decode(t, e.do("GET", "/v1/feeds/"+id, nil))
	if got["id"] != id || got["category"].(map[string]any)["title"] != "Feeds" {
		t.Errorf("get %v", got)
	}
	counters := decode(t, e.do("GET", "/v1/feeds/counters", nil))
	if counters["reads"] == nil || counters["unreads"] == nil {
		t.Errorf("counters %v", counters)
	}
	rec = e.do("PUT", "/v1/feeds/"+id, map[string]any{"title": "Updated Feed"})
	status(t, rec, 200)
	if decode(t, rec)["title"] != "Updated Feed" {
		t.Error("title not updated")
	}
	status(t, e.do("GET", "/v1/feeds/nosuchfeed00001", nil), 404)
}

func TestCreateFeedTakesTheFeedsOwnTitleAndSite(t *testing.T) {
	e := newEnv(t)
	e.web.on("https://site.example/feed.xml", reply{body: rssBody})
	rec := e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://site.example/feed.xml"})
	status(t, rec, 201)
	b := decode(t, rec)
	if b["title"] != "Site" || b["site_url"] != "https://site.example" {
		t.Errorf("title %v site %v", b["title"], b["site_url"])
	}
	e.svc.Wait()
	// The first fetch ran in the background.
	if n := e.count(`SELECT COUNT(*) FROM entries`); n != 2 {
		t.Errorf("%d entries after the first fetch", n)
	}
	// A title that looks like a URL is not used.
	rec = e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://site2.example/feed.xml", "title": "https://site2.example/feed.xml"})
	status(t, rec, 201)
	if decode(t, rec)["title"] != "https://site2.example/feed.xml" {
		t.Error("fallback title")
	}
	rec = e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://site3.example/feed.xml", "title": "My name"})
	if decode(t, rec)["title"] != "My name" {
		t.Error("user title")
	}
	e.svc.Wait()
	// A feed that cannot be parsed takes the raw <title>.
	e.web.on("https://site4.example/feed.xml", reply{body: "<broken><title>Raw &amp; Title</title>"})
	rec = e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://site4.example/feed.xml"})
	if decode(t, rec)["title"] != "Raw &amp; Title" {
		t.Errorf("raw title %v", decode(t, rec)["title"])
	}
	e.svc.Wait()
}

func TestCreateFeedKindAndMediaRules(t *testing.T) {
	e := newEnv(t)
	rec := e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://www.youtube.com/feeds/videos.xml?channel_id=UCabcdefghijklmnopqrstuv"})
	status(t, rec, 201)
	if decode(t, rec)["kind"] != "channel" {
		t.Error("a YouTube feed URL is a channel")
	}
	rec = e.do("POST", "/v1/feeds", map[string]any{
		"feed_url": "https://show.example/feed.xml", "kind": "show", "start": "latest",
		"media": map[string]any{"arrival": "up_next", "speed": 1.5, "skip_intro": 30, "allow_shorts": true},
	})
	status(t, rec, 201)
	id := decode(t, rec)["feed_id"].(string)
	if decode(t, rec)["kind"] != "show" || e.str(`SELECT arrival FROM feed_media WHERE feed_id = {:f}`, dbx.Params{"f": id}) != "up_next" ||
		e.str(`SELECT start FROM feed_media WHERE feed_id = {:f}`, dbx.Params{"f": id}) != "latest" ||
		e.count(`SELECT skip_intro FROM feed_media WHERE feed_id = {:f}`, dbx.Params{"f": id}) != 30 {
		t.Error("media rules not stored")
	}
	rules := feeds.ReadRules(e.srv.App, id)
	if rules.Speed != 1.5 || !rules.AllowShorts || rules.PlayOrder != "newest" || !rules.SkipSponsors {
		t.Errorf("rules %+v", rules)
	}
	e.svc.Wait()
	for name, body := range map[string]map[string]any{
		"kind":         {"feed_url": "https://x.example/1", "kind": "podcast"},
		"arrival":      {"feed_url": "https://x.example/2", "media": map[string]any{"arrival": "never"}},
		"speed":        {"feed_url": "https://x.example/3", "media": map[string]any{"speed": 9}},
		"intro":        {"feed_url": "https://x.example/4", "media": map[string]any{"skip_intro": 1.5}},
		"bool":         {"feed_url": "https://x.example/5", "media": map[string]any{"allow_shorts": "yes"}},
		"media object": {"feed_url": "https://x.example/6", "media": "fast"},
		"start":        {"feed_url": "https://x.example/7", "start": "middle"},
	} {
		if rec := e.do("POST", "/v1/feeds", body); rec.Code != 400 {
			t.Errorf("%s: %d %s", name, rec.Code, rec.Body.String())
		}
	}
	e.svc.Wait()
}

func TestDeleteAndMarkAllAsRead(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://example.com/mark-read-feed.xml")
	e.addEntry(id, "mr-1", daysAgo(2))
	e.addEntry(id, "mr-2", daysAgo(1))
	if e.count(`SELECT COUNT(*) FROM entries WHERE status = 'unread'`) != 2 {
		t.Fatal("setup")
	}
	status(t, e.do("PUT", "/v1/feeds/"+id+"/mark-all-as-read", nil), 204)
	if e.count(`SELECT COUNT(*) FROM entries WHERE status = 'read'`) != 2 {
		t.Error("not marked read")
	}
	status(t, e.do("DELETE", "/v1/feeds/"+id, nil), 204)
	if e.count(`SELECT COUNT(*) FROM entries`) != 0 || e.count(`SELECT COUNT(*) FROM feeds`) != 0 {
		t.Error("not deleted with its entries")
	}
	status(t, e.do("DELETE", "/v1/feeds/"+id, nil), 404)
}

func TestFeedCountersReflectEntries(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://example.com/c.xml")
	e.addEntry(id, "u1", daysAgo(1))
	e.addEntry(id, "u2", daysAgo(2))
	e.addEntry(id, "r1", daysAgo(3), entryField("status", "read"))
	e.addEntry(id, "x1", daysAgo(4), entryField("status", "removed"))
	b := decode(t, e.do("GET", "/v1/feeds/counters", nil))
	if b["unreads"].(map[string]any)[id] != float64(2) || b["reads"].(map[string]any)[id] != float64(1) {
		t.Errorf("counters %v", b)
	}
}

func TestFeedHealthFields(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://health.example/a.xml")
	e.addEntry(id, "a1", daysAgo(2))
	e.addEntry(id, "a2", daysAgo(10))
	e.addEntry(id, "a3", daysAgo(45))
	empty := e.addFeed("https://health.example/empty.xml")
	by := map[string]map[string]any{}
	for _, f := range decodeList(t, e.do("GET", "/v1/feeds", nil)) {
		by[f["id"].(string)] = f
	}
	if by[id]["entries_30d"] != float64(2) {
		t.Errorf("entries_30d %v", by[id]["entries_30d"])
	}
	last, _ := time.Parse(time.RFC3339, by[id]["last_entry_at"].(string))
	if last.Before(time.Now().Add(-3 * 24 * time.Hour)) {
		t.Errorf("last_entry_at %v", by[id]["last_entry_at"])
	}
	if by[empty]["last_entry_at"] != nil || by[empty]["entries_30d"] != float64(0) {
		t.Errorf("empty feed: %v", by[empty])
	}
}

func TestFeedSecrets(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://pub.example/rss", withField("username", "me"), withField("password", "s3cret"), withField("cookie", "session=abc"))
	stored := func(col string) string {
		return e.str(`SELECT `+col+` FROM feeds WHERE id = {:id}`, dbx.Params{"id": id})
	}
	list := decodeList(t, e.do("GET", "/v1/feeds", nil))[0]
	one := decode(t, e.do("GET", "/v1/feeds/"+id, nil))
	for _, f := range []map[string]any{list, one} {
		if f["password"] != "" || f["cookie"] != "" || f["has_password"] != true || f["has_cookie"] != true || f["username"] != "me" {
			t.Errorf("secrets leaked or flags missing: %v", f)
		}
	}
	// Empty or missing secrets keep them; a value replaces; null clears.
	status(t, e.do("PUT", "/v1/feeds/"+id, map[string]any{"title": "Pub", "password": "", "cookie": ""}), 200)
	if stored("password") != "s3cret" || stored("cookie") != "session=abc" {
		t.Error("an empty secret cleared the stored one")
	}
	replaced := decode(t, e.do("PUT", "/v1/feeds/"+id, map[string]any{"password": "n3w"}))
	if stored("password") != "n3w" || replaced["password"] != "" {
		t.Error("replace")
	}
	e.svc.Wait()
	cleared := decode(t, e.do("PUT", "/v1/feeds/"+id, map[string]any{"password": nil, "cookie": nil}))
	if stored("password") != "" || stored("cookie") != "" || cleared["has_password"] != false || cleared["has_cookie"] != false {
		t.Error("clear")
	}
	e.svc.Wait()
	for in, want := range map[string]struct {
		present bool
		v       any
		out     string
		ok      bool
	}{
		"missing": {false, nil, "", false}, "empty": {true, "", "", false}, "number": {true, 42.0, "", false},
		"null": {true, nil, "", true}, "value": {true, "x", "x", true},
	} {
		if out, ok := feeds.SecretUpdate(want.present, want.v); out != want.out || ok != want.ok {
			t.Errorf("SecretUpdate %s: %q %v", in, out, ok)
		}
	}
}

func TestSSRFOnFeedWrites(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://pub.example/rss")
	put := func(body map[string]any) int { return e.do("PUT", "/v1/feeds/"+id, body).Code }
	for _, u := range []string{"http://127.0.0.1:3011/v1/me", "http://[::ffff:10.0.0.1]/rss", "http://localhost/rss", "file:///etc/passwd"} {
		if c := put(map[string]any{"feed_url": u}); c != 400 {
			t.Errorf("%s: %d", u, c)
		}
	}
	if e.str(`SELECT feed_url FROM feeds WHERE id = {:id}`, dbx.Params{"id": id}) != "https://pub.example/rss" {
		t.Error("a refused URL was stored")
	}
	// A public name that resolves to a private address is refused.
	e.svc.HTTP.Resolver = func(_ context.Context, h string) ([]string, error) {
		if h == "rebind.example" {
			return []string{"192.168.0.10"}, nil
		}
		return []string{"93.184.215.14"}, nil
	}
	if put(map[string]any{"feed_url": "https://rebind.example/rss"}) != 400 || put(map[string]any{"site_url": "https://rebind.example/"}) != 400 {
		t.Error("rebind accepted")
	}
	// A public feed_url and site_url are saved.
	if put(map[string]any{"feed_url": "https://pub.example/feed.xml", "site_url": "https://pub.example/"}) != 200 {
		t.Fatal("public URLs refused")
	}
	if e.str(`SELECT feed_url FROM feeds WHERE id = {:id}`, dbx.Params{"id": id}) != "https://pub.example/feed.xml" || e.str(`SELECT site_url FROM feeds WHERE id = {:id}`, dbx.Params{"id": id}) != "https://pub.example/" {
		t.Error("public URLs not stored")
	}
	e.svc.Wait()
	// POST /v1/feeds and /v1/discover refuse a name that resolves privately.
	e.svc.HTTP.Resolver = func(context.Context, string) ([]string, error) { return []string{"fd00::1"}, nil }
	if e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://inside.example/rss"}).Code != 400 || e.do("POST", "/v1/discover", map[string]any{"url": "https://inside.example/"}).Code != 400 {
		t.Error("inside.example accepted")
	}
}

func TestSSRFOnCreateAndDiscover(t *testing.T) {
	e := newEnv(t)
	for _, u := range []string{"http://localhost/feed", "http://127.0.0.1/feed", "http://10.0.0.1/feed", "http://192.168.1.1/feed", "file:///etc/passwd", "http://169.254.169.254/latest/meta-data"} {
		rec := e.do("POST", "/v1/feeds", map[string]any{"feed_url": u})
		if rec.Code != 400 || decode(t, rec)["error_message"] == nil {
			t.Errorf("POST %s: %d %s", u, rec.Code, rec.Body.String())
		}
	}
	if rec := e.do("POST", "/v1/discover", map[string]any{"url": "http://localhost/"}); rec.Code != 400 {
		t.Errorf("discover localhost: %d", rec.Code)
	}
	if rec := e.do("POST", "/v1/discover", map[string]any{}); rec.Code != 400 {
		t.Errorf("discover without a url: %d", rec.Code)
	}
	if len(e.web.requests()) != 0 {
		t.Errorf("requests went out: %v", e.web.requests())
	}
}

func TestFeedStats(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://fs.example/f")
	add := func(h string, days float64, status string, reading int, starred bool) {
		e.addEntry(id, h, daysAgo(days), entryField("title", "T "+h), entryField("status", status), entryField("reading_time", reading), entryField("starred", starred))
	}
	add("a", 1, "unread", 3, false)
	add("b", 2, "read", 12, false)
	add("c", 3, "unread", 5, false)
	add("d", 4, "read", 1, true)
	add("e", 40, "read", 30, false)
	add("f", 100, "read", 2, false)
	other, _ := e.newUser()
	foreign := e.addFeedFor(other, mustFolder(t, e, other.Id), "https://fs.example/o")

	rec := e.do("GET", "/v1/feeds/"+id+"/stats", nil)
	status(t, rec, 200)
	b := decode(t, rec)
	if b["entries_30d"] != float64(4) || b["per_week"] != 0.6 || b["unread"] != float64(2) || b["last_entry_at"] == nil {
		t.Errorf("stats %v", b)
	}
	n40 := b["newest_40"].([]any)
	if len(n40) != 6 || n40[0].(map[string]any)["status"] != "unread" {
		t.Errorf("newest_40 %v", n40)
	}
	var titles []any
	for _, x := range b["best_30d"].([]any) {
		titles = append(titles, x.(map[string]any)["title"])
	}
	if strings.Join([]string{titles[0].(string), titles[1].(string), titles[2].(string)}, ",") != "T d,T b,T c" || b["best_30d"].([]any)[0].(map[string]any)["starred"] != true {
		t.Errorf("best %v", titles)
	}
	status(t, e.do("GET", "/v1/feeds/"+foreign+"/stats", nil), 404)
}

func mustFolder(t *testing.T, e *env, uid string) string {
	t.Helper()
	e.srv.App.NonconcurrentDB().NewQuery(`INSERT INTO categories (id, user_id, title, position) VALUES ({:id}, {:u}, 'Theirs', 0)`).Bind(dbx.Params{"id": "folder" + uid[:9], "u": uid}).Execute()
	return "folder" + uid[:9]
}

// ─── Full-text policy and source ───

func importOPML(e *env, urls ...string) int {
	var b strings.Builder
	for i, u := range urls {
		b.WriteString(`<outline type="rss" text="F` + string(rune('0'+i)) + `" title="F` + string(rune('0'+i)) + `" xmlUrl="` + u + `"/>`)
	}
	code := e.doRaw("POST", "/v1/import", "text/xml", `<?xml version="1.0"?><opml version="2.0"><head/><body>`+b.String()+`</body></opml>`).Code
	e.svc.Wait()
	return code
}

func policies(e *env) string {
	var rows []dbx.NullStringMap
	e.srv.App.DB().NewQuery(`SELECT feed_url, content_fetch_policy, crawler FROM feeds ORDER BY feed_url`).All(&rows)
	var out []string
	for _, r := range rows {
		out = append(out, r["feed_url"].String+" "+r["content_fetch_policy"].String+" "+r["crawler"].String)
	}
	return strings.Join(out, "; ")
}

func TestDefaultFullTextPolicy(t *testing.T) {
	e := newEnv(t)
	if code := importOPML(e, "https://example.com/a.xml"); code >= 300 {
		t.Fatal(code)
	}
	if got := policies(e); got != "https://example.com/a.xml always 1" {
		t.Errorf("unset: %s", got)
	}
	e = newEnv(t)
	e.setSetting("feeds.default_content_fetch_policy", "on_demand")
	importOPML(e, "https://example.com/b.xml")
	if got := policies(e); got != "https://example.com/b.xml on_demand 0" {
		t.Errorf("setting: %s", got)
	}
	// A feed added on its own follows it, and an explicit crawler flag means always.
	rec := e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://example.com/c.xml"})
	if decode(t, rec)["content_fetch_policy"] != "on_demand" {
		t.Errorf("POST policy %v", decode(t, rec)["content_fetch_policy"])
	}
	rec = e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://example.com/d.xml", "crawler": true})
	if decode(t, rec)["content_fetch_policy"] != "always" {
		t.Error("crawler flag")
	}
	e.svc.Wait()
}

func TestApplyPolicyToAllFeeds(t *testing.T) {
	e := newEnv(t)
	e.setSetting("feeds.default_content_fetch_policy", "rss_only")
	importOPML(e, "https://example.com/a.xml", "https://example.com/b.xml")
	rec := e.do("PUT", "/v1/feeds/content-fetch-policy", map[string]any{"policy": "always"})
	status(t, rec, 200)
	if decode(t, rec)["updated"] != float64(2) {
		t.Errorf("updated %v", decode(t, rec)["updated"])
	}
	if got := policies(e); got != "https://example.com/a.xml always 1; https://example.com/b.xml always 1" {
		t.Errorf("policies %s", got)
	}
	status(t, e.do("PUT", "/v1/feeds/content-fetch-policy", map[string]any{"policy": "sometimes"}), 400)
	status(t, e.do("PUT", "/v1/feeds/content-fetch-policy", map[string]any{}), 400)
}

func TestContentSource(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://cs.example/feed.xml")
	e.addEntry(id, "h1", daysAgo(1), entryField("url", "https://cs.example/1"), entryField("content_fetched", true))
	if decode(t, e.do("GET", "/v1/feeds/"+id, nil))["content_source"] != "site" {
		t.Error("a feed reads its own pages until told otherwise")
	}
	rec := e.do("PUT", "/v1/feeds/"+id, map[string]any{"content_source": "archive_today"})
	status(t, rec, 200)
	e.svc.Wait()
	if decode(t, rec)["content_source"] != "archive_today" || e.count(`SELECT content_fetched FROM entries WHERE hash = 'h1'`) != 0 {
		t.Error("PUT sets archive_today and every story is fetched again")
	}
	rec = e.do("PUT", "/v1/feeds/"+id, map[string]any{"content_source": "wayback"})
	if rec.Code != 400 || !strings.Contains(decode(t, rec)["error_message"].(string), "content_source") {
		t.Errorf("wayback: %d %s", rec.Code, rec.Body.String())
	}
	if e.str(`SELECT content_source FROM feeds WHERE id = {:id}`, dbx.Params{"id": id}) != "archive_today" {
		t.Error("a refused value changed the feed")
	}
}

func TestContentAffectingChangesRefresh(t *testing.T) {
	e := newEnv(t)
	e.web.on("https://ca.example/feed.xml", reply{body: rssBody})
	id := e.addFeed("https://ca.example/feed.xml")
	e.addEntry(id, "h1", daysAgo(1), entryField("content_fetched", true))
	// A change that does not affect content does not refresh.
	status(t, e.do("PUT", "/v1/feeds/"+id, map[string]any{"title": "Renamed", "hide_globally": true}), 200)
	e.svc.Wait()
	if e.count(`SELECT content_fetched FROM entries WHERE hash = 'h1'`) != 1 || len(e.web.requests()) != 0 {
		t.Error("a title change triggered a refresh")
	}
	status(t, e.do("PUT", "/v1/feeds/"+id, map[string]any{"user_agent": "Other/1"}), 200)
	e.svc.Wait()
	if e.count(`SELECT content_fetched FROM entries WHERE hash = 'h1'`) != 0 || len(e.web.requests()) == 0 {
		t.Error("a user agent change did not refresh")
	}
	// The same value again is no change.
	before := len(e.web.requests())
	status(t, e.do("PUT", "/v1/feeds/"+id, map[string]any{"user_agent": "Other/1"}), 200)
	e.svc.Wait()
	if len(e.web.requests()) != before {
		t.Error("an unchanged value refreshed")
	}
}

func TestFeedUpdateValidation(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://v.example/feed.xml")
	other := decode(t, e.do("POST", "/v1/categories", map[string]any{"title": "Other"}))["id"].(string)
	foreignUser, _ := e.newUser()
	foreignFolder := mustFolder(t, e, foreignUser.Id)
	put := func(b map[string]any) int { return e.do("PUT", "/v1/feeds/"+id, b).Code }
	if put(map[string]any{"kind": "podcast"}) != 400 || put(map[string]any{"disabled": "yes"}) != 400 || put(map[string]any{"content_fetch_policy": "never"}) != 400 {
		t.Error("bad values accepted")
	}
	if put(map[string]any{"category_id": foreignFolder}) != 404 || put(map[string]any{"category_id": "nosuchfolder0001"}) != 404 {
		t.Error("a foreign or unknown folder accepted")
	}
	rec := e.do("PUT", "/v1/feeds/"+id, map[string]any{"category_id": other, "disabled": true, "kind": "show", "source_config": map[string]any{"a": 1}, "unknown": "ignored"})
	status(t, rec, 200)
	b := decode(t, rec)
	if b["category"].(map[string]any)["id"] != other || b["disabled"] != true || b["kind"] != "show" || b["source_config"].(map[string]any)["a"] != float64(1) {
		t.Errorf("updated %v", b)
	}
	e.addFeed("https://v.example/second.xml")
	if put(map[string]any{"feed_url": "https://v.example/second.xml"}) != 409 {
		t.Error("a duplicate feed_url accepted")
	}
	status(t, e.do("PUT", "/v1/feeds/"+id, "not json"), 400)
	e.svc.Wait()
}

func TestRefreshEndpoints(t *testing.T) {
	e := newEnv(t)
	e.web.on("https://r.example/feed.xml", reply{body: rssBody})
	id := e.addFeed("https://r.example/feed.xml")
	// PUT /v1/feeds/:id/refresh waits for the refresh.
	status(t, e.do("PUT", "/v1/feeds/"+id+"/refresh", nil), 204)
	if e.count(`SELECT COUNT(*) FROM entries WHERE feed_id = {:f}`, dbx.Params{"f": id}) != 2 {
		t.Error("the refresh did not store the entries")
	}
	e.svc.Wait()
	status(t, e.do("PUT", "/v1/feeds/nosuchfeed00001/refresh", nil), 404)
	// PUT /v1/feeds/refresh makes every feed of the user due and ticks in the background.
	e.web.on("https://r2.example/feed.xml", reply{body: rssBody})
	id2 := e.addFeed("https://r2.example/feed.xml")
	off := e.addFeed("https://r3.example/feed.xml", withField("disabled", true))
	status(t, e.do("PUT", "/v1/feeds/refresh", nil), 204)
	e.svc.Wait()
	if e.count(`SELECT COUNT(*) FROM entries WHERE feed_id = {:f}`, dbx.Params{"f": id2}) != 2 {
		t.Error("the background tick did not refresh the feed")
	}
	if e.str(`SELECT checked_at FROM feeds WHERE id = {:f}`, dbx.Params{"f": off}) != "" {
		t.Error("a disabled feed was refreshed")
	}
}

func TestCreateFeedShortensATitleToTheSitesName(t *testing.T) {
	e := newEnv(t)
	feed := func(title string) string {
		return `<?xml version="1.0"?><rss version="2.0"><channel><title>` + title + `</title><link>https://www.paper.example/</link></channel></rss>`
	}
	e.web.on("https://paper.example/world.xml", reply{body: feed("World news | The Paper")})
	e.web.on("https://paper.example/sport.xml", reply{body: feed("Sport | The Paper")})
	rec := e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://paper.example/world.xml"})
	status(t, rec, 201)
	if got := decode(t, rec)["title"]; got != "The Paper" {
		t.Errorf("first section: %v", got)
	}
	// A second section of the same paper keeps its whole title, so the two stay apart.
	rec = e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://paper.example/sport.xml"})
	status(t, rec, 201)
	if got := decode(t, rec)["title"]; got != "Sport | The Paper" {
		t.Errorf("second section: %v", got)
	}
	e.svc.Wait()
}
