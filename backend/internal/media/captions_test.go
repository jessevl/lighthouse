// @file captions_test.go
// @description Caption tracks read from a watch page (names, auto-generated mark, only timedtext addresses), json3 cues parsed (segments joined, blank and line-break-only events dropped), the fetch shared and cached, a soft failure without tracks, and the routes through the router.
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

const tracksInPage = `"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=abcdefghijk&ei=1&lang=en&kind=asr","name":{"simpleText":"English (auto-generated)"},"vssId":"a.en","languageCode":"en","kind":"asr","isTranslatable":true},{"baseUrl":"https://www.youtube.com/api/timedtext?v=abcdefghijk&lang=nl","name":{"runs":[{"text":"Nederlands"}]},"languageCode":"nl"},{"baseUrl":"https://evil.example/x","name":{"simpleText":"Bad"},"languageCode":"de"}],"audioTracks":[{"captionTrackIndices":[0]}]}}`

const json3Fixture = `{"wireMagic":"pb3","events":[{"tStartMs":0,"dDurationMs":1000},{"tStartMs":500,"dDurationMs":2500,"segs":[{"utf8":"Hello "},{"utf8":"there,"},{"utf8":"\nfriend"}]},{"tStartMs":3000,"dDurationMs":500,"segs":[{"utf8":"\n"}]},{"tStartMs":3500,"dDurationMs":1500,"segs":[{"utf8":"  second   line "}]}]}`

func pageWithTracks(t testing.TB) string {
	return strings.Replace(fixture(t, "watch-page.html"), "</body>", "<script>var ytInitialPlayerResponse = {"+tracksInPage+"};</script></body>", 1)
}

func TestCaptionTracksAreListedWithoutTheirAddress(t *testing.T) {
	c := &media.Comments{FetchPage: func(context.Context, string) string { return pageWithTracks(t) }}
	got := c.CaptionTracks(context.Background(), "abcdefghijk")
	if got.Unavailable || len(got.Tracks) != 2 {
		t.Fatalf("%+v", got)
	}
	if got.Tracks[0].Lang != "en" || !got.Tracks[0].Auto || got.Tracks[0].Name != "English (auto-generated)" {
		t.Fatalf("%+v", got.Tracks[0])
	}
	if got.Tracks[1].Lang != "nl" || got.Tracks[1].Auto || got.Tracks[1].Name != "Nederlands" {
		t.Fatalf("%+v", got.Tracks[1])
	}
}

func TestCaptionTracksFailSoft(t *testing.T) {
	c := &media.Comments{FetchPage: func(context.Context, string) string { return fixture(t, "watch-page.html") }}
	if got := c.CaptionTracks(context.Background(), "abcdefghijk"); got.Unavailable || got.Tracks == nil || len(got.Tracks) != 0 {
		t.Fatalf("a video without tracks is an empty list: %+v", got)
	}
	c = &media.Comments{FetchPage: func(context.Context, string) string { return "" }}
	if got := c.CaptionTracks(context.Background(), "abcdefghijk"); !got.Unavailable {
		t.Fatalf("%+v", got)
	}
}

func TestParseJSON3Cues(t *testing.T) {
	cues := media.ParseJSON3Cues([]byte(json3Fixture))
	if len(cues) != 2 || cues[0] != (media.Cue{S: 500, E: 3000, T: "Hello there, friend"}) || cues[1] != (media.Cue{S: 3500, E: 5000, T: "second line"}) {
		t.Fatalf("%+v", cues)
	}
	if media.ParseJSON3Cues([]byte("not json")) != nil {
		t.Fatal("bad input")
	}
}

func TestCaptionCuesAreFetchedOnceAndOnlyFromTimedText(t *testing.T) {
	var urls []string
	c := &media.Comments{
		Now:       func() time.Time { return time.Unix(1_000, 0) },
		FetchPage: func(context.Context, string) string { return pageWithTracks(t) },
		FetchText: func(_ context.Context, u string) ([]byte, bool) {
			urls = append(urls, u)
			return []byte(json3Fixture), true
		},
	}
	got := c.CaptionCues(context.Background(), "abcdefghijk", "en", true)
	if got.Unavailable || len(got.Cues) != 2 {
		t.Fatalf("%+v", got)
	}
	c.CaptionCues(context.Background(), "abcdefghijk", "en", true)
	if len(urls) != 1 || !strings.Contains(urls[0], "fmt=json3") || !strings.Contains(urls[0], "lang=en") {
		t.Fatalf("%v", urls)
	}
	// The same language without the auto mark is another track (there is none); a track on another host is never fetched.
	if got := c.CaptionCues(context.Background(), "abcdefghijk", "en", false); !got.Unavailable {
		t.Fatalf("%+v", got)
	}
	if got := c.CaptionCues(context.Background(), "abcdefghijk", "de", false); !got.Unavailable || len(urls) != 1 {
		t.Fatalf("%+v %v", got, urls)
	}
	if got := c.CaptionCues(context.Background(), "abcdefghijk", "../x", false); !got.Unavailable {
		t.Fatalf("%+v", got)
	}
}

func TestCaptionRoutesThroughTheRouter(t *testing.T) {
	page := pageWithTracks(t)
	var stub *httptest.Server
	stub = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/watch":
			// The stub names its own address for the track, as the real page names youtube.com.
			w.Write([]byte(strings.ReplaceAll(page, "https://www.youtube.com", stub.URL)))
		case "/api/timedtext":
			w.Write([]byte(json3Fixture))
		default:
			http.NotFound(w, r)
		}
	}))
	defer stub.Close()
	g := netguard.New()
	g.AllowPrivate = func() bool { return true }
	c := outside.NewClient(g)
	c.Gap = func(string) time.Duration { return 0 }
	e := newEnv(t, server.WithOutside(server.Outside{Client: c, YouTubeHost: stub.URL}))
	rec := e.do("GET", "/v1/youtube/abcdefghijk/captions", nil)
	status(t, rec, 200)
	if tracks, _ := decode(t, rec)["tracks"].([]any); len(tracks) != 2 {
		t.Fatalf("%v", decode(t, rec))
	}
	rec = e.do("GET", "/v1/youtube/abcdefghijk/captions/en?auto=1", nil)
	status(t, rec, 200)
	if cues, _ := decode(t, rec)["cues"].([]any); len(cues) != 2 {
		t.Fatalf("%v", decode(t, rec))
	}
	status(t, e.do("GET", "/v1/youtube/bad!/captions", nil), 400)
}
