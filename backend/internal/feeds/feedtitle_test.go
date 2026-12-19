// @file feedtitle_test.go
// @description ShortTitle keeps the part of a feed's title that names its site, and leaves every other title alone.
package feeds

import "testing"

func TestShortTitle(t *testing.T) {
	cases := []struct{ title, site, feed, want string }{
		{"World news | The Guardian", "https://www.theguardian.com/world", "", "The Guardian"},
		{"Nieuws, achtergronden en onderzoeksjournalistiek - NRC", "https://www.nrc.nl/", "", "NRC"},
		{"All Top News -- ScienceDaily", "https://www.sciencedaily.com/news/", "", "ScienceDaily"},
		{"Aeon | a world of ideas", "", "https://aeon.co/feed.rss", "Aeon"},
		{"BBC News - Home", "https://www.bbc.co.uk/news", "", "BBC News - Home"}, // no part is just "bbc"
		{"Tech — Ars", "https://arstechnica.com", "", "Tech — Ars"},
		// Left alone: no separator, a colon, a hyphen in a word, a part that is not the site's name.
		{"Hacker News: Front Page", "https://news.ycombinator.com/", "", "Hacker News: Front Page"},
		{"Paper Planets – In a Nutshell", "https://www.youtube.com/channel/x", "", "Paper Planets – In a Nutshell"},
		{"Simon Willison's Weblog", "https://simonwillison.net/", "", "Simon Willison's Weblog"},
		{"Coca-Cola news", "https://coca-cola.com", "", "Coca-Cola news"},
		{"  The Verge  ", "https://www.theverge.com", "", "The Verge"},
		{"Stories | ", "", "", "Stories |"},
	}
	for _, c := range cases {
		if got := ShortTitle(c.title, c.site, c.feed); got != c.want {
			t.Errorf("ShortTitle(%q, %q, %q) = %q, want %q", c.title, c.site, c.feed, got, c.want)
		}
	}
}

func TestResolvedTitle(t *testing.T) {
	const feedURL = "https://www.youtube.com/feeds/videos.xml?channel_id=UCtest"
	for _, c := range []struct{ name, stored, fetched, want string }{
		{"the address is not a name", feedURL, "Paper Planets", "Paper Planets"},
		{"any address is not a name", "https://www.youtube.com/@paperplanets", "Paper Planets", "Paper Planets"},
		{"empty", "", "Paper Planets", "Paper Planets"},
		{"a real name stays", "Paper Planets", "Paper Planets Official", ""},
		{"the fetched title is an address too", feedURL, "https://example.com/x", ""},
		{"the fetched title is empty", feedURL, " ", ""},
	} {
		if got := ResolvedTitle(c.stored, feedURL, c.fetched); got != c.want {
			t.Errorf("%s: ResolvedTitle(%q, %q) = %q, want %q", c.name, c.stored, c.fetched, got, c.want)
		}
	}
}
