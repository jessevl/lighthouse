// @file entryfilter_test.go
// @description Tests of the built-in puzzle URL rules, per-feed block and keep rules, and the filter at ingestion and in the cleanup.
package feeds_test

import (
	"sort"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"

	"lighthouse/internal/feeds"
)

var nrcPuzzles = func() []string {
	var out []string
	for _, g := range []string{"briljant", "aan-zet", "koprol", "cijferblok", "woordzoeker", "cinco", "precies-vier", "vorto", "inhetmidden"} {
		out = append(out, "https://www.nrc.nl/puzzels/"+g+"/2026/10/27/")
	}
	return out
}()

const nrcNews = "https://www.nrc.nl/nieuws/2026/10/26/een-avond-quizzen-in-het-buurthuis-a1/"

var nyerPuzzles = []string{
	"https://www.newyorker.com/puzzles-and-games-dept/crossword/the-crossword-tuesday-october-27-2026",
	"https://www.newyorker.com/puzzles-and-games-dept/shuffalo/play-shuffalo-1",
	"https://www.newyorker.com/puzzles-and-games-dept/laugh-lines/laugh-lines-1",
}

func TestBuiltinPuzzleRules(t *testing.T) {
	for _, u := range nrcPuzzles {
		if !feeds.IsPuzzleURL(u) {
			t.Errorf("%s not a puzzle", u)
		}
	}
	for _, u := range []string{nrcNews, "https://www.newyorker.com/news/the-lede/some-article", "https://www.newyorker.com/culture/crossword-fans-profile", "https://example.com/games/review", "", "not a url"} {
		if feeds.IsPuzzleURL(u) {
			t.Errorf("%q is not a puzzle", u)
		}
	}
	for _, u := range nyerPuzzles {
		if !feeds.IsPuzzleURL(u) {
			t.Errorf("%s not a puzzle", u)
		}
	}
	for _, u := range []string{"https://www.nytimes.com/crosswords/game/daily", "https://www.nytimes.com/games/wordle"} {
		if !feeds.IsPuzzleURL(u) {
			t.Errorf("%s not a puzzle", u)
		}
	}
}

func TestPerFeedRules(t *testing.T) {
	noPuzzles := feeds.FilterOptions{}
	drop := func(block, keep, title, url string) bool {
		return feeds.NewEntryFilter(block, keep, noPuzzles, nil)(title, url)
	}
	// The blocklist drops matches on title or URL, case-insensitively.
	if !drop("sponsored\n/podcast/", "", "SPONSORED: buy", "https://a.com/1") || !drop("sponsored\n/podcast/", "", "Ep", "https://a.com/podcast/1") ||
		drop("sponsored\n/podcast/", "", "News", "https://a.com/news") {
		t.Error("blocklist")
	}
	// A non-empty keeplist drops everything else.
	keep := "^Rust\n\\bbun\\b"
	if drop("", keep, "Rust 2.0", "https://a.com/1") || drop("", keep, "x", "https://a.com/bun") || !drop("", keep, "Python", "https://a.com/2") {
		t.Error("keeplist")
	}
	// An invalid regular expression is ignored, not fatal.
	var invalid []string
	rules := feeds.ParseRules("([\nok", func(r string) { invalid = append(invalid, r) })
	if len(rules) != 1 || len(invalid) != 1 || invalid[0] != "([" {
		t.Errorf("rules %d invalid %v", len(rules), invalid)
	}
	if !drop("([\nspam", "", "spam", "https://a.com/1") || drop("([\nspam", "", "fine", "https://a.com/1") {
		t.Error("blocklist with an invalid line")
	}
	// Only invalid keeplist rules: nothing compiled, so nothing is dropped.
	if drop("", "([", "x", "https://a.com/1") {
		t.Error("an all-invalid keeplist dropped an entry")
	}
	// A rule RE2 cannot compile (lookahead, valid in JavaScript) is ignored like any invalid line.
	if drop("foo(?=bar)", "", "foobar", "https://a.com/1") {
		t.Error("lookahead rule applied")
	}
}

func urls(e *env) []string {
	var out []string
	var rows []dbx.NullStringMap
	e.srv.App.DB().NewQuery(`SELECT url FROM entries ORDER BY rowid`).All(&rows)
	for _, r := range rows {
		out = append(out, r["url"].String)
	}
	return out
}

func puzzleEntry(url, title string) feeds.NewEntry {
	return feeds.NewEntry{Hash: url, Title: title, URL: url, Content: "<p>x</p>", PublishedAt: time.Now().UTC().Format("2006-01-02T15:04:05.000Z")}
}

func TestIngestionAndCleanup(t *testing.T) {
	setup := func(t *testing.T) (*env, *feeds.Feed) {
		e := newEnv(t)
		id := e.addFeed("https://www.nrc.nl/rss/")
		e.setSetting("filters.hide_puzzles", true)
		return e, e.feed(id)
	}
	t.Run("a mixed parsed feed stores only the non-puzzles", func(t *testing.T) {
		e, feed := setup(t)
		n, _ := e.svc.UpsertEntries(feed, []feeds.NewEntry{puzzleEntry(nrcPuzzles[0], "Briljant"), puzzleEntry(nrcNews, "Title"), puzzleEntry(nrcPuzzles[2], "Koprol")})
		if n != 1 || strings.Join(urls(e), ",") != nrcNews {
			t.Errorf("inserted %d: %v", n, urls(e))
		}
	})
	t.Run("a feed of only puzzles stores nothing", func(t *testing.T) {
		e, feed := setup(t)
		var in []feeds.NewEntry
		for _, u := range nyerPuzzles {
			in = append(in, puzzleEntry(u, "Title"))
		}
		if n, _ := e.svc.UpsertEntries(feed, in); n != 0 || len(urls(e)) != 0 {
			t.Errorf("inserted %d", n)
		}
	})
	t.Run("global switch off stores puzzles", func(t *testing.T) {
		e, feed := setup(t)
		e.setSetting("filters.hide_puzzles", false)
		if n, _ := e.svc.UpsertEntries(feed, []feeds.NewEntry{puzzleEntry(nrcPuzzles[0], "T"), puzzleEntry(nrcNews, "T")}); n != 2 {
			t.Errorf("inserted %d", n)
		}
	})
	t.Run("puzzles are hidden when the setting is missing", func(t *testing.T) {
		e := newEnv(t)
		feed := e.feed(e.addFeed("https://www.nrc.nl/rss/"))
		if n, _ := e.svc.UpsertEntries(feed, []feeds.NewEntry{puzzleEntry(nrcPuzzles[0], "T")}); n != 0 {
			t.Errorf("inserted %d", n)
		}
	})
	t.Run("per-feed blocklist applies at ingestion", func(t *testing.T) {
		e, feed := setup(t)
		feed.BlocklistRules = "quizzen"
		e.svc.UpsertEntries(feed, []feeds.NewEntry{puzzleEntry(nrcNews, "Een avond quizzen"), puzzleEntry("https://www.nrc.nl/nieuws/b/", "Other")})
		if strings.Join(urls(e), ",") != "https://www.nrc.nl/nieuws/b/" {
			t.Errorf("%v", urls(e))
		}
	})
	t.Run("cleanup removes unstarred matches, keeps starred and news, unread counts follow", func(t *testing.T) {
		e, feed := setup(t)
		e.setSetting("filters.hide_puzzles", false)
		e.svc.UpsertEntries(feed, []feeds.NewEntry{puzzleEntry(nrcPuzzles[0], "Briljant"), puzzleEntry(nrcPuzzles[1], "Aan zet"), puzzleEntry(nrcNews, "News")})
		e.srv.App.NonconcurrentDB().NewQuery(`UPDATE entries SET starred = 1 WHERE url = {:u}`).Bind(dbx.Params{"u": nrcPuzzles[1]}).Execute()
		puzzleID := e.str(`SELECT id FROM entries WHERE url = {:u}`, dbx.Params{"u": nrcPuzzles[0]})
		e.srv.App.NonconcurrentDB().NewQuery(`INSERT INTO enclosures (id, user_id, entry_id, url, mime_type, size) VALUES ('enclosure000001', {:u}, {:e}, 'https://x/y.mp3', 'audio/mpeg', 1)`).
			Bind(dbx.Params{"u": e.user.Id, "e": puzzleID}).Execute()
		e.setSetting("filters.hide_puzzles", true)

		removed, err := e.svc.RunFilterCleanup()
		if err != nil || removed[feed.ID] != 1 {
			t.Fatalf("removed %v %v", removed, err)
		}
		got := urls(e)
		sort.Strings(got)
		want := []string{nrcNews, nrcPuzzles[1]}
		sort.Strings(want)
		if strings.Join(got, ",") != strings.Join(want, ",") {
			t.Errorf("left %v", got)
		}
		if e.count(`SELECT COUNT(*) FROM enclosures`) != 0 {
			t.Error("enclosures of a removed entry kept")
		}
		if e.count(`SELECT COUNT(*) FROM entries WHERE status = 'unread'`) != 2 {
			t.Error("unread count")
		}
		if again, _ := e.svc.RunFilterCleanup(); len(again) != 0 {
			t.Errorf("not idempotent: %v", again)
		}
	})
	t.Run("cleanup does nothing when the switch is off", func(t *testing.T) {
		e, feed := setup(t)
		e.setSetting("filters.hide_puzzles", false)
		e.svc.UpsertEntries(feed, []feeds.NewEntry{puzzleEntry(nrcPuzzles[0], "T")})
		if removed, _ := e.svc.RunFilterCleanup(); len(removed) != 0 || len(urls(e)) != 1 {
			t.Error("cleanup removed something with the switch off")
		}
	})
}
