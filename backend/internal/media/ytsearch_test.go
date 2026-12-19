// @file ytsearch_test.go
// @description The YouTube search: the parser against a fixture answer (video and channel results, duplicates, Shorts shelves and ads ignored, protocol-relative pictures made https), the clock reader, and the service (cached, failing soft, no network).
package media_test

import (
	"context"
	"encoding/json"
	"os"
	"testing"

	"lighthouse/internal/media"
)

func fixtureDoc(t *testing.T) any {
	t.Helper()
	raw, err := os.ReadFile("testdata/search.json")
	if err != nil {
		t.Fatal(err)
	}
	var doc any
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	return doc
}

func TestParseSearchResponse(t *testing.T) {
	got := media.ParseSearchResponse(fixtureDoc(t))
	if len(got.Videos) != 2 || len(got.Channels) != 1 {
		t.Fatalf("videos %d channels %d", len(got.Videos), len(got.Channels))
	}
	v := got.Videos[0]
	if v.VideoID != "knotsvideo1" || v.Title != "Knots | Part 1" || v.ChannelID != "UCchalkandstring00000000" || v.ChannelTitle != "Chalk and String" || v.Duration != 592 || v.Published != "9 years ago" {
		t.Errorf("video %+v", v)
	}
	if got.Videos[1].Live != true || got.Videos[1].Thumbnail != "" {
		t.Errorf("a video without a length is live and an insecure picture is dropped: %+v", got.Videos[1])
	}
	c := got.Channels[0]
	if c.Handle != "@chalkandstring" || c.Subscribers != "1.4M subscribers" || c.Avatar != "https://yt3.ggpht.com/a=s176" || c.Description != "Knots, slowly." || c.FeedURL != "https://www.youtube.com/feeds/videos.xml?channel_id=UCchalkandstring00000000" {
		t.Errorf("channel %+v", c)
	}
}

func TestClockSeconds(t *testing.T) {
	for in, want := range map[string]int{"9:52": 592, "1:02:03": 3723, "": 0, "LIVE": 0, "12": 0} {
		if media.ClockSeconds(in) != want {
			t.Errorf("%q", in)
		}
	}
}

func TestSearchCachesAndFailsSoft(t *testing.T) {
	calls := 0
	ok := true
	s := &media.YouTubeSearch{Post: func(_ context.Context, body map[string]any) (any, bool) {
		calls++
		if !ok || body["query"] != "Linear algebra" {
			return nil, false
		}
		return fixtureDoc(t), true
	}}
	a := s.Search(context.Background(), "  Linear   algebra ")
	if len(a.Videos) != 2 || a.Unavailable {
		t.Fatalf("%+v", a)
	}
	s.Search(context.Background(), "linear algebra")
	if calls != 1 {
		t.Errorf("cached: %d calls", calls)
	}
	ok = false
	down := s.Search(context.Background(), "something else")
	if !down.Unavailable || down.Videos == nil || down.Channels == nil {
		t.Errorf("soft failure: %+v", down)
	}
	if r := s.Search(context.Background(), "  "); r.Unavailable || len(r.Videos) != 0 {
		t.Errorf("empty query: %+v", r)
	}
}

func TestSearchRouteNeedsSignInAndAQuery(t *testing.T) {
	e := newEnv(t)
	status(t, e.doAs("", "GET", "/v1/youtube/search?q=x", nil), 401)
	status(t, e.do("GET", "/v1/youtube/search", nil), 400)
}
