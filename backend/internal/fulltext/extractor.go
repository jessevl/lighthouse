// @file extractor.go
// @description The full-text extractor: feeds.Extractor for the "always" crawl and GET /v1/entries/:id/fetch-content. It fetches a story's page (site cookies, consent walls, bot walls, the NRC sign-in, archive.today) and pulls the article out of it (per-feed rules, predefined rules, Readability, broad selectors), cleaned for the reader.
// Used by: internal/server (assigned to feeds.Service.Extractor).
//
// Every request goes through netguard.Client: SafeFetch for the story's own address (name and resolved-address
// checks on every redirect hop, per-domain pacing, capped reads), ThrottledFetch only for the fixed NRC login
// hosts. Nothing here reads a page without a size cap.
package fulltext

import (
	"context"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"lighthouse/internal/feeds"
	"lighthouse/internal/htmlx"
	"lighthouse/internal/netguard"
)

// Settings is what the extractor reads from the settings store (settings.Service satisfies it).
type Settings interface {
	// String reads a system setting; a secret comes back in clear.
	String(key string) string
	// ModuleEnabled reports whether modules.<name>.enabled is true.
	ModuleEnabled(name string) bool
}

// Extractor implements feeds.Extractor. Create it with New.
type Extractor struct {
	HTTP     *netguard.Client
	Settings Settings
	Log      *slog.Logger
	// Now is the clock for the NRC session and the archive.today rest times (tests set it).
	Now func() time.Time

	nrc     nrcSession
	archive archiveMirrors
	mu      sync.Mutex
	nrcMu   sync.Mutex
}

var _ feeds.Extractor = (*Extractor)(nil)

// New returns an Extractor on the shared outbound client.
func New(client *netguard.Client, st Settings, log *slog.Logger) *Extractor {
	if log == nil {
		log = slog.Default()
	}
	return &Extractor{HTTP: client, Settings: st, Log: log, Now: time.Now}
}

func (e *Extractor) now() time.Time {
	if e.Now != nil {
		return e.Now()
	}
	return time.Now()
}

// Result is everything an extraction found; feeds.Extracted keeps the part the app stores.
type Result struct {
	Title, Content, Author, Excerpt, SiteName, ImageURL string
}

// Extract implements feeds.Extractor: (nil, nil) when the page gave no article.
func (e *Extractor) Extract(ctx context.Context, pageURL string, opts feeds.ExtractOptions) (*feeds.Extracted, error) {
	r, err := e.ExtractResult(ctx, pageURL, opts)
	if err != nil || r == nil || r.Content == "" {
		return nil, err
	}
	return &feeds.Extracted{Content: r.Content, ImageURL: r.ImageURL, Title: r.Title, SiteName: r.SiteName, Author: r.Author}, nil
}

// ExtractResult is Extract with the whole result. With ContentSource archive_today (and the module on) the newest
// snapshot is read first; the site is fetched when there is none or it holds only a teaser, and the snapshot's text
// is kept if the site gives nothing.
func (e *Extractor) ExtractResult(ctx context.Context, pageURL string, opts feeds.ExtractOptions) (res *Result, err error) {
	if pageURL == "" {
		return nil, nil
	}
	// The article parsers walk untrusted markup; a bug in one must cost this entry, not the process.
	defer func() {
		if p := recover(); p != nil {
			res, err = nil, fmt.Errorf("extracting %s: panic: %v", pageURL, p)
		}
	}()
	if opts.ContentSource == "archive_today" && e.Settings != nil && e.Settings.ModuleEnabled("archive_today") {
		archived := e.fromArchiveToday(ctx, pageURL, opts)
		if archived != nil && htmlx.HasFullArticleText(archived.Content) {
			return archived, nil
		}
		site, err := e.fromSite(ctx, pageURL, opts)
		if site != nil {
			return site, nil
		}
		if archived != nil {
			return archived, nil
		}
		return nil, err
	}
	return e.fromSite(ctx, pageURL, opts)
}

func (e *Extractor) fromSite(ctx context.Context, pageURL string, opts feeds.ExtractOptions) (*Result, error) {
	page, finalURL, err := e.fetchPage(ctx, pageURL, opts)
	if err != nil {
		e.Log.Debug("Content extraction fetch failed", "url", pageURL, "error", err)
		return nil, err
	}
	return extractFromHTML(page, finalURL, opts.ScraperRules, e.Log), nil
}
