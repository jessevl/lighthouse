// @file rules_test.go
// @description The pure rules of Today's edition: the schedule in a person's zone across clock changes, the seed, links and aggregator counts, cards, the
// selection with its caps and order, the evening, the weekend, and the hand (held, weights, finish stats, lead,
// hold and put back).
package edition

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"
	"unicode/utf8"
)

var ams, _ = time.LoadLocation("Europe/Amsterdam")

// now is Monday 26 October 2026, 08:00 in Amsterdam.
var now = time.Date(2026, 10, 26, 8, 0, 0, 0, ams)

// fixture makes n unread stories over 4 folders of 3 feeds each, one every 7 minutes from `now` back; every third has
// the feed's picture, every fifth is a long read.
func fixture(n int) ([]*Story, []Folder) { return fixtureIn(n, 4) }

// fixtureIn spreads the stories over k folders.
func fixtureIn(n, k int) ([]*Story, []Folder) {
	folders := make([]Folder, k)
	for i := range k {
		folders[i] = Folder{ID: fmt.Sprintf("f%d", i+1), Title: fmt.Sprintf("Folder %d", i+1)}
	}
	out := make([]*Story, n)
	for i := range n {
		f := folders[i%k]
		feed := fmt.Sprintf("%s-feed%d", f.ID, (i/k)%3)
		pub := now.Add(-time.Duration(i*7) * time.Minute)
		s := &Story{ID: fmt.Sprintf("s%04d", i), FeedID: feed, FeedTitle: feed, FolderID: f.ID, FolderTitle: f.Title,
			Title: fmt.Sprintf("Story %d", i), URL: fmt.Sprintf("https://%s.example/%d", feed, i), Content: "<p>Words.</p>",
			Published: pub.UTC().Format(time.RFC3339), PublishedMs: pub.UnixMilli(), StoredMs: pub.UnixMilli(), Minutes: 4, Status: "unread"}
		if i%3 == 0 {
			s.ImageURL = "https://img.example/" + s.ID + ".jpg"
		}
		if i%5 == 0 {
			s.Minutes = 15
		}
		out[i] = s
	}
	return out, folders
}

func jsonOf(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

func all(sections []Section) []string { return storyIDs(sections) }

func byID(stories []*Story) map[string]*Story {
	m := map[string]*Story{}
	for _, s := range stories {
		m[s.ID] = s
	}
	return m
}

func find(sections []Section, kind string) *Section {
	for i := range sections {
		if sections[i].Kind == kind {
			return &sections[i]
		}
	}
	return nil
}

func TestPeriodsInTheZone(t *testing.T) {
	cases := []struct {
		at   time.Time
		o    Options
		key  string
		kind string
	}{
		{time.Date(2026, 10, 26, 6, 0, 0, 0, ams), Options{}, "2026-10-26", KindMorning},
		{time.Date(2026, 10, 26, 5, 59, 0, 0, ams), Options{}, "2026-10-25", KindMorning},
		{time.Date(2026, 1, 1, 3, 0, 0, 0, ams), Options{}, "2025-12-31", KindMorning},
		{time.Date(2026, 10, 26, 18, 0, 0, 0, ams), Options{Evening: true}, "2026-10-26@evening", KindEvening},
		{time.Date(2026, 10, 27, 2, 0, 0, 0, ams), Options{Evening: true}, "2026-10-26@evening", KindEvening},
		{time.Date(2026, 10, 26, 18, 0, 0, 0, ams), Options{}, "2026-10-26", KindMorning},
		{time.Date(2026, 10, 31, 9, 0, 0, 0, ams), Options{Weekend: true}, "2026-10-31", KindWeekend},
		{time.Date(2026, 10, 31, 9, 0, 0, 0, ams), Options{}, "2026-10-31", KindMorning},
	}
	for _, c := range cases {
		if p := CurrentPeriod(c.at, c.o); p.Key != c.key || p.Kind != c.kind {
			t.Errorf("%v %+v: %+v, want %s %s", c.at, c.o, p, c.key, c.kind)
		}
	}
	// Keys sort in the order periods come.
	if !("2026-10-26" < "2026-10-26@evening" && "2026-10-26@evening" < "2026-10-27") {
		t.Error("period keys do not sort")
	}
}

func TestNextBindIsALocal0600AcrossClockChanges(t *testing.T) {
	for _, z := range []struct {
		zone       string
		month, day int
	}{{"America/New_York", 3, 8}, {"America/New_York", 11, 1}, {"Europe/Amsterdam", 3, 29}, {"Europe/Amsterdam", 10, 25}, {"Australia/Sydney", 10, 4}} {
		loc, err := time.LoadLocation(z.zone)
		if err != nil {
			t.Skip("no zone data")
		}
		for off := -1; off <= 1; off++ {
			from := time.Date(2026, time.Month(z.month), z.day+off, 12, 0, 0, 0, loc)
			next := NextBindAt(from, Options{})
			if next.Hour() != BindHour || next.Minute() != 0 || !next.After(from) {
				t.Errorf("%s %v: next %v", z.zone, from, next)
			}
			if gap := next.Sub(from).Hours(); gap < 17 || gap >= 19.1 {
				t.Errorf("%s %v: gap %v", z.zone, from, gap)
			}
		}
	}
	if n := NextBindAt(time.Date(2026, 10, 26, 5, 0, 0, 0, ams), Options{}); n.Day() != 26 || n.Hour() != 6 {
		t.Errorf("before 06:00: %v", n)
	}
	if n := NextBindAt(time.Date(2026, 10, 26, 9, 0, 0, 0, ams), Options{Evening: true}); n.Day() != 26 || n.Hour() != 17 {
		t.Errorf("evening on: %v", n)
	}
	// One period a day over a clock change.
	if p := CurrentPeriod(time.Date(2026, 3, 29, 5, 59, 0, 0, ams), Options{}); p.Key != "2026-03-28" {
		t.Errorf("spring forward: %s", p.Key)
	}
}

func TestSeed(t *testing.T) {
	// FNV-1a of "2026-10-26".
	if seedOf("2026-10-26") != seedOf("2026-10-26") || seedOf("2026-10-26") == seedOf("2026-10-27") {
		t.Error("seed is not stable per date")
	}
	if seedOf("") != 0x811c9dc5 {
		t.Errorf("seed of nothing: %x", seedOf(""))
	}
}

func TestLinksAndCounts(t *testing.T) {
	if linkKey("https://www.jank-lang.org/blog/2026-12-renamed/") != linkKey("http://jank-lang.org/blog/2026-12-renamed#top") {
		t.Error("the same article is named two ways")
	}
	if linkKey("https://example.com/a?id=1") == linkKey("https://example.com/a?id=2") {
		t.Error("the query is merged")
	}
	for _, u := range []string{"https://example.com/", "mailto:a@b.c", "", "not a url"} {
		if linkKey(u) != "" {
			t.Errorf("%q names an article", u)
		}
	}
	p, c := aggregatorCounts(`<p>Article URL: https://x.example/a</p><p>Points: 12</p><p># Comments: 3</p>`)
	if p == nil || c == nil || *p != 12 || *c != 3 {
		t.Errorf("hn counts: %v %v", p, c)
	}
	if p, c := aggregatorCounts("<p>Just a story.</p>"); p != nil || c != nil {
		t.Error("counts read from an ordinary story")
	}
}

func TestCards(t *testing.T) {
	sentence := "The sea does not care how long we have been here, only how well we keep the light."
	if q := quoteOf("<blockquote>short</blockquote><blockquote>" + sentence + "</blockquote>"); q != sentence {
		t.Errorf("quote: %q", q)
	}
	if quoteOf("<p>none</p>") != "" {
		t.Error("a quote from nothing")
	}
	if !strongPicture("https://img.example/a.jpg", "", "https://img.example/a.jpg") {
		t.Error("the feed's picture is strong")
	}
	if strongPicture("", "<p>x</p>", "") {
		t.Error("no picture is strong")
	}
	if !strongPicture("", `<img src="https://img.example/w.jpg" width="800">`, "https://img.example/w.jpg") {
		t.Error("a wide picture is strong")
	}
	if strongPicture("", `<img src="https://img.example/n.jpg" width="200">`, "https://img.example/n.jpg") {
		t.Error("a narrow picture is strong")
	}
	if strongPicture("", `<img src="https://img.example/pixel.gif">`, "https://img.example/pixel.gif") {
		t.Error("a tracker is strong")
	}
	long := ""
	for range 60 {
		long += "word "
	}
	s := &Story{ID: "5", FeedID: "9", FeedTitle: "Feed", FolderID: "c", FolderTitle: "World", Title: "A <b>title</b>",
		Content: "<p>" + long + "&lt;b&gt;</p>", Minutes: 4, Tags: []string{"a", "b", "c", "d", "e", "f", "g"}}
	c := cardOf(s)
	if len([]rune(c.Excerpt)) > excerptMax+1 || c.FolderID == nil || *c.FolderID != "c" || len(c.Tags) != maxTags || c.FolderName != "World" || c.Picture != nil || c.StrongPicture {
		t.Errorf("card: %+v", c)
	}
}

func TestSelectMorning(t *testing.T) {
	stories, folders := fixture(90)
	ids := byID(stories)
	sections, _ := Select(SelectInput{Stories: stories, Folders: folders, NowMs: now.UnixMilli()})
	if sections[0].Kind != SectionTop {
		t.Fatalf("first section %s", sections[0].Kind)
	}
	kinds := []string{}
	for _, s := range sections {
		kinds = append(kinds, s.Kind)
	}
	lastFolder := -1
	for i, k := range kinds {
		if k == SectionFolder {
			lastFolder = i
		}
	}
	if l := slices.Index(kinds, SectionLong); l >= 0 && l < lastFolder {
		t.Errorf("Long reads before a folder: %v", kinds)
	}
	top := find(sections, SectionTop)
	perFeed := map[string]int{}
	for _, id := range top.StoryIDs {
		s := ids[id]
		perFeed[s.FeedID]++
		if !s.strong() && s.Minutes < LongReadMinutes {
			t.Errorf("%s in Top stories without a picture or length", id)
		}
	}
	if len(top.StoryIDs) == 0 || len(top.StoryIDs) > capTop {
		t.Errorf("top: %d", len(top.StoryIDs))
	}
	for f, n := range perFeed {
		if n > capTopPerFeed {
			t.Errorf("feed %s has %d in Top stories", f, n)
		}
	}
	// Newest qualifying first.
	if top.StoryIDs[0] != "s0000" {
		t.Errorf("top lead %s", top.StoryIDs[0])
	}
	for _, id := range find(sections, SectionLong).StoryIDs {
		if ids[id].Minutes < LongReadMinutes {
			t.Errorf("%s in Long reads", id)
		}
	}
	got := all(sections)
	seen := map[string]bool{}
	for _, id := range got {
		if seen[id] {
			t.Errorf("%s twice", id)
		}
		seen[id] = true
	}
	// Each section newest first, ties to the larger id.
	for _, s := range sections {
		for i := 1; i < len(s.StoryIDs); i++ {
			if s.Kind != SectionTop && !newestFirst(ids[s.StoryIDs[i-1]], ids[s.StoryIDs[i]]) {
				t.Errorf("%s out of order at %d", s.ID, i)
			}
		}
	}
	// Folders follow pane order.
	var order []string
	for _, s := range sections {
		if s.Kind == SectionFolder {
			order = append(order, *s.FolderID)
		}
	}
	if !slices.IsSorted(order) {
		t.Errorf("folder order %v", order)
	}
	// Deterministic.
	again, _ := Select(SelectInput{Stories: stories, Folders: folders, NowMs: now.UnixMilli()})
	if a, b := jsonOf(again), jsonOf(sections); a != b {
		t.Error("not deterministic")
	}
}

func TestSelectCaps(t *testing.T) {
	stories, folders := fixtureIn(400, 8)
	sections, _ := Select(SelectInput{Stories: stories, Folders: folders, NowMs: now.UnixMilli()})
	caps := map[string]int{SectionFolder: capFolder, SectionLong: capLong, SectionBriefing: capBriefing, SectionTop: capTop}
	for _, s := range sections {
		if len(s.StoryIDs) > caps[s.Kind] {
			t.Errorf("%s holds %d", s.ID, len(s.StoryIDs))
		}
	}
	if n := len(all(sections)); n != capTotal {
		t.Errorf("total %d, want %d", n, capTotal)
	}
}

func TestSelectFoldsSmallFoldersAndSkipsRead(t *testing.T) {
	stories, folders := fixture(8)
	stories[1].Status = "read"
	sections, _ := Select(SelectInput{Stories: stories, Folders: folders, NowMs: now.UnixMilli()})
	if slices.Contains(all(sections), "s0001") {
		t.Error("a read story was bound")
	}
	if find(sections, SectionFolder) != nil || find(sections, SectionBriefing) == nil {
		t.Errorf("small folders did not fold: %+v", sections)
	}
	if s, _ := Select(SelectInput{NowMs: now.UnixMilli()}); len(s) != 0 {
		t.Error("sections from nothing")
	}
}

func TestSelectBindsALinkOnce(t *testing.T) {
	stories, folders := fixture(12)
	stories[5].URL = "https://www.same.example/post/"
	stories[2].URL = "http://same.example/post#x"
	sections, _ := Select(SelectInput{Stories: stories, Folders: folders, NowMs: now.UnixMilli()})
	got := all(sections)
	if !slices.Contains(got, "s0002") || slices.Contains(got, "s0005") {
		t.Errorf("newest copy kept? %v", got)
	}
	held, _ := Select(SelectInput{Stories: stories, Folders: folders, NowMs: now.UnixMilli(), Held: []string{"s0005"}})
	got = all(held)
	if slices.Contains(got, "s0002") || !slices.Contains(got, "s0005") {
		t.Errorf("held copy kept? %v", got)
	}
}

func TestSelectEveningAndWeekend(t *testing.T) {
	stories, folders := fixture(90)
	ids := byID(stories)
	since := now.Add(-3 * time.Hour).UnixMilli()
	ev, _ := Select(SelectInput{Stories: stories, Folders: folders, NowMs: now.UnixMilli(), Kind: KindEvening, Since: since, Held: []string{"s0080"}})
	if len(all(ev)) == 0 {
		t.Fatal("empty evening")
	}
	for _, id := range all(ev) {
		if ids[id].StoredMs < since-since%1000 {
			t.Errorf("%s was stored before the morning", id)
		}
	}
	// The weekend: a week back; Read later unread first; Top stories long with a picture; Long reads before folders.
	old, _ := fixture(90)
	for _, s := range old[:20] {
		s.PublishedMs = now.Add(-9 * 24 * time.Hour).UnixMilli()
	}
	var starred []*Story
	for i, s := range old[40:60] {
		c := *s
		c.ID = "star" + s.ID
		if i%4 == 0 {
			c.Status = "read"
		}
		starred = append(starred, &c)
	}
	wk, _ := Select(SelectInput{Stories: old, Starred: starred, Folders: folders, NowMs: now.UnixMilli(), Kind: KindWeekend})
	for _, id := range all(wk) {
		if s := ids[id]; s != nil && slices.Contains(old[:20], s) {
			t.Errorf("%s is older than a week", id)
		}
	}
	later := find(wk, SectionLater)
	if later == nil || len(later.StoryIDs) > capLater {
		t.Fatalf("later: %+v", later)
	}
	readSeen := false
	for _, id := range later.StoryIDs {
		var st *Story
		for _, s := range starred {
			if s.ID == id {
				st = s
			}
		}
		if st.Status != "unread" {
			readSeen = true
		} else if readSeen {
			t.Error("an unread story after a read one in Read later")
		}
	}
	if top := find(wk, SectionTop); top != nil {
		for _, id := range top.StoryIDs {
			if s := ids[id]; s.Minutes < LongReadMinutes || !s.strong() {
				t.Errorf("%s in the weekend's Top stories", id)
			}
		}
	}
	var kinds []string
	for _, s := range wk {
		kinds = append(kinds, s.Kind)
		if s.Kind == SectionFolder && len(s.StoryIDs) > capWeekendFolder {
			t.Errorf("weekend folder holds %d", len(s.StoryIDs))
		}
	}
	if l, f := slices.Index(kinds, SectionLong), slices.Index(kinds, SectionFolder); l >= 0 && f >= 0 && l > f {
		t.Errorf("weekend order %v", kinds)
	}
}

func TestTheHand(t *testing.T) {
	stories, folders := fixture(90)
	ids := byID(stories)
	// A held story leads Top stories, outside its rules.
	plain := "s0001"
	sections, used := Select(SelectInput{Stories: stories, Folders: folders, NowMs: now.UnixMilli(), Held: []string{plain}})
	if sections[0].Kind != SectionTop || sections[0].StoryIDs[0] != plain || !slices.Equal(used, []string{plain}) {
		t.Errorf("held: %v %v", sections[0], used)
	}
	// A weighted feed leaves Top stories and is capped.
	base, _ := Select(SelectInput{Stories: stories, Folders: folders, NowMs: now.UnixMilli()})
	feed := ids[base[0].StoryIDs[0]].FeedID
	weighted, _ := Select(SelectInput{Stories: stories, Folders: folders, NowMs: now.UnixMilli(), Weights: map[string]int{feed: 2}})
	n := 0
	for _, id := range all(weighted) {
		if ids[id].FeedID == feed {
			n++
		}
	}
	for _, id := range find(weighted, SectionTop).StoryIDs {
		if ids[id].FeedID == feed {
			t.Error("a weighted feed in Top stories")
		}
	}
	if n > feedCap(2) {
		t.Errorf("weighted feed gives %d", n)
	}
	// A feed you finish moves up.
	top := base[0].StoryIDs
	last := top[len(top)-1]
	boosted, _ := Select(SelectInput{Stories: stories, Folders: folders, NowMs: now.UnixMilli(), Stats: map[string]FeedStat{ids[last].FeedID: {Started: 10, Finished: 10}}})
	if slices.Index(boosted[0].StoryIDs, last) > len(top)-1 || slices.Index(boosted[0].StoryIDs, last) < 0 {
		t.Errorf("finished feed did not hold its place: %v", boosted[0].StoryIDs)
	}
	if (FeedStat{Started: 2, Finished: 2}).finished() || !(FeedStat{Started: 5, Finished: 3}).finished() {
		t.Error("finish rate needs 3 started and 60%")
	}
	if topScore(now.UnixMilli(), "a", now.UnixMilli(), nil, map[string]int{"a": 1}) != -weightCostHours {
		t.Error("a weight costs six hours")
	}
	// Lead, hold and put back.
	led, ok := leadWith(base, "s0002")
	if !ok || led[0].Kind != SectionTop || led[0].StoryIDs[0] != "s0002" || slices.Contains(all(led)[1:], "s0002") {
		t.Errorf("lead: %v", led[0])
	}
	noTop, _ := leadWith([]Section{{ID: "folder:f1", Kind: SectionFolder, StoryIDs: []string{"a", "b"}}}, "b")
	if noTop[0].ID != "top" || noTop[1].StoryIDs[0] != "a" {
		t.Errorf("top made: %v", noTop)
	}
	in := []Section{{ID: "folder:f1", Kind: SectionFolder, Title: "World", StoryIDs: []string{"a", "b", "c"}}, {ID: "long", Kind: SectionLong, StoryIDs: []string{"d"}}}
	out, h, ok := holdOut(in, "d", "d", 1)
	if !ok || len(out) != 1 || !h.WasLead || h.Section.ID != "long" {
		t.Errorf("hold: %v %+v", out, h)
	}
	back := putBack(out, h)
	if len(back) != 2 || back[1].StoryIDs[0] != "d" {
		t.Errorf("put back: %v", back)
	}
	out, h, _ = holdOut(in, "b", "", 1)
	if back := putBack(out, h); !slices.Equal(back[0].StoryIDs, []string{"a", "b", "c"}) {
		t.Errorf("put back in place: %v", back[0].StoryIDs)
	}
	var list []Held
	for i := range 60 {
		list = addHeld(list, Held{ID: fmt.Sprint(i)})
	}
	if len(list) != heldLimit || list[0].ID != "10" {
		t.Errorf("held list %d from %s", len(list), list[0].ID)
	}
}

func TestAppendNew(t *testing.T) {
	stories, folders := fixture(20)
	sections, _ := Select(SelectInput{Stories: stories[10:], Folders: folders, NowMs: now.UnixMilli()})
	before := jsonOf(sections)
	next, added := AppendNew(sections, stories)
	if !added || next[len(next)-1].ID != SectionNew || len(next[len(next)-1].StoryIDs) != 10 || jsonOf(sections) != before {
		t.Fatalf("append: %v", next[len(next)-1])
	}
	if _, again := AppendNew(next, stories); again {
		t.Error("added twice")
	}
	big, _ := fixture(80)
	for _, s := range big {
		s.ID = "n" + s.ID
	}
	capped, _ := AppendNew(next, big)
	if n := len(capped[len(capped)-1].StoryIDs); n != capSince {
		t.Errorf("since holds %d", n)
	}
}

// excerptWhole is the excerpt read from the whole text, the rule excerptOf keeps while reading only the start.
func excerptWhole(content string) string {
	t := strings.TrimSpace(spaceRe.ReplaceAllString(plumbingRe.ReplaceAllString(textOf(content), " "), " "))
	if utf8.RuneCountInString(t) <= excerptMax {
		return t
	}
	return strings.TrimSpace(string([]rune(t)[:excerptMax])) + "…"
}

func TestExcerptReadsTheStartOnly(t *testing.T) {
	long := strings.Repeat(`<p class="body">Een lange zin met <a href="https://x.example/a?b=c&amp;d=e">een link</a> &amp; meer tekst.</p>`, 400)
	cases := map[string]string{
		"long read":           long,
		"short":               "<p>Short &amp; sweet.</p>",
		"picture first":       `<figure><img src="https://x.example/` + strings.Repeat("a", 5000) + `.jpg"></figure>` + long,
		"no tags":             strings.Repeat("plain words ", 900),
		"link lines at a cut": strings.Repeat("<p>x</p>", 500) + "<p>Article URL: https://x.example/a</p><p>Comments URL: https://news.example/item?id=1</p>" + long,
		"empty":               "",
	}
	for name, html := range cases {
		if got, want := excerptOf(html), excerptWhole(html); got != want {
			t.Errorf("%s: %q, want %q", name, got, want)
		}
	}
}

func TestHasLinkLine(t *testing.T) {
	for s, want := range map[string]bool{
		"<p>Article URL: https://x</p>": true,
		"comments url: https://x":       true,
		"Comments URL:":                 true,
		"https://x.example: a story":    false,
		"URL: https://x":                false,
		"":                              false,
	} {
		if hasLinkLine(s) != want {
			t.Errorf("hasLinkLine(%q) = %v", s, !want)
		}
	}
}
