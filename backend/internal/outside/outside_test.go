// @file outside_test.go
// @description Tests the outside-service plumbing without network: the paced, capped client, the TTL cache with coalescing, and the Hacker News and Reddit thread shapers against fixtures (testdata/) of the services' real answer shapes. They pin the shapes the UI reads.
package outside

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"lighthouse/internal/netguard"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func fixture(t *testing.T, name string) []byte {
	t.Helper()
	b, err := os.ReadFile("testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// stub serves handler on a local server and returns a Client without pacing.
func stub(t *testing.T, handler http.HandlerFunc) (*Client, string) {
	t.Helper()
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)
	c := testClient()
	c.Gap = func(string) time.Duration { return 0 }
	return c, srv.URL
}

func TestGetCapsReadsAndMapsStatuses(t *testing.T) {
	c, base := stub(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/ok":
			w.Write([]byte("hello"))
		case "/big":
			w.Write([]byte(strings.Repeat("x", 100)))
		case "/missing":
			http.NotFound(w, r)
		case "/ua":
			w.Write([]byte(r.Header.Get("User-Agent") + "|" + r.Header.Get("Accept")))
		default:
			http.Error(w, "no", 503)
		}
	})
	ctx := context.Background()
	if b, err := c.Get(ctx, base+"/ok", 10, time.Second, ""); err != nil || string(b) != "hello" {
		t.Fatalf("ok: %q %v", b, err)
	}
	if _, err := c.Get(ctx, base+"/big", 99, time.Second, ""); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("over the cap: %v (a cut-off body must not be returned)", err)
	}
	if b, err := c.Get(ctx, base+"/big", 100, time.Second, ""); err != nil || len(b) != 100 {
		t.Fatalf("exactly the cap: %d %v", len(b), err)
	}
	if _, err := c.Get(ctx, base+"/missing", 10, time.Second, ""); !errors.Is(err, ErrNotFound) {
		t.Fatalf("404: %v", err)
	}
	if _, err := c.Get(ctx, base+"/boom", 10, time.Second, ""); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("503: %v", err)
	}
	if b, _ := c.Get(ctx, base+"/ua", 100, time.Second, "application/json"); string(b) != DefaultUserAgent+"|application/json" {
		t.Fatalf("headers: %q", b)
	}
	if _, err := c.Get(ctx, "://bad", 10, time.Second, ""); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("bad URL: %v", err)
	}
}

func TestOpenStreamsCapsAndAsksWhetherItChanged(t *testing.T) {
	c, base := stub(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("If-None-Match") == `"v1"` {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("ETag", `"v1"`)
		w.Header().Set("Last-Modified", "Thu, 12 Nov 2026 06:32:48 GMT")
		_, _ = w.Write([]byte(strings.Repeat("x", 10)))
	})
	body, got, err := c.Open(context.Background(), base+"/file", 10, time.Second, "", Validators{})
	if err != nil {
		t.Fatal(err)
	}
	all, err := io.ReadAll(body)
	_ = body.Close()
	if err != nil || len(all) != 10 || got.ETag != `"v1"` || got.LastModified == "" {
		t.Fatalf("read %q %v %+v", all, err, got)
	}
	if _, _, err := c.Open(context.Background(), base+"/file", 10, time.Second, "", got); !errors.Is(err, ErrNotModified) {
		t.Errorf("conditional: %v", err)
	}
	body, _, err = c.Open(context.Background(), base+"/file", 9, time.Second, "", Validators{})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := io.ReadAll(body); !errors.Is(err, ErrUnavailable) {
		t.Errorf("over the cap: %v", err)
	}
	_ = body.Close()
}

func TestGetTimesOut(t *testing.T) {
	c, base := stub(t, func(w http.ResponseWriter, r *http.Request) { time.Sleep(300 * time.Millisecond) })
	start := time.Now()
	if _, err := c.Get(context.Background(), base, 10, 50*time.Millisecond, ""); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("err = %v", err)
	}
	if time.Since(start) > 250*time.Millisecond {
		t.Fatal("did not give up at the timeout")
	}
}

// testClient reaches the loopback servers of the tests: the production client refuses private addresses at connect time.
func testClient() *Client {
	g := netguard.New()
	g.AllowPrivate = func() bool { return true }
	return NewClient(g)
}

func TestProductionClientRefusesPrivateAddresses(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("secret")) }))
	t.Cleanup(srv.Close)
	c := NewClient(nil)
	if _, err := c.Get(context.Background(), srv.URL, 100, time.Second, ""); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("a loopback address was fetched: %v", err)
	}
}

func TestFollowsAFewRedirects(t *testing.T) {
	c, base := stub(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/start" {
			http.Redirect(w, r, "/end", http.StatusFound)
			return
		}
		w.Write([]byte("arrived"))
	})
	if b, err := c.Get(context.Background(), base+"/start", 100, time.Second, ""); err != nil || string(b) != "arrived" {
		t.Fatalf("%q %v", b, err)
	}
}

func TestPacingSpacesRequestsToOneHost(t *testing.T) {
	var times []time.Time
	var mu sync.Mutex
	c, base := stub(t, func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		times = append(times, time.Now())
		mu.Unlock()
	})
	c.Gap = func(string) time.Duration { return 80 * time.Millisecond }
	start := time.Now()
	for i := 0; i < 3; i++ {
		if _, err := c.Get(context.Background(), base, 10, time.Second, ""); err != nil {
			t.Fatal(err)
		}
	}
	if d := time.Since(start); d < 150*time.Millisecond {
		t.Fatalf("three calls took %v, want at least two gaps", d)
	}
}

func TestDefaultGapsAreSlowerForReddit(t *testing.T) {
	if DefaultGap("www.reddit.com") <= DefaultGap("hn.algolia.com") {
		t.Fatal("Reddit should be paced harder than Algolia")
	}
}

func TestPacingStopsWhenTheContextEnds(t *testing.T) {
	c, base := stub(t, func(w http.ResponseWriter, r *http.Request) {})
	c.Gap = func(string) time.Duration { return time.Hour }
	c.Get(context.Background(), base, 10, time.Second, "") // takes the first slot
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	start := time.Now()
	if _, err := c.Get(ctx, base, 10, time.Minute, ""); err == nil || time.Since(start) > time.Second {
		t.Fatalf("waited an hour: %v", err)
	}
}

func TestCacheTTLEvictionAndFailuresNotKept(t *testing.T) {
	now := time.Unix(0, 0)
	c := &Cache[int]{TTL: time.Minute, Max: 2, Now: func() time.Time { return now }}
	calls := 0
	load := func() (int, error) { calls++; return calls, nil }
	if v, _ := c.Do("a", load); v != 1 {
		t.Fatal(v)
	}
	if v, _ := c.Do("a", load); v != 1 || calls != 1 {
		t.Fatalf("not served from cache: %d %d", v, calls)
	}
	now = now.Add(61 * time.Second)
	if v, _ := c.Do("a", load); v != 2 {
		t.Fatalf("expired entry served: %d", v)
	}
	c.Put("b", 10)
	c.Put("c", 11) // over Max: the oldest ("a") goes
	if _, ok := c.Get("a"); ok || c.Len() != 2 {
		t.Fatalf("eviction: len %d", c.Len())
	}
	boom := errors.New("boom")
	fails := 0
	for i := 0; i < 2; i++ {
		if _, err := c.Do("f", func() (int, error) { fails++; return 0, boom }); err != boom {
			t.Fatal(err)
		}
	}
	if fails != 2 {
		t.Fatalf("a failure was cached (loads: %d)", fails)
	}
}

func TestCacheCoalescesConcurrentLoads(t *testing.T) {
	var c Cache[int]
	c.TTL = time.Minute
	var loads atomic.Int32
	release := make(chan struct{})
	var wg sync.WaitGroup
	results := make([]int, 5)
	for i := range results {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results[i], _ = c.Do("k", func() (int, error) { loads.Add(1); <-release; return 42, nil })
		}()
	}
	time.Sleep(50 * time.Millisecond)
	close(release)
	wg.Wait()
	if loads.Load() != 1 {
		t.Fatalf("%d loads for 5 callers", loads.Load())
	}
	for _, r := range results {
		if r != 42 {
			t.Fatalf("results %v", results)
		}
	}
}

func TestCachePanickingLoadFreesTheKey(t *testing.T) {
	var c Cache[int]
	c.TTL = time.Minute
	func() {
		defer func() { recover() }()
		c.Do("k", func() (int, error) { panic("x") })
	}()
	if v, err := c.Do("k", func() (int, error) { return 7, nil }); err != nil || v != 7 {
		t.Fatalf("%d %v", v, err)
	}
}

// ---- threads ------------------------------------------------------------------

func TestBuildHNThreadFromAlgolia(t *testing.T) {
	var item algoliaItem
	if err := json.Unmarshal(fixture(t, "algolia_item.json"), &item); err != nil {
		t.Fatal(err)
	}
	th := buildHNThread(item)
	s := th.Story
	if s.ID != 41000001 || s.Type != "story" || s.By != "pg" || s.Title != "Show HN: A calm feed reader" || s.URL != "https://example.com/calm" ||
		s.Score == nil || *s.Score != 312 || s.Time != 1793348120 {
		t.Fatalf("story = %+v", s)
	}
	if s.Descendants != 6 { // every comment under the story, deleted ones included
		t.Fatalf("descendants = %d", s.Descendants)
	}
	if len(th.Comments) != 2 || th.Comments[0].ID != 41000010 || th.Comments[1].ID != 41000030 {
		t.Fatalf("top level = %+v (a deleted top-level comment is dropped with its replies)", th.Comments)
	}
	a := th.Comments[0]
	if a.By != "alice" || a.Depth != 0 || a.Parent != 41000001 || !strings.Contains(a.Text, "e-ink") {
		t.Fatalf("alice = %+v", a)
	}
	gone := a.Children[0]
	if gone.By != "[deleted]" || gone.Text != "" || gone.Depth != 1 || gone.Parent != 41000010 {
		t.Fatalf("nested deleted = %+v", gone)
	}
	if reply := gone.Children[0]; reply.By != "carol" || reply.Depth != 2 {
		t.Fatalf("reply = %+v", reply)
	}
	// JSON shape the frontend reads.
	raw, _ := json.Marshal(th)
	var generic map[string]any
	json.Unmarshal(raw, &generic)
	c0 := generic["comments"].([]any)[1].(map[string]any)
	if _, has := c0["children"]; has {
		t.Fatal("a comment without replies must omit children")
	}
	if generic["story"].(map[string]any)["descendants"] != float64(6) {
		t.Fatalf("story json %v", generic["story"])
	}
}

func TestHNFetchesCachesAndMapsErrors(t *testing.T) {
	var hits atomic.Int32
	c, base := stub(t, func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		switch r.URL.Path {
		case "/api/v1/items/41000001":
			w.Write(fixture(t, "algolia_item.json"))
		case "/api/v1/items/5":
			http.NotFound(w, r)
		case "/api/v1/items/6":
			w.Write([]byte(`{"unexpected": true}`))
		default:
			http.Error(w, "x", 500)
		}
	})
	svc := NewComments(c, Hosts{Algolia: base})
	ctx := context.Background()
	th, err := svc.HN(ctx, 41000001)
	if err != nil || len(th.Comments) != 2 {
		t.Fatalf("%v %v", th, err)
	}
	if _, err := svc.HN(ctx, 41000001); err != nil || hits.Load() != 1 {
		t.Fatalf("second call hit upstream (%d hits)", hits.Load())
	}
	if _, err := svc.HN(ctx, 5); !errors.Is(err, ErrNotFound) {
		t.Fatalf("404: %v", err)
	}
	if _, err := svc.HN(ctx, 6); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("odd answer: %v", err)
	}
	if _, err := svc.HN(ctx, 7); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("500: %v", err)
	}
	before := hits.Load()
	svc.HN(ctx, 7)
	if hits.Load() != before+1 {
		t.Fatal("a failure was cached")
	}
}

func TestRedditThreadFromListing(t *testing.T) {
	var data []any
	json.Unmarshal(fixture(t, "reddit_thread.json"), &data)
	th, ok := buildRedditThread(data)
	if !ok {
		t.Fatal("not built")
	}
	p := th.Post
	if p.ID != "1abcde" || p.Title != "Self-hosting a feed reader" || p.Author != "op_user" || p.Score != 128 || p.NumComments != 3 ||
		p.Permalink != "https://reddit.com/r/selfhosted/comments/1abcde/self_hosting_a_feed_reader/" || p.SubredditNamePrefixed != "r/selfhosted" ||
		p.SelftextHTML == "" || p.CreatedUTC != 1793000000 {
		t.Fatalf("post = %+v", p)
	}
	if len(th.Comments) != 2 { // the "more" stub is skipped
		t.Fatalf("comments = %+v", th.Comments)
	}
	c1 := th.Comments[0]
	if c1.ID != "c1" || c1.Distinguished != "moderator" || !c1.Stickied || c1.Depth != 0 || c1.Permalink != "https://reddit.com/r/selfhosted/comments/1abcde/self_hosting_a_feed_reader/c1/" {
		t.Fatalf("c1 = %+v", c1)
	}
	if len(c1.Replies) != 1 {
		t.Fatalf("replies = %+v", c1.Replies)
	}
	c2 := c1.Replies[0]
	if c2.Author != "[deleted]" || c2.Depth != 1 || !c2.IsSubmitter || c2.Replies != nil {
		t.Fatalf("c2 = %+v", c2)
	}
	raw, _ := json.Marshal(th)
	if strings.Contains(string(raw), `"replies":null`) || strings.Contains(string(raw), `"distinguished":""`) {
		t.Fatalf("empty fields must be omitted: %s", raw)
	}
	if _, ok := buildRedditThread([]any{}); ok {
		t.Fatal("empty answer accepted")
	}
	if _, ok := buildRedditThread([]any{"a", "b"}); ok {
		t.Fatal("odd answer accepted")
	}
}

func TestRedditRequestShapeAndCache(t *testing.T) {
	var hits atomic.Int32
	var gotURL string
	c, base := stub(t, func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		gotURL = r.URL.RequestURI()
		w.Write(fixture(t, "reddit_thread.json"))
	})
	svc := NewComments(c, Hosts{Reddit: base})
	if _, err := svc.Reddit(context.Background(), "selfhosted", "1abcde"); err != nil {
		t.Fatal(err)
	}
	if gotURL != "/r/selfhosted/comments/1abcde.json?limit=100&raw_json=1" {
		t.Fatalf("request = %s", gotURL)
	}
	svc.Reddit(context.Background(), "selfhosted", "1abcde")
	if hits.Load() != 1 {
		t.Fatalf("%d upstream hits for a cached thread", hits.Load())
	}
}
