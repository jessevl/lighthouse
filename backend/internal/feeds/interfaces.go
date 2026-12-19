// @file interfaces.go
// @description The two seams other packages fill: the full-text Extractor and the MediaIngester (Listen and Watch rules). The defaults do nothing, so feeds, entries and the scheduler work without either.
// Used by: Service (scheduler, upsert, the fetch-content route); internal/fulltext and internal/media implement them. See docs/architecture.md, "Full text and media".
//
// Both are called from code that already holds the user and the feed; neither may write outside the rows it is
// given a reason to touch, and neither is called with a request context that could cancel half a write (the ingester
// gets the refresh's context, which ends when the 30 s per-feed limit does).
package feeds

import (
	"context"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// ExtractOptions are the per-feed settings an extraction reads (Feed settings in the app).
type ExtractOptions struct {
	ScraperRules  string
	UserAgent     string
	Cookie        string
	ContentSource string // "site" or "archive_today"
}

// Extracted is the article an extractor found.
type Extracted struct {
	// Content is the article as HTML, already sanitised.
	Content string
	// ImageURL is the lead picture, used when the entry has none.
	ImageURL string
	// Title, SiteName and Author are what the page says about itself; only the save-a-link route reads them.
	Title, SiteName, Author string
}

// Extractor fetches a page and extracts its article. It is used by the "always" crawl (new entries of a feed whose
// content_fetch_policy is always, one at a time with a pause between them) and by GET /v1/entries/:id/fetch-content.
// It must fetch only through netguard.Client.SafeFetch. Extract returns (nil, nil) when the page gave no article;
// an error is logged by the caller and the entry keeps its feed text. The default returns (nil, nil) for everything.
type Extractor interface {
	Extract(ctx context.Context, pageURL string, opts ExtractOptions) (*Extracted, error)
}

// NoopExtractor never finds an article.
type NoopExtractor struct{}

// Extract implements Extractor.
func (NoopExtractor) Extract(context.Context, string, ExtractOptions) (*Extracted, error) {
	return nil, nil
}

// Arrival is the decision for one new entry of a show or channel.
type Arrival struct {
	// State is media_state: new, queued, skipped, library or held.
	State string
	// Queue is the queue to append the entry to after it is stored: "up_next", "watch_later" or "" for none.
	Queue string
}

// StoredEntry is a new entry after the insert.
type StoredEntry struct {
	ID          string
	Hash        string
	PublishedAt time.Time
	Arrival     Arrival
}

// MediaIngester holds the Listen and Watch rules of ingestion.
// The scheduler calls it around the generic ingest, in this order for one refresh:
//
//	PrepareFetch   before storing: kind detection (a feed becomes a show or channel), channel artwork, the YouTube
//	               probe of new channel entries (Shorts become Removed, live streams get media_meta.live)
//	PlanArrivals   inside the insert transaction: the arrival rule for the new entries of a show or channel
//	AfterInsert    in the same transaction: queue appends (play order), the spent first-fetch `start`
//	FillStored     for an entry that already exists: duration and media_meta that predate them
//	Reprobe        after storing, for channels: held entries (live, premieres) probed again
//
// and Sweep from the retention cleanup (New entries older than 14 days go to the library, one media_sweeps row per
// user). The default no-op leaves feeds as articles, stores media_state "" and arrived_at 0, and sweeps nothing.
type MediaIngester interface {
	PrepareFetch(ctx context.Context, app core.App, feed *Feed, result *FetchResult) ([]NewEntry, error)
	// PlanArrivals returns the decision for each of fresh, keyed by NewEntry.Hash; a missing hash means no
	// media_state. It is only asked for feeds whose kind is show or channel.
	PlanArrivals(app core.App, feed *Feed, fresh []NewEntry) (map[string]Arrival, error)
	AfterInsert(app core.App, feed *Feed, stored []StoredEntry) error
	FillStored(app core.App, entryID string, existingDuration int, existingMeta string, entry NewEntry) error
	Reprobe(ctx context.Context, app core.App, feed *Feed) error
	Sweep(app core.App, now time.Time) (int, error)
}

// NoopMedia is the default MediaIngester.
type NoopMedia struct{}

// PrepareFetch implements MediaIngester.
func (NoopMedia) PrepareFetch(_ context.Context, _ core.App, _ *Feed, r *FetchResult) ([]NewEntry, error) {
	return r.Entries, nil
}

// PlanArrivals implements MediaIngester.
func (NoopMedia) PlanArrivals(core.App, *Feed, []NewEntry) (map[string]Arrival, error) {
	return nil, nil
}

// AfterInsert implements MediaIngester.
func (NoopMedia) AfterInsert(core.App, *Feed, []StoredEntry) error { return nil }

// FillStored implements MediaIngester.
func (NoopMedia) FillStored(core.App, string, int, string, NewEntry) error { return nil }

// Reprobe implements MediaIngester.
func (NoopMedia) Reprobe(context.Context, core.App, *Feed) error { return nil }

// Sweep implements MediaIngester.
func (NoopMedia) Sweep(core.App, time.Time) (int, error) { return 0, nil }
