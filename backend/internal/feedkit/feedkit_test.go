// @file feedkit_test.go
// @description Tests of the entry hash, dates, chapters, OPML and the reading time.
package feedkit

import (
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"
)

func TestContentHash(t *testing.T) {
	if !regexp.MustCompile(`^[a-f0-9]{64}$`).MatchString(ContentHash("hello")) {
		t.Error("not a hex SHA-256")
	}
	if ContentHash("test") != ContentHash("test") || ContentHash("a") == ContentHash("b") {
		t.Error("determinism or distinctness")
	}
	if ContentHash("") != "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" {
		t.Error("empty string")
	}
	// SHA-256 of the UTF-8 bytes: the entry hash of a feed item is the hash of
	// its link, so this value must never change.
	if got := ContentHash("https://example.com/full-text"); got != "074afc9d1f75ea2b8e01db2d614397d8e915f47fee23c4950c7940d5315fe5fb" {
		t.Errorf("got %s", got)
	}
	if got := ContentHash("Ünïcode ✓"); got != "6ffff53f840f7ff31ef5e94928467245a2c079a05fecfac6e5acac8f92e6aeb4" {
		t.Errorf("unicode: got %s", got)
	}
}

func TestDates(t *testing.T) {
	d := time.Date(2024, 1, 15, 10, 30, 0, 0, time.UTC)
	if ToISO(d) != "2024-01-15T10:30:00.000Z" {
		t.Errorf("ToISO %s", ToISO(d))
	}
	if ToISO(time.UnixMilli(1704067200000)) != "2024-01-01T00:00:00.000Z" {
		t.Error("ToISO ms")
	}
	if SQLTime(d) != "2024-01-15 10:30:00" {
		t.Errorf("SQLTime %s", SQLTime(d))
	}
	if got, ok := ParseDate("2024-01-15T10:30:00Z"); !ok || got.Year() != 2024 {
		t.Error("ParseDate valid")
	}
	for _, bad := range []string{"", "not-a-date"} {
		if _, ok := ParseDate(bad); ok {
			t.Errorf("%q parsed", bad)
		}
	}
	if got, ok := ParseDate("2024-06-01"); !ok || got.Month() != 6 {
		t.Error("ParseDate bare date")
	}
}

func TestParseDuration(t *testing.T) {
	for in, want := range map[string]int{
		"3600": 3600, "90.4": 90, "12:30": 750, "1:02:03": 3723, " 00:45:00 ": 2700,
		"": 0, "about an hour": 0, "1:2:3:4": 0,
	} {
		if got := ParseDuration(in); got != want {
			t.Errorf("%q: got %d want %d", in, got, want)
		}
	}
}

func TestParseChaptersFromText(t *testing.T) {
	html := `<p>Notes</p><ul><li>0:00 - Intro</li><li>[05:30] The news</li><li>1:02:03 &mdash; Wrap up</li></ul>`
	want := []Chapter{{0, "Intro"}, {330, "The news"}, {3723, "Wrap up"}}
	if got := ParseChaptersFromText(html); !reflect.DeepEqual(got, want) {
		t.Errorf("got %v", got)
	}
	for name, in := range map[string]string{
		"two":        "0:00 Intro\n1:00 Next",
		"not from 0": "0:30 Intro\n1:00 Next\n2:00 Last",
		"ordinary":   "We recorded this at 10:30 in the morning.",
	} {
		if got := ParseChaptersFromText(in); len(got) != 0 {
			t.Errorf("%s: got %v", name, got)
		}
	}
}

func TestParseChaptersJSON(t *testing.T) {
	in := map[string]any{"chapters": []any{
		map[string]any{"startTime": 60.0, "title": "B"},
		map[string]any{"startTime": 0.0, "title": "A"},
		map[string]any{"title": "bad"},
	}}
	if got := ParseChaptersJSON(in); !reflect.DeepEqual(got, []Chapter{{0, "A"}, {60, "B"}}) {
		t.Errorf("got %v", got)
	}
	if got := ParseChaptersJSON(map[string]any{}); len(got) != 0 {
		t.Errorf("got %v", got)
	}
}

func TestGenerateOPML(t *testing.T) {
	xml := GenerateOPML([]OPMLFeed{
		{"Feed A", "https://a.com/rss", "https://a.com", "Tech"},
		{"Feed B", "https://b.com/rss", "https://b.com", "Tech"},
		{"Feed C", "https://c.com/rss", "https://c.com", "News"},
	})
	for _, s := range []string{`<?xml version="1.0"`, `<opml version="2.0">`, `text="Tech"`, `text="News"`, `xmlUrl="https://a.com/rss"`, `xmlUrl="https://c.com/rss"`, `</opml>`, `<title>Lighthouse Feeds</title>`} {
		if !strings.Contains(xml, s) {
			t.Errorf("missing %q", s)
		}
	}
	esc := GenerateOPML([]OPMLFeed{{"A & B <test>", "https://x.com/rss?a=1&b=2", "", `Cat "1"`}})
	for _, s := range []string{"&amp;", "&lt;", "&quot;"} {
		if !strings.Contains(esc, s) {
			t.Errorf("missing %q in %s", s, esc)
		}
	}
	if !strings.Contains(GenerateOPML([]OPMLFeed{{"Orphan", "https://orphan.com/rss", "", ""}}), `text="Uncategorized"`) {
		t.Error("Uncategorized")
	}
}

func TestParseOPML(t *testing.T) {
	cat := `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head><title>Test</title></head>
  <body>
    <outline text="Tech" title="Tech">
      <outline type="rss" text="Feed A" title="Feed A" xmlUrl="https://a.com/rss" htmlUrl="https://a.com" />
      <outline type="rss" text="Feed B" title="Feed B" xmlUrl="https://b.com/rss" htmlUrl="https://b.com" />
    </outline>
    <outline text="News" title="News">
      <outline type="rss" text="Feed C" title="Feed C" xmlUrl="https://c.com/rss" htmlUrl="https://c.com" />
    </outline>
  </body>
</opml>`
	feeds := ParseOPML(cat)
	if len(feeds) != 3 || feeds[0] != (OPMLFeed{"Feed A", "https://a.com/rss", "https://a.com", "Tech"}) || feeds[2].Category != "News" {
		t.Errorf("got %+v", feeds)
	}

	paired := `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0"><head><title>Feed Reader</title></head><body>
    <outline text="Podcasts">
      <outline title="Podcast A" text="Podcast A" xmlUrl="https://a.com/pod" htmlUrl="https://a.com/pod" type="rss"></outline>
      <outline title="Podcast B" text="Podcast B" xmlUrl="https://b.com/pod" htmlUrl="https://b.com/pod" type="rss"></outline>
      <outline title="Podcast C" text="Podcast C" xmlUrl="https://c.com/pod" htmlUrl="https://c.com/pod" type="rss"></outline>
    </outline>
    <outline text="News">
      <outline title="News Feed" text="News Feed" xmlUrl="https://news.com/rss" htmlUrl="https://news.com" description="Latest news" type="rss"></outline>
    </outline>
</body></opml>`
	feeds = ParseOPML(paired)
	if len(feeds) != 4 {
		t.Fatalf("got %d feeds", len(feeds))
	}
	var titles []string
	for _, f := range feeds {
		if f.Category == "Podcasts" {
			titles = append(titles, f.Title)
		}
	}
	if !reflect.DeepEqual(titles, []string{"Podcast A", "Podcast B", "Podcast C"}) || feeds[3].Title != "News Feed" {
		t.Errorf("got %v / %+v", titles, feeds[3])
	}

	flat := `<?xml version="1.0"?><opml version="2.0"><head><title>Test</title></head><body>
    <outline type="rss" text="Standalone" xmlUrl="https://standalone.com/rss" htmlUrl="https://standalone.com" /></body></opml>`
	feeds = ParseOPML(flat)
	if len(feeds) != 1 || feeds[0].Title != "Standalone" || feeds[0].Category != "" {
		t.Errorf("got %+v", feeds)
	}

	esc := `<?xml version="1.0"?><opml version="2.0"><head><title>Test</title></head><body>
    <outline text="A &amp; B" title="A &amp; B">
      <outline type="rss" text="Feed &lt;1&gt;" xmlUrl="https://x.com/rss?a=1&amp;b=2" htmlUrl="" />
    </outline></body></opml>`
	feeds = ParseOPML(esc)
	if len(feeds) != 1 || feeds[0].FeedURL != "https://x.com/rss?a=1&b=2" || feeds[0].Category != "A & B" || feeds[0].Title != "Feed <1>" {
		t.Errorf("got %+v", feeds)
	}

	if got := ParseOPML("not xml at all"); len(got) != 0 {
		t.Errorf("got %v", got)
	}
}

func TestOPMLRoundTrip(t *testing.T) {
	orig := []OPMLFeed{
		{"Feed X", "https://x.com/feed", "https://x.com", "Cat A"},
		{"Feed Y", "https://y.com/feed", "https://y.com", "Cat B"},
		{`Odd & "title" <1>`, "https://z.com/feed?a=1&b=2", "https://z.com", "Cat A"},
	}
	parsed := ParseOPML(GenerateOPML(orig))
	if len(parsed) != 3 {
		t.Fatalf("got %d", len(parsed))
	}
	for _, o := range orig {
		found := false
		for _, p := range parsed {
			if p == o {
				found = true
			}
		}
		if !found {
			t.Errorf("lost %+v in %+v", o, parsed)
		}
	}
}

func TestEstimateReadingTime(t *testing.T) {
	words := func(n int, w string) string { return "<p>" + strings.TrimSpace(strings.Repeat(w+" ", n)) + "</p>" }
	for name, c := range map[string]struct {
		html string
		wpm  int
		want int
	}{
		"short":        {"<p>Hello world</p>", 0, 1},
		"265 words":    {words(265, "word"), 0, 1},
		"530 words":    {words(530, "word"), 0, 2},
		"strips tags":  {`<div><p><strong>One</strong> <em>two</em> <a href="#">three</a></p></div>`, 0, 1},
		"empty":        {"", 0, 1},
		"few words":    {"<div><span></span><br/><hr/></div>", 0, 1},
		"custom wpm":   {words(200, "test"), 100, 2},
		"rounds up .5": {words(397, "w"), 265, 1}, // 1.498
		"half":         {words(398, "w"), 265, 2}, // 1.502
	} {
		if got := EstimateReadingTime(c.html, c.wpm); got != c.want {
			t.Errorf("%s: got %d want %d", name, got, c.want)
		}
	}
}

func TestCutoffISOIsTheShapePublishedAtIsStoredIn(t *testing.T) {
	now := time.Date(2026, 11, 8, 10, 30, 15, 0, time.UTC)
	got := CutoffISO(now, 30)
	if got != "2026-10-09T10:30:15.000Z" {
		t.Errorf("cutoff %s", got)
	}
	// Text comparison on the cutoff's own day follows the clock, which a "YYYY-MM-DD HH:MM:SS" cutoff did not.
	if !("2026-10-09T05:00:00.000Z" < got) || !(got < "2026-10-09T18:00:00.000Z") {
		t.Error("same-day entries do not compare by time")
	}
	if CutoffISO(now.In(time.FixedZone("x", 7200)), 1) != "2026-11-07T10:30:15.000Z" {
		t.Error("not in UTC")
	}
}

func TestParseTranscriptFormats(t *testing.T) {
	vtt := "WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.500\n<v Ana>Hello &amp; welcome</v>\n\n00:01:05.250 --> 00:01:08.000\nSecond <i>cue</i>\nover two lines\n\nNOTE x\n"
	got := ParseTranscript("", []byte(vtt))
	if len(got) != 2 || got[0].T != 1 || got[0].End != 3.5 || got[0].Speaker != "Ana" || got[0].Text != "Hello & welcome" || got[1].T != 65.25 || got[1].Text != "Second cue over two lines" {
		t.Fatalf("vtt: %+v", got)
	}
	srt := "1\r\n00:00:00,500 --> 00:00:02,000\r\nFirst\r\n\r\n2\r\n01:00:00,000 --> 01:00:02,000\r\nAn hour in\r\n"
	got = ParseTranscript("srt", []byte(srt))
	if len(got) != 2 || got[0].T != 0.5 || got[1].T != 3600 || got[1].Text != "An hour in" {
		t.Fatalf("srt: %+v", got)
	}
	js := `{"version":"1.0.0","segments":[{"speaker":"Bo","startTime":0,"endTime":4,"body":"Hi  there"},{"startTime":4.5,"body":" "},{"startTime":5,"body":"Next"}]}`
	got = ParseTranscript("json", []byte(js))
	if len(got) != 2 || got[0].Speaker != "Bo" || got[0].Text != "Hi there" || got[1].T != 5 {
		t.Fatalf("json: %+v", got)
	}
	page := "<html><head><style>p{}</style></head><body><p>[00:01:02] Timed line</p><p>Untimed &amp; plain</p><div>12:34 - Short time</div></body></html>"
	got = ParseTranscript("html", []byte(page))
	if len(got) != 3 || got[0].T != 62 || got[0].Text != "Timed line" || got[1].T != -1 || got[1].Text != "Untimed & plain" || got[2].T != 754 {
		t.Fatalf("html: %+v", got)
	}
	// A mislabelled file is read by what it holds.
	if got = ParseTranscript("html", []byte(vtt)); len(got) != 2 {
		t.Fatalf("sniffed: %+v", got)
	}
	if got = ParseTranscript("vtt", []byte("")); got == nil || len(got) != 0 {
		t.Fatalf("empty: %#v", got)
	}
}
