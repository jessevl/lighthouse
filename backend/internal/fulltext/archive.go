// @file archive.go
// @description archive.today as a second source of full text, for feeds whose own pages the server cannot read. Only snapshots that already exist are read: /newest/<url> answers 404 when there is none, and Lighthouse never asks archive.today to make one (that needs a captcha). The mirrors share one archive, so a 404 from any is the answer for all; a mirror that is down, rate-limits (429) or shows a captcha page rests for 5 minutes and the next is asked. unwrapSnapshot is pure: it keeps the snapshot's #CONTENT, points links back at the publisher and pictures at their original address.
// Used by: extractor.go. Off unless modules.archive_today.enabled is on and the feed's content_source is archive_today.
package fulltext

import (
	"context"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"golang.org/x/net/html"

	"lighthouse/internal/feeds"
	"lighthouse/internal/netguard"
)

// ArchiveMirrors are the mirrors, in the order they are asked. The one that answered last goes first next time.
var ArchiveMirrors = []string{"archive.ph", "archive.today", "archive.is", "archive.li", "archive.vn", "archive.md", "archive.fo"}

const (
	mirrorRest    = 5 * time.Minute
	mirrorTimeout = 15 * time.Second
)

// archiveMirrors is which mirror answered last and which are resting.
type archiveMirrors struct {
	preferred string
	resting   map[string]time.Time
}

// ResetArchiveMirrors forgets which mirrors failed and which answered (tests).
func (e *Extractor) ResetArchiveMirrors() {
	e.mu.Lock()
	e.archive = archiveMirrors{}
	e.mu.Unlock()
}

func (e *Extractor) mirrorOrder() []string {
	e.mu.Lock()
	defer e.mu.Unlock()
	pref := e.archive.preferred
	if pref == "" {
		pref = ArchiveMirrors[0]
	}
	now := e.now()
	order := []string{pref}
	for _, m := range ArchiveMirrors {
		if m != pref {
			order = append(order, m)
		}
	}
	out := order[:0]
	for _, m := range order {
		if !e.archive.resting[m].After(now) {
			out = append(out, m)
		}
	}
	return out
}

func (e *Extractor) mirrorAnswered(m string) {
	e.mu.Lock()
	e.archive.preferred = m
	e.mu.Unlock()
}

func (e *Extractor) mirrorFailed(m string) {
	e.mu.Lock()
	if e.archive.resting == nil {
		e.archive.resting = map[string]time.Time{}
	}
	e.archive.resting[m] = e.now().Add(mirrorRest)
	e.mu.Unlock()
}

func isMirrorHost(host string) bool {
	host = strings.TrimPrefix(strings.ToLower(host), "www.")
	for _, m := range ArchiveMirrors {
		if m == host {
			return true
		}
	}
	return false
}

var contentIDRe = regexp.MustCompile(`\bid=["']?CONTENT\b`)

// looksLikeSnapshot: a snapshot page holds the archived page in #CONTENT; a captcha or error page does not.
func looksLikeSnapshot(page string) bool { return contentIDRe.MatchString(page) }

// snapshot is the newest copy of a page.
type snapshot struct{ html, url string }

// fetchSnapshot returns the newest snapshot of articleURL, or nil when there is none or no mirror answered.
func (e *Extractor) fetchSnapshot(ctx context.Context, articleURL string) *snapshot {
	u, err := url.Parse(articleURL)
	if err != nil {
		return nil
	}
	u.Fragment = ""
	target := u.String()

	mirrors := e.mirrorOrder()
	if len(mirrors) == 0 {
		e.Log.Debug("archive.today: every mirror is resting", "url", target)
		return nil
	}
	for _, mirror := range mirrors {
		lookup := "https://" + mirror + "/newest/" + target
		snap, status, err := e.askMirror(ctx, lookup)
		if ctx.Err() != nil {
			return nil
		}
		switch {
		case err == nil && snap != nil:
			e.mirrorAnswered(mirror)
			return snap
		case err == nil && status == http.StatusNotFound:
			e.mirrorAnswered(mirror)
			e.Log.Debug("archive.today: no snapshot", "url", target, "mirror", mirror)
			return nil
		default:
			e.mirrorFailed(mirror)
			e.Log.Debug("archive.today: mirror failed", "mirror", mirror, "url", target, "error", err)
		}
	}
	return nil
}

// askMirror makes one lookup. A snapshot comes back as (snap, 200, nil), a 404 as (nil, 404, nil); anything else
// is an error and the mirror rests.
func (e *Extractor) askMirror(ctx context.Context, lookup string) (*snapshot, int, error) {
	res, err := e.HTTP.SafeFetch(ctx, lookup, netguard.Request{Headers: netguard.HTMLFetchHeaders("", "", ""), Timeout: mirrorTimeout})
	if err != nil {
		return nil, 0, err
	}
	if res.StatusCode == http.StatusNotFound {
		drain(res)
		return nil, res.StatusCode, nil
	}
	if res.StatusCode < 200 || res.StatusCode > 299 {
		drain(res)
		return nil, res.StatusCode, &httpStatusError{res.StatusCode}
	}
	final := finalURL(res, lookup)
	page, err := readPage(res)
	if err != nil {
		return nil, 0, err
	}
	if !looksLikeSnapshot(page) {
		return nil, 0, errNotSnapshot
	}
	return &snapshot{html: page, url: final}, res.StatusCode, nil
}

type httpStatusError struct{ code int }

func (e *httpStatusError) Error() string { return "HTTP " + http.StatusText(e.code) }

var errNotSnapshot = &notSnapshotError{}

type notSnapshotError struct{}

func (*notSnapshotError) Error() string { return "not a snapshot page (a captcha?)" }

var originalRe = regexp.MustCompile(`^/o/[A-Za-z0-9]+/(https?://.+)$`)

// originalHref: https://archive.ph/o/AbCdE/https://site/page becomes https://site/page; anything else stays.
func originalHref(href string) string {
	u, err := url.Parse(href)
	if err != nil || !isMirrorHost(u.Hostname()) {
		return href
	}
	p := u.EscapedPath()
	if u.RawQuery != "" || strings.Contains(href, "?") {
		p += "?" + u.RawQuery
	}
	if u.Fragment != "" {
		p += "#" + u.Fragment
	}
	if m := originalRe.FindStringSubmatch(p); m != nil {
		return m[1]
	}
	return href
}

var (
	contentSel = mustSel(`#CONTENT`)
	anchorSel  = mustSel(`a[href]`)
	sourceSel  = mustSel(`picture source`)
)

// unwrapSnapshot returns the archived article as a page of its own: the snapshot's title and #CONTENT, links and
// pictures pointing at the publisher again. "" when page is not a snapshot.
func unwrapSnapshot(page, snapshotURL string) string {
	doc, err := html.Parse(strings.NewReader(page))
	if err != nil {
		return ""
	}
	content := contentSel.MatchFirst(doc)
	if content == nil {
		return ""
	}
	for _, a := range anchorSel.MatchAll(content) {
		href := attr(a, "href")
		if orig := originalHref(href); orig != href {
			setAttr(a, "href", orig)
		}
	}
	// archive.today renames srcset to old-srcset, so a <source> no longer offers anything.
	for _, s := range sourceSel.MatchAll(content) {
		remove(s)
	}
	for _, img := range imgSel.MatchAll(content) {
		// The parser lowercases attribute names: currentSourceUrl is currentsourceurl here.
		orig := attr(img, "currentsourceurl")
		src := attr(img, "src")
		switch {
		case strings.HasPrefix(strings.ToLower(orig), "http://") || strings.HasPrefix(strings.ToLower(orig), "https://"):
			setAttr(img, "src", orig)
		case src != "":
			if abs, err := resolveRef(snapshotURL, src); err == nil {
				setAttr(img, "src", abs)
			}
		}
		delAttr(img, "currentsourceurl", "old-src", "old-srcset", "srcset", "sizes")
	}
	title := ""
	if t := titleSel.MatchFirst(doc); t != nil {
		title = textContent(t)
	}
	return "<!DOCTYPE html><html><head><title>" + escapeTitle(title) + "</title></head><body>" + innerHTML(content) + "</body></html>"
}

func escapeTitle(s string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;").Replace(s)
}

// fromArchiveToday extracts from the newest snapshot; nil when there is none. Only the feed's own scraper rules
// apply (the host is the mirror's, so no predefined rule matches).
func (e *Extractor) fromArchiveToday(ctx context.Context, pageURL string, opts feeds.ExtractOptions) *Result {
	snap := e.fetchSnapshot(ctx, pageURL)
	if snap == nil {
		return nil
	}
	page := unwrapSnapshot(snap.html, snap.url)
	if page == "" {
		return nil
	}
	r := extractFromHTML(page, snap.url, opts.ScraperRules, e.Log)
	if r != nil {
		e.Log.Debug("Content from archive.today", "url", pageURL, "snapshot", snap.url, "length", len(r.Content))
	}
	return r
}
