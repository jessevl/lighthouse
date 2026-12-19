// @file rss_test.go
// @description Tests of full-text content priority, Atom text escaping, the hash on the link, podcast, iTunes, YouTube and media fields, channel artwork, the transcript pick and description-to-HTML; plus RSSSource.Fetch against a fake web (304, errors, headers).
package feeds

import (
	"context"
	"io"
	"net/http"
	"regexp"
	"strings"
	"testing"
	"time"

	ext "github.com/mmcdole/gofeed/extensions"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/netguard"
)

var fixedNow = time.Date(2026, 11, 1, 12, 0, 0, 0, time.UTC)

func parse(t *testing.T, xml string) *FetchResult {
	t.Helper()
	res, err := ParseFeed([]byte(xml), "https://example.com", fixedNow)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func assertContains(t *testing.T, got, sub string) {
	t.Helper()
	if !strings.Contains(got, sub) {
		t.Errorf("%q does not contain %q", got, sub)
	}
}

func assertNotContains(t *testing.T, got, sub string) {
	t.Helper()
	if strings.Contains(got, sub) {
		t.Errorf("%q contains %q", got, sub)
	}
}

const atomWithSummaryAndContent = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Example</title>
  <entry>
    <id>tag:example.com,2026:1</id>
    <content type="html">&lt;p&gt;The full article body, with &lt;em&gt;markup&lt;/em&gt; and a &lt;a href="/more"&gt;link&lt;/a&gt;.&lt;/p&gt;</content>
    <title>Full Text Entry</title>
    <published>2026-10-01T12:00:00-04:00</published>
    <summary>A one-line teaser.</summary>
    <link href="https://example.com/full-text" rel="alternate"></link>
  </entry>
</feed>`

const rssWithContentEncoded = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>Example</title>
    <item>
      <title>Encoded Entry</title>
      <link>https://example.com/encoded</link>
      <description>Just the teaser.</description>
      <content:encoded><![CDATA[<p>The <strong>full</strong> body.</p>]]></content:encoded>
    </item>
  </channel>
</rss>`

func TestFullTextContent(t *testing.T) {
	e := parse(t, atomWithSummaryAndContent).Entries[0]
	assertContains(t, e.Content, "The full article body")
	assertNotContains(t, e.Content, "A one-line teaser")
	assertContains(t, e.Content, "<em>markup</em>")
	// Relative links are resolved against the feed's site_url
	assertContains(t, e.Content, `href="https://example.com/more"`)
	if e.PublishedAt != "2026-10-01T16:00:00.000Z" {
		t.Errorf("published %s", e.PublishedAt)
	}

	e = parse(t, rssWithContentEncoded).Entries[0]
	assertContains(t, e.Content, "<strong>full</strong>")
	assertNotContains(t, e.Content, "Just the teaser")

	e = parse(t, `<?xml version="1.0"?><rss version="2.0"><channel><item>
        <title>Teaser Only</title><link>https://example.com/teaser</link>
        <description>&lt;p&gt;All there is.&lt;/p&gt;</description></item></channel></rss>`).Entries[0]
	assertContains(t, e.Content, "All there is.")

	e = parse(t, `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry>
        <title>Out of line</title>
        <content src="https://example.com/body.html" type="text/html"></content>
        <summary>Fallback summary.</summary>
        <link href="https://example.com/out-of-line" rel="alternate"></link></entry></feed>`).Entries[0]
	assertContains(t, e.Content, "Fallback summary.")

	e = parse(t, `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry>
        <title>Plain</title>
        <content type="text">1 &lt; 2 &amp; 3 &gt; 2</content>
        <link href="https://example.com/plain" rel="alternate"></link></entry></feed>`).Entries[0]
	if e.Content != "1 &lt; 2 &amp; 3 &gt; 2" {
		t.Errorf("content %q", e.Content)
	}
}

func TestHashOnURL(t *testing.T) {
	with := parse(t, atomWithSummaryAndContent).Entries[0]
	without := parse(t, regexp.MustCompile(`(?s)<content type="html">.*?</content>`).ReplaceAllString(atomWithSummaryAndContent, "")).Entries[0]
	if with.Hash != without.Hash {
		t.Error("the hash depends on the body")
	}
	// SHA-256 of the link.
	if with.Hash != "074afc9d1f75ea2b8e01db2d614397d8e915f47fee23c4950c7940d5315fe5fb" {
		t.Errorf("hash %s", with.Hash)
	}
}

func TestHashWithoutLink(t *testing.T) {
	res := parse(t, `<?xml version="1.0"?><rss version="2.0"><channel><item><title>No link</title><description>Plain words</description></item></channel></rss>`)
	if got := res.Entries[0].Hash; got != hashOf("No link:Plain words") {
		t.Errorf("hash %s", got)
	}
}

const podcast = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:podcast="https://podcastindex.org/namespace/1.0">
  <channel>
    <title>The Show</title>
    <link>https://show.example</link>
    <itunes:image href="https://show.example/cover.jpg"/>
    <item>
      <title>Episode 12</title>
      <link>https://show.example/12</link>
      <pubDate>Tue, 20 Oct 2026 08:00:00 GMT</pubDate>
      <description>Notes. 0:00 Intro</description>
      <enclosure url="https://cdn.example/12.mp3" type="audio/mpeg" length="1234"/>
      <itunes:duration>01:02:03</itunes:duration>
      <itunes:image href="https://show.example/12.jpg"/>
      <podcast:chapters url="https://show.example/12.chapters.json" type="application/json+chapters"/>
      <podcast:transcript url="https://show.example/12.html" type="text/html"/>
      <podcast:transcript url="https://show.example/12.vtt" type="text/vtt"/>
    </item>
    <item>
      <title>Episode 11</title>
      <link>https://show.example/11</link>
      <pubDate>Tue, 13 Oct 2026 08:00:00 GMT</pubDate>
      <description>&lt;p&gt;0:00 Start&lt;/p&gt;&lt;p&gt;2:10 Middle&lt;/p&gt;&lt;p&gt;9:45 End&lt;/p&gt;</description>
      <enclosure url="https://cdn.example/11.mp3" type="audio/mpeg" length="99"/>
      <itunes:duration>2700</itunes:duration>
    </item>
  </channel>
</rss>`

const youtube = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
  <title>A Channel</title>
  <link rel="alternate" href="https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv"/>
  <entry>
    <id>yt:video:abcdefghijk</id>
    <yt:videoId>abcdefghijk</yt:videoId>
    <yt:channelId>UCabcdefghijklmnopqrstuv</yt:channelId>
    <title>A video</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=abcdefghijk"/>
    <published>2026-10-20T10:00:00+00:00</published>
    <media:group>
      <media:title>A video</media:title>
      <media:thumbnail url="https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg" width="480" height="360"/>
      <media:description>First paragraph with https://example.com/a.

0:00 Intro
1:00 Middle
2:30 End</media:description>
    </media:group>
  </entry>
</feed>`

func entryTitled(t *testing.T, r *FetchResult, title string) NewEntry {
	t.Helper()
	for _, e := range r.Entries {
		if e.Title == title {
			return e
		}
	}
	t.Fatalf("no entry %q", title)
	return NewEntry{}
}

func TestPodcastFeeds(t *testing.T) {
	r := parse(t, podcast)
	if r.ArtworkURL != "https://show.example/cover.jpg" || r.Title != "The Show" || r.SiteURL != "https://show.example" {
		t.Errorf("channel: %+v", r)
	}
	ep := entryTitled(t, r, "Episode 12")
	if ep.Duration != 3723 {
		t.Errorf("duration %d", ep.Duration)
	}
	m := ep.MediaMeta
	if m.ChaptersURL != "https://show.example/12.chapters.json" || len(m.Chapters) != 0 {
		t.Errorf("chapters %+v", m)
	}
	if m.TranscriptURL != "https://show.example/12.vtt" || m.TranscriptType != "vtt" {
		t.Errorf("transcript %+v", m)
	}
	if ep.ImageURL != "https://show.example/12.jpg" {
		t.Errorf("image %q", ep.ImageURL)
	}
	if ep.Enclosures[0].MimeType != "audio/mpeg" || ep.Enclosures[0].Size != 1234 {
		t.Errorf("enclosure %+v", ep.Enclosures)
	}
}

func TestChaptersFromNotes(t *testing.T) {
	ep := entryTitled(t, parse(t, podcast), "Episode 11")
	if ep.Duration != 2700 {
		t.Errorf("duration %d", ep.Duration)
	}
	ch := ep.MediaMeta.Chapters
	if len(ch) != 3 || ch[0].T != 0 || ch[0].Title != "Start" || ch[1].T != 130 || ch[1].Title != "Middle" || ch[2].T != 585 {
		t.Errorf("chapters %+v", ch)
	}
}

func TestYouTubeFeeds(t *testing.T) {
	r := parse(t, youtube)
	e := r.Entries[0]
	if e.MediaMeta == nil || e.MediaMeta.VideoID != "abcdefghijk" {
		t.Fatalf("meta %+v", e.MediaMeta)
	}
	if e.MediaMeta.ChannelID != "UCabcdefghijklmnopqrstuv" {
		t.Errorf("channel id %q", e.MediaMeta.ChannelID)
	}
	assertContains(t, e.Content, `<p>First paragraph with <a href="https://example.com/a"`)
	if e.ImageURL != "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg" {
		t.Errorf("image %q", e.ImageURL)
	}
	var ts []int
	for _, c := range e.MediaMeta.Chapters {
		ts = append(ts, c.T)
	}
	if len(ts) != 3 || ts[0] != 0 || ts[1] != 60 || ts[2] != 150 {
		t.Errorf("chapters %v", ts)
	}
}

func TestOrdinaryArticleHasNoMedia(t *testing.T) {
	e := parse(t, rssWithContentEncoded).Entries[0]
	if e.MediaMeta != nil || e.Duration != 0 || len(e.Enclosures) != 0 {
		t.Errorf("got %+v", e)
	}
	if e.Author != "" {
		t.Errorf("author %q", e.Author)
	}
}

func TestAuthorAndMissingDate(t *testing.T) {
	r := parse(t, `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><item>
	  <title>T</title><link>https://example.com/a</link><dc:creator>Jo Writer</dc:creator></item></channel></rss>`)
	if r.Entries[0].Author != "Jo Writer" {
		t.Errorf("author %q", r.Entries[0].Author)
	}
	if r.Entries[0].PublishedAt != "2026-11-01T12:00:00.000Z" {
		t.Errorf("published %q", r.Entries[0].PublishedAt)
	}
}

func TestEnclosuresAndImages(t *testing.T) {
	r := parse(t, `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>
	<item><title>Pic</title><link>https://example.com/p</link>
	  <enclosure url="https://example.com/cover.jpg" type="image/jpeg" length="10"/>
	  <media:content url="https://example.com/m.mp4" medium="video" fileSize="99"/></item>
	<item><title>Audio</title><link>https://example.com/a</link><enclosure url="https://example.com/a.mp3" type="audio/mpeg"/></item>
	<item><title>Inline</title><link>https://example.com/i</link><description>&lt;img src="/inline.jpg"&gt;</description></item>
	</channel></rss>`)
	pic := entryTitled(t, r, "Pic")
	if len(pic.Enclosures) != 2 || pic.Enclosures[1].MimeType != "video" || pic.Enclosures[1].Size != 99 {
		t.Errorf("enclosures %+v", pic.Enclosures)
	}
	// media:content outranks the enclosure for the preview.
	if pic.ImageURL != "https://example.com/m.mp4" {
		t.Errorf("image %q", pic.ImageURL)
	}
	if got := entryTitled(t, r, "Audio").ImageURL; got != "" {
		t.Errorf("audio image %q", got)
	}
	if got := entryTitled(t, r, "Inline").ImageURL; got != "https://example.com/inline.jpg" {
		t.Errorf("inline image %q", got)
	}
}

func TestTheWidestMediaPictureWins(t *testing.T) {
	r := parse(t, `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>
	<item><title>Sizes</title><link>https://example.com/s</link>
	  <media:content width="140" url="https://img.example/a.jpg?width=140"/>
	  <media:content width="700" url="https://img.example/a.jpg?width=700&amp;q=85"/>
	  <media:content width="460" url="https://img.example/a.jpg?width=460"/></item>
	<item><title>Thumb and wide</title><link>https://example.com/t</link>
	  <media:thumbnail url="https://img.example/t.jpg"/>
	  <media:content medium="image" width="1200" url="https://img.example/big.jpg"/></item>
	<item><title>Thumb and narrow</title><link>https://example.com/n</link>
	  <media:thumbnail url="https://img.example/t.jpg"/>
	  <media:content medium="image" width="300" url="https://img.example/small.jpg"/></item>
	</channel></rss>`)
	for title, want := range map[string]string{
		"Sizes":            "https://img.example/a.jpg?width=700&q=85",
		"Thumb and wide":   "https://img.example/big.jpg",
		"Thumb and narrow": "https://img.example/t.jpg",
	} {
		if got := entryTitled(t, r, title).ImageURL; got != want {
			t.Errorf("%s: image %q, want %q", title, got, want)
		}
	}
}

func TestHackerNewsRewrite(t *testing.T) {
	r := parse(t, `<?xml version="1.0"?><rss version="2.0"><channel><item><title>Story</title>
	<link>https://news.ycombinator.com/item?id=77</link>
	<description>&lt;p&gt;Article URL: &lt;a href="https://example.com/post?a=1&amp;amp;b=2"&gt;x&lt;/a&gt;&lt;/p&gt;</description></item></channel></rss>`)
	e := r.Entries[0]
	if e.URL != "https://example.com/post?a=1&b=2" || e.CommentsURL != "https://news.ycombinator.com/item?id=77" {
		t.Errorf("url %q comments %q", e.URL, e.CommentsURL)
	}
	// The hash stays on the feed's own link, so stories stored before the rewrite are not doubled.
	if e.Hash != hashOf("https://news.ycombinator.com/item?id=77") {
		t.Error("hash moved with the rewrite")
	}
}

func TestPickTranscript(t *testing.T) {
	tr := func(u, typ string) ext.Extension {
		return ext.Extension{Attrs: map[string]string{"url": u, "type": typ}}
	}
	got, ok := PickTranscript([]ext.Extension{tr("a.html", "text/html"), tr("b.json", "application/json"), tr("c.srt", "application/x-subrip")})
	if !ok || got.URL != "c.srt" {
		t.Errorf("got %+v", got)
	}
	if _, ok := PickTranscript([]ext.Extension{tr("x.txt", "text/plain")}); ok {
		t.Error("text/plain picked")
	}
	if got, _ := PickTranscript([]ext.Extension{tr("https://x/y.vtt?dl=1", "")}); got.Type != "vtt" {
		t.Errorf("got %+v", got)
	}
}

func TestDescriptionToHTML(t *testing.T) {
	got := DescriptionToHTML("a <b> https://x.test/p.\n\nsecond\nline")
	want := `<p>a &lt;b&gt; <a href="https://x.test/p">https://x.test/p</a>.</p><p>second<br>line</p>`
	if got != want {
		t.Errorf("got %q", got)
	}
}

func TestExtractMediaFieldsEmpty(t *testing.T) {
	f := ExtractMediaFields(nil)
	if f.Duration != 0 || !f.Meta.IsEmpty() || f.Description != "" || f.Thumbnail != "" {
		t.Errorf("got %+v", f)
	}
}

func TestParseFeedErrors(t *testing.T) {
	for _, bad := range []string{"", "<html><body>no feed</body></html>", "not xml"} {
		if _, err := ParseFeed([]byte(bad), "", fixedNow); err == nil {
			t.Errorf("%q parsed", bad)
		}
	}
	// JSON Feed parses too.
	r, err := ParseFeed([]byte(`{"version":"https://jsonfeed.org/version/1.1","title":"J","items":[{"id":"1","url":"https://j.test/1","title":"One","content_html":"<p>x</p>","date_published":"2026-10-01T00:00:00Z"}]}`), "", fixedNow)
	if err != nil || len(r.Entries) != 1 || r.Entries[0].URL != "https://j.test/1" {
		t.Errorf("json feed: %v %+v", err, r)
	}
}

// --- RSSSource.Fetch against a fake web --------------------------------------

type rt func(*http.Request) (*http.Response, error)

func (f rt) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func reply(status int, body string, h http.Header) *http.Response {
	if h == nil {
		h = http.Header{}
	}
	return &http.Response{StatusCode: status, Header: h, Body: io.NopCloser(strings.NewReader(body))}
}

func testClient(transport http.RoundTripper) *netguard.Client {
	c := netguard.New()
	c.Resolver = func(context.Context, string) ([]string, error) { return []string{"93.184.215.14"}, nil }
	c.Transport = transport
	return c
}

func TestFetch(t *testing.T) {
	var seen http.Header
	c := testClient(rt(func(r *http.Request) (*http.Response, error) {
		seen = r.Header
		if r.Header.Get("If-None-Match") == `"v1"` {
			return reply(304, "", nil), nil
		}
		return reply(200, rssWithContentEncoded, http.Header{"Etag": {`"v2"`}, "Last-Modified": {"Tue, 20 Oct 2026 08:00:00 GMT"}}), nil
	}))
	src := &RSSSource{HTTP: c}
	// netguard throttles per domain; the test does not need to wait for it.
	feed := &Feed{FeedURL: "https://example.com/feed", SiteURL: "https://example.com", ETag: `"v1"`, UserAgent: "UA/1", Cookie: "a=b"}
	res, err := src.Fetch(context.Background(), feed)
	if err != nil || !res.NotModified {
		t.Fatalf("304: %v %+v", err, res)
	}
	if seen.Get("User-Agent") != "UA/1" || seen.Get("Cookie") != "a=b" {
		t.Errorf("headers %v", seen)
	}
	feed.ETag = ""
	res, err = src.Fetch(context.Background(), feed)
	if err != nil || len(res.Entries) != 1 || res.ETag != `"v2"` || res.LastModified != "Tue, 20 Oct 2026 08:00:00 GMT" {
		t.Fatalf("200: %v %+v", err, res)
	}

	bad := &RSSSource{HTTP: testClient(rt(func(*http.Request) (*http.Response, error) { return reply(404, "", nil), nil }))}
	if _, err := bad.Fetch(context.Background(), feed); err == nil || !strings.Contains(err.Error(), "HTTP 404") {
		t.Errorf("404: %v", err)
	}
	priv := &RSSSource{HTTP: testClient(nil)}
	if _, err := priv.Fetch(context.Background(), &Feed{FeedURL: "http://127.0.0.1/feed"}); err == nil {
		t.Error("loopback fetched")
	}
}

func hashOf(s string) string { return feedkit.ContentHash(s) }

func TestPlainTitleDecodesTwiceEscapedEntities(t *testing.T) {
	cases := map[string]string{
		"  &#8216;Kabinet valt&#8217; ": "‘Kabinet valt’",
		"Tom &amp; Jerry":               "Tom & Jerry",
		"AT&T buys a thing":             "AT&T buys a thing",
		"Plain title":                   "Plain title",
		"&lt;b&gt; is not markup here":  "<b> is not markup here",
	}
	for in, want := range cases {
		if got := plainTitle(in); got != want {
			t.Errorf("plainTitle(%q) = %q, want %q", in, got, want)
		}
	}
}
