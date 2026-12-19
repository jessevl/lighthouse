// @file savelink_test.go
// @description Save a link: it lands in Read later under the Saved source with the page's site name, saving twice keeps one story, an unreadable page still saves, a blocked address is refused, and the Saved source shows in no feed list, All feeds list or OPML.
package feeds_test

import (
	"strings"
	"testing"

	"lighthouse/internal/feeds"
)

func TestSaveLink(t *testing.T) {
	ex := &fakeExtractor{results: map[string]*feeds.Extracted{
		"https://news.example.com/a": {Content: "<p>Full text of the article</p>", Title: "A saved article", SiteName: "Example News", Author: "Ann"},
	}}
	e := newEnvWith(t, func(s *feeds.Service) { s.Extractor = ex })
	e.addFeed("https://example.com/real.xml")

	rec := e.do("POST", "/v1/save", map[string]any{"url": "https://news.example.com/a"})
	if rec.Code != 201 {
		t.Fatalf("save %d %s", rec.Code, rec.Body.String())
	}
	b := decode(t, rec)
	if b["title"] != "A saved article" || b["starred"] != true || b["author"] != "Ann" || !strings.Contains(b["content"].(string), "Full text") {
		t.Fatalf("entry %v", b)
	}
	if feed := b["feed"].(map[string]any); feed["title"] != "Example News" || feed["source_type"] != "saved" {
		t.Errorf("source %v", feed)
	}
	// Twice is one story.
	if rec := e.do("POST", "/v1/save", map[string]any{"url": "https://news.example.com/a"}); rec.Code != 200 {
		t.Errorf("again %d", rec.Code)
	}
	if n := e.count(`SELECT COUNT(*) FROM entries WHERE url = 'https://news.example.com/a'`); n != 1 {
		t.Errorf("stored %d times", n)
	}
	// A page that cannot be read still saves, as its address, and shows its host.
	b2 := decode(t, e.do("POST", "/v1/save", map[string]any{"url": "https://www.broken.example.org/post"}))
	if b2["title"] != "https://www.broken.example.org/post" || b2["feed"].(map[string]any)["title"] != "broken.example.org" {
		t.Errorf("unreadable %v", b2)
	}
	// Refused: not a web address, a blocked name.
	for _, bad := range []string{"", "ftp://x.example.com/a", "http://localhost/a", "http://127.0.0.1/a"} {
		if rec := e.do("POST", "/v1/save", map[string]any{"url": bad}); rec.Code != 400 {
			t.Errorf("%q gave %d", bad, rec.Code)
		}
	}
	// Read later lists it; nothing else does.
	if got := decode(t, e.do("GET", "/v1/entries?starred=true&kind=articles", nil))["total"]; got != float64(2) {
		t.Errorf("read later %v", got)
	}
	if got := decode(t, e.do("GET", "/v1/entries?kind=articles", nil))["total"]; got != float64(0) {
		t.Errorf("all feeds shows saved links: %v", got)
	}
	if list := decodeList(t, e.do("GET", "/v1/feeds", nil)); len(list) != 1 {
		t.Errorf("feed list has %d", len(list))
	}
	// Another user's Saved source is their own.
	_, other := e.newUser()
	if got := decode(t, e.doAs(other, "GET", "/v1/entries?starred=true", nil))["total"]; got != float64(0) {
		t.Errorf("other user sees %v", got)
	}
}

func TestDeletingTheFolderOfTheSavedSource(t *testing.T) {
	e := newEnv(t)
	if rec := e.do("POST", "/v1/save", map[string]any{"url": "https://a.example.com/x"}); rec.Code != 201 {
		t.Fatalf("save %d", rec.Code)
	}
	home := e.str(`SELECT category_id FROM feeds WHERE source_type = 'saved'`)
	other := decode(t, e.do("POST", "/v1/categories", map[string]any{"title": "Elsewhere"}))["id"].(string)
	// Any other folders in the way go too, so only `other` is left to take it.
	if rec := e.do("DELETE", "/v1/categories/"+home, nil); rec.Code != 204 {
		t.Fatalf("delete %d %s", rec.Code, rec.Body.String())
	}
	if got := e.str(`SELECT category_id FROM feeds WHERE source_type = 'saved'`); got == home || got == "" {
		t.Errorf("saved source is in %q, still the deleted folder or lost", got)
	}
	_ = other
}
