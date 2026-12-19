// @file ingest_test.go
// @description Tests of the probe pass over a channel's new entries, and ingestion against the database through the real feed engine (PrepareFetch, UpsertEntries with PlanArrivals, AfterInsert and FillStored, Reprobe, Sweep) with the YouTube probes replaced by a fake. Also a cancelled probe pass, an entry that predates its media fields, the held entry that arrives with no video id, and the sweep's per-user rows.
package media_test

import (
	"context"
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"

	"lighthouse/internal/feeds"
	"lighthouse/internal/media"
)

func iso(daysAgo float64) string {
	return time.Now().Add(-time.Duration(daysAgo * 24 * float64(time.Hour))).UTC().Format("2006-01-02T15:04:05.000Z")
}

func ent(hash, videoID string, daysAgo float64) feeds.NewEntry {
	return feeds.NewEntry{
		Hash: hash, Title: hash, URL: "https://www.youtube.com/watch?v=" + videoID,
		PublishedAt: iso(daysAgo), MediaMeta: &feeds.MediaMeta{VideoID: videoID},
	}
}

func probesFor(log *[]string) *fakeProbes {
	return &fakeProbes{
		short: func(id string) (bool, bool) {
			*log = append(*log, "short:"+id)
			return id == "SHORT1", id != "FAIL1"
		},
		watch: func(id string) *media.WatchInfo {
			*log = append(*log, "watch:"+id)
			switch id {
			case "LIVE1":
				return &media.WatchInfo{Live: "live"}
			case "SOON1":
				return &media.WatchInfo{Live: "upcoming"}
			}
			return &media.WatchInfo{Duration: 600}
		},
	}
}

func hashes(es []feeds.NewEntry) []string {
	out := make([]string, len(es))
	for i, e := range es {
		out[i] = e.Hash
	}
	return out
}

func TestProbeMarksShortsLiveStreamsAndDurationsAndProbesNewEntriesOnly(t *testing.T) {
	var log []string
	entries := []feeds.NewEntry{ent("s", "SHORT1", 1), ent("l", "LIVE1", 2), ent("u", "SOON1", 3), ent("o", "ORDIN1", 4), ent("k", "KNOWN1", 5), ent("f", "FAIL1", 6)}
	out := media.ProbeChannelEntries(context.Background(), entries, map[string]bool{"k": true}, media.ProbeOpts{}, probesFor(&log))
	if len(out) != 6 {
		t.Fatalf("%d entries", len(out))
	}
	by := map[string]feeds.NewEntry{}
	for _, e := range out {
		by[e.Hash] = e
	}
	if !by["s"].Removed || !by["s"].MediaMeta.Short || by["s"].MediaMeta.LeftOut != "short" {
		t.Fatalf("short: %+v", by["s"])
	}
	for _, c := range log {
		if c == "watch:SHORT1" {
			t.Fatal("a Short was probed for its length")
		}
		if strings.HasSuffix(c, "KNOWN1") {
			t.Fatal("a known entry was probed")
		}
	}
	if by["l"].MediaMeta.Live != "live" || by["u"].MediaMeta.Live != "upcoming" || by["o"].Duration != 600 {
		t.Fatalf("live %q, upcoming %q, duration %d", by["l"].MediaMeta.Live, by["u"].MediaMeta.Live, by["o"].Duration)
	}
	if by["f"].Removed {
		t.Fatal("a failed probe must be soft")
	}
}

func TestAChannelThatAllowsShortsSkipsTheShortsProbe(t *testing.T) {
	var log []string
	media.ProbeChannelEntries(context.Background(), []feeds.NewEntry{ent("s", "SHORT1", 1)}, map[string]bool{}, media.ProbeOpts{AllowShorts: true}, probesFor(&log))
	if !reflect.DeepEqual(log, []string{"watch:SHORT1"}) {
		t.Fatal(log)
	}
}

func TestAtMostTenProbesPerRefreshTheRestWaitExceptOnTheFirstFetch(t *testing.T) {
	many := func() []feeds.NewEntry {
		var es []feeds.NewEntry
		for i := 0; i < 14; i++ {
			es = append(es, ent(fmt.Sprintf("h%d", i), fmt.Sprintf("V%05d", i), float64(i+1)))
		}
		return es
	}
	var log []string
	later := media.ProbeChannelEntries(context.Background(), many(), nil, media.ProbeOpts{}, probesFor(&log))
	if len(later) != 10 || !contains(hashes(later), "h0") || contains(hashes(later), "h13") {
		t.Fatalf("later: %v", hashes(later))
	}
	first := media.ProbeChannelEntries(context.Background(), many(), nil, media.ProbeOpts{IsFirstFetch: true}, probesFor(&log))
	if len(first) != 14 {
		t.Fatalf("first fetch: %d", len(first))
	}
}

func TestACancelledProbePassLeavesTheRestForTheNextRefresh(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	var log []string
	out := media.ProbeChannelEntries(ctx, []feeds.NewEntry{ent("a", "AAAAAAA1", 1), ent("b", "AAAAAAA2", 2)}, nil, media.ProbeOpts{IsFirstFetch: true}, probesFor(&log))
	if len(out) != 0 || len(log) != 0 {
		t.Fatalf("stored %v after %v", hashes(out), log)
	}
}

func contains(l []string, v string) bool {
	for _, x := range l {
		if x == v {
			return true
		}
	}
	return false
}

// ingestion against the database ---------------------------------------------------------------------------------------

type entryRow struct {
	Hash, State, Status string
	Duration            int
}

func (e *env) rows(feedID string) []entryRow {
	e.t.Helper()
	var rows []dbx.NullStringMap
	if err := e.srv.App.DB().NewQuery(`SELECT hash, media_state, status, duration FROM entries WHERE feed_id = {:f} ORDER BY published_at DESC`).Bind(dbx.Params{"f": feedID}).All(&rows); err != nil {
		e.t.Fatal(err)
	}
	out := make([]entryRow, len(rows))
	for i, r := range rows {
		var d int
		fmt.Sscan(r["duration"].String, &d)
		out[i] = entryRow{r["hash"].String, r["media_state"].String, r["status"].String, d}
	}
	return out
}

func (e *env) queued(queue string) []string {
	e.t.Helper()
	var out []string
	err := e.srv.App.DB().NewQuery(`SELECT e.hash FROM queue_items qi JOIN entries e ON e.id = qi.entry_id WHERE qi.user_id = {:u} AND qi.queue = {:q} ORDER BY qi.position`).
		Bind(dbx.Params{"u": e.user.Id, "q": queue}).Column(&out)
	if err != nil {
		e.t.Fatal(err)
	}
	return out
}

func (e *env) setRules(feedID string, patch feeds.RulesPatch, start string) {
	e.t.Helper()
	if err := feeds.WriteRules(e.srv.App, feedID, patch, start); err != nil {
		e.t.Fatal(err)
	}
}

func s(v string) *string { return &v }

func (e *env) exec(sql string, p dbx.Params) {
	e.t.Helper()
	if _, err := e.srv.App.NonconcurrentDB().NewQuery(sql).Bind(p).Execute(); err != nil {
		e.t.Fatal(err)
	}
}

func (e *env) prepare(feedID string, entries []feeds.NewEntry, artwork string) []feeds.NewEntry {
	e.t.Helper()
	out, err := e.ing.PrepareFetch(context.Background(), e.srv.App, e.feed(feedID), &feeds.FetchResult{Entries: entries, ArtworkURL: artwork})
	if err != nil {
		e.t.Fatal(err)
	}
	return out
}

func (e *env) upsert(feedID string, entries []feeds.NewEntry) int {
	e.t.Helper()
	n, err := e.svc.UpsertEntries(e.feed(feedID), entries)
	if err != nil {
		e.t.Fatal(err)
	}
	return n
}

func TestFirstFetchOfANewChannelBacklogToTheLibraryStartSpent(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed(ytFeed, "articles")
	e.setRules(feed, feeds.RulesPatch{Arrival: s("new")}, "none")
	e.probes.channel = func(string) *media.ChannelInfo {
		return &media.ChannelInfo{ArtworkURL: "https://yt3.ggpht.com/avatar=s240-c-k", Description: "About the channel"}
	}
	toStore := e.prepare(feed, []feeds.NewEntry{ent("c1", "AAAAAAA1", 1), ent("c2", "AAAAAAA2", 2), ent("c3", "AAAAAAA3", 3)}, "")
	row := func() (string, string, string) {
		var r []dbx.NullStringMap
		e.srv.App.DB().NewQuery(`SELECT kind, artwork_url, description FROM feeds WHERE id = {:id}`).Bind(dbx.Params{"id": feed}).All(&r)
		return r[0]["kind"].String, r[0]["artwork_url"].String, r[0]["description"].String
	}
	if k, a, d := row(); k != "channel" || a != "https://yt3.ggpht.com/avatar=s240-c-k" || d != "About the channel" {
		t.Fatalf("kind %q artwork %q description %q", k, a, d)
	}
	if !reflect.DeepEqual(e.probes.chanAsks, []string{ytFeed}) {
		t.Fatalf("the page is asked once: %v", e.probes.chanAsks)
	}
	e.prepare(feed, nil, "")
	if len(e.probes.chanAsks) != 1 {
		t.Fatal("asked again")
	}
	if n := e.upsert(feed, toStore); n != 3 {
		t.Fatalf("stored %d", n)
	}
	rows := e.rows(feed)
	if got := []string{rows[0].State, rows[1].State, rows[2].State}; !reflect.DeepEqual(got, []string{"new", "library", "library"}) || rows[0].Hash != "c1" {
		t.Fatalf("%+v", rows)
	}
	if rows[0].Duration != 300 {
		t.Fatalf("duration %d", rows[0].Duration)
	}
	if n := e.count(`SELECT COUNT(*) FROM entries WHERE feed_id = {:f} AND arrived_at > 0`, dbx.Params{"f": feed}); n != 3 {
		t.Fatalf("%d entries have an arrival time", n)
	}
	if st := e.str(`SELECT start FROM feed_media WHERE feed_id = {:f}`, dbx.Params{"f": feed}); st != "none" {
		t.Fatal(st)
	}
}

func TestHeldEntriesLeastRecentlyProbedFirstUnavailableOrTooOldAreGivenUp(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed(ytFeed, "channel")
	now := time.Now()
	mk := func(hash, vid string, probedAt int64, arrivedDaysAgo float64) string {
		meta := map[string]any{"video_id": vid, "live": "upcoming"}
		if probedAt != 0 {
			meta["probed_at"] = probedAt
		}
		raw, _ := json.Marshal(meta)
		return e.addEntry(feed, hash, field("media_state", "held"), field("arrived_at", now.UnixMilli()-int64(arrivedDaysAgo*86400000)), field("media_meta", types.JSONRaw(raw)))
	}
	mk("hA", "HELDAAA1", now.UnixMilli()-1000, 1)
	mk("hB", "HELDBBB1", 0, 1)
	mk("hC", "HELDCCC1", now.UnixMilli()-5000, 1)
	mk("hD", "HELDDDD1", 0, 20)
	mk("hE", "GONEEEE1", 0, 1)
	var seen []string
	e.probes.watch = func(id string) *media.WatchInfo {
		seen = append(seen, id)
		if id == "GONEEEE1" {
			return &media.WatchInfo{Unavailable: true}
		}
		return &media.WatchInfo{Live: "upcoming"}
	}
	if _, err := e.ing.ReprobeHeld(context.Background(), e.srv.App, e.feed(feed), 3); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(seen, []string{"HELDBBB1", "HELDDDD1", "GONEEEE1"}) { // never-probed first
		t.Fatalf("probed %v", seen)
	}
	get := func(h string) (string, string, map[string]any) {
		var r []dbx.NullStringMap
		e.srv.App.DB().NewQuery(`SELECT status, media_state, media_meta FROM entries WHERE hash = {:h}`).Bind(dbx.Params{"h": h}).All(&r)
		var m map[string]any
		json.Unmarshal([]byte(r[0]["media_meta"].String), &m)
		return r[0]["status"].String, r[0]["media_state"].String, m
	}
	if st, ms, _ := get("hD"); st != "removed" || ms != "skipped" {
		t.Fatalf("too old: %s %s", st, ms)
	}
	if _, ms, m := get("hE"); ms != "skipped" || m["left_out"] != "live" || m["video_id"] != "GONEEEE1" {
		t.Fatalf("unavailable: %s %v", ms, m)
	}
	if _, ms, m := get("hB"); ms != "held" || m["probed_at"].(float64) <= 0 {
		t.Fatalf("still held: %s %v", ms, m)
	}
}

func TestAHeldEntryWithoutAVideoIdIsOnlyGivenUpWhenTooOld(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed(ytFeed, "channel")
	young := e.addEntry(feed, "young", field("media_state", "held"), field("arrived_at", time.Now().UnixMilli()))
	old := e.addEntry(feed, "old", field("media_state", "held"), field("arrived_at", time.Now().UnixMilli()-20*86400000))
	if _, err := e.ing.ReprobeHeld(context.Background(), e.srv.App, e.feed(feed), 10); err != nil {
		t.Fatal(err)
	}
	if e.state(young) != "held" || e.state(old) != "skipped" || len(e.probes.calls) != 0 {
		t.Fatalf("young %s, old %s, probes %v", e.state(young), e.state(old), e.probes.calls)
	}
}

func TestLaterArrivalsFollowTheRuleShortsAreRemovedLiveIsHeldAndReleased(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed(ytFeed, "channel", field("checked_at", time.Now().UTC().Format(sqlLayout)))
	e.setRules(feed, feeds.RulesPatch{Arrival: s("up_next")}, "none")
	liveNow := true
	e.probes.short = func(id string) (bool, bool) { return id == "SHORT001", true }
	e.probes.watch = func(id string) *media.WatchInfo {
		if id == "LIVE0005" && liveNow {
			return &media.WatchInfo{Live: "live"}
		}
		return &media.WatchInfo{Duration: 900}
	}
	toStore := e.prepare(feed, []feeds.NewEntry{ent("c4", "AAAAAAA4", 0.5), ent("s1", "SHORT001", 0.4), ent("c5", "LIVE0005", 0.1)}, "")
	if n := e.upsert(feed, toStore); n != 3 {
		t.Fatalf("stored %d", n)
	}
	by := map[string]entryRow{}
	for _, r := range e.rows(feed) {
		by[r.Hash] = r
	}
	if by["c4"].State != "queued" || by["s1"].State != "skipped" || by["s1"].Status != "removed" || by["c5"].State != "held" {
		t.Fatalf("%+v", by)
	}
	if got := e.queued("watch_later"); !reflect.DeepEqual(got, []string{"c4"}) {
		t.Fatalf("queue %v", got)
	}

	released, err := e.ing.ReprobeHeld(context.Background(), e.srv.App, e.feed(feed), 10)
	if err != nil || released != 0 {
		t.Fatalf("still live: released %d, %v", released, err)
	}
	liveNow = false
	if released, err = e.ing.ReprobeHeld(context.Background(), e.srv.App, e.feed(feed), 10); err != nil || released != 1 {
		t.Fatalf("released %d, %v", released, err)
	}
	if st := e.str(`SELECT media_state FROM entries WHERE hash = 'c5'`); st != "queued" {
		t.Fatal(st)
	}
	if got := e.queued("watch_later"); !reflect.DeepEqual(got, []string{"c4", "c5"}) {
		t.Fatalf("queue %v", got)
	}
	var meta map[string]any
	json.Unmarshal([]byte(e.str(`SELECT media_meta FROM entries WHERE hash = 'c5'`)), &meta)
	if _, has := meta["live"]; has || meta["video_id"] != "LIVE0005" {
		t.Fatalf("meta %v", meta)
	}
	if d := e.count(`SELECT duration FROM entries WHERE hash = 'c5'`); d != 900 {
		t.Fatalf("duration %d", d)
	}
}

func TestQueueArrivalsGoOnTheEndInThePlayOrderOfTheFeed(t *testing.T) {
	for order, want := range map[string][]string{"newest": {"n3", "n2", "n1"}, "oldest": {"n1", "n2", "n3"}} {
		e := newEnv(t)
		feed := e.addFeed("https://show.example/rss", "show", field("checked_at", time.Now().UTC().Format(sqlLayout)))
		e.setRules(feed, feeds.RulesPatch{Arrival: s("up_next"), PlayOrder: s(order)}, "none")
		mk := func(h string, d float64) feeds.NewEntry {
			return feeds.NewEntry{Hash: h, Title: h, PublishedAt: iso(d)}
		}
		e.upsert(feed, []feeds.NewEntry{mk("n2", 2), mk("n3", 1), mk("n1", 3)})
		if got := e.queued("up_next"); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: %v, want %v", order, got, want)
		}
	}
}

func TestFirstFetchWithStartLatestQueuesTheNewestWhateverTheRule(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://show.example/rss", "show")
	e.setRules(feed, feeds.RulesPatch{Arrival: s("library")}, "latest")
	mk := func(h string, d float64) feeds.NewEntry {
		x := ent(h, "x", d)
		x.MediaMeta = nil
		x.Enclosures = []feeds.Enclosure{mp3}
		return x
	}
	if n := e.upsert(feed, []feeds.NewEntry{mk("e1", 1), mk("e2", 2)}); n != 2 {
		t.Fatal(n)
	}
	if got := e.queued("up_next"); !reflect.DeepEqual(got, []string{"e1"}) {
		t.Fatal(got)
	}
	if st := e.str(`SELECT start FROM feed_media WHERE feed_id = {:f}`, dbx.Params{"f": feed}); st != "none" {
		t.Fatalf("start %q", st)
	}
	if st := e.str(`SELECT media_state FROM entries WHERE hash = 'e2'`); st != "library" {
		t.Fatal(st)
	}
	if st := e.str(`SELECT media_state FROM entries WHERE hash = 'e1'`); st != "queued" {
		t.Fatal(st)
	}
}

func TestArticleFeedsAreUntouched(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://blog.example/rss", "articles")
	x := ent("b1", "x", 1)
	x.MediaMeta = nil
	e.upsert(feed, []feeds.NewEntry{x})
	if st := e.str(`SELECT media_state FROM entries WHERE hash = 'b1'`); st != "" {
		t.Fatalf("media_state %q", st)
	}
	if n := e.count(`SELECT COUNT(*) FROM entries WHERE hash = 'b1' AND arrived_at = 0 AND duration = 0`); n != 1 {
		t.Fatal("arrived_at or duration set")
	}
}

func TestFillStoredCompletesAnEntryThatPredatesItsMediaFields(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://show.example/rss", "show", field("checked_at", time.Now().UTC().Format(sqlLayout)))
	id := e.addEntry(feed, "old-ep", field("media_state", "library"))
	again := feeds.NewEntry{Hash: "old-ep", Title: "old-ep", PublishedAt: iso(1), Duration: 1800, MediaMeta: &feeds.MediaMeta{ChaptersURL: "https://show.example/ch.json"}}
	if n := e.upsert(feed, []feeds.NewEntry{again}); n != 0 {
		t.Fatal("an existing entry is not new")
	}
	if d := e.count(`SELECT duration FROM entries WHERE id = {:id}`, dbx.Params{"id": id}); d != 1800 {
		t.Fatalf("duration %d", d)
	}
	if m := e.str(`SELECT media_meta FROM entries WHERE id = {:id}`, dbx.Params{"id": id}); !strings.Contains(m, "ch.json") {
		t.Fatalf("meta %s", m)
	}
	// A filled entry is left alone.
	other := feeds.NewEntry{Hash: "old-ep", Title: "old-ep", PublishedAt: iso(1), Duration: 99, MediaMeta: &feeds.MediaMeta{ChaptersURL: "https://elsewhere/x.json"}}
	e.upsert(feed, []feeds.NewEntry{other})
	if d := e.count(`SELECT duration FROM entries WHERE id = {:id}`, dbx.Params{"id": id}); d != 1800 {
		t.Fatalf("duration overwritten: %d", d)
	}
	if m := e.str(`SELECT media_meta FROM entries WHERE id = {:id}`, dbx.Params{"id": id}); strings.Contains(m, "elsewhere") {
		t.Fatalf("meta overwritten: %s", m)
	}
}

func TestFillStoredAddsTheChannelIdToAVideoStoredWithout(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://www.youtube.com/feeds/videos.xml?playlist_id=PL1", "channel", field("checked_at", time.Now().UTC().Format(sqlLayout)))
	id := e.addEntry(feed, "v1", field("media_state", "library"), field("media_meta", `{"video_id":"abc","pos":3}`))
	again := feeds.NewEntry{Hash: "v1", Title: "v1", PublishedAt: iso(1), MediaMeta: &feeds.MediaMeta{VideoID: "abc", Pos: 3, ChannelID: "UCabcdefghijklmnopqrstuv"}}
	e.upsert(feed, []feeds.NewEntry{again})
	m := e.str(`SELECT media_meta FROM entries WHERE id = {:id}`, dbx.Params{"id": id})
	if !strings.Contains(m, `"channel_id":"UCabcdefghijklmnopqrstuv"`) || !strings.Contains(m, `"pos":3`) {
		t.Fatalf("meta %s", m)
	}
}

func TestSweepMovesStaleNewEntriesToTheLibraryAndRecordsItOncePerUser(t *testing.T) {
	e := newEnv(t)
	other, _ := e.newUser()
	f1 := e.addFeed("https://show.example/a", "show")
	f2 := e.addFeedFor(other, "https://show.example/b", "channel")
	art := e.addFeed("https://blog.example/a", "articles")
	old := time.Now().UnixMilli() - 15*86400000
	c1 := e.addEntry(f1, "c1", field("media_state", "new"), field("arrived_at", old))
	c2 := e.addEntry(f1, "c2", field("media_state", "new"), field("arrived_at", old))
	c3 := e.addEntry(f1, "c3", field("media_state", "new"), field("arrived_at", time.Now().UnixMilli()))
	o1 := e.addEntryFor(other, f2, "o1", field("media_state", "new"), field("arrived_at", old))
	q := e.addEntry(f1, "q", field("media_state", "queued"), field("arrived_at", old))
	a := e.addEntry(art, "a", field("media_state", "new"), field("arrived_at", old)) // not a show or channel

	n, err := e.ing.Sweep(e.srv.App, time.Now())
	if err != nil || n != 3 {
		t.Fatalf("swept %d, %v", n, err)
	}
	for id, want := range map[string]string{c1: "library", c2: "library", c3: "new", o1: "library", q: "queued", a: "new"} {
		if got := e.state(id); got != want {
			t.Errorf("%s: %s, want %s", id, got, want)
		}
	}
	if k := e.count(`SELECT COUNT(*) FROM media_sweeps`); k != 2 {
		t.Fatalf("%d sweep rows, want one per user", k)
	}
	var ids []string
	json.Unmarshal([]byte(e.str(`SELECT entry_ids FROM media_sweeps WHERE user_id = {:u}`, dbx.Params{"u": e.user.Id})), &ids)
	if !reflect.DeepEqual(ids, []string{c1, c2}) {
		t.Fatalf("ids %v", ids)
	}
	if n, err := e.ing.Sweep(e.srv.App, time.Now()); err != nil || n != 0 {
		t.Fatalf("second sweep %d, %v", n, err)
	}
	if k := e.count(`SELECT COUNT(*) FROM media_sweeps`); k != 2 {
		t.Fatalf("%d sweep rows after a second sweep", k)
	}
}

func TestAPlainFeedThatTurnsOutToBeAShowIsBackfilledAndFlagged(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://pod.example/rss", "articles")
	oldUnread := e.addEntry(feed, "old", field("published_at", iso(40)))
	recent := e.addEntry(feed, "recent", field("published_at", iso(2)))
	read := e.addEntry(feed, "read", field("published_at", iso(5)), field("status", "read"))
	heard := e.addEntry(feed, "heard", field("published_at", iso(6)))
	e.addEnclosure(heard, "https://pod.example/heard.mp3", "audio/mpeg")
	e.exec(`UPDATE enclosures SET media_progression = 0.97 WHERE entry_id = {:e}`, dbx.Params{"e": heard})
	other := e.addFeed("https://other.example/rss", "articles")
	untouched := e.addEntry(other, "other")

	a := feeds.NewEntry{Hash: "a", Title: "a", PublishedAt: iso(1), Enclosures: []feeds.Enclosure{mp3}}
	b, c := a, a
	b.Hash, c.Hash = "b", "c"
	e.prepare(feed, []feeds.NewEntry{a, b, c}, "https://pod.example/art.jpg")

	if k := e.str(`SELECT kind FROM feeds WHERE id = {:id}`, dbx.Params{"id": feed}); k != "show" {
		t.Fatalf("kind %q", k)
	}
	if a := e.str(`SELECT artwork_url FROM feeds WHERE id = {:id}`, dbx.Params{"id": feed}); a != "https://pod.example/art.jpg" {
		t.Fatalf("artwork %q", a)
	}
	for id, want := range map[string]string{oldUnread: "library", recent: "new", read: "played", heard: "played", untouched: ""} {
		if got := e.state(id); got != want {
			t.Errorf("%s: %q, want %q", id, got, want)
		}
	}
	if n := e.count(`SELECT COUNT(*) FROM entries WHERE feed_id = {:f} AND arrived_at > 0`, dbx.Params{"f": feed}); n != 4 {
		t.Fatalf("%d entries have an arrival time", n)
	}
	if e.count(`SELECT arrived_at FROM entries WHERE id = {:id}`, dbx.Params{"id": untouched}) != 0 {
		t.Fatal("another feed's entry was touched")
	}
}

func (e *env) setRulesStart(feedID, arrival, start string) {
	e.t.Helper()
	e.setRules(feedID, feeds.RulesPatch{Arrival: s(arrival)}, start)
}

func TestAFeedThatBecomesAShowGetsBackTheEpisodesItsArticleDaysHid(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://new-show.example.com/feed.xml", "articles")
	audio := feeds.Enclosure{URL: "https://cdn.example.com/ep.mp3", MimeType: "audio/mpeg"}
	ep := func(hash string, days float64) feeds.NewEntry {
		return feeds.NewEntry{Hash: hash, Title: "Episode " + hash, URL: "https://new-show.example.com/" + hash, Content: "<p>x</p>",
			PublishedAt: time.Now().Add(-time.Duration(days * 24 * float64(time.Hour))).UTC().Format(time.RFC3339), Enclosures: []feeds.Enclosure{audio}}
	}
	// Two episodes are too few to call it a show: an article feed stores them hidden.
	e.upsert(feed, e.prepare(feed, []feeds.NewEntry{ep("e1", 2), ep("e2", 1)}, ""))
	for _, r := range e.rows(feed) {
		if r.Status != "removed" {
			t.Fatalf("an article feed's episode stored as %+v", r)
		}
	}
	// The third makes it a show: the hidden two come back as its episodes.
	e.upsert(feed, e.prepare(feed, []feeds.NewEntry{ep("e3", 0), ep("e1", 2), ep("e2", 1)}, ""))
	if k := e.str(`SELECT kind FROM feeds WHERE id = {:id}`, dbx.Params{"id": feed}); k != "show" {
		t.Fatalf("kind %q", k)
	}
	for _, r := range e.rows(feed) {
		if r.Status != "unread" || r.State == "" {
			t.Errorf("after becoming a show: %+v", r)
		}
	}
}
