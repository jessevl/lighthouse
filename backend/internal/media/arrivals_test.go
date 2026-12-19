// @file arrivals_test.go
// @description Tests of the pure rules of ingestion: kind detection, the arrival rule, the sweep selection, and the queue position rule of media-state.
package media_test

import (
	"reflect"
	"testing"

	"lighthouse/internal/feeds"
	"lighthouse/internal/media"
)

var mp3 = feeds.Enclosure{URL: "https://c/x.mp3", MimeType: "audio/mpeg", Size: 1}

const ytFeed = "https://www.youtube.com/feeds/videos.xml?channel_id=UCabcdefghijklmnopqrstuv"

func withEnc(e ...feeds.Enclosure) feeds.NewEntry { return feeds.NewEntry{Enclosures: e} }

func TestDetectKind(t *testing.T) {
	a, n := withEnc(mp3), withEnc()
	cases := []struct {
		name    string
		url     string
		current string
		in      []feeds.NewEntry
		want    string
	}{
		{"a YouTube feed URL is a channel", ytFeed, "articles", nil, "channel"},
		{"60 percent audio of three", "https://x/feed", "articles", []feeds.NewEntry{a, a, n}, "show"},
		{"one audio of three", "https://x/feed", "articles", []feeds.NewEntry{a, n, n}, "articles"},
		{"fewer than three", "https://x/feed", "articles", []feeds.NewEntry{a, a}, "articles"},
		{"exactly 60 percent", "https://x/feed", "articles", []feeds.NewEntry{a, a, a, n, n}, "show"},
		{"video enclosures", "https://x/feed", "articles", []feeds.NewEntry{
			withEnc(feeds.Enclosure{URL: "https://c/x.mp4", MimeType: "video/mp4"}), withEnc(feeds.Enclosure{URL: "https://c/x.mp4", MimeType: "video/mp4"}), withEnc(feeds.Enclosure{URL: "https://c/x.mp4", MimeType: "video/mp4"})}, "articles"},
		{"mime-less audio files count", "https://x/feed", "articles", []feeds.NewEntry{
			withEnc(feeds.Enclosure{URL: "https://c/x.m4a?x=1"}), withEnc(feeds.Enclosure{URL: "https://c/x.m4a?x=1"}), withEnc(feeds.Enclosure{URL: "https://c/x.m4a?x=1"})}, "show"},
		{"a show never downgrades", "https://x/feed", "show", nil, "show"},
		{"a channel never downgrades", "https://x/feed", "channel", nil, "channel"},
	}
	for _, c := range cases {
		if got := feeds.DetectKind(c.url, c.current, c.in); got != c.want {
			t.Errorf("%s: got %s, want %s", c.name, got, c.want)
		}
	}
}

func item(published int64, held, removed bool) media.ArrivalItem {
	return media.ArrivalItem{Published: published, Held: held, Removed: removed}
}

func states(p []media.ArrivalPlan) []string {
	out := make([]string, len(p))
	for i, x := range p {
		out[i] = x.State
	}
	return out
}

func TestPlanArrivals(t *testing.T) {
	base := media.ArrivalOpts{Start: "none", Kind: "show"}
	with := func(o media.ArrivalOpts, f func(*media.ArrivalOpts)) media.ArrivalOpts { f(&o); return o }
	eq := func(t *testing.T, got []media.ArrivalPlan, want ...string) {
		t.Helper()
		if !reflect.DeepEqual(states(got), want) {
			t.Fatalf("got %v, want %v", states(got), want)
		}
	}

	t.Run("the arrival rule applies to later fetches", func(t *testing.T) {
		items := []media.ArrivalItem{item(3, false, false), item(2, false, false)}
		eq(t, media.PlanArrivals(items, with(base, func(o *media.ArrivalOpts) { o.Arrival = "new" })), "new", "new")
		eq(t, media.PlanArrivals(items, with(base, func(o *media.ArrivalOpts) { o.Arrival = "library" })), "library", "library")
		up := media.PlanArrivals(items, with(base, func(o *media.ArrivalOpts) { o.Arrival = "up_next" }))
		eq(t, up, "queued", "queued")
		if up[0].Queue != "up_next" {
			t.Fatal(up[0].Queue)
		}
		ch := media.PlanArrivals(items, with(base, func(o *media.ArrivalOpts) { o.Arrival, o.Kind = "up_next", "channel" }))
		if ch[0].Queue != "watch_later" {
			t.Fatal(ch[0].Queue)
		}
	})
	t.Run("shorts are skipped and live streams held, whatever the rule", func(t *testing.T) {
		eq(t, media.PlanArrivals([]media.ArrivalItem{item(1, false, true), item(2, true, false)}, with(base, func(o *media.ArrivalOpts) { o.Arrival = "up_next" })), "skipped", "held")
	})
	t.Run("first fetch: the backlog goes to the library; the newest follows a rule of new", func(t *testing.T) {
		items := []media.ArrivalItem{item(1, false, false), item(3, false, false), item(2, false, false)}
		first := with(base, func(o *media.ArrivalOpts) { o.IsFirstFetch = true })
		eq(t, media.PlanArrivals(items, with(first, func(o *media.ArrivalOpts) { o.Arrival = "new" })), "library", "new", "library")
		eq(t, media.PlanArrivals(items, with(first, func(o *media.ArrivalOpts) { o.Arrival = "library" })), "library", "library", "library")
		eq(t, media.PlanArrivals(items, with(first, func(o *media.ArrivalOpts) { o.Arrival = "up_next" })), "library", "library", "library")
	})
	t.Run("first fetch with start latest or oldest queues that one, whatever the rule", func(t *testing.T) {
		items := []media.ArrivalItem{item(1, false, false), item(3, false, false), item(2, false, false)}
		first := with(base, func(o *media.ArrivalOpts) { o.IsFirstFetch = true })
		latest := media.PlanArrivals(items, with(first, func(o *media.ArrivalOpts) { o.Arrival, o.Start = "library", "latest" }))
		eq(t, latest, "library", "queued", "library")
		if latest[1].Queue != "up_next" {
			t.Fatal(latest[1].Queue)
		}
		eq(t, media.PlanArrivals(items, with(first, func(o *media.ArrivalOpts) { o.Arrival, o.Start = "new", "oldest" })), "queued", "new", "library")
	})
	t.Run("first fetch ignores held and removed items when choosing newest and oldest", func(t *testing.T) {
		items := []media.ArrivalItem{item(9, true, false), item(3, false, false), item(1, false, true)}
		eq(t, media.PlanArrivals(items, with(base, func(o *media.ArrivalOpts) { o.IsFirstFetch, o.Arrival, o.Start = true, "new", "latest" })), "held", "queued", "skipped")
	})
}

func TestSelectSweepTakesNewEntriesOlderThan14DaysGroupedByUser(t *testing.T) {
	const day = int64(86400000)
	now := int64(1_800_000_000_000)
	rows := []media.SweepCandidate{
		{ID: "e1", UserID: "u1", MediaState: "new", ArrivedAt: now - 15*day},
		{ID: "e2", UserID: "u1", MediaState: "new", ArrivedAt: now - 13*day},
		{ID: "e3", UserID: "u2", MediaState: "new", ArrivedAt: now - 20*day},
		{ID: "e4", UserID: "u2", MediaState: "queued", ArrivedAt: now - 20*day},
		{ID: "e5", UserID: "u1", MediaState: "new", ArrivedAt: 0},
	}
	want := []media.UserEntries{{UserID: "u1", IDs: []string{"e1"}}, {UserID: "u2", IDs: []string{"e3"}}}
	if got := media.SelectSweep(rows, now); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v", got)
	}
}

func TestSelectSweepTakesAVideoPublishedMoreThan14DaysBeforeItArrived(t *testing.T) {
	const day = int64(86400000)
	now := int64(1_800_000_000_000)
	rows := []media.SweepCandidate{
		{ID: "old-video", UserID: "u1", MediaState: "new", ArrivedAt: now - 1*day, Published: now - 60*day, Channel: true},
		{ID: "fresh-video", UserID: "u1", MediaState: "new", ArrivedAt: now - 1*day, Published: now - 5*day, Channel: true},
		{ID: "unknown-date", UserID: "u1", MediaState: "new", ArrivedAt: now - 1*day, Published: 0, Channel: true},
		{ID: "old-episode", UserID: "u1", MediaState: "new", ArrivedAt: now - 1*day, Published: now - 60*day, Channel: false},
		{ID: "late-but-recent", UserID: "u1", MediaState: "new", ArrivedAt: now - 1*day, Published: now - 14*day, Channel: true},
	}
	want := []media.UserEntries{{UserID: "u1", IDs: []string{"old-video"}}}
	if got := media.SelectSweep(rows, now); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v", got)
	}
}

func TestQueuePosition(t *testing.T) {
	cases := []struct {
		others []float64
		at     string
		want   float64
	}{
		{nil, "first", 1}, {nil, "next", 1}, {nil, "last", 1},
		{[]float64{1, 2, 3}, "first", 0}, {[]float64{1, 2, 3}, "last", 4},
		{[]float64{1, 2, 3}, "next", 1.5}, {[]float64{1}, "next", 2}, {[]float64{4, 5}, "next", 4.5},
		{[]float64{0.5, 0.75}, "next", 0.625}, {[]float64{-1, 0}, "first", -2},
	}
	for _, c := range cases {
		if got := media.QueuePosition(c.others, c.at); got != c.want {
			t.Errorf("%v %s: got %v, want %v", c.others, c.at, got, c.want)
		}
	}
}

func TestPlanArrivalsKeepsOldChannelVideosOutOfNew(t *testing.T) {
	now := int64(200 * 24 * 3600 * 1000)
	day := int64(24 * 3600 * 1000)
	items := []media.ArrivalItem{{Published: now - 90*day}, {Published: now - 2*day}}
	got := media.PlanArrivals(items, media.ArrivalOpts{Arrival: "new", Kind: "channel", Start: "none", NowMs: now})
	if got[0].State != "library" || got[1].State != "new" {
		t.Fatalf("later fetch: %v", states(got))
	}
	first := media.PlanArrivals(items[:1], media.ArrivalOpts{Arrival: "new", Kind: "channel", IsFirstFetch: true, Start: "none", NowMs: now})
	if first[0].State != "library" {
		t.Fatalf("first fetch, newest is months old: %v", states(first))
	}
	show := media.PlanArrivals(items[:1], media.ArrivalOpts{Arrival: "new", Kind: "show", Start: "none", NowMs: now})
	if show[0].State != "new" {
		t.Fatalf("shows keep the rule: %v", states(show))
	}
}
