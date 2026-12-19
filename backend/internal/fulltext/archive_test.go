// @file archive_test.go
// @description Tests of a snapshot page becomes the publisher's article again, the mirrors are asked in turn (a 404 is the answer for all of them, a 429 or a captcha moves on, a failed mirror rests for five minutes), and the extractor reads the snapshot only for a feed that asks for it with the module on. No network: the fake web serves the fixture.
// Used by: go test.
package fulltext

import (
	"context"
	"reflect"
	"strings"
	"testing"
	"time"

	"lighthouse/internal/feeds"
)

const (
	article     = "https://www.example-times.com/2026/11/05/world/harbour-lights.html"
	snapshotURL = "https://archive.ph/20261105052941/" + article
)

func contains(t *testing.T, got, sub string) {
	t.Helper()
	if !strings.Contains(got, sub) {
		t.Errorf("missing %q in:\n%s", sub, got)
	}
}

func lacks(t *testing.T, got, sub string) {
	t.Helper()
	if strings.Contains(got, sub) {
		t.Errorf("unexpected %q in:\n%s", sub, got)
	}
}

func TestUnwrapSnapshotKeepsTheArchivedPage(t *testing.T) {
	p := unwrapSnapshot(fixture(t, "archive-today-snapshot.html"), snapshotURL)
	contains(t, p, "<title>The Harbour Lights Go Back On - The Example Times</title>")
	contains(t, p, "The first lamp came on")
	lacks(t, p, "webpage capture")
	lacks(t, p, "Buy me a coffee")
}

func TestUnwrapSnapshotPointsLinksAndPicturesBackAtThePublisher(t *testing.T) {
	p := unwrapSnapshot(fixture(t, "archive-today-snapshot.html"), snapshotURL)
	contains(t, p, `href="https://www.example-times.com/2026/10/01/world/port-budget.html"`)
	lacks(t, p, "/o/AbCdE/")
	contains(t, p, `src="https://static.example-times.com/images/harbour-jumbo.jpg"`)
	for _, bad := range []string{"currentsourceurl", "old-srcset", "<source"} {
		lacks(t, strings.ToLower(p), bad)
	}
}

func TestUnwrapSnapshotKeepsTheArchivedCopyOfAPictureWithoutAnOriginal(t *testing.T) {
	p := unwrapSnapshot(`<div id="CONTENT"><img src="/AbCdE/pic.avif" alt="x"></div>`, snapshotURL)
	contains(t, p, `src="https://archive.ph/AbCdE/pic.avif"`)
}

func TestUnwrapSnapshotRefusesACaptchaPage(t *testing.T) {
	if p := unwrapSnapshot(`<html><body><form id="captcha">Please complete the security check</form></body></html>`, snapshotURL); p != "" {
		t.Errorf("got %q", p)
	}
}

func TestAMirror404MeansNoSnapshotAndNoOtherMirrorIsAsked(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	web.status("archive.ph", 404)
	if s := e.fetchSnapshot(context.Background(), article); s != nil {
		t.Fatal("expected no snapshot")
	}
	reqs := web.requests()
	if len(reqs) != 1 || reqs[0].URL != "https://archive.ph/newest/"+article {
		t.Errorf("requests: %+v", reqs)
	}
}

func TestAMirrorThatLimitsOrShowsACaptchaIsPassedOverAndTheAnsweringOneGoesFirstNextTime(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	snap := fixture(t, "archive-today-snapshot.html")
	web.status("archive.ph", 429)
	web.host("archive.today", page("<html><body>captcha</body></html>"))
	web.host("archive.is", page(snap))
	found := e.fetchSnapshot(context.Background(), article+"#comments")
	if found == nil || !strings.Contains(found.html, `id="CONTENT"`) {
		t.Fatal("expected the snapshot")
	}
	if got := web.hosts(); !reflect.DeepEqual(got, []string{"archive.ph", "archive.today", "archive.is"}) {
		t.Errorf("hosts: %v", got)
	}
	if web.requests()[2].URL != "https://archive.is/newest/"+article {
		t.Errorf("fragment not dropped: %s", web.requests()[2].URL)
	}

	web.reset()
	e.fetchSnapshot(context.Background(), article)
	if got := web.hosts(); !reflect.DeepEqual(got, []string{"archive.is"}) {
		t.Errorf("second round asked %v", got)
	}
}

func TestMirrorsThatFailedAreLeftAloneForFiveMinutes(t *testing.T) {
	now := time.Date(2026, 11, 8, 12, 0, 0, 0, time.UTC)
	e, web := newTestExtractor(t, nil)
	e.Now = func() time.Time { return now }
	for _, m := range ArchiveMirrors {
		web.status(m, 503)
	}
	if e.fetchSnapshot(context.Background(), article) != nil || len(web.requests()) != 7 {
		t.Fatalf("first round: %d requests", len(web.requests()))
	}
	web.reset()
	web.host("archive.ph", page(fixture(t, "archive-today-snapshot.html")))
	if e.fetchSnapshot(context.Background(), article) != nil || len(web.requests()) != 0 {
		t.Fatalf("a resting mirror was asked: %v", web.hosts())
	}
	now = now.Add(5*time.Minute + time.Second)
	if e.fetchSnapshot(context.Background(), article) == nil {
		t.Error("after the rest the mirror should answer")
	}
}

func archiveOpts() feeds.ExtractOptions { return feeds.ExtractOptions{ContentSource: "archive_today"} }

func TestExtractReadsTheSnapshotAndNeverAsksTheSite(t *testing.T) {
	e, web := newTestExtractor(t, stubSettings{"modules.archive_today.enabled": "true"})
	web.host("archive.ph", page(fixture(t, "archive-today-snapshot.html")))
	web.status("www.example-times.com", 403)
	r, err := e.ExtractResult(context.Background(), article, archiveOpts())
	if err != nil || r == nil {
		t.Fatalf("result %v, err %v", r, err)
	}
	contains(t, r.Content, "The first lamp came on")
	contains(t, r.Content, "another fifty years")
	lacks(t, r.Content, "webpage capture")
	if r.ImageURL != "https://static.example-times.com/images/harbour-jumbo.jpg" {
		t.Errorf("image: %s", r.ImageURL)
	}
	if got := web.hosts(); !reflect.DeepEqual(got, []string{"archive.ph"}) {
		t.Errorf("hosts: %v", got)
	}
}

func TestExtractWithNoSnapshotReadsTheSite(t *testing.T) {
	e, web := newTestExtractor(t, stubSettings{"modules.archive_today.enabled": "true"})
	web.status("archive.ph", 404)
	web.host("www.example-times.com", page(strings.Replace(fixture(t, "archive-today-snapshot.html"), `id="CONTENT"`, `id="page"`, 1)))
	r, _ := e.ExtractResult(context.Background(), article, archiveOpts())
	if r == nil {
		t.Fatal("no result")
	}
	contains(t, r.Content, "The first lamp came on")
	if got := web.hosts(); !reflect.DeepEqual(got, []string{"archive.ph", "example-times.com"}) {
		t.Errorf("hosts: %v", got)
	}
}

func TestExtractWithTheModuleOffNeverAsksArchiveToday(t *testing.T) {
	e, web := newTestExtractor(t, stubSettings{})
	web.host("archive.ph", page(fixture(t, "archive-today-snapshot.html")))
	web.status("www.example-times.com", 403)
	r, _ := e.ExtractResult(context.Background(), article, archiveOpts())
	if r != nil {
		t.Error("expected no result")
	}
	for _, h := range web.hosts() {
		if h != "example-times.com" {
			t.Errorf("asked %s", h)
		}
	}
}

func TestAFeedOnItsOwnPagesNeverAsksArchiveToday(t *testing.T) {
	e, web := newTestExtractor(t, stubSettings{"modules.archive_today.enabled": "true"})
	web.host("archive.ph", page(fixture(t, "archive-today-snapshot.html")))
	web.status("www.example-times.com", 403)
	_, _ = e.ExtractResult(context.Background(), article, feeds.ExtractOptions{ContentSource: "site"})
	for _, h := range web.hosts() {
		if h == "archive.ph" {
			t.Error("archive.ph was asked")
		}
	}
}

func TestATeaserSnapshotFallsBackToTheSiteButKeepsTheSnapshotIfTheSiteFails(t *testing.T) {
	teaser := `<html><head><title>T</title></head><body><div id="CONTENT"><article><p>` + strings.Repeat("Teaser words here. ", 8) + `</p></article></div></body></html>`
	e, web := newTestExtractor(t, stubSettings{"modules.archive_today.enabled": "true"})
	web.host("archive.ph", page(teaser))
	web.status("www.example-times.com", 403)
	r, err := e.ExtractResult(context.Background(), article, archiveOpts())
	if err != nil || r == nil {
		t.Fatalf("result %v err %v", r, err)
	}
	contains(t, r.Content, "Teaser words")
	if got := web.hosts(); !reflect.DeepEqual(got, []string{"archive.ph", "example-times.com"}) {
		t.Errorf("hosts: %v", got)
	}
}
