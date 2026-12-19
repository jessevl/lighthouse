// @file upsert_test.go
// @description Tests of storing a fetch: upsert, the teaser upgrade, deduplication, reading time, the newest-first cap, enclosures, media seam calls and cascade deletes.
package feeds_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/feeds"
)

func ne(hash, title, url, content, published string, enc ...feeds.Enclosure) feeds.NewEntry {
	return feeds.NewEntry{Hash: hash, Title: title, URL: url, Author: "A", Content: content, PublishedAt: published, Enclosures: enc}
}

func TestUpsertInsertsNewEntries(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://example.com/feed.xml")
	feed := e.feed(id)
	n, err := e.svc.UpsertEntries(feed, []feeds.NewEntry{
		ne("hash-1", "First Entry", "https://example.com/1", "<p>Hello world content here</p>", "2026-03-14T10:00:00Z"),
		ne("hash-2", "Second Entry", "https://example.com/2", "<p>Second entry content here</p>", "2026-03-14T11:00:00Z",
			feeds.Enclosure{URL: "https://example.com/audio.mp3", MimeType: "audio/mpeg", Size: 1234}),
	})
	if err != nil || n != 2 {
		t.Fatalf("inserted %d, %v", n, err)
	}
	if got := e.count(`SELECT COUNT(*) FROM entries WHERE feed_id = {:f}`, dbx.Params{"f": id}); got != 2 {
		t.Fatalf("rows %d", got)
	}
	first := e.str(`SELECT title FROM entries WHERE feed_id = {:f} ORDER BY published_at ASC LIMIT 1`, dbx.Params{"f": id})
	if first != "First Entry" {
		t.Errorf("first %q", first)
	}
	if got := e.str(`SELECT status FROM entries WHERE hash = 'hash-1'`); got != "unread" {
		t.Errorf("status %q", got)
	}
	if got := e.count(`SELECT reading_time FROM entries WHERE hash = 'hash-1'`); got < 1 {
		t.Errorf("reading time %d", got)
	}
	entryID := e.str(`SELECT id FROM entries WHERE hash = 'hash-2'`)
	if e.count(`SELECT COUNT(*) FROM enclosures WHERE entry_id = {:e}`, dbx.Params{"e": entryID}) != 1 ||
		e.str(`SELECT url FROM enclosures WHERE entry_id = {:e}`, dbx.Params{"e": entryID}) != "https://example.com/audio.mp3" ||
		e.str(`SELECT mime_type FROM enclosures WHERE entry_id = {:e}`, dbx.Params{"e": entryID}) != "audio/mpeg" ||
		e.count(`SELECT size FROM enclosures WHERE entry_id = {:e}`, dbx.Params{"e": entryID}) != 1234 {
		t.Error("enclosure not stored as given")
	}
	// A new entry carries no media state and its timestamps are set by the handler.
	if e.str(`SELECT media_state FROM entries WHERE hash = 'hash-1'`) != "" || e.count(`SELECT arrived_at FROM entries WHERE hash = 'hash-1'`) != 0 {
		t.Error("media fields set without an ingester")
	}
	if len(e.str(`SELECT created_at FROM entries WHERE hash = 'hash-1'`)) != 19 || len(e.str(`SELECT changed_at FROM entries WHERE hash = 'hash-1'`)) != 19 {
		t.Error("timestamps not in the datetime() format")
	}
	if e.str(`SELECT tags FROM entries WHERE hash = 'hash-1'`) != "[]" || e.str(`SELECT media_meta FROM entries WHERE hash = 'hash-1'`) != "{}" {
		t.Error("JSON columns not [] and {}")
	}
}

func TestUpsertDeduplicatesByHash(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://example.com/feed.xml")
	feed := e.feed(id)
	if n, _ := e.svc.UpsertEntries(feed, []feeds.NewEntry{ne("hash-1", "One", "https://example.com/1", "<p>x</p>", "2026-03-14T10:00:00Z")}); n != 1 {
		t.Fatal(n)
	}
	n, err := e.svc.UpsertEntries(feed, []feeds.NewEntry{
		ne("hash-1", "Duplicate Entry", "https://example.com/1", "<p>Updated content</p>", "2026-03-14T12:00:00Z"),
		ne("hash-3", "Third Entry", "https://example.com/3", "<p>Third entry content here</p>", "2026-03-14T12:00:00Z"),
	})
	if err != nil || n != 1 {
		t.Fatalf("inserted %d, %v", n, err)
	}
	if got := e.count(`SELECT COUNT(*) FROM entries WHERE feed_id = {:f}`, dbx.Params{"f": id}); got != 2 {
		t.Errorf("rows %d", got)
	}
	if got := e.str(`SELECT title FROM entries WHERE hash = 'hash-1'`); got != "One" {
		t.Errorf("a duplicate overwrote the stored entry: %q", got)
	}
	// Within one batch, too.
	n, _ = e.svc.UpsertEntries(feed, []feeds.NewEntry{
		ne("same", "A", "https://example.com/a", "<p>a</p>", "2026-03-14T10:00:00Z"),
		ne("same", "A again", "https://example.com/a", "<p>a</p>", "2026-03-14T10:00:00Z"),
	})
	if n != 1 {
		t.Errorf("batch duplicate inserted %d", n)
	}
}

func TestUpsertEmptyAndMultipleEnclosures(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://example.com/feed.xml")
	feed := e.feed(id)
	if n, err := e.svc.UpsertEntries(feed, nil); n != 0 || err != nil {
		t.Errorf("%d %v", n, err)
	}
	n, _ := e.svc.UpsertEntries(feed, []feeds.NewEntry{ne("multi", "Multi", "https://example.com/multi", "<p>x</p>", "2026-03-14T13:00:00Z",
		feeds.Enclosure{URL: "https://example.com/video.mp4", MimeType: "video/mp4", Size: 5000},
		feeds.Enclosure{URL: "https://example.com/thumb.jpg", MimeType: "image/jpeg", Size: 200})})
	if n != 1 || e.count(`SELECT COUNT(*) FROM enclosures`) != 2 {
		t.Errorf("inserted %d, enclosures %d", n, e.count(`SELECT COUNT(*) FROM enclosures`))
	}
}

func TestUpsertReadingTime(t *testing.T) {
	e := newEnv(t)
	feed := e.feed(e.addFeed("https://example.com/feed.xml"))
	long := "<p>" + strings.Repeat("word ", 800) + "</p>"
	e.svc.UpsertEntries(feed, []feeds.NewEntry{ne("rt-short", "S", "https://example.com/s", "<p>Short.</p>", "2026-03-14T10:00:00Z"), ne("rt-long", "L", "https://example.com/l", long, "2026-03-14T10:00:00Z")})
	if e.count(`SELECT reading_time FROM entries WHERE hash = 'rt-short'`) != 1 || e.count(`SELECT reading_time FROM entries WHERE hash = 'rt-long'`) < 3 {
		t.Error("reading time wrong")
	}
	// The words per minute come from the settings.
	e.setSetting("content.reading_time_wpm", 100)
	e.svc.UpsertEntries(feed, []feeds.NewEntry{ne("rt-slow", "S", "https://example.com/slow", long, "2026-03-14T10:00:00Z")})
	if got := e.count(`SELECT reading_time FROM entries WHERE hash = 'rt-slow'`); got != 8 {
		t.Errorf("at 100 wpm: %d", got)
	}
}

func TestUpsertKeepsTheNewestWithinTheCap(t *testing.T) {
	e := newEnv(t)
	e.setSetting("retention.max_entries_per_feed", 2)
	feed := e.feed(e.addFeed("https://example.com/feed.xml"))
	n, _ := e.svc.UpsertEntries(feed, []feeds.NewEntry{
		ne("old", "Old", "https://example.com/o", "<p>x</p>", "2026-01-01T00:00:00Z"),
		ne("new", "New", "https://example.com/n", "<p>x</p>", "2026-03-03T00:00:00Z"),
		ne("mid", "Mid", "https://example.com/m", "<p>x</p>", "2026-02-02T00:00:00Z"),
	})
	if n != 2 || e.count(`SELECT COUNT(*) FROM entries WHERE hash = 'old'`) != 0 {
		t.Errorf("inserted %d, old kept: %d", n, e.count(`SELECT COUNT(*) FROM entries WHERE hash = 'old'`))
	}
}

// Feeds hand us an entry once, so a stored body is otherwise never revisited. These cover repairing entries left
// holding a summary, e.g. The Atlantic, whose feed carries the whole article in Atom <content>.
func TestUpsertTeaserUpgrade(t *testing.T) {
	full := "<p>" + strings.Repeat("word ", 600) + "</p>"
	teaser := "<p>A one-line teaser.</p>"
	mk := func(hash, content string) feeds.NewEntry {
		return feeds.NewEntry{Hash: hash, Title: "Entry", URL: "https://example.com/" + hash, Content: content, PublishedAt: "2026-03-14T10:00:00Z"}
	}
	stored := func(e *env, hash string) string {
		return e.str(`SELECT content FROM entries WHERE hash = {:h}`, dbx.Params{"h": hash})
	}

	t.Run("replaces a stored teaser with the feed's full article", func(t *testing.T) {
		e := newEnv(t)
		feed := e.feed(e.addFeed("https://example.com/feed.xml"))
		if n, _ := e.svc.UpsertEntries(feed, []feeds.NewEntry{mk("upgrade-1", teaser)}); n != 1 || stored(e, "upgrade-1") != teaser {
			t.Fatal("teaser not stored")
		}
		// Re-syncing the same entry, now with full text, counts as no new entry.
		if n, _ := e.svc.UpsertEntries(feed, []feeds.NewEntry{mk("upgrade-1", full)}); n != 0 || stored(e, "upgrade-1") != full {
			t.Error("not upgraded")
		}
	})
	t.Run("recalculates reading time for the upgraded body", func(t *testing.T) {
		e := newEnv(t)
		feed := e.feed(e.addFeed("https://example.com/feed.xml"))
		e.svc.UpsertEntries(feed, []feeds.NewEntry{mk("upgrade-2", teaser)})
		e.svc.UpsertEntries(feed, []feeds.NewEntry{mk("upgrade-2", full)})
		if e.count(`SELECT reading_time FROM entries WHERE hash = 'upgrade-2'`) <= 1 {
			t.Error("reading time not recalculated")
		}
	})
	t.Run("never downgrades a full article back to a teaser", func(t *testing.T) {
		e := newEnv(t)
		feed := e.feed(e.addFeed("https://example.com/feed.xml"))
		e.svc.UpsertEntries(feed, []feeds.NewEntry{mk("upgrade-3", full)})
		e.svc.UpsertEntries(feed, []feeds.NewEntry{mk("upgrade-3", teaser)})
		if stored(e, "upgrade-3") != full {
			t.Error("downgraded")
		}
	})
	t.Run("leaves crawler-extracted content alone", func(t *testing.T) {
		e := newEnv(t)
		feed := e.feed(e.addFeed("https://example.com/feed.xml"))
		e.svc.UpsertEntries(feed, []feeds.NewEntry{mk("upgrade-4", teaser)})
		e.srv.App.NonconcurrentDB().NewQuery(`UPDATE entries SET content_fetched = 1 WHERE hash = 'upgrade-4'`).Execute()
		e.svc.UpsertEntries(feed, []feeds.NewEntry{mk("upgrade-4", full)})
		if stored(e, "upgrade-4") != teaser {
			t.Error("a crawled body was replaced")
		}
	})
}

// recorder is a MediaIngester that records its calls, to pin the order and the arguments of the seam.
type recorder struct {
	feeds.NoopMedia
	calls   []string
	plan    map[string]feeds.Arrival
	stored  []feeds.StoredEntry
	filled  []string
	prepare func(*feeds.FetchResult) []feeds.NewEntry
}

func (r *recorder) PrepareFetch(_ context.Context, _ core.App, _ *feeds.Feed, res *feeds.FetchResult) ([]feeds.NewEntry, error) {
	r.calls = append(r.calls, "prepare")
	if r.prepare != nil {
		return r.prepare(res), nil
	}
	return res.Entries, nil
}
func (r *recorder) PlanArrivals(_ core.App, _ *feeds.Feed, fresh []feeds.NewEntry) (map[string]feeds.Arrival, error) {
	r.calls = append(r.calls, "plan")
	return r.plan, nil
}
func (r *recorder) AfterInsert(_ core.App, _ *feeds.Feed, stored []feeds.StoredEntry) error {
	r.calls = append(r.calls, "after")
	r.stored = stored
	return nil
}
func (r *recorder) FillStored(_ core.App, id string, _ int, _ string, _ feeds.NewEntry) error {
	r.calls = append(r.calls, "fill")
	r.filled = append(r.filled, id)
	return nil
}
func (r *recorder) Reprobe(context.Context, core.App, *feeds.Feed) error {
	r.calls = append(r.calls, "reprobe")
	return nil
}
func (r *recorder) Sweep(core.App, time.Time) (int, error) {
	r.calls = append(r.calls, "sweep")
	return 0, nil
}

func TestUpsertFollowsTheFeedsPicture(t *testing.T) {
	e := newEnv(t)
	feed := e.feed(e.addFeed("https://example.com/feed.xml"))
	mk := func(hash, image string) feeds.NewEntry {
		return feeds.NewEntry{Hash: hash, Title: "Entry", URL: "https://example.com/" + hash, Content: "<p>Text</p>", PublishedAt: "2026-03-14T10:00:00Z", ImageURL: image}
	}
	picture := func(hash string) string {
		return e.str(`SELECT image_url FROM entries WHERE hash = {:h}`, dbx.Params{"h": hash})
	}
	e.svc.UpsertEntries(feed, []feeds.NewEntry{mk("p1", "https://img.example/a.jpg?width=140"), mk("p2", "https://img.example/b.jpg"), mk("p3", "https://img.example/c.jpg")})
	if _, err := e.srv.App.DB().NewQuery(`UPDATE entries SET content_fetched = 1 WHERE hash = 'p3'`).Execute(); err != nil {
		t.Fatal(err)
	}
	e.svc.UpsertEntries(feed, []feeds.NewEntry{mk("p1", "https://img.example/a.jpg?width=700"), mk("p2", ""), mk("p3", "https://img.example/other.jpg")})
	if got := picture("p1"); got != "https://img.example/a.jpg?width=700" {
		t.Errorf("a wider picture from the feed: %q", got)
	}
	if got := picture("p2"); got != "https://img.example/b.jpg" {
		t.Errorf("a feed that drops its picture took it away: %q", got)
	}
	// The crawler never replaces the feed's picture, so a fetched article follows the feed too.
	if got := picture("p3"); got != "https://img.example/other.jpg" {
		t.Errorf("a fetched article's picture: %q", got)
	}
}

func TestUpsertMediaSeam(t *testing.T) {
	rec := &recorder{plan: map[string]feeds.Arrival{"a": {State: "queued", Queue: "up_next"}, "b": {State: "library"}}}
	e := newEnvWith(t, func(s *feeds.Service) { s.Media = rec })
	articles := e.addFeed("https://example.com/articles.xml")
	show := e.addFeed("https://example.com/show.xml", withField("kind", "show"))

	// An articles feed never asks the ingester.
	e.svc.UpsertEntries(e.feed(articles), []feeds.NewEntry{ne("x", "X", "https://example.com/x", "<p>x</p>", "2026-03-14T10:00:00Z")})
	if len(rec.calls) != 0 {
		t.Fatalf("articles feed called the ingester: %v", rec.calls)
	}
	n, err := e.svc.UpsertEntries(e.feed(show), []feeds.NewEntry{
		ne("a", "A", "https://example.com/a", "<p>a</p>", "2026-03-14T10:00:00Z"),
		ne("b", "B", "https://example.com/b", "<p>b</p>", "2026-03-15T10:00:00Z"),
		ne("c", "C", "https://example.com/c", "<p>c</p>", "2026-03-16T10:00:00Z"),
	})
	if err != nil || n != 3 || strings.Join(rec.calls, ",") != "plan,after" {
		t.Fatalf("inserted %d %v calls %v", n, err, rec.calls)
	}
	if e.str(`SELECT media_state FROM entries WHERE hash = 'a'`) != "queued" || e.str(`SELECT media_state FROM entries WHERE hash = 'b'`) != "library" ||
		e.str(`SELECT media_state FROM entries WHERE hash = 'c'`) != "" {
		t.Error("media_state not stored from the plan")
	}
	if e.count(`SELECT arrived_at FROM entries WHERE hash = 'a'`) == 0 || e.count(`SELECT arrived_at FROM entries WHERE hash = 'c'`) != 0 {
		t.Error("arrived_at set for the wrong entries")
	}
	if len(rec.stored) != 3 || rec.stored[0].Hash != "c" || rec.stored[0].ID == "" || rec.stored[2].Arrival.Queue != "up_next" {
		t.Errorf("AfterInsert got %+v (newest first expected)", rec.stored)
	}
	// A second fetch of the same entries fills the stored ones and plans nothing new.
	rec.calls = nil
	n, _ = e.svc.UpsertEntries(e.feed(show), []feeds.NewEntry{ne("a", "A", "https://example.com/a", "<p>a</p>", "2026-03-14T10:00:00Z")})
	if n != 0 || strings.Join(rec.calls, ",") != "plan,fill" || len(rec.filled) != 1 {
		t.Errorf("second fetch: %d %v", n, rec.calls)
	}
}

func TestDeleteRemovesEverythingBelowAFeed(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://example.com/delete-me-feed.xml")
	feed := e.feed(id)
	e.svc.UpsertEntries(feed, []feeds.NewEntry{ne("del-hash-1", "Delete me entry", "https://example.com/del-1", "<p>Content</p>", "2026-03-14T10:00:00Z",
		feeds.Enclosure{URL: "https://example.com/audio.mp3", MimeType: "audio/mpeg", Size: 100})})
	entryID := e.str(`SELECT id FROM entries WHERE hash = 'del-hash-1'`)
	if rec := e.do("PUT", "/v1/entries/"+entryID+"/progress", map[string]any{"fraction": 0.5}); rec.Code != 200 {
		t.Fatal(rec.Body.String())
	}
	rec := e.do("DELETE", "/v1/feeds/"+id, nil)
	status(t, rec, 204)
	for _, table := range []string{"entries", "enclosures", "entry_progress"} {
		if n := e.count(`SELECT COUNT(*) FROM ` + table); n != 0 {
			t.Errorf("%s left %d rows", table, n)
		}
	}
	if e.count(`SELECT COUNT(*) FROM entries_fts WHERE entries_fts MATCH 'delete'`) != 0 {
		t.Error("search index kept the entry")
	}
}

func TestUpsertHidesPodcastEpisodesOfArticleFeeds(t *testing.T) {
	e := newEnv(t)
	news := e.feed(e.addFeed("https://news.example.com/feed.xml"))
	audio := feeds.Enclosure{URL: "https://cdn.example.com/ep.mp3", MimeType: "audio/mpeg"}
	tagged := ne("tagged", "Episode 12", "https://news.example.com/a/12", "<p>x</p>", "2026-03-14T09:00:00Z")
	tagged.Tags = []string{"Podcasts"}
	if _, err := e.svc.UpsertEntries(news, []feeds.NewEntry{
		ne("audio", "De Dag", "https://news.example.com/a/1", "<p>x</p>", "2026-03-14T10:00:00Z", audio),
		ne("titled", "Podcast: the week", "https://news.example.com/a/2", "<p>x</p>", "2026-03-14T11:00:00Z"),
		tagged,
		ne("story", "Why podcasts are booming", "https://news.example.com/a/3", "<p>x</p>", "2026-03-14T12:00:00Z"),
		ne("narrated", "A long story read aloud", "https://news.example.com/a/4", "<p>"+strings.Repeat("word ", 500)+"</p>", "2026-03-14T13:00:00Z", audio),
	}); err != nil {
		t.Fatal(err)
	}
	for hash, want := range map[string]string{"audio": "removed", "titled": "removed", "tagged": "removed", "story": "unread", "narrated": "unread"} {
		if got := e.str(`SELECT status FROM entries WHERE hash = {:h}`, dbx.Params{"h": hash}); got != want {
			t.Errorf("%s: status %q, want %q", hash, got, want)
		}
	}
	// A show's episodes are its items: never hidden.
	show := e.feed(e.addFeed("https://show.example.com/feed.xml", withField("kind", "show")))
	if _, err := e.svc.UpsertEntries(show, []feeds.NewEntry{
		ne("episode", "Podcast: episode 1", "https://show.example.com/1", "<p>x</p>", "2026-03-14T10:00:00Z", audio),
	}); err != nil {
		t.Fatal(err)
	}
	if got := e.str(`SELECT status FROM entries WHERE hash = 'episode'`); got != "unread" {
		t.Errorf("a show's episode stored as %q", got)
	}
}
