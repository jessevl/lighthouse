// @file outside_routes_test.go
// @description Tests the routes that call fixed outside services, through the real router with the services replaced by stub servers (no network): /v1/comments/hn and /v1/comments/reddit (validation, shapes, caching, error mapping), /v1/sponsorblock and /v1/podcast-artwork.
package server_test

import (
	"lighthouse/internal/netguard"
	"net/http"
	"net/http/httptest"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"

	"lighthouse/internal/outside"
	"lighthouse/internal/server"
)

type stubs struct {
	algolia, reddit, sponsor, itunes *httptest.Server
	hits                             map[string]*atomic.Int32
	now                              atomic.Int64 // unix ms for the cache clocks
}

func newStubs(t *testing.T, handlers map[string]http.HandlerFunc) *stubs {
	t.Helper()
	s := &stubs{hits: map[string]*atomic.Int32{}}
	mk := func(name string) *httptest.Server {
		s.hits[name] = &atomic.Int32{}
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			s.hits[name].Add(1)
			if h := handlers[name]; h != nil {
				h(w, r)
				return
			}
			http.Error(w, "unexpected", 500)
		}))
		t.Cleanup(srv.Close)
		return srv
	}
	s.algolia, s.reddit, s.sponsor, s.itunes = mk("algolia"), mk("reddit"), mk("sponsor"), mk("itunes")
	s.now.Store(time.Date(2026, 10, 28, 12, 0, 0, 0, time.UTC).UnixMilli())
	return s
}

func (s *stubs) option() server.Option {
	g := netguard.New()
	g.AllowPrivate = func() bool { return true }
	c := outside.NewClient(g)
	c.Gap = func(string) time.Duration { return 0 }
	return server.WithOutside(server.Outside{
		Client: c, Hosts: outside.Hosts{Algolia: s.algolia.URL, Reddit: s.reddit.URL},
		SponsorBlockHost: s.sponsor.URL, ITunesHost: s.itunes.URL,
		Now: func() time.Time { return time.UnixMilli(s.now.Load()) },
	})
}

func readFixture(t *testing.T, name string) []byte {
	t.Helper()
	b, err := os.ReadFile("../outside/testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func TestCommentsRoutes(t *testing.T) {
	var redditURL string
	st := newStubs(t, map[string]http.HandlerFunc{
		"algolia": func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/api/v1/items/41000001" {
				w.Write(readFixture(t, "algolia_item.json"))
				return
			}
			http.NotFound(w, r)
		},
		"reddit": func(w http.ResponseWriter, r *http.Request) {
			redditURL = r.URL.RequestURI()
			if r.URL.Path == "/r/selfhosted/comments/1abcde.json" {
				w.Write(readFixture(t, "reddit_thread.json"))
				return
			}
			http.Error(w, "rate limited", 429)
		},
	})
	a := newActors(t, st.option())

	rec := a.do("GET", "/v1/comments/hn/41000001", a.user, "")
	if rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	body := decode(t, rec)
	story := body["story"].(map[string]any)
	if story["title"] != "Show HN: A calm feed reader" || story["descendants"] != float64(6) || len(body["comments"].([]any)) != 2 {
		t.Fatalf("hn = %v", body)
	}
	a.do("GET", "/v1/comments/hn/41000001", a.user, "")
	if st.hits["algolia"].Load() != 1 {
		t.Fatalf("%d upstream hits, the second answer should come from the cache", st.hits["algolia"].Load())
	}

	rec = a.do("GET", "/v1/comments/reddit/selfhosted/1abcde", a.user, "")
	body = decode(t, rec)
	if rec.Code != 200 || body["post"].(map[string]any)["subreddit_name_prefixed"] != "r/selfhosted" || len(body["comments"].([]any)) != 2 {
		t.Fatalf("reddit %d %v", rec.Code, body)
	}
	if redditURL != "/r/selfhosted/comments/1abcde.json?limit=100&raw_json=1" {
		t.Fatalf("upstream request %s", redditURL)
	}

	// Errors keep the {error_message} shape.
	for _, c := range []struct {
		url  string
		code int
		msg  string
	}{
		{"/v1/comments/hn/99", 404, "Thread not found"},
		{"/v1/comments/hn/abc", 400, "Invalid item id"},
		{"/v1/comments/hn/-4", 400, "Invalid item id"},
		{"/v1/comments/reddit/self-hosted/1abcde", 400, "Invalid subreddit or post id"},
		{"/v1/comments/reddit/selfhosted/..%2F..%2Fx", 400, "Invalid subreddit or post id"},
		{"/v1/comments/reddit/selfhosted/zzzzz", 502, "Reddit is not reachable right now"},
	} {
		rec := a.do("GET", c.url, a.user, "")
		if rec.Code != c.code || decode(t, rec)["error_message"] != c.msg {
			t.Errorf("%s: %d %s", c.url, rec.Code, rec.Body)
		}
	}
	if rec := a.do("GET", "/v1/comments/hn/41000001", "", ""); rec.Code != 401 {
		t.Errorf("anonymous: %d", rec.Code)
	}
}

func TestSponsorBlockRoute(t *testing.T) {
	status := 500
	body := ""
	st := newStubs(t, map[string]http.HandlerFunc{"sponsor": func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(status)
		w.Write([]byte(body))
	}})
	a := newActors(t, st.option())
	count := func() int {
		n, _ := a.s.App.CountRecords("sponsor_cache")
		return int(n)
	}
	list := func(url string) []any { return decode2(t, a.do("GET", url, a.user, "")) }

	// Upstream errors give [] and are not cached.
	if got := list("/v1/sponsorblock/vid00000001?categories=sponsor"); len(got) != 0 || count() != 0 {
		t.Fatalf("got %v, cached %d", got, count())
	}

	status = 200
	body = `[{"videoID":"vid00000001","segments":[{"segment":[10,20],"category":"sponsor","actionType":"skip"},{"segment":[0,5],"category":"intro","actionType":"skip"}]},
	{"videoID":"other0000001","segments":[{"segment":[1,2],"category":"sponsor","actionType":"skip"}]}]`
	got := list("/v1/sponsorblock/vid00000001?categories=sponsor")
	if len(got) != 1 || got[0].(map[string]any)["start"] != float64(10) || got[0].(map[string]any)["end"] != float64(20) || got[0].(map[string]any)["category"] != "sponsor" {
		t.Fatalf("got %v", got)
	}
	before := st.hits["sponsor"].Load()
	if got := list("/v1/sponsorblock/vid00000001?categories=sponsor,intro"); len(got) != 2 {
		t.Fatalf("got %v", got)
	}
	if st.hits["sponsor"].Load() != before {
		t.Fatal("the second request was not served from the cache")
	}
	if rec := a.do("GET", "/v1/sponsorblock/vid00000001?categories=nope", a.user, ""); rec.Code != 400 || decode(t, rec)["error_message"] != "Unknown category" {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if rec := a.do("GET", "/v1/sponsorblock/bad", a.user, ""); rec.Code != 400 || decode(t, rec)["error_message"] != "Invalid video id" {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if rec := a.do("GET", "/v1/sponsorblock/vid00000001", "", ""); rec.Code != 401 {
		t.Fatalf("anonymous: %d", rec.Code)
	}
	// 404 means nobody has submitted anything under the prefix: an answer, cached.
	status, body = 404, ""
	if got := list("/v1/sponsorblock/vid00000002"); len(got) != 0 || count() != 2 {
		t.Fatalf("404 case: %v, cached %d", got, count())
	}
}

func TestSponsorBlockCacheLifetimeFollowsTheVideosAge(t *testing.T) {
	st := newStubs(t, map[string]http.HandlerFunc{"sponsor": func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`[{"videoID":"vid00000003","segments":[{"segment":[1,2],"category":"sponsor","actionType":"skip"}]}]`))
	}})
	a := newActors(t, st.option())
	get := func() { a.do("GET", "/v1/sponsorblock/vid00000003", a.user, "") }
	get()
	st.now.Add(int64(7 * time.Hour / time.Millisecond)) // unknown age: 6 hours
	get()
	if st.hits["sponsor"].Load() != 2 {
		t.Fatalf("hits %d, want a refetch after 6 h for a video of unknown age", st.hits["sponsor"].Load())
	}

	// An old video, known from the user's own entry: 7 days.
	run := func(q string, args dbx.Params) {
		if _, err := a.s.App.DB().NewQuery(q).Bind(args).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	run(`INSERT INTO categories (id, user_id, title) VALUES ('c1', {:u}, 'c')`, dbx.Params{"u": a.userRec.Id})
	run(`INSERT INTO feeds (id, user_id, category_id, title) VALUES ('f1', {:u}, 'c1', 'f')`, dbx.Params{"u": a.userRec.Id})
	run(`INSERT INTO entries (id, user_id, feed_id, hash, title, url, status, published_at) VALUES ('e1', {:u}, 'f1', 'h', 't', 'https://www.youtube.com/watch?v=vid00000003', 'unread', '2026-10-01 00:00:00')`, dbx.Params{"u": a.userRec.Id})
	get() // refetch? the cache row is 7 h old and the video is old: served from cache
	if st.hits["sponsor"].Load() != 2 {
		t.Fatalf("hits %d: an old video's cache should last 7 days", st.hits["sponsor"].Load())
	}
	st.now.Add(int64(8 * 24 * time.Hour / time.Millisecond))
	get()
	if st.hits["sponsor"].Load() != 3 {
		t.Fatalf("hits %d, want a refetch after 7 days", st.hits["sponsor"].Load())
	}
}

func TestPodcastArtworkRoutes(t *testing.T) {
	var searchURL string
	st := newStubs(t, map[string]http.HandlerFunc{"itunes": func(w http.ResponseWriter, r *http.Request) {
		searchURL = r.URL.RequestURI()
		switch r.URL.Query().Get("term") {
		case "Down Pod":
			http.Error(w, "down", 503)
		case "Nothing":
			w.Write([]byte(`{"results":[]}`))
		default:
			w.Write([]byte(`{"results":[{"collectionName":"Other Show","artworkUrl600":"https://a/other/600x600bb.jpg"},{"collectionName":"Pod Show","artworkUrl600":"https://a/pod/600x600bb.jpg"}]}`))
		}
	}})
	a := newActors(t, st.option())
	run := func(q string, args dbx.Params) {
		if _, err := a.s.App.DB().NewQuery(q).Bind(args).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	feed := func(id, owner, title, artwork string) {
		run(`INSERT INTO feeds (id, user_id, category_id, title, feed_url, artwork_url) VALUES ({:id}, {:u}, 'c1', {:t}, {:id}, {:a})`, dbx.Params{"id": id, "u": owner, "t": title, "a": artwork})
	}
	run(`INSERT INTO categories (id, user_id, title) VALUES ('c1', {:u}, 'c')`, dbx.Params{"u": a.userRec.Id})
	feed("mine", a.userRec.Id, "Pod", "https://a/100x100bb.jpg")
	feed("noart", a.userRec.Id, "Pod Show (Audio)", "")
	feed("down", a.userRec.Id, "Down Pod", "")
	feed("none", a.userRec.Id, "Nothing", "")
	run(`INSERT INTO categories (id, user_id, title) VALUES ('c2', {:o}, 'c')`, dbx.Params{"o": a.adminRec.Id})
	run(`INSERT INTO feeds (id, user_id, category_id, title, feed_url, artwork_url) VALUES ('foreign', {:o}, 'c2', 'Other', 'x', 'https://b/art.jpg')`, dbx.Params{"o": a.adminRec.Id})

	// A single feed that is not the user's is 404; the own artwork_url wins.
	if rec := a.do("GET", "/v1/podcast-artwork/foreign", a.user, ""); rec.Code != 404 || decode(t, rec)["error_message"] != "Feed not found" {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if got := decode(t, a.do("GET", "/v1/podcast-artwork/mine", a.user, "")); got["artwork_url"] != "https://a/600x600bb.jpg" {
		t.Fatalf("%v", got)
	}

	// No own artwork: iTunes is searched by the cleaned title, the best match wins, the answer is stored.
	got := decode(t, a.do("GET", "/v1/podcast-artwork/noart?size=200", a.user, ""))
	if got["artwork_url"] != "https://a/pod/200x200bb.jpg" {
		t.Fatalf("%v", got)
	}
	if searchURL != "/search?limit=3&media=podcast&term=Pod+Show" {
		t.Fatalf("search request %s", searchURL)
	}
	hits := st.hits["itunes"].Load()
	a.do("GET", "/v1/podcast-artwork/noart", a.user, "")
	if st.hits["itunes"].Load() != hits {
		t.Fatal("a stored answer was searched again")
	}
	st.now.Add(int64(31 * 24 * time.Hour / time.Millisecond))
	a.do("GET", "/v1/podcast-artwork/noart", a.user, "")
	if st.hits["itunes"].Load() != hits+1 {
		t.Fatal("a 30-day-old answer was not refreshed")
	}

	// "Not found" is an answer (stored, null); an outage is not (asked again).
	if got := decode(t, a.do("GET", "/v1/podcast-artwork/none", a.user, "")); got["artwork_url"] != nil {
		t.Fatalf("%v", got)
	}
	n := st.hits["itunes"].Load()
	a.do("GET", "/v1/podcast-artwork/none", a.user, "")
	if st.hits["itunes"].Load() != n {
		t.Fatal("not-found was not stored")
	}
	if got := decode(t, a.do("GET", "/v1/podcast-artwork/down", a.user, "")); got["artwork_url"] != nil {
		t.Fatalf("%v", got)
	}
	n = st.hits["itunes"].Load()
	a.do("GET", "/v1/podcast-artwork/down", a.user, "")
	if st.hits["itunes"].Load() != n+1 {
		t.Fatal("an outage was stored as 'no artwork'")
	}

	// Validation.
	for url, msg := range map[string]string{
		"/v1/podcast-artwork/bad..id": "Invalid feed ID",
	} {
		if rec := a.do("GET", url, a.user, ""); rec.Code != 400 || decode(t, rec)["error_message"] != msg {
			t.Errorf("%s: %d %s", url, rec.Code, rec.Body)
		}
	}
}
