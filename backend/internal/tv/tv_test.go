// @file tv_test.go
// @description The lineup keeps only official streams in the wanted language, best first, and the service serves it,
// drops streams that do not answer, leaves out a channel with none, and keeps the last lineup when a refresh fails;
// the guide reads the programmes of the picks' channels from their XMLTV files, as they arrive; rebuilds ask whether
// a file changed and read only what did; answers are gzipped, tagged and revalidated.
package tv

import (
	"bytes"
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"testing/iotest"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"

	"lighthouse/internal/netguard"
	"lighthouse/internal/outside"
)

const streamsJSON = `[
 {"channel":"Docs.uk","feed":null,"url":"https://a1.amagi.tv/docs/720.m3u8","quality":"720p","labels":[]},
 {"channel":"Docs.uk","feed":null,"url":"https://a2.amagi.tv/docs/1080.m3u8","quality":"1080p","labels":[]},
 {"channel":"Docs.uk","feed":null,"url":"http://203.0.113.9:8080/DOCS/index.m3u8","quality":"1080p","labels":[]},
 {"channel":"Docs.uk","feed":null,"url":"https://a3.amagi.tv/geo.m3u8","quality":"1080p","labels":["Geo-blocked"]},
 {"channel":"Docs.uk","feed":null,"url":"https://a4.amagi.tv/ua.m3u8","quality":"1080p","labels":[],"user_agent":"Mozilla/5.0"},
 {"channel":"News.fr","feed":"French","url":"https://live.news.example/fr.m3u8","quality":"1080p","labels":[]},
 {"channel":"News.fr","feed":"English","url":"https://live.news.example/en.m3u8","quality":"720p","labels":[]},
 {"channel":"Gone.uk","feed":null,"url":"https://pirate.example/gone.m3u8","quality":"720p","labels":[]},
 {"channel":null,"feed":null,"url":"https://a1.amagi.tv/x.m3u8","quality":null,"labels":[]}
]`

const feedsJSON = `[
 {"channel":"Docs.uk","id":"SD","is_main":true,"languages":["eng"]},
 {"channel":"News.fr","id":"French","is_main":true,"languages":["fra"]},
 {"channel":"News.fr","id":"English","is_main":false,"languages":["eng"]},
 {"channel":"Gone.uk","id":"SD","is_main":true,"languages":["eng"]}
]`

const logosJSON = `[
 {"channel":"Docs.uk","feed":null,"url":"https://img.example/docs-small.png","width":120,"format":"PNG"},
 {"channel":"Docs.uk","feed":null,"url":"https://img.example/docs.png","width":512,"format":"PNG"},
 {"channel":"Docs.uk","feed":null,"url":"https://img.example/docs.svg","width":1000,"format":"SVG"},
 {"channel":"News.fr","feed":"French","url":"https://img.example/fr.png","width":900,"format":"PNG"},
 {"channel":"News.fr","feed":"English","url":"https://img.example/en.png","width":300,"format":"PNG"}
]`

var testLineup = []Pick{
	{ID: "Docs.uk", Name: "Docs", Group: Nature, Hosts: hosts(`[a-z0-9.-]+\.amagi\.tv`)},
	{ID: "News.fr", Name: "News", Group: News, Hosts: hosts(`live\.news\.example`)},
	{ID: "Gone.uk", Name: "Gone", Group: Nature, Hosts: hosts(`official\.example`)},
}

func TestResolveKeepsOfficialStreamsInTheWantedLanguage(t *testing.T) {
	ix, err := parseIndex([]byte(streamsJSON), []byte(feedsJSON), []byte(logosJSON))
	if err != nil {
		t.Fatal(err)
	}
	got := Resolve(testLineup, ix)
	if len(got) != 2 {
		t.Fatalf("channels %+v", got)
	}
	docs, news := got[0], got[1]
	// Best quality first; the bare-address re-stream, the geo-blocked one and the one needing a user agent are out.
	if strings.Join(docs.Streams, " ") != "https://a2.amagi.tv/docs/1080.m3u8 https://a1.amagi.tv/docs/720.m3u8" || docs.Quality != "1080p" {
		t.Errorf("docs streams %v quality %q", docs.Streams, docs.Quality)
	}
	if docs.Logo != "https://img.example/docs.png" || docs.Language != "eng" {
		t.Errorf("docs logo %q language %q", docs.Logo, docs.Language)
	}
	// The English feed only, and its own logo.
	if strings.Join(news.Streams, " ") != "https://live.news.example/en.m3u8" || news.Logo != "https://img.example/en.png" {
		t.Errorf("news %+v", news)
	}
}

func TestTheCuratedLineupCompiles(t *testing.T) {
	seen := map[string]bool{}
	for _, p := range Lineup {
		if p.ID == "" || p.Name == "" || len(p.Hosts) == 0 || seen[p.ID] {
			t.Errorf("bad pick %+v", p)
		}
		seen[p.ID] = true
		if p.allows("http://" + "a.amagi.tv/x.m3u8") {
			t.Errorf("%s allows plain http", p.ID)
		}
	}
}

func newService(t *testing.T, fail *atomic.Bool) *Service {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if fail.Load() {
			http.Error(w, "down", http.StatusBadGateway)
			return
		}
		switch r.URL.Path {
		case "/streams.json":
			_, _ = w.Write([]byte(streamsJSON))
		case "/feeds.json":
			_, _ = w.Write([]byte(feedsJSON))
		case "/logos.json":
			_, _ = w.Write([]byte(logosJSON))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	g := netguard.New()
	g.AllowPrivate = func() bool { return true }
	c := outside.NewClient(g)
	c.Gap = func(string) time.Duration { return 0 }
	return &Service{Client: c, Host: srv.URL, Lineup: testLineup, Probe: func(_ context.Context, u string) bool {
		// The 1080p docs stream and every news stream are down.
		return !strings.Contains(u, "1080") && !strings.Contains(u, "news")
	}}
}

func TestServiceServesChannelsThatAnswer(t *testing.T) {
	var fail atomic.Bool
	s := newService(t, &fail)
	now := time.Date(2026, 11, 12, 9, 0, 0, 0, time.UTC)
	s.Now = func() time.Time { return now }
	l, err := s.Listing(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	// News answered nothing: it is left out altogether.
	if len(l.Channels) != 1 || l.CheckedAt != now.UnixMilli() {
		t.Fatalf("listing %+v", l)
	}
	if docs := l.Channels[0]; docs.ID != "Docs.uk" || strings.Join(docs.Streams, " ") != "https://a1.amagi.tv/docs/720.m3u8" {
		t.Errorf("docs %+v", docs)
	}

	// Old and the index down: the last lineup is served, and stays after the failed refresh.
	fail.Store(true)
	now = now.Add(13 * time.Hour)
	again, err := s.Listing(t.Context())
	if err != nil || again.CheckedAt != l.CheckedAt {
		t.Fatalf("stale listing %v %v", again, err)
	}
	time.Sleep(200 * time.Millisecond)
	if kept, _ := s.Listing(t.Context()); kept == nil || kept.CheckedAt != l.CheckedAt {
		t.Errorf("the failed refresh dropped the lineup")
	}
}

func TestServiceWithoutALineupIsUnavailable(t *testing.T) {
	var fail atomic.Bool
	fail.Store(true)
	s := newService(t, &fail)
	if _, err := s.Listing(t.Context()); !errors.Is(err, ErrUnavailable) {
		t.Errorf("err %v", err)
	}
}

const xmltvBody = `<?xml version="1.0" encoding="UTF-8"?>
<tv>
 <channel id="GB1"><display-name>Docs</display-name><icon src="https://img.example/docs-guide.png"/></channel>
 <channel id="OTHER"><display-name>Other</display-name><icon src="https://img.example/other.png"/></channel>
 <programme channel="GB1" start="20261112080000 +0000" stop="20261112083000 +0000"><title>Long gone</title></programme>
 <programme channel="GB1" start="20261112093000 +0000" stop="20261112103000 +0000"><title>Next up</title><desc>Then this.</desc></programme>
 <programme channel="GB1" start="20261112083000 +0000" stop="20261112093000 +0000"><title>On now &amp; live</title><sub-title>Part 2</sub-title><desc>Whales.</desc><icon src="https://img.example/whale.jpg"/><category>Nature</category><episode-num system="onscreen">S1 E2</episode-num></programme>
 <programme channel="OTHER" start="20261112083000 +0000" stop="20261112093000 +0000"><title>Not ours</title></programme>
 <programme channel="GB1" start="20261114083000 +0000" stop="20261114093000 +0000"><title>Too far ahead</title></programme>
</tv>`

func TestParseXMLTVKeepsTheWantedChannelsAroundNow(t *testing.T) {
	now := time.Date(2026, 11, 12, 9, 0, 0, 0, time.UTC)
	var gz bytes.Buffer
	w := gzip.NewWriter(&gz)
	_, _ = w.Write([]byte(xmltvBody))
	_ = w.Close()
	for name, body := range map[string][]byte{"plain": []byte(xmltvBody), "gzipped": gz.Bytes()} {
		got, err := parseXMLTV(body, map[string]string{"GB1": "Docs.uk"}, now)
		if err != nil {
			t.Fatal(name, err)
		}
		list := got["Docs.uk"]
		if len(got) != 1 || len(list) != 2 {
			t.Fatalf("%s: %+v", name, got)
		}
		on := list[0]
		if on.Title != "On now & live" || on.Subtitle != "Part 2" || on.Description != "Whales." || on.Image != "https://img.example/whale.jpg" || on.Category != "Nature" || on.Episode != "S1 E2" {
			t.Errorf("%s: on now %+v", name, on)
		}
		if on.Start != time.Date(2026, 11, 12, 8, 30, 0, 0, time.UTC).UnixMilli() || list[1].Title != "Next up" {
			t.Errorf("%s: order %+v", name, list)
		}
	}
}

func TestServiceGuideReadsThePicksFiles(t *testing.T) {
	var asked atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked.Add(1)
		if r.URL.Path != "/SamsungTVPlus/gb.xml.gz" {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write([]byte(xmltvBody))
	}))
	t.Cleanup(srv.Close)
	var fail atomic.Bool
	s := newService(t, &fail)
	s.GuideHost = srv.URL
	s.Now = func() time.Time { return time.Date(2026, 11, 12, 9, 0, 0, 0, time.UTC) }
	s.Lineup = []Pick{
		{ID: "Docs.uk", Name: "Docs", Group: Nature, Guide: "SamsungTVPlus/gb#GB1"},
		{ID: "News.fr", Name: "News", Group: News, Guide: "Missing/file#X"},
		{ID: "Plain.uk", Name: "Plain", Group: Nature},
	}
	g, err := s.Guide(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if g.Logos["Docs.uk"] != "https://img.example/docs-guide.png" || len(g.Logos) != 1 {
		t.Errorf("logos %v", g.Logos)
	}
	if len(g.Programmes["Docs.uk"]) != 2 || len(g.Programmes) != 1 || asked.Load() != 2 {
		t.Errorf("guide %+v, %d files asked", g, asked.Load())
	}
}

func TestReadXMLTVSkipsOtherChannelsAcrossChunkBoundaries(t *testing.T) {
	now := time.Date(2026, 11, 12, 9, 0, 0, 0, time.UTC)
	body := `<tv><programmes-note/>` + xmltvBody[strings.Index(xmltvBody, "<tv>")+4:]
	body = strings.Replace(body, `<programme channel="GB1" start="20261112093000 +0000"`, "<programme\n  start=\"20261112093000 +0000\" channel='GB1'", 1)
	body = strings.Replace(body, `</tv>`, `<programme channel="A&amp;B" start="20261112083000 +0000" stop="20261112093000 +0000"><title>Escaped id</title></programme></tv>`, 1)
	// One byte at a time: every element and attribute is cut across reads.
	got, err := ReadXMLTV(iotest.OneByteReader(strings.NewReader(body)), map[string]string{"GB1": "Docs.uk", "A&B": "Amp.uk"}, now)
	if err != nil {
		t.Fatal(err)
	}
	if list := got.Programmes["Docs.uk"]; len(list) != 2 || list[0].Title != "On now & live" || list[1].Title != "Next up" {
		t.Errorf("docs %+v", list)
	}
	if list := got.Programmes["Amp.uk"]; len(list) != 1 || list[0].Title != "Escaped id" {
		t.Errorf("escaped id %+v", got)
	}
	if len(got.Programmes) != 2 {
		t.Errorf("channels %v", got.Programmes)
	}
}

// stubIndex serves the index and a guide file with ETags, answering 304 when asked with the current one, and counts
// the full answers.
func stubIndex(t *testing.T, version *atomic.Int32, full *atomic.Int32) string {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		etag := fmt.Sprintf(`"v%d"`, version.Load())
		if r.Header.Get("If-None-Match") == etag {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("ETag", etag)
		full.Add(1)
		switch r.URL.Path {
		case "/streams.json":
			_, _ = w.Write([]byte(streamsJSON))
		case "/feeds.json":
			_, _ = w.Write([]byte(feedsJSON))
		case "/logos.json":
			_, _ = w.Write([]byte(logosJSON))
		case "/SamsungTVPlus/gb.xml.gz":
			_, _ = w.Write([]byte(xmltvBody))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return srv.URL
}

func TestRebuildsAskWhetherTheFilesChanged(t *testing.T) {
	var version, full atomic.Int32
	var fail atomic.Bool
	s := newService(t, &fail)
	s.Host = stubIndex(t, &version, &full)
	s.GuideHost = s.Host
	s.Lineup = append([]Pick{}, testLineup...)
	s.Lineup[0].Guide = "SamsungTVPlus/gb#GB1"
	now := time.Date(2026, 11, 12, 9, 0, 0, 0, time.UTC)
	s.Now = func() time.Time { return now }

	first, err := s.buildListing(t.Context())
	if err != nil || len(first.Channels) != 1 || full.Load() != 3 {
		t.Fatalf("first %+v %v, %d read", first, err, full.Load())
	}
	// Only the lineup's channels are kept of each file (the row without a channel goes).
	if len(s.streams.rows) != 8 || len(s.feeds.rows) != 4 {
		t.Errorf("kept %d streams, %d feeds", len(s.streams.rows), len(s.feeds.rows))
	}
	// Unchanged: nothing is downloaded, and the same channels come out.
	again, err := s.buildListing(t.Context())
	if err != nil || full.Load() != 3 || len(again.Channels) != 1 || again.Channels[0].Streams[0] != first.Channels[0].Streams[0] {
		t.Fatalf("unchanged %+v %v, %d read", again, err, full.Load())
	}
	// Changed: read again.
	version.Add(1)
	if _, err := s.buildListing(t.Context()); err != nil || full.Load() != 6 {
		t.Fatalf("changed: %v, %d read", err, full.Load())
	}

	g1, err := s.buildGuide(t.Context())
	if err != nil || len(g1.Programmes["Docs.uk"]) != 2 || full.Load() != 7 {
		t.Fatalf("guide %+v %v, %d read", g1, err, full.Load())
	}
	now = now.Add(4 * time.Hour)
	g2, err := s.buildGuide(t.Context())
	if err != nil || full.Load() != 7 {
		t.Fatalf("guide unchanged: %v, %d read", err, full.Load())
	}
	// The same file, four hours on: what has ended is gone.
	if len(g2.Programmes) != 0 {
		t.Errorf("ended programmes kept: %+v", g2.Programmes)
	}
}

func TestTheServedGuideReachesTwelveHoursAhead(t *testing.T) {
	now := time.Date(2026, 11, 12, 9, 0, 0, 0, time.UTC)
	body := strings.Replace(xmltvBody, `</tv>`, `<programme channel="GB1" start="20261112200000 +0000" stop="20261112210000 +0000"><title>Tonight</title></programme><programme channel="GB1" start="20261113000000 +0000" stop="20261113010000 +0000"><title>After midnight</title></programme></tv>`, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(body)) }))
	t.Cleanup(srv.Close)
	var fail atomic.Bool
	s := newService(t, &fail)
	s.GuideHost = srv.URL
	s.Now = func() time.Time { return now }
	s.Lineup = []Pick{{ID: "Docs.uk", Name: "Docs", Group: Nature, Guide: "SamsungTVPlus/gb#GB1"}}
	g, err := s.buildGuide(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	var titles []string
	for _, p := range g.Programmes["Docs.uk"] {
		titles = append(titles, p.Title)
	}
	if strings.Join(titles, ", ") != "On now & live, Next up, Tonight" {
		t.Errorf("served %v", titles)
	}
}

func TestAGuideTooOldWaitsForTheNewOne(t *testing.T) {
	var k keeper[Guide]
	now := time.Date(2026, 11, 12, 9, 0, 0, 0, time.UTC)
	made := 0
	build := func(context.Context) (*Guide, error) { made++; return &Guide{CheckedAt: int64(made)}, nil }
	if g, _ := k.get(t.Context(), now, guideEvery, guideUsable, build); g.CheckedAt != 1 {
		t.Fatalf("first %+v", g)
	}
	// Old but usable: the kept one now, a new one beside it.
	if g, _ := k.get(t.Context(), now.Add(5*time.Hour), guideEvery, guideUsable, build); g.CheckedAt != 1 {
		t.Errorf("stale %+v", g)
	}
	time.Sleep(50 * time.Millisecond)
	// Too old to show anything: the request waits for the new one.
	if g, _ := k.get(t.Context(), now.Add(20*time.Hour), guideEvery, guideUsable, build); g.CheckedAt != 3 {
		t.Errorf("too old %+v", g)
	}
}

func TestAnswersAreGzippedTaggedAndRevalidated(t *testing.T) {
	var k packer
	v := &Guide{Programmes: map[string][]Programme{"Docs.uk": {{Start: 1, Stop: 2, Title: strings.Repeat("Whales ", 200)}}}}
	p, err := k.get(v)
	if err != nil {
		t.Fatal(err)
	}
	if again, _ := k.get(v); again != p {
		t.Error("packed twice for the same value")
	}
	send := func(headers map[string]string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/v1/tv/guide", nil)
		for h, val := range headers {
			req.Header.Set(h, val)
		}
		if err := p.send(&core.RequestEvent{Event: router.Event{Response: rec, Request: req}}); err != nil {
			t.Fatal(err)
		}
		return rec
	}
	rec := send(map[string]string{"Accept-Encoding": "br, gzip"})
	if rec.Code != 200 || rec.Header().Get("Content-Encoding") != "gzip" || rec.Body.Len() >= len(p.raw) || rec.Header().Get("ETag") == "" {
		t.Fatalf("gzip: %d %v %d bytes", rec.Code, rec.Header(), rec.Body.Len())
	}
	zr, err := gzip.NewReader(rec.Body)
	if err != nil {
		t.Fatal(err)
	}
	if raw, _ := io.ReadAll(zr); !bytes.Equal(raw, p.raw) {
		t.Error("the gzipped copy differs")
	}
	if rec := send(nil); rec.Header().Get("Content-Encoding") != "" || !bytes.Equal(rec.Body.Bytes(), p.raw) {
		t.Errorf("plain: %v", rec.Header())
	}
	if rec := send(map[string]string{"If-None-Match": p.etag, "Accept-Encoding": "gzip"}); rec.Code != http.StatusNotModified || rec.Body.Len() != 0 {
		t.Errorf("revalidated: %d", rec.Code)
	}
	if rec := send(map[string]string{"Accept-Encoding": "gzip;q=0"}); rec.Header().Get("Content-Encoding") != "" {
		t.Error("gzip refused but sent")
	}
}

func TestPicksOnAServicePlayThroughItsRedirectOnly(t *testing.T) {
	var stream atomic.Value
	stream.Store("https://d1abc23.cloudfront.net/fire/playlist.m3u8")
	jump := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/stvp-GB1":
			http.Redirect(w, r, stream.Load().(string), http.StatusFound)
		case "/rok-R1.m3u8":
			http.Redirect(w, r, "https://pirate.example/r1.m3u8", http.StatusFound)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(jump.Close)
	var fail atomic.Bool
	s := newService(t, &fail)
	s.JumpHost = jump.URL
	s.Probe = func(context.Context, string) bool { return true }
	s.Lineup = []Pick{
		{ID: "Fire", Name: "Fireplace", Group: Cosy, Hosts: samsung, Via: "SamsungTVPlus/gb#GB1"},
		{ID: "Roku1", Name: "Elsewhere", Group: Cosy, Hosts: roku, Via: "Roku/all#R1"},
		{ID: "Pluto1", Name: "Pluto", Group: Cosy, Hosts: samsung, Via: "PlutoTV/us#P1"},
	}
	l, err := s.buildListing(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	// The redirect to a host that is not the service's own is refused; a service without a redirect name is not asked.
	if len(l.Channels) != 1 || l.Channels[0].ID != "Fire" || strings.Join(l.Channels[0].Streams, " ") != "https://d1abc23.cloudfront.net/fire/playlist.m3u8" || l.Channels[0].Language != "eng" {
		t.Fatalf("channels %+v", l.Channels)
	}
	if (Pick{Via: "Roku/all#R1"}).guideRef() != "Roku/all#R1" || (Pick{Guide: "A/b#c", Via: "Roku/all#R1"}).guideRef() != "A/b#c" {
		t.Error("guide ref")
	}
}

func TestAStreamPlaysOnlyWhenItsSegmentsDoAndItIsNotEncrypted(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/ok/master.m3u8", "/refused/master.m3u8", "/locked/master.m3u8":
			_, _ = w.Write([]byte("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,CODECS=\"hvc1.1.4.L120.B0,mp4a.40.2\"\nlow/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2,CODECS=\"avc1.640029,mp4a.40.2\"\nhigh/index.m3u8\n"))
		case "/ok/low/index.m3u8", "/refused/low/index.m3u8":
			_, _ = w.Write([]byte("#EXTM3U\n#EXTINF:6,\nseg1.ts\n#EXTINF:6,\nseg2.ts\n"))
		case "/locked/low/index.m3u8":
			_, _ = w.Write([]byte("#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"key\"\n#EXTINF:6,\nseg1.ts\n"))
		case "/ok/low/seg2.ts":
			if r.Header.Get("Range") == "" {
				t.Error("the segment is asked for whole")
			}
			w.WriteHeader(http.StatusPartialContent)
			_, _ = w.Write([]byte{0x47})
		case "/refused/low/seg2.ts":
			http.Error(w, "not here", http.StatusForbidden)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	var fail atomic.Bool
	s := newService(t, &fail)
	if ok, codecs := s.answers(t.Context(), srv.URL+"/ok/master.m3u8"); !ok || codecs != "hvc1.1.4.L120.B0,mp4a.40.2" {
		t.Errorf("ok: %v %q", ok, codecs)
	}
	if ok, _ := s.answers(t.Context(), srv.URL+"/refused/master.m3u8"); ok {
		t.Error("a stream whose segments are refused plays")
	}
	if ok, _ := s.answers(t.Context(), srv.URL+"/locked/master.m3u8"); ok {
		t.Error("an encrypted stream plays")
	}
	if ok, _ := s.answers(t.Context(), srv.URL+"/missing.m3u8"); ok {
		t.Error("a missing playlist plays")
	}
}

// parseIndex reads the three files whole (the service reads them as they arrive with ReadRows).
func parseIndex(streams, feeds, logos []byte) (Index, error) {
	var ix Index
	var err error
	if ix.Streams, err = ReadRows[IndexStream](bytes.NewReader(streams), nil); err != nil {
		return ix, err
	}
	if ix.Feeds, err = ReadRows[IndexFeed](bytes.NewReader(feeds), nil); err != nil {
		return ix, err
	}
	if ix.Logos, err = ReadRows[IndexLogo](bytes.NewReader(logos), nil); err != nil {
		return ix, err
	}
	return ix, nil
}

// parseXMLTV is ReadXMLTV on a whole document, its programmes only.
func parseXMLTV(body []byte, wanted map[string]string, now time.Time) (map[string][]Programme, error) {
	l, err := ReadXMLTV(bytes.NewReader(body), wanted, now)
	if err != nil {
		return nil, err
	}
	return l.Programmes, nil
}
