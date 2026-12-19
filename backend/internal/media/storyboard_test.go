// @file storyboard_test.go
// @description The storyboard spec from a watch page: its JSON escaping undone, levels and sheet addresses as
// YouTube builds them (level 0 left out), only i.ytimg.com/sb trusted, one page fetch shared with the comments, a
// soft failure without a spec, and the route.
package media_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"lighthouse/internal/media"
	"lighthouse/internal/netguard"
	"lighthouse/internal/outside"
	"lighthouse/internal/server"
)

// A spec as the watch page writes it (JSON-escaped: & for &), cut down from a real one.
const specInPage = `"playerStoryboardSpecRenderer":{"spec":"https://i.ytimg.com/sb/abcdefghijk/storyboard3_L$L/$N.jpg?sqp=XYZ&rs=1|48#27#100#10#10#0#default#rs$AAA|80#45#108#10#10#2000#M$M#rs$BBB|160#90#108#5#5#2000#M$M#rs$CCC","recommendedLevel":2}`

func watchPageWithSpec(t testing.TB) string {
	return strings.Replace(fixture(t, "watch-page.html"), "</body>", "<script>var ytInitialPlayerResponse = {"+specInPage+"};</script></body>", 1)
}

func TestParseStoryboardSpecBuildsEachLevelsSheets(t *testing.T) {
	spec := "https://i.ytimg.com/sb/abcdefghijk/storyboard3_L$L/$N.jpg?sqp=XYZ&rs=1|48#27#100#10#10#0#default#rs$AAA|80#45#108#10#10#2000#M$M#rs$BBB|160#90#108#5#5#2000#M$M#rs$CCC"
	levels := media.ParseStoryboardSpec(spec)
	if len(levels) != 2 {
		t.Fatalf("%d levels: %+v", len(levels), levels)
	}
	small, big := levels[0], levels[1]
	if small.Width != 80 || small.Height != 45 || small.Count != 108 || small.Cols != 10 || small.IntervalMs != 2000 || len(small.Sheets) != 2 {
		t.Fatalf("small %+v", small)
	}
	if small.Sheets[1] != "https://i.ytimg.com/sb/abcdefghijk/storyboard3_L1/M1.jpg?sqp=XYZ&rs=1&sigh=rs$BBB" {
		t.Fatal(small.Sheets[1])
	}
	// 108 frames at 25 a sheet is 5 sheets.
	if big.Width != 160 || len(big.Sheets) != 5 || big.Sheets[4] != "https://i.ytimg.com/sb/abcdefghijk/storyboard3_L2/M4.jpg?sqp=XYZ&rs=1&sigh=rs$CCC" {
		t.Fatalf("big %+v", big)
	}
}

func TestParseStoryboardSpecTrustsOnlyYouTubesImageHost(t *testing.T) {
	for _, spec := range []string{
		"",
		"https://evil.example/sb/x/$L/$N.jpg|80#45#108#10#10#2000#M$M#rs$BBB",
		"http://i.ytimg.com/sb/x/$L/$N.jpg|80#45#108#10#10#2000#M$M#rs$BBB",
		"https://i.ytimg.com.evil.example/sb/x/$L/$N.jpg|80#45#108#10#10#2000#M$M#rs$BBB",
		"https://i.ytimg.com/sb/x/$L/$N.jpg|80#45#108#10#10#2000#M$M#rs$B&evil=1",
		"https://i.ytimg.com/sb/x/$L/$N.jpg|80#45#999999#1#1#2000#M$M#rs$BBB",
		"https://i.ytimg.com/sb/x/$L/$N.jpg|80#45#nope#10#10#2000#M$M#rs$BBB",
	} {
		if got := media.ParseStoryboardSpec(spec); len(got) != 0 {
			t.Errorf("%q gave %+v", spec, got)
		}
	}
}

func TestStoryboardSharesTheWatchPageWithTheComments(t *testing.T) {
	page := watchPageWithSpec(t)
	calls := 0
	c := &media.Comments{
		Now:       func() time.Time { return time.Unix(1_000, 0) },
		FetchPage: func(context.Context, string) string { calls++; return page },
		PostNext:  func(context.Context, any, media.WatchConfig) (any, bool) { return nil, false },
	}
	sb := c.Storyboard(context.Background(), "abcdefghijk")
	if sb.Unavailable || len(sb.Levels) != 2 || !strings.Contains(sb.Levels[0].Sheets[0], "?sqp=XYZ&rs=1&sigh=") {
		t.Fatalf("%+v", sb)
	}
	c.Get(context.Background(), "abcdefghijk", "")
	c.Storyboard(context.Background(), "abcdefghijk")
	if calls != 1 {
		t.Fatalf("%d page fetches", calls)
	}
}

func TestStoryboardFailsSoft(t *testing.T) {
	c := &media.Comments{FetchPage: func(context.Context, string) string { return "<html>no player here</html>" }}
	if sb := c.Storyboard(context.Background(), "abcdefghijk"); !sb.Unavailable || sb.Levels == nil || len(sb.Levels) != 0 {
		t.Fatalf("%+v", sb)
	}
	c = &media.Comments{FetchPage: func(context.Context, string) string { return "" }}
	if sb := c.Storyboard(context.Background(), "abcdefghijk"); !sb.Unavailable {
		t.Fatalf("%+v", sb)
	}
	if sb := c.Storyboard(context.Background(), "bad!"); !sb.Unavailable {
		t.Fatalf("%+v", sb)
	}
}

func TestStoryboardRouteThroughTheRouter(t *testing.T) {
	page := watchPageWithSpec(t)
	stub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/watch" {
			w.Write([]byte(page))
			return
		}
		http.NotFound(w, r)
	}))
	defer stub.Close()
	g := netguard.New()
	g.AllowPrivate = func() bool { return true }
	c := outside.NewClient(g)
	c.Gap = func(string) time.Duration { return 0 }
	e := newEnv(t, server.WithOutside(server.Outside{Client: c, YouTubeHost: stub.URL}))

	status(t, e.doAs("", "GET", "/v1/youtube/abcdefghijk/storyboard", nil), 401)
	status(t, e.do("GET", "/v1/youtube/bad!/storyboard", nil), 400)
	rec := e.do("GET", "/v1/youtube/abcdefghijk/storyboard", nil)
	status(t, rec, 200)
	if cc := rec.Header().Get("Cache-Control"); cc != "private, max-age=3600" {
		t.Fatalf("Cache-Control %q", cc)
	}
	body := decode(t, rec)
	levels := body["levels"].([]any)
	if len(levels) != 2 || levels[0].(map[string]any)["interval_ms"] != float64(2000) {
		t.Fatalf("%v", body)
	}
}

// The overlay as the player response writes it (cut down from a real watch page), and the list of renderer names that also holds the word.
const promoInPage = `"x":["buttonRenderer","paidContentOverlayRenderer"]},"paidContentOverlay":{"paidContentOverlayRenderer":{"text":{"simpleText":"Includes paid promotion"},"durationMs":"10000","navigationEndpoint":{"urlEndpoint":{"url":"https://support.google.com/youtube?p=ppp"}},"icon":{"iconType":"MONEY_HAND"}}},"adPlacements":[]`

func TestStoryboardCarriesThePaidPromotionNotice(t *testing.T) {
	page := strings.Replace(watchPageWithSpec(t), "</body>", "<script>var r = {"+promoInPage+"};</script></body>", 1)
	cm := &media.Comments{FetchPage: func(context.Context, string) string { return page }}
	if sb := cm.Storyboard(context.Background(), "abcdefghijk"); sb.PaidPromoMs != 10000 || len(sb.Levels) != 2 {
		t.Fatalf("%+v", sb)
	}
	if got := media.ReadWatchConfig(watchPageWithSpec(t)).PaidPromoMs; got != 0 {
		t.Fatalf("a page without the overlay: %d", got)
	}
	if got := media.ReadWatchConfig(`{"paidContentOverlay":{"paidContentOverlayRenderer":{"text":{"simpleText":"x"}}}}`).PaidPromoMs; got != 10000 {
		t.Fatalf("no length given: %d", got)
	}
	if got := media.ReadWatchConfig(`{"paidContentOverlay":{"paidContentOverlayRenderer":{"durationMs":"999999"}}}`).PaidPromoMs; got != 60000 {
		t.Fatalf("capped: %d", got)
	}
}
