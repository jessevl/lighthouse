// @file hackernews_test.go
// @description Tests of the Hacker News link rules, with the stored-entry rewrite run against the real collection.
package feeds_test

import (
	"testing"

	"lighthouse/internal/feeds"
)

const hn = "https://news.ycombinator.com/item?id=77"

// hnrss builds an hnrss item's description.
func hnrss(article string) string {
	return `<p>Article URL: <a href="` + article + `">` + article + `</a></p>` + "\n" +
		`<p>Comments URL: <a href="` + hn + `">` + hn + `</a></p>` + "\n<p>Points: 120</p>\n<p># Comments: 45</p>"
}

func TestHNItemID(t *testing.T) {
	for in, want := range map[string]int{"https://news.ycombinator.com/item?id=41234567": 41234567, "http://news.ycombinator.com/item?id=1": 1} {
		if got, ok := feeds.HNItemID(in); !ok || got != want {
			t.Errorf("%s: %d %v", in, got, ok)
		}
	}
	for _, in := range []string{"https://example.com/item?id=4", "https://news.ycombinator.com/news", ""} {
		if _, ok := feeds.HNItemID(in); ok {
			t.Errorf("%q matched", in)
		}
	}
}

func TestArticleURLFromFeed(t *testing.T) {
	if got, ok := feeds.ArticleURLFromFeed(hnrss("https://example.com/post?a=1&amp;b=2")); !ok || got != "https://example.com/post?a=1&b=2" {
		t.Errorf("got %q %v", got, ok)
	}
	if got, ok := feeds.ArticleURLFromFeed("Article URL: https://example.com/plain Comments URL: x"); !ok || got != "https://example.com/plain" {
		t.Errorf("got %q %v", got, ok)
	}
	// Ask HN (the article is the HN page) and text without one.
	for _, in := range []string{hnrss(hn), "<p>Just a story.</p>", ""} {
		if got, ok := feeds.ArticleURLFromFeed(in); ok {
			t.Errorf("%q gave %q", in, got)
		}
	}
}

func TestResolveHackerNewsEntry(t *testing.T) {
	e := newEnv(t)
	feedID := e.addFeed("https://hnrss.example/feed")
	id := e.addEntry(feedID, "hn-1", daysAgo(1), entryField("url", hn), entryField("content", hnrss("https://example.com/post")))
	article, ok, err := feeds.ResolveHackerNewsEntry(e.srv.App, id, hn, hnrss("https://example.com/post"))
	if err != nil || !ok || article != "https://example.com/post" {
		t.Fatalf("%q %v %v", article, ok, err)
	}
	// The story moves to its article; HN stays as its discussion.
	if e.str(`SELECT url FROM entries WHERE id = '`+id+`'`) != "https://example.com/post" || e.str(`SELECT comments_url FROM entries WHERE id = '`+id+`'`) != hn {
		t.Error("entry not rewritten")
	}
	// Other stories, and HN posts without an article, are left alone.
	other := e.addEntry(feedID, "hn-2", daysAgo(1), entryField("url", "https://example.com"))
	if _, ok, _ := feeds.ResolveHackerNewsEntry(e.srv.App, other, "https://example.com", hnrss("https://example.com/x")); ok {
		t.Error("a non-HN story was rewritten")
	}
	ask := e.addEntry(feedID, "hn-3", daysAgo(1), entryField("url", hn))
	if _, ok, _ := feeds.ResolveHackerNewsEntry(e.srv.App, ask, hn, hnrss(hn)); ok {
		t.Error("an Ask HN story was rewritten")
	}
	if e.str(`SELECT url FROM entries WHERE id = '`+ask+`'`) != hn {
		t.Error("Ask HN url changed")
	}
}
