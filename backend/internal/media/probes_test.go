// @file probes_test.go
// @description Tests of the watch page parser and of the real probes against a fake web (no network): the Shorts status rule (200 is a Short; a redirect is not; 429 and 5xx are unknown), the watch page, redirects, and the channel page's avatar.
package media_test

import (
	"context"
	"io"
	"net/http"
	"reflect"
	"strings"
	"sync"
	"testing"

	"lighthouse/internal/media"
	"lighthouse/internal/netguard"
)

func TestParseWatchPage(t *testing.T) {
	cases := []struct {
		name string
		html string
		want *media.WatchInfo
	}{
		{"an ordinary video", `..."videoDetails":{"videoId":"x","lengthSeconds":"754","isLiveContent":false}...`, &media.WatchInfo{Duration: 754}},
		{"a premiere that has not started", `"lengthSeconds":"0","isUpcoming":true,"isLiveContent":true`, &media.WatchInfo{Live: "upcoming"}},
		{"a live stream", `"lengthSeconds":"0","isLiveContent":true,"liveBroadcastDetails":{"isLiveNow":true,"startTimestamp":"2026-10-28"}`, &media.WatchInfo{Live: "live"}},
		{"a finished stream is an ordinary video", `"lengthSeconds":"7200","isLiveContent":true,"liveBroadcastDetails":{"isLiveNow":false,"endTimestamp":"2026-10-27T10:00:00+00:00"}`, &media.WatchInfo{Duration: 7200}},
		{"an unavailable video", `"playabilityStatus":{"status":"ERROR","reason":"Video unavailable"}`, &media.WatchInfo{Unavailable: true}},
		{"a page with no details", `<html>consent</html>`, nil},
		{"a live recording with no length yet and no end is still going out", `"lengthSeconds":"0","isLiveContent":true`, &media.WatchInfo{Live: "live"}},
		{"unplayable but upcoming is a premiere", `"playabilityStatus":{"status":"UNPLAYABLE"},"isUpcoming":true`, &media.WatchInfo{Live: "upcoming"}},
	}
	for _, c := range cases {
		if got := media.ParseWatchPage(c.html); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: got %+v, want %+v", c.name, got, c.want)
		}
	}
}

func TestAvatarAtSize(t *testing.T) {
	if got := media.AvatarAtSize("https://yt3.ggpht.com/a=s900-c-k-c0x00ffffff-no-rj", 240); got != "https://yt3.ggpht.com/a=s240-c-k-c0x00ffffff-no-rj" {
		t.Fatal(got)
	}
	if got := media.AvatarAtSize("https://yt3.ggpht.com/a=s900", 240); got != "https://yt3.ggpht.com/a=s240" {
		t.Fatal(got)
	}
	if got := media.AvatarAtSize("https://x/avatar.png", 240); got != "https://x/avatar.png" {
		t.Fatal(got)
	}
}

// web is a fake YouTube: a table of status, headers and body by URL; every request is recorded.
type web struct {
	mu     sync.Mutex
	routes map[string]webReply
	asked  []*http.Request
}

type webReply struct {
	status   int
	location string
	body     string
}

func (w *web) RoundTrip(r *http.Request) (*http.Response, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.asked = append(w.asked, r)
	rp, ok := w.routes[r.URL.String()]
	if !ok {
		rp = webReply{status: 404}
	}
	h := http.Header{}
	if rp.location != "" {
		h.Set("Location", rp.location)
	}
	return &http.Response{StatusCode: rp.status, Header: h, Body: io.NopCloser(strings.NewReader(rp.body)), Request: r}, nil
}

func newProbes(routes map[string]webReply) (*media.YouTubeProbes, *web) {
	w := &web{routes: routes}
	c := netguard.New()
	c.Transport = w
	c.DisableThrottle = true
	c.Resolver = func(context.Context, string) ([]string, error) { return []string{"93.184.215.14"}, nil }
	return &media.YouTubeProbes{HTTP: c}, w
}

func TestShortProbe(t *testing.T) {
	p, w := newProbes(map[string]webReply{
		"https://www.youtube.com/shorts/SHORT001": {status: 200},
		"https://www.youtube.com/shorts/NORMAL01": {status: 303, location: "/watch?v=NORMAL01"},
		"https://www.youtube.com/shorts/LIMITED1": {status: 429},
		"https://www.youtube.com/shorts/BROKEN01": {status: 503},
	})
	ctx := context.Background()
	for id, want := range map[string][2]bool{"SHORT001": {true, true}, "NORMAL01": {false, true}, "LIMITED1": {false, false}, "BROKEN01": {false, false}, "MISSING1": {false, true}} {
		short, ok := p.Short(ctx, id)
		if short != want[0] || ok != want[1] {
			t.Errorf("%s: got (%v, %v), want %v", id, short, ok, want)
		}
	}
	if ua := w.asked[0].Header.Get("User-Agent"); ua != netguard.BrowserUserAgent {
		t.Fatalf("user agent %q", ua)
	}
	if c := w.asked[0].Header.Get("Cookie"); c != "SOCS=CAI" {
		t.Fatalf("cookie %q", c)
	}
}

func TestWatchProbeReadsThePageAndFollowsARedirect(t *testing.T) {
	p, _ := newProbes(map[string]webReply{
		"https://www.youtube.com/watch?v=GOOD0001": {status: 200, body: `"lengthSeconds":"754"`},
		"https://www.youtube.com/watch?v=MOVED001": {status: 302, location: "https://www.youtube.com/watch?v=GOOD0001"},
		"https://www.youtube.com/watch?v=GONE0001": {status: 404},
		"https://www.youtube.com/watch?v=LOOP0001": {status: 302, location: "https://www.youtube.com/watch?v=LOOP0001"},
		"https://www.youtube.com/watch?v=EMPTY001": {status: 200, body: "<html>consent</html>"},
	})
	ctx := context.Background()
	if got := p.Watch(ctx, "GOOD0001"); got == nil || got.Duration != 754 {
		t.Fatalf("got %+v", got)
	}
	if got := p.Watch(ctx, "MOVED001"); got == nil || got.Duration != 754 {
		t.Fatalf("redirect: got %+v", got)
	}
	for _, id := range []string{"GONE0001", "LOOP0001", "EMPTY001"} {
		if got := p.Watch(ctx, id); got != nil {
			t.Errorf("%s: got %+v, want nil", id, got)
		}
	}
}

func TestChannelProbeTakesTheAvatarAtASmallSize(t *testing.T) {
	p, _ := newProbes(map[string]webReply{
		"https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv": {status: 200, body: `<meta property="og:image" content="https://yt3.ggpht.com/avatar=s900-c-k"><meta property="og:description" content="About &amp; more">`},
	})
	ctx := context.Background()
	got := p.Channel(ctx, ytFeed)
	if got == nil || got.ArtworkURL != "https://yt3.ggpht.com/avatar=s240-c-k" || got.Description != "About & more" {
		t.Fatalf("got %+v", got)
	}
	if p.Channel(ctx, "https://www.youtube.com/feeds/videos.xml?playlist_id=PL1") != nil {
		t.Fatal("a playlist whose page is missing is nil")
	}
	if p.Channel(ctx, "https://www.youtube.com/feeds/videos.xml?channel_id=UCnotthere0000000000000x") != nil {
		t.Fatal("a missing page is nil")
	}
}

func TestChannelProbeReadsAPlaylistsOwnPicture(t *testing.T) {
	p, _ := newProbes(map[string]webReply{
		"https://www.youtube.com/playlist?list=PL1": {status: 200, body: `<meta property="og:image" content="https://i.ytimg.com/vi/x/maxresdefault.jpg">`},
	})
	got := p.Channel(context.Background(), "https://www.youtube.com/feeds/videos.xml?playlist_id=PL1")
	if got == nil || got.ArtworkURL != "https://i.ytimg.com/vi/x/maxresdefault.jpg" {
		t.Fatalf("got %+v", got)
	}
}
