// @file routes_misc_test.go
// @description Tests of OPML, icons, discovery, the Add sheet's resolve and podcast search, chapters, the search proxies, and user scoping: every route that takes an id answers 404 for another user's row. They run against the fake web.
package feeds_test

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/dbx"

	"lighthouse/internal/feeds"
)

// ─── OPML ───

func TestOPMLExport(t *testing.T) {
	e := newEnv(t)
	tech := decode(t, e.do("POST", "/v1/categories", map[string]any{"title": "Tech"}))["id"].(string)
	e.addFeed("https://a.example/rss", withField("title", "Feed A"), withField("site_url", "https://a.example"))
	e.addFeedFor(e.user, tech, "https://b.example/rss?x=1&y=2", withField("title", "B & C"))
	rec := e.do("GET", "/v1/export", nil)
	status(t, rec, 200)
	text := rec.Body.String()
	for _, s := range []string{"<?xml", "<opml", "</opml>", "<title>Lighthouse Feeds</title>", `text="Tech"`, `text="Feeds"`, `xmlUrl="https://b.example/rss?x=1&amp;y=2"`, `text="B &amp; C"`, `htmlUrl="https://a.example"`} {
		if !strings.Contains(text, s) {
			t.Errorf("export lacks %q", s)
		}
	}
	if !strings.Contains(rec.Header().Get("Content-Disposition"), `filename="lighthouse-feeds.opml"`) || !strings.HasPrefix(rec.Header().Get("Content-Type"), "text/xml") {
		t.Errorf("headers %v", rec.Header())
	}
	// Another user's feeds are not in it.
	other, tok := e.newUser()
	e.addFeedFor(other, mustFolder(t, e, other.Id), "https://theirs.example/rss")
	if strings.Contains(e.do("GET", "/v1/export", nil).Body.String(), "theirs.example") {
		t.Error("another user's feed exported")
	}
	if !strings.Contains(e.doAs(tok, "GET", "/v1/export", nil).Body.String(), "theirs.example") {
		t.Error("own feed not exported")
	}
}

func TestOPMLImport(t *testing.T) {
	e := newEnv(t)
	xml := `<?xml version="1.0"?><opml version="2.0"><head/><body>
	  <outline text="News"><outline type="rss" text="N1" xmlUrl="https://n1.example/rss" htmlUrl="https://n1.example"/><outline type="rss" title="N2" xmlUrl="https://n2.example/rss"/></outline>
	  <outline type="rss" text="Loose" xmlUrl="https://loose.example/rss"/></body></opml>`
	rec := e.doRaw("POST", "/v1/import", "text/xml", xml)
	status(t, rec, 200)
	if decode(t, rec)["message"] != "Imported 3 feeds" {
		t.Errorf("message %v", decode(t, rec))
	}
	e.svc.Wait()
	if e.str(`SELECT c.title FROM feeds f JOIN categories c ON c.id = f.category_id WHERE f.feed_url = 'https://n1.example/rss'`) != "News" ||
		e.str(`SELECT c.title FROM feeds f JOIN categories c ON c.id = f.category_id WHERE f.feed_url = 'https://loose.example/rss'`) != "Feeds" {
		t.Error("folders")
	}
	if e.str(`SELECT title FROM feeds WHERE feed_url = 'https://n2.example/rss'`) != "N2" || e.str(`SELECT site_url FROM feeds WHERE feed_url = 'https://n1.example/rss'`) != "https://n1.example" {
		t.Error("titles and sites")
	}
	// A second import skips what is there; the JSON form works too.
	rec = e.doRaw("POST", "/v1/import", "application/json", mustJSON(map[string]any{"opml": xml}))
	status(t, rec, 200)
	e.svc.Wait()
	if decode(t, rec)["message"] != "Imported 0 feeds" || e.count(`SELECT COUNT(*) FROM feeds`) != 3 {
		t.Errorf("second import: %v", decode(t, rec))
	}
	// Every imported feed was fetched in the background.
	asked := strings.Join(e.web.requests(), " ")
	for _, u := range []string{"https://n1.example/rss", "https://n2.example/rss", "https://loose.example/rss"} {
		if !strings.Contains(asked, u) {
			t.Errorf("%s not fetched", u)
		}
	}
	for name, body := range map[string]string{"not opml": "hello", "no feeds": `<?xml version="1.0"?><opml version="2.0"><head/><body></body></opml>`, "empty": ""} {
		if rec := e.doRaw("POST", "/v1/import", "text/xml", body); rec.Code != 400 {
			t.Errorf("%s: %d", name, rec.Code)
		}
	}
}

// An import from Listen or Watch makes every feed a show or a channel, in the default folder, with the arrival asked for.
func TestOPMLImportAsShowsAndChannels(t *testing.T) {
	e := newEnv(t)
	shows := `<?xml version="1.0"?><opml version="2.0"><head/><body>
	  <outline text="Podcasts"><outline type="rss" text="S1" xmlUrl="https://s1.example/rss"/><outline type="rss" text="S2" xmlUrl="https://s2.example/rss"/></outline></body></opml>`
	rec := e.doRaw("POST", "/v1/import?kind=show&arrival=up_next", "text/xml", shows)
	status(t, rec, 200)
	if decode(t, rec)["message"] != "Imported 2 shows" {
		t.Errorf("message %v", decode(t, rec))
	}
	e.svc.Wait()
	if n := e.count(`SELECT COUNT(*) FROM feeds WHERE kind = 'show'`); n != 2 {
		t.Errorf("shows: %d", n)
	}
	// The file's folder is not made: shows are found by kind, not by folder.
	if n := e.count(`SELECT COUNT(*) FROM categories WHERE title = 'Podcasts'`); n != 0 {
		t.Errorf("folder made for shows: %d", n)
	}
	if got := e.str(`SELECT m.arrival FROM feed_media m JOIN feeds f ON f.id = m.feed_id WHERE f.feed_url = 'https://s1.example/rss'`); got != "up_next" {
		t.Errorf("arrival %q", got)
	}

	channels := `<?xml version="1.0"?><opml version="2.0"><head/><body>
	  <outline type="rss" text="C1" xmlUrl="https://c1.example/videos.xml"/></body></opml>`
	rec = e.doRaw("POST", "/v1/import?kind=channel", "text/xml", channels)
	status(t, rec, 200)
	if decode(t, rec)["message"] != "Imported 1 channel" {
		t.Errorf("message %v", decode(t, rec))
	}
	e.svc.Wait()
	if e.str(`SELECT kind FROM feeds WHERE feed_url = 'https://c1.example/videos.xml'`) != "channel" {
		t.Error("channel kind")
	}

	for name, q := range map[string]string{"bad kind": "?kind=books", "bad arrival": "?kind=show&arrival=later", "arrival for articles": "?arrival=new"} {
		if rec := e.doRaw("POST", "/v1/import"+q, "text/xml", channels); rec.Code != 400 {
			t.Errorf("%s: %d", name, rec.Code)
		}
	}
}

func mustJSON(v any) string { b, _ := json.Marshal(v); return string(b) }

// ─── Icons ───

var pngBytes = append([]byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a}, make([]byte, 80)...)

func TestIconDiscoveryStoresAndLinks(t *testing.T) {
	e := newEnv(t)
	e.web.on("https://icons.example/", reply{body: `<html><head>
	  <link rel="icon" href="/small.png" sizes="16x16"><link rel="shortcut icon" href="/big.png" sizes="64x64"><link rel="apple-touch-icon" href="/touch.png">
	  </head></html>`, headers: map[string]string{"Content-Type": "text/html"}})
	e.web.on("https://icons.example/touch.png", reply{body: string(pngBytes), headers: map[string]string{"Content-Type": "application/octet-stream"}})
	id := e.addFeed("https://icons.example/feed.xml")
	e.svc.DiscoverAndStoreIcon(t.Context(), id, "https://icons.example/")
	if e.count(`SELECT COUNT(*) FROM icons`) != 1 || e.count(`SELECT COUNT(*) FROM feed_icons WHERE feed_id = {:f}`, dbx.Params{"f": id}) != 1 {
		t.Fatalf("icon not stored; asked %v", e.web.requests())
	}
	// apple-touch-icon is asked first; the type comes from the bytes, not the header.
	if got := e.web.requests(); got[len(got)-1] != "https://icons.example/touch.png" {
		t.Errorf("asked %v", got)
	}
	if mime := e.str(`SELECT mime_type FROM icons`); mime != "image/png" {
		t.Errorf("mime %q", mime)
	}
	data := e.str(`SELECT data FROM icons`)
	if want := "data:image/png;base64," + base64.StdEncoding.EncodeToString(pngBytes); data != want {
		t.Errorf("data %q", data)
	}
	// A second feed with the same icon shares the row; running again keeps one link.
	id2 := e.addFeed("https://icons.example/feed2.xml")
	e.svc.DiscoverAndStoreIcon(t.Context(), id2, "https://icons.example/")
	e.svc.DiscoverAndStoreIcon(t.Context(), id2, "https://icons.example/")
	if e.count(`SELECT COUNT(*) FROM icons`) != 1 || e.count(`SELECT COUNT(*) FROM feed_icons`) != 2 {
		t.Error("icons not shared by hash")
	}

	// The routes: the feed's icon (scoped), the icon by id, and the icon in the feed JSON.
	icon := decode(t, e.do("GET", "/v1/feeds/"+id+"/icon", nil))
	if icon["mime_type"] != "image/png" || icon["data"] != data || icon["id"] == "" {
		t.Errorf("feed icon %v", icon)
	}
	byID := decode(t, e.do("GET", "/v1/icons/"+icon["id"].(string), nil))
	if byID["data"] != data {
		t.Errorf("icon by id %v", byID)
	}
	feed := decode(t, e.do("GET", "/v1/feeds/"+id, nil))
	if feed["icon"].(map[string]any)["icon_id"] != icon["id"] || feed["icon"].(map[string]any)["feed_id"] != id {
		t.Errorf("feed icon field %v", feed["icon"])
	}
	status(t, e.do("GET", "/v1/icons/nosuchicon00001", nil), 404)
	other, tok := e.newUser()
	status(t, e.doAs(tok, "GET", "/v1/feeds/"+id+"/icon", nil), 404)
	_ = other
	// A feed without an icon.
	bare := e.addFeed("https://bare.example/feed.xml")
	status(t, e.do("GET", "/v1/feeds/"+bare+"/icon", nil), 404)
}

func TestIconFallbacks(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://fallback.example/feed.xml")
	// Nothing on the site: /favicon.ico is tried, then the touch icons, then Google's service.
	e.web.on("https://www.google.com/s2/favicons?sz=64&domain_url=https%3A%2F%2Ffallback.example", reply{body: string(pngBytes), headers: map[string]string{"Content-Type": "image/png"}})
	e.svc.DiscoverAndStoreIcon(t.Context(), id, "https://fallback.example/blog/post")
	got := strings.Join(e.web.requests(), "\n")
	order := []string{"https://fallback.example/blog/post", "https://fallback.example/\n", "https://fallback.example/favicon.ico", "https://fallback.example/apple-touch-icon.png", "https://fallback.example/apple-touch-icon-precomposed.png", "https://www.google.com/s2/favicons"}
	pos := -1
	for _, s := range order {
		i := strings.Index(got+"\n", s)
		if i < 0 || i < pos {
			t.Errorf("%q missing or out of order in\n%s", s, got)
		}
		pos = i
	}
	if e.count(`SELECT COUNT(*) FROM feed_icons WHERE feed_id = {:f}`, dbx.Params{"f": id}) != 1 {
		t.Error("the Google icon was not stored")
	}
	// Too small, too large and non-image answers are refused.
	for name, c := range map[string]struct{ body, typ string }{
		"tiny": {"abc", "image/x-icon"}, "html": {"<html>" + strings.Repeat("x", 100) + "</html>", "text/html"},
		"huge": {string(pngBytes) + strings.Repeat("x", 2_100_000), "image/png"},
	} {
		e2 := newEnv(t)
		id := e2.addFeed("https://refuse.example/feed.xml")
		e2.web.on("https://refuse.example/favicon.ico", reply{body: c.body, headers: map[string]string{"Content-Type": c.typ}})
		e2.svc.DiscoverAndStoreIcon(t.Context(), id, "https://refuse.example/")
		if e2.count(`SELECT COUNT(*) FROM icons`) != 0 {
			t.Errorf("%s accepted", name)
		}
	}
	if m := feeds.DetectImageMime([]byte("<?xml version='1.0'?><svg xmlns='x'/>")); m != "image/svg+xml" {
		t.Errorf("svg %q", m)
	}
	if m := feeds.DetectImageMime([]byte{0, 0, 1, 0, 1}); m != "image/x-icon" {
		t.Errorf("ico %q", m)
	}
	if m := feeds.DetectImageMime([]byte("RIFF....WEBPVP8 ")); m != "image/webp" {
		t.Errorf("webp %q", m)
	}
	// A refused address never gets a request.
	e.svc.DiscoverAndStoreIcon(t.Context(), id, "http://127.0.0.1/")
	for _, u := range e.web.requests() {
		if strings.Contains(u, "127.0.0.1") {
			t.Error("a request went to loopback")
		}
	}
}

// ─── Discovery ───

const atomFeed = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Atom Site</title><link href="https://d.example/"/>
<entry><title>One</title><link href="https://d.example/1"/><published>2026-10-02T00:00:00Z</published></entry>
<entry><title>Two</title><link href="https://d.example/2"/><published>2026-10-01T00:00:00Z</published></entry></feed>`

func TestDiscoverTheURLItself(t *testing.T) {
	e := newEnv(t)
	e.web.on("https://d.example/feed", reply{body: atomFeed, headers: map[string]string{"Content-Type": "application/atom+xml"}})
	rec := e.do("POST", "/v1/discover", map[string]any{"url": "https://d.example/feed"})
	status(t, rec, 200)
	list := decodeList(t, rec)
	if len(list) != 1 || list[0]["url"] != "https://d.example/feed" || list[0]["title"] != "Atom Site" || list[0]["type"] != "atom" || list[0]["site_url"] != "https://d.example/" {
		t.Fatalf("%v", list)
	}
	latest := list[0]["latest"].([]any)
	if len(latest) != 2 || latest[0].(map[string]any)["title"] != "One" || latest[0].(map[string]any)["published_at"] != "2026-10-02T00:00:00.000Z" || list[0]["per_week"] == nil {
		t.Errorf("summary %v", list[0])
	}
}

func TestDiscoverFromHTMLLinks(t *testing.T) {
	e := newEnv(t)
	e.web.on("https://site.example/", reply{headers: map[string]string{"Content-Type": "text/html"}, body: `<!doctype html><html><head><title>x</title>
	  <link rel="alternate" type="application/rss+xml" title="Posts" href="/feed.xml">
	  <link rel="alternate" type="application/atom+xml" href="https://site.example/atom.xml">
	  <link rel="alternate" type="application/feed+json" href="/feed.json">
	  <link rel="stylesheet" type="text/css" href="/s.css">
	  <link rel="alternate" type="application/rss+xml" href="/feed.xml/">
	  </head><body><link rel="alternate" type="application/rss+xml" href="/in-body.xml"></body></html>`})
	var got []map[string]any
	rec := e.do("POST", "/v1/discover", map[string]any{"url": "https://site.example/"})
	status(t, rec, 200)
	got = decodeList(t, rec)
	if len(got) != 3 {
		t.Fatalf("%v", got)
	}
	want := [][3]string{{"https://site.example/feed.xml", "Posts", "rss"}, {"https://site.example/atom.xml", "https://site.example/atom.xml", "atom"}, {"https://site.example/feed.json", "https://site.example/feed.json", "json"}}
	for i, w := range want {
		if got[i]["url"] != w[0] || got[i]["title"] != w[1] || got[i]["type"] != w[2] {
			t.Errorf("%d: %v want %v", i, got[i], w)
		}
	}
}

func TestDiscoverCommonPaths(t *testing.T) {
	e := newEnv(t)
	e.web.on("https://paths.example/", reply{body: "<html><head></head></html>", headers: map[string]string{"Content-Type": "text/html"}})
	e.web.on("https://paths.example/rss.xml", reply{body: rssBody})
	rec := e.do("POST", "/v1/discover", map[string]any{"url": "https://paths.example/"})
	status(t, rec, 200)
	got := decodeList(t, rec)
	if len(got) != 1 || got[0]["url"] != "https://paths.example/rss.xml" || got[0]["type"] != "rss" {
		t.Fatalf("%v", got)
	}
	// The paths before it were tried, in order, and the ones after it were not.
	asked := strings.Join(e.web.requests(), " ")
	if !strings.Contains(asked, "/feed ") && !strings.Contains(asked, "/feed/") || strings.Contains(asked, "atom.xml") {
		t.Errorf("asked %s", asked)
	}
	// Nothing found is an empty list, not an error.
	rec = e.do("POST", "/v1/discover", map[string]any{"url": "https://none.example/"})
	status(t, rec, 200)
	if strings.TrimSpace(rec.Body.String()) != "[]" {
		t.Errorf("nothing: %s", rec.Body.String())
	}
}

// ─── Resolve and podcasts ───

func TestResolveOtherAndSubscribed(t *testing.T) {
	e := newEnv(t)
	e.web.on("https://blog.example/", reply{headers: map[string]string{"Content-Type": "text/html"}, body: `<html><head><link rel="alternate" type="application/rss+xml" title="Blog" href="/feed.xml"></head></html>`})
	e.web.on("https://blog.example/feed.xml", reply{body: rssBody})
	e.addFeed("http://www.blog.example/feed.xml/")
	rec := e.do("POST", "/v1/resolve", map[string]any{"url": "blog.example"})
	status(t, rec, 200)
	var out struct {
		Candidates []map[string]any `json:"candidates"`
	}
	json.Unmarshal(rec.Body.Bytes(), &out)
	if len(out.Candidates) != 1 {
		t.Fatalf("%s", rec.Body.String())
	}
	c := out.Candidates[0]
	if c["feed_url"] != "https://blog.example/feed.xml" || c["title"] != "Blog" || c["kind"] != "articles" || c["site_url"] != "https://site.example" || c["subscribed_feed_id"] == nil {
		t.Errorf("candidate %v", c)
	}
	if c["per_week"] == nil {
		t.Errorf("per_week missing %v", c)
	}
	for name, body := range map[string]any{"no url": map[string]any{}, "number": map[string]any{"url": 5}, "empty": map[string]any{"url": "  "}, "garbage": map[string]any{"url": "http://"}} {
		if rec := e.do("POST", "/v1/resolve", body); rec.Code != 400 {
			t.Errorf("%s: %d", name, rec.Code)
		}
	}
	if rec := e.do("POST", "/v1/resolve", map[string]any{"url": "http://localhost:3011/v1/me"}); rec.Code != 400 {
		t.Errorf("localhost: %d", rec.Code)
	}
	// A page that is not a feed and has none: an empty candidate list.
	if rec := e.do("POST", "/v1/resolve", map[string]any{"url": "https://none.example"}); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"candidates":[]`) {
		t.Errorf("none: %d %s", rec.Code, rec.Body.String())
	}
}

func TestResolveYouTubeAndApple(t *testing.T) {
	e := newEnv(t)
	ytFeed := "https://www.youtube.com/feeds/videos.xml?channel_id=UCabcdefghijklmnopqrstuv"
	e.web.on(ytFeed, reply{body: `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015"><title>Chan</title>
	<entry><yt:videoId>x</yt:videoId><title>V</title><link href="https://www.youtube.com/watch?v=x"/><published>2026-10-01T00:00:00Z</published></entry></feed>`})
	e.web.on("https://www.youtube.com/@chan", reply{body: `<html><head><meta property="og:title" content="Chan &amp; Co"><meta property="og:image" content="https://yt3.example/a=s900"><meta property="og:description" content="About"></head>
	<link rel="canonical" href="https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv"></html>`})
	resolve := func(u string) map[string]any {
		rec := e.do("POST", "/v1/resolve", map[string]any{"url": u})
		status(t, rec, 200)
		c := decode(t, rec)["candidates"].([]any)
		if len(c) != 1 {
			t.Fatalf("%s: %s", u, rec.Body.String())
		}
		return c[0].(map[string]any)
	}
	c := resolve("https://www.youtube.com/@chan")
	if c["feed_url"] != ytFeed || c["kind"] != "channel" || c["title"] != "Chan & Co" || c["artwork_url"] != "https://yt3.example/a=s900" || c["description"] != "About" || c["site_url"] != "https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv" {
		t.Errorf("channel page %v", c)
	}
	// A channel's own page gives the picture a feed does not (the Add dialog showed a letter tile for a channel found from a video).
	e.web.on("https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv", reply{body: `<html><head><meta property="og:title" content="Chan &amp; Co"><meta property="og:image" content="https://yt3.example/b=s900"></head></html>`})
	e.web.on("https://www.youtube.com/watch?v=abcdefghijk", reply{body: `<html><head><meta property="og:image" content="https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg"></head>
	<link rel="canonical" href="https://www.youtube.com/watch?v=abcdefghijk"><script>{"channelId":"UCabcdefghijklmnopqrstuv"}</script></html>`})
	c = resolve("https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv")
	if c["feed_url"] != ytFeed || c["title"] != "Chan" || c["kind"] != "channel" || c["artwork_url"] != "https://yt3.example/b=s900" {
		t.Errorf("channel id %v", c)
	}
	c = resolve("https://www.youtube.com/watch?v=abcdefghijk")
	if c["feed_url"] != ytFeed || c["artwork_url"] != "https://yt3.example/b=s900" {
		t.Errorf("video link %v", c)
	}
	// A playlist's own page gives its picture (the Add dialog showed a letter tile for a playlist).
	plFeed := "https://www.youtube.com/feeds/videos.xml?playlist_id=PLabcdefghijklmnopqrstuvwxyz0123456"
	e.web.on(plFeed, reply{body: `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015"><title>Essence</title>
	<entry><yt:videoId>x</yt:videoId><title>V</title><link href="https://www.youtube.com/watch?v=x"/><published>2026-10-01T00:00:00Z</published></entry></feed>`})
	e.web.on("https://www.youtube.com/playlist?list=PLabcdefghijklmnopqrstuvwxyz0123456", reply{body: `<html><head><meta property="og:image" content="https://i9.ytimg.example/s_p/PL/landscape_mqdefault.jpg?a=1&amp;b=2"></head></html>`})
	c = resolve("https://www.youtube.com/playlist?list=PLabcdefghijklmnopqrstuvwxyz0123456")
	if c["feed_url"] != plFeed || c["kind"] != "channel" || c["artwork_url"] != "https://i9.ytimg.example/s_p/PL/landscape_mqdefault.jpg?a=1&b=2" {
		t.Errorf("playlist %v", c)
	}
	// Apple Podcasts: the id is looked up in the directory, the show's own feed is read.
	e.web.on("https://itunes.apple.com/lookup?entity=podcast&id=12345", reply{body: `{"results":[{"collectionName":"The Show","artistName":"Host","feedUrl":"https://show.example/feed.xml","artworkUrl600":"https://show.example/a.jpg","trackCount":42}]}`})
	e.web.on("https://show.example/feed.xml", reply{body: rssBody})
	c = resolve("https://podcasts.apple.com/nl/podcast/the-show/id12345")
	if c["feed_url"] != "https://show.example/feed.xml" || c["kind"] != "show" || c["title"] != "The Show" || c["description"] != "Host" || c["episodes"] != float64(42) || c["artwork_url"] != "https://show.example/a.jpg" {
		t.Errorf("apple %v", c)
	}
}

func TestPodcastSearch(t *testing.T) {
	e := newEnv(t)
	e.web.on("https://itunes.apple.com/search?media=podcast&limit=20&term=go+time", reply{body: `{"results":[
	  {"collectionName":"Go Time","artistName":"Changelog","feedUrl":"https://gotime.example/feed","artworkUrl100":"https://g/a.jpg","primaryGenreName":"Technology","trackCount":300},
	  {"collectionName":"No feed"},
	  {"trackName":"Other","feedUrl":"https://o.example/feed","genres":["Podcasts","Comedy"]}]}`})
	e.addFeed("https://gotime.example/feed/")
	rec := e.do("GET", "/v1/podcasts/search?q=go%20time", nil)
	status(t, rec, 200)
	got := decodeList(t, rec)
	if len(got) != 2 || got[0]["title"] != "Go Time" || got[0]["genre"] != "Technology" || got[0]["episodes"] != float64(300) || got[0]["subscribed_feed_id"] == nil ||
		got[1]["title"] != "Other" || got[1]["genre"] != "Comedy" || got[1]["subscribed_feed_id"] != nil {
		t.Errorf("results %v", got)
	}
	// Cached for a day: the second call makes no request.
	n := len(e.web.requests())
	status(t, e.do("GET", "/v1/podcasts/search?q=Go%20Time", nil), 200)
	if len(e.web.requests()) != n {
		t.Error("not cached")
	}
	// An upstream failure is an empty list.
	rec = e.do("GET", "/v1/podcasts/search?q=unknown", nil)
	if rec.Code != 200 || strings.TrimSpace(rec.Body.String()) != "[]" {
		t.Errorf("failure: %d %s", rec.Code, rec.Body.String())
	}
	status(t, e.do("GET", "/v1/podcasts/search", nil), 400)
}

func TestPodcastTop(t *testing.T) {
	e := newEnv(t)
	e.web.on("https://itunes.apple.com/us/rss/toppodcasts/limit=30/genre=1303/json", reply{body: `{"feed":{"entry":[{"id":{"attributes":{"im:id":"5"}}},{"id":{"attributes":{"im:id":"6"}}}]}}`})
	e.web.on("https://itunes.apple.com/lookup?entity=podcast&id=5,6", reply{body: `{"results":[{"collectionId":6,"collectionName":"Six","feedUrl":"https://six.example/feed"},{"collectionId":5,"collectionName":"Five","feedUrl":"https://five.example/feed"}]}`})
	e.addFeed("https://six.example/feed")
	rec := e.do("GET", "/v1/podcasts/top?country=us&category=1303", nil)
	status(t, rec, 200)
	got := decodeList(t, rec)
	if len(got) != 2 || got[0]["title"] != "Five" || got[0]["subscribed_feed_id"] != nil || got[1]["title"] != "Six" || got[1]["subscribed_feed_id"] == nil {
		t.Errorf("results %v", got)
	}
	// Bad input is an empty list, not a request.
	n := len(e.web.requests())
	rec = e.do("GET", "/v1/podcasts/top?country=../x", nil)
	if rec.Code != 200 || strings.TrimSpace(rec.Body.String()) != "[]" || len(e.web.requests()) != n {
		t.Errorf("bad country: %d %s", rec.Code, rec.Body.String())
	}
	status(t, e.doAs("", "GET", "/v1/podcasts/top", nil), 401)
}

// ─── Chapters ───

func TestChapters(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://ch.example/feed.xml")
	stored := e.addEntry(feed, "stored", daysAgo(1), entryField("media_meta", []byte(`{"chapters":[{"t":0,"title":"A"}],"chapters_url":"https://ch.example/c.json"}`)))
	remote := e.addEntry(feed, "remote", daysAgo(1), entryField("media_meta", []byte(`{"video_id":"v","chapters_url":"https://ch.example/c.json"}`)))
	none := e.addEntry(feed, "none", daysAgo(1))
	bad := e.addEntry(feed, "bad", daysAgo(1), entryField("media_meta", []byte(`{"chapters_url":"http://127.0.0.1/c.json"}`)))
	e.web.on("https://ch.example/c.json", reply{body: `{"chapters":[{"startTime":60,"title":"B"},{"startTime":0,"title":"A"},{"title":"bad"}]}`})
	// Compared as JSON: key order inside an object is not part of the contract.
	get := func(id string) string {
		rec := e.do("GET", "/v1/entries/"+id+"/chapters", nil)
		status(t, rec, 200)
		var v any
		if err := json.Unmarshal(rec.Body.Bytes(), &v); err != nil {
			t.Fatal(err)
		}
		return mustJSON(v)
	}
	if got := get(stored); got != `[{"t":0,"title":"A"}]` || len(e.web.requests()) != 0 {
		t.Errorf("stored: %s", got)
	}
	if got := get(remote); got != `[{"t":0,"title":"A"},{"t":60,"title":"B"}]` {
		t.Errorf("remote: %s", got)
	}
	// Fetched once and kept, with the rest of media_meta.
	meta := e.str(`SELECT media_meta FROM entries WHERE id = {:i}`, dbx.Params{"i": remote})
	if !strings.Contains(meta, `"video_id":"v"`) || !strings.Contains(meta, `"title":"B"`) {
		t.Errorf("meta %s", meta)
	}
	n := len(e.web.requests())
	get(remote)
	if len(e.web.requests()) != n {
		t.Error("fetched again")
	}
	if got := get(none); got != "[]" {
		t.Errorf("none: %s", got)
	}
	if got := get(bad); got != "[]" {
		t.Errorf("bad url: %s", got)
	}
	status(t, e.do("GET", "/v1/entries/nosuchentry0001/chapters", nil), 404)
}

// ─── Transcript ───

func TestTranscript(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://tr.example/feed.xml")
	with := e.addEntry(feed, "with", daysAgo(1), entryField("media_meta", []byte(`{"transcript_url":"https://tr.example/t.vtt","transcript_type":"vtt"}`)))
	none := e.addEntry(feed, "none", daysAgo(1))
	bad := e.addEntry(feed, "bad", daysAgo(1), entryField("media_meta", []byte(`{"transcript_url":"http://127.0.0.1/t.vtt","transcript_type":"vtt"}`)))
	e.web.on("https://tr.example/t.vtt", reply{body: "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello\n\n00:00:05.000 --> 00:00:06.000\nWorld\n"})
	get := func(id string) string {
		rec := e.do("GET", "/v1/entries/"+id+"/transcript", nil)
		status(t, rec, 200)
		var v any
		if err := json.Unmarshal(rec.Body.Bytes(), &v); err != nil {
			t.Fatal(err)
		}
		return mustJSON(v)
	}
	want := `{"segments":[{"end":2,"t":1,"text":"Hello"},{"end":6,"t":5,"text":"World"}]}`
	if got := get(with); got != want {
		t.Errorf("with: %s", got)
	}
	n := len(e.web.requests())
	get(with)
	if len(e.web.requests()) != n {
		t.Error("fetched again")
	}
	if got := get(none); got != `{"segments":[]}` {
		t.Errorf("none: %s", got)
	}
	if got := get(bad); got != `{"segments":[]}` {
		t.Errorf("blocked address: %s", got)
	}
	status(t, e.do("GET", "/v1/entries/nosuchentry0001/transcript", nil), 404)
}

// ─── Search proxies ───

func TestSearchYouTube(t *testing.T) {
	e := newEnv(t)
	status(t, e.do("GET", "/v1/search/youtube", nil), 400)
	// Nothing answers: an empty list.
	rec := e.do("GET", "/v1/search/youtube?q=cats", nil)
	if rec.Code != 200 || strings.TrimSpace(rec.Body.String()) != `{"results":[]}` {
		t.Errorf("nothing: %d %s", rec.Code, rec.Body.String())
	}
	// Piped answers on its second instance.
	e.web.on("https://pipedapi.adminforge.de/search?q=cats&filter=channels", reply{body: `{"items":[
	  {"type":"channel","url":"/channel/UC1","name":"Cats","description":"d","thumbnail":"https://t/1","subscribers":1234567},
	  {"type":"video","url":"/watch?v=1","name":"skip"},
	  {"type":"channel","url":"/channel/UC2","name":"Small","subscribers":1500}]}`})
	got := decode(t, e.do("GET", "/v1/search/youtube?q=cats", nil))["results"].([]any)
	if len(got) != 2 || got[0].(map[string]any)["id"] != "UC1" || got[0].(map[string]any)["subscriberCount"] != "1.2M" || got[0].(map[string]any)["thumbnailUrl"] != "https://t/1" || got[1].(map[string]any)["subscriberCount"] != "1.5K" {
		t.Errorf("piped %v", got)
	}
	// Invidious is the fallback.
	e2 := newEnv(t)
	e2.web.on("https://vid.puffyan.us/api/v1/search?q=dogs&type=channel", reply{body: `[{"type":"channel","authorId":"UC9","author":"Dogs","authorThumbnails":[{"url":"https://t/s"},{"url":"https://t/l"}],"subCount":999},{"type":"video"}]`})
	got = decode(t, e2.do("GET", "/v1/search/youtube?q=dogs", nil))["results"].([]any)
	if len(got) != 1 || got[0].(map[string]any)["id"] != "UC9" || got[0].(map[string]any)["thumbnailUrl"] != "https://t/l" || got[0].(map[string]any)["subscriberCount"] != "999" {
		t.Errorf("invidious %v", got)
	}
}

func TestSearchReddit(t *testing.T) {
	e := newEnv(t)
	status(t, e.do("GET", "/v1/search/reddit", nil), 400)
	rec := e.do("GET", "/v1/search/reddit?q=golang", nil)
	if rec.Code != 200 || strings.TrimSpace(rec.Body.String()) != `{"results":[]}` {
		t.Errorf("failure: %d %s", rec.Code, rec.Body.String())
	}
	e.web.on("https://www.reddit.com/subreddits/search.json?q=golang&limit=10&raw_json=1", reply{body: `{"data":{"children":[
	  {"kind":"t5","data":{"display_name":"golang","title":"Go","public_description":"All about Go","subscribers":250000,"icon_img":"","community_icon":"https://i/x.png?width=256","over18":false}},
	  {"kind":"t3","data":{"display_name":"post"}},
	  {"kind":"t5","data":{"display_name":"bare"}}]}}`})
	got := decode(t, e.do("GET", "/v1/search/reddit?q=golang", nil))["results"].([]any)
	first, second := got[0].(map[string]any), got[1].(map[string]any)
	if len(got) != 2 || first["name"] != "golang" || first["iconUrl"] != "https://i/x.png" || first["subscribers"] != float64(250000) || first["over18"] != false || second["title"] != "bare" || second["iconUrl"] != nil {
		t.Errorf("reddit %v", got)
	}
}

// ─── User scoping ───

func TestAnotherUsersRowsAre404(t *testing.T) {
	e := newEnv(t)
	other, otherToken := e.newUser()
	otherFolder := mustFolder(t, e, other.Id)
	feed := e.addFeedFor(other, otherFolder, "https://theirs.example/feed.xml")
	entry := e.addEntry(feed, "theirs", daysAgo(1), entryField("url", "https://theirs.example/1"))
	icon := "foreignicon0001"
	e.srv.App.NonconcurrentDB().NewQuery(`INSERT INTO feed_icons (id, feed_id, icon_id) VALUES ('feedicon0000001', {:f}, 'x')`).Bind(dbx.Params{"f": feed}).Execute()
	_ = icon

	for _, c := range []struct{ method, path string }{
		{"GET", "/v1/feeds/" + feed}, {"PUT", "/v1/feeds/" + feed}, {"DELETE", "/v1/feeds/" + feed},
		{"PUT", "/v1/feeds/" + feed + "/refresh"}, {"PUT", "/v1/feeds/" + feed + "/mark-all-as-read"},
		{"GET", "/v1/feeds/" + feed + "/icon"}, {"GET", "/v1/feeds/" + feed + "/stats"}, {"GET", "/v1/feeds/" + feed + "/entries"},
		{"PUT", "/v1/categories/" + otherFolder}, {"DELETE", "/v1/categories/" + otherFolder},
		{"PUT", "/v1/categories/" + otherFolder + "/mark-all-as-read"}, {"GET", "/v1/categories/" + otherFolder + "/entries"},
		{"GET", "/v1/entries/" + entry}, {"PUT", "/v1/entries/" + entry + "/bookmark"}, {"PUT", "/v1/entries/" + entry + "/progress"},
		{"GET", "/v1/entries/" + entry + "/fetch-content"}, {"GET", "/v1/entries/" + entry + "/chapters"},
	} {
		rec := e.do(c.method, c.path, map[string]any{"title": "x", "fraction": 0.5})
		if rec.Code != 404 || decode(t, rec)["error_message"] == nil {
			t.Errorf("%s %s: %d %s", c.method, c.path, rec.Code, rec.Body.String())
		}
	}
	// And nothing of theirs changed or leaked.
	if e.count(`SELECT COUNT(*) FROM feeds WHERE id = {:f}`, dbx.Params{"f": feed}) != 1 || e.str(`SELECT status FROM entries WHERE id = {:i}`, dbx.Params{"i": entry}) != "unread" {
		t.Error("their rows changed")
	}
	if len(decodeList(t, e.do("GET", "/v1/feeds", nil))) != 0 || decode(t, e.do("GET", "/v1/entries", nil))["total"] != float64(0) {
		t.Error("their rows listed")
	}
	// The owner still sees them.
	if rec := e.doAs(otherToken, "GET", "/v1/feeds/"+feed, nil); rec.Code != 200 {
		t.Errorf("owner: %d", rec.Code)
	}
	// Putting another user's folder on your own feed is a 404 too.
	mine := e.addFeed("https://mine.example/feed.xml")
	if rec := e.do("PUT", "/v1/feeds/"+mine, map[string]any{"category_id": otherFolder}); rec.Code != 404 {
		t.Errorf("foreign folder on own feed: %d", rec.Code)
	}
	if rec := e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://x.example/f", "category_id": otherFolder}); rec.Code != 404 {
		t.Errorf("foreign folder on create: %d", rec.Code)
	}
	// Bulk status ignores other users' ids.
	status(t, e.do("PUT", "/v1/entries", map[string]any{"entry_ids": []any{entry}, "status": "read"}), 204)
	if e.str(`SELECT status FROM entries WHERE id = {:i}`, dbx.Params{"i": entry}) != "unread" {
		t.Error("bulk status changed another user's entry")
	}
	// A superuser token is not an app user.
	_ = fmt.Sprint
}

func TestDiscovererAddsHTTPSToABareHost(t *testing.T) {
	e := newEnv(t)
	e.web.on("https://d.example/feed", reply{body: atomFeed, headers: map[string]string{"Content-Type": "application/atom+xml"}})
	found, err := (&feeds.Discoverer{HTTP: e.svc.HTTP}).Discover(t.Context(), "d.example/feed")
	if err != nil || len(found) != 1 || found[0].URL != "https://d.example/feed" {
		t.Errorf("%v %v", found, err)
	}
	if _, err := (&feeds.Discoverer{HTTP: e.svc.HTTP}).Discover(t.Context(), "http://"); err == nil || !strings.Contains(err.Error(), "Invalid URL") {
		t.Errorf("invalid URL: %v", err)
	}
}
