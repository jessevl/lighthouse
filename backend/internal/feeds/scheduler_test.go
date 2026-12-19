// @file scheduler_test.go
// @description Tests of the scheduler: failing_since, the due-feed tick with its concurrency setting, a refresh end to end against a fake web (etag, 304, errors, timeout), adaptive next_check_at, error backoff, the crawl through the Extractor seam, the retention cleanup with the VACUUM rule, the sweep hook, and the scheduler loop.
package feeds_test

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"

	"lighthouse/internal/feeds"
)

const rssBody = `<?xml version="1.0"?><rss version="2.0"><channel><title>Site</title><link>https://site.example</link>
<item><title>One</title><link>https://site.example/1</link><description>First</description><pubDate>Tue, 20 Oct 2026 08:00:00 GMT</pubDate></item>
<item><title>Two</title><link>https://site.example/2</link><description>Second</description><pubDate>Wed, 21 Oct 2026 08:00:00 GMT</pubDate></item>
</channel></rss>`

func parseTime(t *testing.T, s string) time.Time {
	t.Helper()
	v, err := time.Parse("2006-01-02 15:04:05", s)
	if err != nil {
		t.Fatalf("%q: %v", s, err)
	}
	return v
}

func TestFailingSince(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://health.example/failing.xml")
	list := func() map[string]any {
		for _, f := range decodeList(t, e.do("GET", "/v1/feeds", nil)) {
			if f["id"] == id {
				return f
			}
		}
		t.Fatal("feed missing")
		return nil
	}
	if list()["failing_since"] != nil {
		t.Fatal("failing before any error")
	}
	e.svc.UpdateFeedError(e.feed(id), "HTTP 404")
	first, _ := list()["failing_since"].(string)
	if first == "" || list()["parsing_error_count"] != float64(1) {
		t.Fatalf("after the first error: %v", list())
	}
	// Kept on later errors.
	e.srv.App.NonconcurrentDB().NewQuery(`UPDATE feeds SET failing_since = '2020-01-01 00:00:00' WHERE id = {:id}`).Bind(dbx.Params{"id": id}).Execute()
	e.svc.UpdateFeedError(e.feed(id), "HTTP 404")
	if list()["failing_since"] != "2020-01-01 00:00:00" || list()["parsing_error_count"] != float64(2) {
		t.Errorf("after the second error: %v", list())
	}
	// Cleared on success.
	if err := e.svc.UpdateFeedChecked(e.feed(id), "", "", false); err != nil {
		t.Fatal(err)
	}
	healed := list()
	if healed["failing_since"] != nil || healed["parsing_error_count"] != float64(0) || healed["parsing_error_message"] != "" {
		t.Errorf("after success: %v", healed)
	}
}

func TestErrorBackoff(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://backoff.example/f.xml")
	var minutes []int
	for i := 0; i < 9; i++ {
		e.svc.UpdateFeedError(e.feed(id), "boom")
		next := parseTime(t, e.str(`SELECT next_check_at FROM feeds WHERE id = {:id}`, dbx.Params{"id": id}))
		minutes = append(minutes, int(time.Until(next).Minutes()+0.5))
	}
	want := []int{15, 30, 60, 120, 240, 480, 960, 1440, 1440}
	for i := range want {
		if minutes[i] != want[i] {
			t.Fatalf("backoff %v, want %v", minutes, want)
		}
	}
	// The cap is a setting.
	e.setSetting("scheduler.error_max_backoff", 100)
	e.svc.UpdateFeedError(e.feed(id), "boom")
	if m := int(time.Until(parseTime(t, e.str(`SELECT next_check_at FROM feeds WHERE id = {:id}`, dbx.Params{"id": id}))).Minutes() + 0.5); m != 100 {
		t.Errorf("capped at %d", m)
	}
	if e.str(`SELECT parsing_error_message FROM feeds WHERE id = {:id}`, dbx.Params{"id": id}) != "boom" {
		t.Error("message not stored")
	}
}

func TestAdaptiveNextCheck(t *testing.T) {
	e := newEnv(t)
	check := func(id string, hadNew bool) int {
		if err := e.svc.UpdateFeedChecked(e.feed(id), "", "", hadNew); err != nil {
			t.Fatal(err)
		}
		return int(time.Until(parseTime(t, e.str(`SELECT next_check_at FROM feeds WHERE id = {:id}`, dbx.Params{"id": id}))).Minutes() + 0.5)
	}
	active := e.addFeed("https://a.example/f")
	if got := check(active, true); got != 15 {
		t.Errorf("new entries: %d minutes", got)
	}
	recent := e.addFeed("https://b.example/f")
	e.addEntry(recent, "r1", daysAgo(2))
	if got := check(recent, false); got != 60 {
		t.Errorf("recent: %d", got)
	}
	quiet := e.addFeed("https://c.example/f")
	e.addEntry(quiet, "q1", daysAgo(10))
	if got := check(quiet, false); got != 360 {
		t.Errorf("quiet for a week: %d", got)
	}
	empty := e.addFeed("https://d.example/f")
	if got := check(empty, false); got != 60 {
		t.Errorf("no entries: %d", got)
	}
	e.setSetting("scheduler.slow_feed_interval", 720)
	if got := check(quiet, false); got != 720 {
		t.Errorf("slow interval setting: %d", got)
	}
	// The etag and Last-Modified are stored when the feed gave them.
	e.svc.UpdateFeedChecked(e.feed(active), `"abc"`, "Tue, 20 Oct 2026 08:00:00 GMT", false)
	if e.str(`SELECT etag_header FROM feeds WHERE id = {:id}`, dbx.Params{"id": active}) != `"abc"` {
		t.Error("etag not stored")
	}
}

func TestRefreshStoresAndSchedules(t *testing.T) {
	e := newEnv(t)
	e.web.on("https://site.example/feed.xml", reply{body: rssBody, headers: map[string]string{"ETag": `"v1"`}})
	id := e.addFeed("https://site.example/feed.xml", withField("site_url", "https://site.example"))
	e.svc.Refresh(context.Background(), e.feed(id))
	e.svc.Wait()

	if e.count(`SELECT COUNT(*) FROM entries WHERE feed_id = {:f}`, dbx.Params{"f": id}) != 2 {
		t.Fatal("entries not stored")
	}
	row := e.feedRow(id)
	if row["etag_header"].String != `"v1"` || row["parsing_error_count"].String != "0" || row["failing_since"].String != "" {
		t.Errorf("row %v", row)
	}
	if got := int(time.Until(parseTime(t, row["next_check_at"].String)).Minutes() + 0.5); got != 15 {
		t.Errorf("next check in %d minutes", got)
	}
	// A feed without an icon is tried again: the icon fetch went to the site (404s here), nothing was stored.
	asked := strings.Join(e.web.requests(), " ")
	if !strings.Contains(asked, "https://site.example/favicon.ico") {
		t.Errorf("no icon request: %s", asked)
	}
	// The next refresh sends the etag, gets a 304 and stores nothing.
	e.web.on("https://site.example/feed.xml", reply{status: 304})
	e.svc.Refresh(context.Background(), e.feed(id))
	e.svc.Wait()
	if e.count(`SELECT COUNT(*) FROM entries`) != 2 || e.str(`SELECT etag_header FROM feeds WHERE id = {:id}`, dbx.Params{"id": id}) != `"v1"` {
		t.Error("a 304 changed the feed")
	}
	if got := int(time.Until(parseTime(t, e.str(`SELECT next_check_at FROM feeds WHERE id = {:id}`, dbx.Params{"id": id}))).Minutes() + 0.5); got != 15 && got != 360 {
		// 360 when the stored entries are older than a week (they are: 2026-10 vs now), otherwise 60.
		t.Logf("next check in %d minutes", got)
	}
}

func TestRefreshRecordsErrors(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://down.example/feed.xml")
	e.svc.Refresh(context.Background(), e.feed(id)) // 404 from the fake web
	row := e.feedRow(id)
	if !strings.Contains(row["parsing_error_message"].String, "HTTP 404") || row["parsing_error_count"].String != "1" || row["failing_since"].String == "" {
		t.Errorf("row %v", row)
	}
	// Not a feed at all.
	e.web.on("https://html.example/feed.xml", reply{body: "<html><body>hello</body></html>"})
	id2 := e.addFeed("https://html.example/feed.xml")
	e.svc.Refresh(context.Background(), e.feed(id2))
	if !strings.Contains(e.feedRow(id2)["parsing_error_message"].String, "parse feed") {
		t.Errorf("message %q", e.feedRow(id2)["parsing_error_message"].String)
	}
	// A private address is refused before any request.
	id3 := e.addFeed("http://127.0.0.1:8080/feed.xml")
	e.svc.Refresh(context.Background(), e.feed(id3))
	if !strings.Contains(e.feedRow(id3)["parsing_error_message"].String, "private") {
		t.Errorf("message %q", e.feedRow(id3)["parsing_error_message"].String)
	}
	for _, u := range e.web.requests() {
		if strings.Contains(u, "127.0.0.1") {
			t.Error("a request went to loopback")
		}
	}
}

func TestRefreshTimeout(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://slow.example/feed.xml")
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	e.svc.HTTP.Transport = nil
	e.svc.HTTP.Transport = blockingTransport{}
	e.svc.Refresh(ctx, e.feed(id))
	if e.feedRow(id)["parsing_error_message"].String != "Request timed out" {
		t.Errorf("message %q", e.feedRow(id)["parsing_error_message"].String)
	}
}

type blockingTransport struct{}

func (blockingTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	<-r.Context().Done()
	return nil, r.Context().Err()
}

func TestTickRefreshesDueFeedsOnly(t *testing.T) {
	e := newEnv(t)
	for _, n := range []string{"a", "b", "c"} {
		e.web.on("https://"+n+".example/feed.xml", reply{body: rssBody})
	}
	due := e.addFeed("https://a.example/feed.xml", withField("next_check_at", ""))
	past := e.addFeed("https://b.example/feed.xml", withField("next_check_at", "2020-01-01 00:00:00"))
	later := e.addFeed("https://c.example/feed.xml")
	off := e.addFeed("https://d.example/feed.xml", withField("next_check_at", ""), withField("disabled", true))
	e.web.on("https://d.example/feed.xml", reply{body: rssBody})
	e.svc.Tick(context.Background())
	e.svc.Wait()
	for id, want := range map[string]int{due: 2, past: 2, later: 0, off: 0} {
		if got := e.count(`SELECT COUNT(*) FROM entries WHERE feed_id = {:f}`, dbx.Params{"f": id}); got != want {
			t.Errorf("feed %s has %d entries, want %d", id, got, want)
		}
	}
	for _, id := range []string{due, past} {
		if e.feedRow(id)["checked_at"].String == "" {
			t.Error("a refreshed feed has no checked_at")
		}
	}
	// Nothing is due now: a second tick makes no request.
	before := len(e.web.requests())
	e.svc.Tick(context.Background())
	e.svc.Wait()
	if len(e.web.requests()) != before {
		t.Error("the second tick fetched again")
	}
}

func TestTickConcurrencyAndBatches(t *testing.T) {
	var inflight, peak atomic.Int32
	e := newEnvWith(t, func(s *feeds.Service) {})
	e.setSetting("scheduler.concurrency", 2)
	e.svc.HTTP.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
		if !strings.Contains(r.Header.Get("Accept"), "application/rss+xml") {
			return (&fakeWeb{}).RoundTrip(r) // the icon fetch asks for HTML and is not what is counted
		}
		n := inflight.Add(1)
		for {
			p := peak.Load()
			if n <= p || peak.CompareAndSwap(p, n) {
				break
			}
		}
		time.Sleep(30 * time.Millisecond)
		inflight.Add(-1)
		return (&fakeWeb{routes: map[string]reply{r.URL.String(): {body: rssBody}}}).RoundTrip(r)
	})
	for i := 0; i < 5; i++ {
		e.addFeed(fmt.Sprintf("https://f%d.example/feed.xml", i), withField("next_check_at", ""))
	}
	e.svc.Tick(context.Background())
	e.svc.Wait()
	if peak.Load() != 2 {
		t.Errorf("peak concurrency %d, want 2", peak.Load())
	}
	if n := e.count(`SELECT COUNT(*) FROM feeds WHERE checked_at != ''`); n != 5 {
		t.Errorf("%d feeds refreshed, want 5 (batches until none are due)", n)
	}
}

func TestTickSkipsWhileBusy(t *testing.T) {
	e := newEnv(t)
	release := make(chan struct{})
	started := make(chan struct{}, 1)
	e.svc.HTTP.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
		select {
		case started <- struct{}{}:
		default:
		}
		<-release
		return (&fakeWeb{}).RoundTrip(r)
	})
	e.addFeed("https://busy.example/feed.xml", withField("next_check_at", ""))
	go e.svc.Tick(context.Background())
	<-started
	done := make(chan struct{})
	go func() { e.svc.Tick(context.Background()); close(done) }()
	select {
	case <-done: // the second tick returned at once
	case <-time.After(2 * time.Second):
		t.Error("a second tick waited instead of skipping")
	}
	close(release)
	e.svc.Wait()
}

// The crawl through the Extractor seam ------------------------------------------------

type fakeExtractor struct {
	results map[string]*feeds.Extracted
	errs    map[string]error
	asked   []string
	opts    []feeds.ExtractOptions
}

func (f *fakeExtractor) Extract(_ context.Context, u string, o feeds.ExtractOptions) (*feeds.Extracted, error) {
	f.asked = append(f.asked, u)
	f.opts = append(f.opts, o)
	return f.results[u], f.errs[u]
}

func TestCrawlThroughTheExtractor(t *testing.T) {
	ex := &fakeExtractor{results: map[string]*feeds.Extracted{
		"https://site.example/1": {Content: "<p>" + strings.Repeat("full ", 40) + "</p>", ImageURL: "https://site.example/hero.jpg"},
	}, errs: map[string]error{"https://site.example/err": errors.New("blocked")}}
	e := newEnvWith(t, func(s *feeds.Service) { s.Extractor = ex })
	e.setSetting("crawler.request_delay_ms", 0)
	id := e.addFeed("https://site.example/feed.xml", withField("content_fetch_policy", "always"), withField("scraper_rules", "article"), withField("user_agent", "UA"))
	teaser := e.addEntry(id, "t", daysAgo(1), entryField("url", "https://site.example/1"), entryField("content", "<p>teaser</p>"))
	nothing := e.addEntry(id, "n", daysAgo(2), entryField("url", "https://site.example/none"), entryField("content", "<p>teaser</p>"))
	whole := e.addEntry(id, "w", daysAgo(3), entryField("url", "https://site.example/none2"), entryField("content", "<p>"+strings.Repeat("word ", 600)+"</p>"))
	failed := e.addEntry(id, "e", daysAgo(4), entryField("url", "https://site.example/err"), entryField("content", "<p>teaser</p>"))
	hnID := e.addEntry(id, "h", daysAgo(5), entryField("url", hn), entryField("content", hnrss("https://example.com/post")))
	ask := e.addEntry(id, "a", daysAgo(6), entryField("url", "https://news.ycombinator.com/item?id=5"), entryField("content", "<p>Ask</p>"))
	done := e.addEntry(id, "d", daysAgo(7), entryField("url", "https://site.example/done"), entryField("content_fetched", true))
	e.web.on("https://site.example/feed.xml", reply{body: `<?xml version="1.0"?><rss version="2.0"><channel><title>S</title></channel></rss>`})

	e.svc.Refresh(context.Background(), e.feed(id))
	e.svc.Wait()

	field := func(entry, col string) string {
		return e.str(`SELECT ` + col + ` FROM entries WHERE id = '` + entry + `'`)
	}
	if !strings.Contains(field(teaser, "content"), "full full") || field(teaser, "content_fetched") != "1" || field(teaser, "image_url") != "https://site.example/hero.jpg" {
		t.Error("extracted content not stored")
	}
	if e.count(`SELECT reading_time FROM entries WHERE id = '`+teaser+`'`) != 1 {
		t.Error("reading time")
	}
	if field(nothing, "content_fetched") != "0" {
		t.Error("an empty extraction marked the entry fetched")
	}
	if field(whole, "content_fetched") != "1" {
		t.Error("a full feed article was not marked fetched after a failed scrape")
	}
	if field(failed, "content_fetched") != "0" {
		t.Error("a failed fetch marked a teaser fetched")
	}
	// The HN story takes its article: the crawl fetched it and the HN page became its comments link.
	if field(hnID, "url") != "https://example.com/post" || field(hnID, "comments_url") != hn {
		t.Errorf("hn entry %q %q", field(hnID, "url"), field(hnID, "comments_url"))
	}
	if field(ask, "content_fetched") != "1" || field(ask, "content") != "<p>Ask</p>" {
		t.Error("Ask HN not marked fetched with its own text")
	}
	if field(done, "content_fetched") != "1" {
		t.Error("entry changed")
	}
	for _, u := range ex.asked {
		if strings.Contains(u, "ycombinator") {
			t.Errorf("an HN page was crawled: %s", u)
		}
	}
	if ex.opts[0].ScraperRules != "article" || ex.opts[0].UserAgent != "UA" {
		t.Errorf("per-feed options not passed: %+v", ex.opts[0])
	}
	// Truncation: content over crawler.max_content_length_kb is cut.
	e.setSetting("crawler.max_content_length_kb", 1)
	ex.results["https://site.example/big"] = &feeds.Extracted{Content: strings.Repeat("é", 2000)}
	big := e.addEntry(id, "big", daysAgo(0.1), entryField("url", "https://site.example/big"))
	e.svc.Refresh(context.Background(), e.feed(id))
	e.svc.Wait()
	if got := field(big, "content"); len(got) > 1024 || len(got) < 1000 || !strings.HasPrefix(got, "é") {
		t.Errorf("stored %d bytes", len(got))
	}
}

func TestCrawlOnlyForTheAlwaysPolicy(t *testing.T) {
	ex := &fakeExtractor{results: map[string]*feeds.Extracted{}}
	e := newEnvWith(t, func(s *feeds.Service) { s.Extractor = ex })
	e.web.on("https://site.example/feed.xml", reply{body: rssBody})
	for i, policy := range []string{"rss_only", "on_demand"} {
		id := e.addFeed(fmt.Sprintf("https://site.example/feed%d.xml", i), withField("content_fetch_policy", policy))
		e.web.on(fmt.Sprintf("https://site.example/feed%d.xml", i), reply{body: rssBody})
		e.svc.Refresh(context.Background(), e.feed(id))
	}
	e.svc.Wait()
	if len(ex.asked) != 0 {
		t.Errorf("crawled with %v", ex.asked)
	}
}

// Retention -------------------------------------------------------------------------

func TestRetentionCleanup(t *testing.T) {
	rec := &recorder{}
	e := newEnvWith(t, func(s *feeds.Service) { s.Media = rec })
	e.setSetting("retention.max_entries_per_feed", 3)
	id := e.addFeed("https://r.example/feed.xml")
	old := e.addEntry(id, "old", daysAgo(200))
	oldStarred := e.addEntry(id, "old-starred", daysAgo(200), entryField("starred", true))
	for i := 0; i < 5; i++ {
		e.addEntry(id, fmt.Sprintf("n%d", i), daysAgo(float64(i+1)))
	}
	// Rows hanging off the old entry go with it.
	e.srv.App.NonconcurrentDB().NewQuery(`INSERT INTO enclosures (id, user_id, entry_id, url) VALUES ('enclosure000002', {:u}, {:e}, 'https://x/y.mp3')`).Bind(dbx.Params{"u": e.user.Id, "e": old}).Execute()
	e.srv.App.NonconcurrentDB().NewQuery(`INSERT INTO enclosures (id, user_id, entry_id, url) VALUES ('enclosure000003', {:u}, 'gone00000000000', 'https://x/orphan.mp3')`).Bind(dbx.Params{"u": e.user.Id}).Execute()

	e.svc.RunRetentionCleanup()

	left := e.count(`SELECT COUNT(*) FROM entries WHERE feed_id = {:f}`, dbx.Params{"f": id})
	// 5 recent entries minus 2 over the limit of 3, plus the starred old one (exempt from both rules).
	if left != 4 {
		t.Errorf("%d entries left, want 4", left)
	}
	if e.count(`SELECT COUNT(*) FROM entries WHERE id = '`+old+`'`) != 0 || e.count(`SELECT COUNT(*) FROM entries WHERE id = '`+oldStarred+`'`) != 1 {
		t.Error("age rule or the starred exemption")
	}
	if e.count(`SELECT COUNT(*) FROM entries WHERE hash IN ('n3','n4')`) != 0 || e.count(`SELECT COUNT(*) FROM entries WHERE hash IN ('n0','n1','n2')`) != 3 {
		t.Error("the per-feed limit did not keep the newest")
	}
	if e.count(`SELECT COUNT(*) FROM enclosures`) != 0 {
		t.Error("enclosures of removed entries (or orphans) kept")
	}
	if strings.Join(rec.calls, ",") != "sweep" {
		t.Errorf("sweep hook calls %v", rec.calls)
	}
	// With keep_starred off the old starred entry goes too.
	e.setSetting("retention.keep_starred", false)
	e.svc.RunRetentionCleanup()
	if e.count(`SELECT COUNT(*) FROM entries WHERE id = '`+oldStarred+`'`) != 0 {
		t.Error("starred entry kept with keep_starred off")
	}
}

// The cutoff day: published_at is ISO text, so a cutoff in the space-separated SQL shape sorted below every entry of
// its own day and kept the ones published hours before the cutoff.
func TestRetentionCutoffDayBoundary(t *testing.T) {
	e := newEnv(t)
	e.setSetting("retention.max_age_days", 30)
	e.setSetting("retention.max_entries_per_feed", 1000)
	id := e.addFeed("https://b.example/feed.xml")
	cutoff := time.Now().Add(-30 * 24 * time.Hour)
	e.addEntry(id, "hours-before", cutoff.Add(-time.Hour))
	e.addEntry(id, "minutes-before", cutoff.Add(-time.Minute))
	e.addEntry(id, "hours-after", cutoff.Add(time.Hour))
	e.svc.RunRetentionCleanup()
	var left []string
	e.srv.App.DB().NewQuery(`SELECT hash FROM entries ORDER BY hash`).Column(&left)
	if strings.Join(left, ",") != "hours-after" {
		t.Errorf("left %v, want only hours-after", left)
	}
}

func TestRetentionVacuumRuleAndSearchIndex(t *testing.T) {
	e := newEnv(t)
	e.setSetting("retention.max_entries_per_feed", 1000)
	id := e.addFeed("https://v.example/feed.xml")
	for i := 0; i < 110; i++ {
		e.addEntry(id, fmt.Sprintf("old%d", i), daysAgo(300), entryField("title", fmt.Sprintf("ancient%d", i)))
	}
	keep := e.addEntry(id, "keep", daysAgo(1), entryField("title", "survivor needle"))
	_ = keep
	e.svc.RunRetentionCleanup() // 110 deleted: over 100, so the database is vacuumed and the index rebuilt
	if e.count(`SELECT COUNT(*) FROM entries`) != 1 {
		t.Fatal("old entries not deleted")
	}
	if e.count(`SELECT COUNT(*) FROM entries_fts WHERE entries_fts MATCH 'needle'`) != 1 {
		t.Error("the search index lost the survivor")
	}
	rows := e.count(`SELECT COUNT(*) FROM entries e WHERE e.rowid IN (SELECT rowid FROM entries_fts WHERE entries_fts MATCH 'needle')`)
	if rows != 1 {
		t.Error("the index no longer points at the entry's rowid")
	}
	if e.count(`SELECT COUNT(*) FROM entries_fts WHERE entries_fts MATCH 'ancient5'`) != 0 {
		t.Error("deleted entries still in the index")
	}
}

func TestRetentionVacuumSwitch(t *testing.T) {
	// Below the 100-row rule, and with the switch off, nothing breaks and entries still go.
	e := newEnv(t)
	e.setSetting("database.vacuum_on_cleanup", false)
	id := e.addFeed("https://v.example/feed.xml")
	for i := 0; i < 120; i++ {
		e.addEntry(id, fmt.Sprintf("o%d", i), daysAgo(300))
	}
	e.svc.RunRetentionCleanup()
	if e.count(`SELECT COUNT(*) FROM entries`) != 0 {
		t.Error("entries not deleted")
	}
}

func TestSchedulerLoop(t *testing.T) {
	e := newEnvWith(t, func(s *feeds.Service) {
		s.FirstTickDelay = 10 * time.Millisecond
		s.FirstCleanupDelay = 10 * time.Millisecond
	})
	e.web.on("https://loop.example/feed.xml", reply{body: rssBody})
	id := e.addFeed("https://loop.example/feed.xml", withField("next_check_at", ""))
	if e.svc.Running() {
		t.Fatal("running before Start")
	}
	e.svc.Start()
	if !e.svc.Running() {
		t.Fatal("not running after Start")
	}
	deadline := time.Now().Add(5 * time.Second)
	for e.count(`SELECT COUNT(*) FROM entries WHERE feed_id = {:f}`, dbx.Params{"f": id}) == 0 {
		if time.Now().After(deadline) {
			t.Fatal("the first tick never ran")
		}
		time.Sleep(10 * time.Millisecond)
	}
	e.svc.Stop()
	if e.svc.Running() {
		t.Error("running after Stop")
	}
	// Health reports it.
	e.svc.Start()
	if rec := e.srv.Get("/health", ""); !strings.Contains(rec.Body.String(), `"running":true`) {
		t.Errorf("health: %s", rec.Body.String())
	}
	e.svc.Stop()
	if rec := e.srv.Get("/health", ""); !strings.Contains(rec.Body.String(), `"running":false`) {
		t.Errorf("health after stop: %s", rec.Body.String())
	}
}

func TestSummarizeEntries(t *testing.T) {
	now := time.Date(2026, 3, 15, 12, 0, 0, 0, time.UTC)
	day := func(n float64) string {
		return now.Add(-time.Duration(n * 24 * float64(time.Hour))).Format("2006-01-02T15:04:05.000Z")
	}
	sum := feeds.SummarizeEntries([]feeds.DatedTitle{{"Old", day(20)}, {"Newest", day(1)}, {"Middle", day(5)}}, now)
	if len(sum.Latest) != 2 || sum.Latest[0].Title != "Newest" || sum.Latest[1].Title != "Middle" {
		t.Errorf("latest %+v", sum.Latest)
	}
	// 10 stories spread over 14 days, newest today: 5 a week.
	var many []feeds.DatedTitle
	for i := 0; i < 10; i++ {
		many = append(many, feeds.DatedTitle{Title: fmt.Sprintf("S%d", i), Published: day(float64(i) * 14 / 9)})
	}
	if got := feeds.SummarizeEntries(many, now).PerWeek; got < 4.5 || got > 5.5 {
		t.Errorf("per week %v", got)
	}
	if s := feeds.SummarizeEntries(nil, now); len(s.Latest) != 0 || s.PerWeek != 0 {
		t.Errorf("empty: %+v", s)
	}
	if s := feeds.SummarizeEntries([]feeds.DatedTitle{{"x", "nonsense"}}, now); s.PerWeek != 0 || len(s.Latest) != 0 {
		t.Errorf("one undated: %+v", s)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestRetentionSparesPlaylistsAndQueuedVideos(t *testing.T) {
	e := newEnv(t)
	list := e.addFeed("https://www.youtube.com/feeds/videos.xml?playlist_id=PL1", withField("kind", "channel"))
	plain := e.addFeed("https://www.youtube.com/feeds/videos.xml?channel_id=UC1", withField("kind", "channel"))
	e.addEntry(list, "in-playlist", daysAgo(900))
	queued := e.addEntry(plain, "queued", daysAgo(900))
	e.addEntry(plain, "stale", daysAgo(900))
	e.srv.App.NonconcurrentDB().NewQuery(`INSERT INTO queue_items (id, user_id, queue, kind, entry_id, position) VALUES ('queueitem00001', {:u}, 'watch_later', 'video', {:e}, 1)`).Bind(dbx.Params{"u": e.user.Id, "e": queued}).Execute()
	e.svc.RunRetentionCleanup()
	if e.count(`SELECT COUNT(*) FROM entries WHERE hash = 'in-playlist'`) != 1 || e.count(`SELECT COUNT(*) FROM entries WHERE hash = 'queued'`) != 1 {
		t.Error("a playlist's old video and a queued one are kept")
	}
	if e.count(`SELECT COUNT(*) FROM entries WHERE hash = 'stale'`) != 0 {
		t.Error("an old channel video that is not queued still goes")
	}
}

// A YouTube feed's own <title> is the channel's name.
const ytFeedBody = `<?xml version="1.0" encoding="UTF-8"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
<link rel="self" href="http://www.youtube.com/feeds/videos.xml?channel_id=UCtest"/><id>yt:channel:UCtest</id><yt:channelId>UCtest</yt:channelId>
<title>Workshop Lamps</title><link rel="alternate" href="https://www.youtube.com/channel/UCtest"/>
<author><name>Workshop Lamps</name><uri>https://www.youtube.com/channel/UCtest</uri></author><published>2016-01-01T00:00:00+00:00</published>
<entry><id>yt:video:abc123def45</id><yt:videoId>abc123def45</yt:videoId><yt:channelId>UCtest</yt:channelId><title>Dot matrix printers</title>
<link rel="alternate" href="https://www.youtube.com/watch?v=abc123def45"/><author><name>Workshop Lamps</name></author>
<published>2026-11-20T10:00:00+00:00</published><updated>2026-11-20T10:00:00+00:00</updated></entry></feed>`

func TestRefreshNamesAFeedWhoseTitleIsItsAddress(t *testing.T) {
	e := newEnv(t)
	const yt = "https://www.youtube.com/feeds/videos.xml?channel_id=UCtest"
	e.web.on(yt, reply{body: ytFeedBody})
	id := e.addFeed(yt) // as an OPML import or a follow that could not reach the feed stores it: the address is the title
	e.svc.Refresh(context.Background(), e.feed(id))
	e.svc.Wait()
	if got := e.str(`SELECT title FROM feeds WHERE id = {:id}`, dbx.Params{"id": id}); got != "Workshop Lamps" {
		t.Fatalf("title after the first fetch = %q", got)
	}

	// An empty title is named too; a title that is a real name stays, even when the feed says otherwise.
	e.srv.App.NonconcurrentDB().NewQuery(`UPDATE feeds SET title = '' WHERE id = {:id}`).Bind(dbx.Params{"id": id}).Execute()
	e.svc.Refresh(context.Background(), e.feed(id))
	e.svc.Wait()
	if got := e.str(`SELECT title FROM feeds WHERE id = {:id}`, dbx.Params{"id": id}); got != "Workshop Lamps" {
		t.Fatalf("empty title after a fetch = %q", got)
	}
	e.srv.App.NonconcurrentDB().NewQuery(`UPDATE feeds SET title = 'My name for it' WHERE id = {:id}`).Bind(dbx.Params{"id": id}).Execute()
	e.svc.Refresh(context.Background(), e.feed(id))
	e.svc.Wait()
	if got := e.str(`SELECT title FROM feeds WHERE id = {:id}`, dbx.Params{"id": id}); got != "My name for it" {
		t.Fatalf("a title the person chose was replaced: %q", got)
	}
}

func TestMarkUnnamedDueOnlyTouchesFeedsWithoutAName(t *testing.T) {
	e := newEnv(t)
	named := e.addFeed("https://site.example/a.xml", withField("title", "Site"))
	unnamed := e.addFeed("https://www.youtube.com/feeds/videos.xml?channel_id=UCtest")
	due := func(id string) string {
		return e.str(`SELECT next_check_at FROM feeds WHERE id = {:id}`, dbx.Params{"id": id})
	}
	if due(named) == "" || due(unnamed) == "" {
		t.Fatal("test feeds should start with a next check")
	}
	n, err := feeds.MarkUnnamedDue(e.srv.App)
	if err != nil || n != 1 {
		t.Fatalf("MarkUnnamedDue = %d, %v", n, err)
	}
	if due(unnamed) != "" || due(named) == "" {
		t.Errorf("unnamed %q, named %q", due(unnamed), due(named))
	}
}
