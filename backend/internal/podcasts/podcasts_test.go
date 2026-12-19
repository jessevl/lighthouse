// @file podcasts_test.go
// @description Tests of the podcast directory (result mapping, feed URL normalisation, withSubscribed), the search cache (24 h, failures not kept), Apple id lookup, the subscription marks against a real app, and the artwork helpers (resize, title cleaning, best match).
package podcasts

import (
	"context"
	"encoding/json"
	"lighthouse/internal/netguard"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"

	"lighthouse/internal/outside"
	"lighthouse/internal/testutil"
)

func TestMapResultsDropsShowsWithoutAFeed(t *testing.T) {
	data := map[string]any{"results": []any{
		map[string]any{"collectionName": "Show", "artistName": "Ann", "feedUrl": "https://f/rss", "artworkUrl600": "https://a/600.jpg", "primaryGenreName": "Technology", "trackCount": float64(42)},
		map[string]any{"collectionName": "No feed"},
	}}
	want := []Result{{Title: "Show", Author: "Ann", FeedURL: "https://f/rss", ArtworkURL: "https://a/600.jpg", Genre: "Technology", Episodes: 42}}
	if got := MapResults(data); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v", got)
	}
	if got := MapResults("nope"); got == nil || len(got) != 0 {
		t.Fatalf("%#v", got)
	}
}

func TestMapResultFallbacks(t *testing.T) {
	r, ok := MapResult(map[string]any{
		"trackName": "T", "feedUrl": "f", "artworkUrl60": "s", "trackCount": "17",
		"genres": []any{"Podcasts", "News"},
	})
	if !ok || r.Title != "T" || r.ArtworkURL != "s" || r.Genre != "News" || r.Episodes != 17 {
		t.Fatalf("%+v", r)
	}
	if r, _ := MapResult(map[string]any{"feedUrl": "f", "trackCount": "many"}); r.Episodes != 0 {
		t.Fatalf("%+v", r)
	}
}

func TestFeedURLsCompareRegardlessOfSchemeWWWAndTrailingSlash(t *testing.T) {
	if NormalizeFeedURL("HTTPS://www.Example.com/rss/") != NormalizeFeedURL("http://example.com/rss") {
		t.Fatal("not equal")
	}
	if NormalizeFeedURL("https://a.example/rss") == NormalizeFeedURL("https://b.example/rss") {
		t.Fatal("equal")
	}
}

func TestWithSubscribedMarksOnlyTheUsersOwnFeeds(t *testing.T) {
	app := testutil.NewApp(t)
	me := testutil.CreateUser(t, app, "me@example.com", "password1234")
	other := testutil.CreateUser(t, app, "other@example.com", "password1234")
	run := func(q string, p dbx.Params) {
		if _, err := app.DB().NewQuery(q).Bind(p).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	run(`INSERT INTO categories (id, user_id, title) VALUES ('c1', {:u}, 'c'), ('c2', {:o}, 'c')`, dbx.Params{"u": me.Id, "o": other.Id})
	run(`INSERT INTO feeds (id, user_id, category_id, title, feed_url) VALUES ('mine', {:u}, 'c1', 'P', 'https://pod.example/rss')`, dbx.Params{"u": me.Id})
	run(`INSERT INTO feeds (id, user_id, category_id, title, feed_url) VALUES ('theirs', {:o}, 'c2', 'N', 'https://new.example/rss')`, dbx.Params{"o": other.Id})

	in := []Result{{Title: "Pod", FeedURL: "http://www.pod.example/rss/"}, {Title: "New", FeedURL: "https://new.example/rss"}}
	out, err := WithSubscribed(app, me.Id, in)
	if err != nil {
		t.Fatal(err)
	}
	if out[0].SubscribedFeedID != "mine" || out[1].SubscribedFeedID != "" {
		t.Fatalf("%+v", out)
	}
	if in[0].SubscribedFeedID != "" {
		t.Fatal("the input was changed")
	}
	if id, _ := SubscribedFeedID(app, me.Id, "https://POD.example/rss"); id != "mine" {
		t.Fatalf("id %q", id)
	}
	if empty, err := WithSubscribed(app, me.Id, nil); err != nil || len(empty) != 0 {
		t.Fatalf("%v %v", empty, err)
	}
}

func newDirectory(t *testing.T, h http.HandlerFunc) *Directory {
	t.Helper()
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	g := netguard.New()
	g.AllowPrivate = func() bool { return true }
	c := outside.NewClient(g)
	c.Gap = func(string) time.Duration { return 0 }
	d := NewDirectory(c)
	d.Host = srv.URL
	return d
}

func TestSearchIsCachedByQueryAndFailuresAreNot(t *testing.T) {
	var hits atomic.Int32
	status := 200
	var url string
	d := newDirectory(t, func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		url = r.URL.RequestURI()
		w.WriteHeader(status)
		w.Write([]byte(`{"results":[{"collectionName":"Pod","feedUrl":"https://f/rss"},{"collectionName":"nofeed"}]}`))
	})
	ctx := context.Background()
	if got := d.Search(ctx, "  Pod Cast "); len(got) != 1 || got[0].Title != "Pod" {
		t.Fatalf("%+v", got)
	}
	if url != "/search?media=podcast&limit=20&term=Pod+Cast" {
		t.Fatalf("request %s", url)
	}
	d.Search(ctx, "pod cast")
	if hits.Load() != 1 {
		t.Fatalf("%d upstream hits: the query should be cached case-insensitively", hits.Load())
	}
	status = 500
	if got := d.Search(ctx, "other"); got == nil || len(got) != 0 {
		t.Fatalf("failure gave %#v, want []", got)
	}
	d.Search(ctx, "other")
	if hits.Load() != 3 {
		t.Fatalf("%d hits: a failed search was cached", hits.Load())
	}
}

func TestLookupByAppleID(t *testing.T) {
	var url string
	d := newDirectory(t, func(w http.ResponseWriter, r *http.Request) {
		url = r.URL.RequestURI()
		w.Write([]byte(`{"results":[{"collectionName":"Pod","artistName":"Ann","feedUrl":"https://pod.example/rss","artworkUrl600":"https://a/600.jpg","trackCount":120}]}`))
	})
	r, ok := d.Lookup(context.Background(), "123456")
	if !ok || r.Title != "Pod" || r.Episodes != 120 || url != "/lookup?entity=podcast&id=123456" {
		t.Fatalf("%+v %v %s", r, ok, url)
	}
	// Only digits go into the request.
	url = ""
	if _, ok := d.Lookup(context.Background(), "12; DROP"); ok || url != "" {
		t.Fatalf("a non-numeric id reached upstream: %q", url)
	}
}

func TestResizeURLRewritesTheFirstSizeSegment(t *testing.T) {
	if got := ResizeURL("https://a/Music/100x100bb.jpg", 600); got != "https://a/Music/600x600bb.jpg" {
		t.Fatal(got)
	}
	if got := ResizeURL("https://b/art.jpg", 600); got != "https://b/art.jpg" {
		t.Fatal(got)
	}
	if got := ResizeURL("https://a/1x1bb/2x2bb.jpg", 5); got != "https://a/5x5bb/2x2bb.jpg" {
		t.Fatal(got)
	}
}

func TestCleanTitle(t *testing.T) {
	for in, want := range map[string]string{
		"Show (Audio)":       "Show",
		"Show (video) Daily": "Show Daily",
		"Show - Audio":       "Show",
		"Show - VIDEO  ":     "Show",
		"  Plain  ":          "Plain",
		"(HD)":               "",
	} {
		if got := CleanTitle(in); got != want {
			t.Errorf("%q: %q, want %q", in, got, want)
		}
	}
}

func TestPickBest(t *testing.T) {
	m := func(name, art string) map[string]any {
		return map[string]any{"collectionName": name, "artworkUrl600": art, "artworkUrl100": art + "-100"}
	}
	rs := []map[string]any{m("Other", "o"), m("Pod Show Extra", "contains"), m("Pod Show", "exact")}
	if got := PickBest(rs, "pod show"); got != "exact" {
		t.Fatalf("exact: %q", got)
	}
	if got := PickBest(rs[:2], "Pod Show"); got != "contains" {
		t.Fatalf("contains: %q", got)
	}
	if got := PickBest([]map[string]any{m("A", "first"), m("B", "second")}, "zzz"); got != "first" {
		t.Fatalf("first: %q", got)
	}
	if got := PickBest([]map[string]any{{"collectionName": "", "artworkUrl60": "tiny"}}, "x"); got != "tiny" {
		t.Fatalf("smallest size: %q", got)
	}
	if PickBest(nil, "x") != "" {
		t.Fatal("empty")
	}
}

func TestTopChartsAreRankedLookedUpAndCached(t *testing.T) {
	var hits atomic.Int32
	var urls []string
	d := newDirectory(t, func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		urls = append(urls, r.URL.RequestURI())
		if strings.Contains(r.URL.Path, "/rss/toppodcasts/") {
			w.Write([]byte(`{"feed":{"entry":[{"id":{"attributes":{"im:id":"22"}}},{"id":{"attributes":{"im:id":"11"}}},{"id":{"attributes":{"im:id":"33"}}}]}}`))
			return
		}
		w.Write([]byte(`{"results":[{"collectionId":11,"collectionName":"Eleven","feedUrl":"https://e/rss"},{"collectionId":22,"collectionName":"Twenty-two","feedUrl":"https://t/rss"},{"collectionId":33,"collectionName":"nofeed"}]}`))
	})
	ctx := context.Background()
	got := d.Top(ctx, "NL", "1303")
	if len(got) != 2 || got[0].Title != "Twenty-two" || got[1].Title != "Eleven" {
		t.Fatalf("%+v", got)
	}
	if urls[0] != "/nl/rss/toppodcasts/limit=30/genre=1303/json" || urls[1] != "/lookup?entity=podcast&id=22,11,33" {
		t.Fatalf("requests %v", urls)
	}
	d.Top(ctx, "nl", "1303")
	if hits.Load() != 2 {
		t.Fatalf("%d hits: the chart should be cached", hits.Load())
	}
	// Bad input never reaches the network.
	if got := d.Top(ctx, "../x", ""); len(got) != 0 || hits.Load() != 2 {
		t.Fatalf("%+v", got)
	}
	if got := d.Top(ctx, "us", "13;03"); len(got) != 0 || hits.Load() != 2 {
		t.Fatalf("%+v", got)
	}
}

func TestChartIDsReadsAChartOfOne(t *testing.T) {
	var v any
	_ = json.Unmarshal([]byte(`{"feed":{"entry":{"id":{"attributes":{"im:id":"7"}}}}}`), &v)
	if ids := ChartIDs(v); len(ids) != 1 || ids[0] != "7" {
		t.Fatalf("%v", ids)
	}
}
