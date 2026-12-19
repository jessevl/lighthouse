// @file scheduler.go
// @description The scheduler's work: a tick refreshes the feeds whose next_check_at has passed (scheduler.concurrency at a time), a refresh fetches, stores, schedules the next check adaptively (15 minutes after new entries, 60 normally, 360 after 7 quiet days) or backs off on error (15, 30, 60 ... minutes up to 1,440, failing_since set), and the retention cleanup prunes old entries.
// Used by: Service.Start, the feed routes (manual refresh), tests.
//
// Timestamps are the "YYYY-MM-DD HH:MM:SS" UTC text of datetime('now'); next_check_at "" means "never checked" and is
// due at once. published_at is the one ISO text column, so retention compares it with an ISO cutoff
// (feedkit.CutoffISO).
package feeds

import (
	"context"
	"errors"
	"math"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/htmlx"
)

const (
	feedTimeout = 30 * time.Second
	maxBatches  = 50
)

// Tick refreshes every due feed, in batches of scheduler.concurrency, until none is left. A second tick while one is
// running is skipped.
func (s *Service) Tick(ctx context.Context) {
	if !s.tickBusy.CompareAndSwap(false, true) {
		s.Log.Debug("[scheduler] Tick already in progress, skipping")
		return
	}
	defer s.tickBusy.Store(false)
	concurrency := settingInt(s.Settings, "scheduler.concurrency", 4)
	if concurrency < 1 {
		concurrency = 1
	}
	processed := 0
	for batch := 0; batch < maxBatches && ctx.Err() == nil; batch++ {
		var rows []dbx.NullStringMap
		err := s.App.DB().NewQuery(`SELECT * FROM feeds WHERE disabled = 0 AND user_id NOT IN (SELECT id FROM users WHERE disabled = 1) AND (next_check_at = '' OR next_check_at <= {:now}) ORDER BY next_check_at ASC LIMIT {:n}`).
			Bind(dbx.Params{"now": feedkit.SQLNow(), "n": concurrency}).All(&rows)
		if err != nil {
			s.Log.Error("Scheduler tick error", "error", err)
			return
		}
		if len(rows) == 0 {
			break
		}
		done := make(chan struct{}, len(rows))
		for _, r := range rows {
			feed := feedFromRow(r)
			go func() {
				defer func() { done <- struct{}{} }()
				defer func() {
					if p := recover(); p != nil {
						s.Log.Error("Feed refresh panicked", "feed_id", feed.ID, "panic", p)
					}
				}()
				s.Refresh(ctx, feed)
			}()
		}
		for range rows {
			<-done
		}
		processed += len(rows)
		if len(rows) < concurrency {
			break
		}
	}
	if processed > 0 {
		s.Log.Info("Tick complete", "processed", processed)
	}
}

// Refresh fetches one feed and stores the result, then schedules its next check or records the error. It never
// returns an error: a failed fetch is data on the feed row.
func (s *Service) Refresh(ctx context.Context, feed *Feed) {
	if feed.SourceType != "rss" {
		s.Log.Warn("[scheduler] No source for type", "type", feed.SourceType)
		return
	}
	ctx, cancel := context.WithTimeout(ctx, feedTimeout)
	defer cancel()
	if err := s.refresh(ctx, feed); err != nil {
		msg := err.Error()
		if errors.Is(err, context.DeadlineExceeded) {
			msg = "Request timed out"
		}
		if msg == "" {
			msg = "Unknown error"
		}
		s.updateFeedError(feed, msg)
		s.Log.Warn("Feed fetch error", "feed_id", feed.ID, "error", err)
	}
}

func (s *Service) refresh(ctx context.Context, feed *Feed) error {
	s.Log.Debug("Fetching feed", "feed_id", feed.ID, "title", feed.Title)
	result, err := s.source.Fetch(ctx, feed)
	if err != nil {
		return err
	}
	// A feed whose name never resolved (its title is its address) takes the feed's own title now.
	if title := ResolvedTitle(feed.Title, feed.FeedURL, result.Title); title != "" {
		if _, err := exec(s.App, `UPDATE feeds SET title = {:t} WHERE id = {:id}`, dbx.Params{"t": title, "id": feed.ID}); err != nil {
			return err
		}
		feed.Title = title
	}
	// Media seam: kind detection, channel artwork, and the YouTube probe for new channel entries.
	toStore, err := s.Media.PrepareFetch(ctx, s.App, feed, result)
	if err != nil {
		return err
	}
	newCount, err := s.UpsertEntries(feed, toStore)
	if err != nil {
		return err
	}
	if feed.Kind == "channel" {
		if err := s.Media.Reprobe(ctx, s.App, feed); err != nil {
			s.Log.Debug("Held re-probe failed", "feed_id", feed.ID, "error", err)
		}
	}
	if err := s.updateFeedChecked(feed, result.ETag, result.LastModified, newCount > 0); err != nil {
		return err
	}
	if newCount > 0 {
		s.Log.Info("Feed refreshed with new entries", "feed_id", feed.ID, "new_entries", newCount)
	}
	// A feed without an icon is retried on every refresh: the feed_icons row is only created on success.
	var one int
	if s.App.DB().NewQuery(`SELECT 1 FROM feed_icons WHERE feed_id = {:f}`).Bind(dbx.Params{"f": feed.ID}).Row(&one) != nil {
		iconURL := feed.SiteURL
		if iconURL == "" {
			iconURL = feed.FeedURL
		}
		id := feed.ID
		s.Go(func(ctx context.Context) { s.DiscoverAndStoreIcon(ctx, id, iconURL) })
	}
	// Full text of entries not yet fetched, for the "always" policy (new entries and ones whose flag was reset by a
	// policy change).
	policy := feed.ContentFetchPolicy
	if policy == "" {
		policy = "rss_only"
		if feed.Crawler {
			policy = "always"
		}
	}
	if policy == "always" {
		s.crawlUnfetchedEntries(ctx, feed)
	}
	if newCount > 0 && s.AfterIngest != nil {
		s.AfterIngest()
	}
	return nil
}

// updateFeedChecked records a successful check and schedules the next one by activity.
func (s *Service) updateFeedChecked(feed *Feed, etag, lastModified string, hadNew bool) error {
	active := settingInt(s.Settings, "scheduler.active_feed_interval", 15)
	normal := settingInt(s.Settings, "scheduler.interval_minutes", 60)
	slow := settingInt(s.Settings, "scheduler.slow_feed_interval", 360)
	minutes := normal
	if hadNew {
		minutes = active
	} else {
		var last string
		if s.App.DB().NewQuery(`SELECT published_at FROM entries WHERE feed_id = {:f} ORDER BY published_at DESC LIMIT 1`).Bind(dbx.Params{"f": feed.ID}).Row(&last) == nil {
			if t, ok := feedkit.ParseDate(last); ok && time.Since(t).Hours()/24 > 7 {
				minutes = slow
			}
		}
	}
	return s.setChecked(feed.ID, minutes, etag, lastModified)
}

// UpdateFeedChecked is updateFeedChecked for tests and the routes.
func (s *Service) UpdateFeedChecked(feed *Feed, etag, lastModified string, hadNew bool) error {
	return s.updateFeedChecked(feed, etag, lastModified, hadNew)
}

func (s *Service) setChecked(feedID string, minutes int, etag, lastModified string) error {
	now := time.Now()
	sets := `checked_at = {:now}, next_check_at = {:next}, parsing_error_message = '', parsing_error_count = 0, failing_since = ''`
	params := dbx.Params{"now": feedkit.SQLTime(now), "next": feedkit.SQLTime(now.Add(time.Duration(max(1, minutes)) * time.Minute)), "id": feedID}
	if etag != "" {
		sets += `, etag_header = {:etag}`
		params["etag"] = etag
	}
	if lastModified != "" {
		sets += `, last_modified_header = {:lm}`
		params["lm"] = lastModified
	}
	_, err := exec(s.App, `UPDATE feeds SET `+sets+` WHERE id = {:id}`, params)
	return err
}

// UpdateFeedError records a failed check: the message, the error count, failing_since (kept from the first failure)
// and an exponential backoff of 15, 30, 60 ... minutes up to scheduler.error_max_backoff (1,440).
func (s *Service) UpdateFeedError(feed *Feed, message string) { s.updateFeedError(feed, message) }

func (s *Service) updateFeedError(feed *Feed, message string) {
	maxBackoff := settingInt(s.Settings, "scheduler.error_max_backoff", 1440)
	var count int
	_ = s.App.DB().NewQuery(`SELECT parsing_error_count FROM feeds WHERE id = {:f}`).Bind(dbx.Params{"f": feed.ID}).Row(&count)
	count++
	backoff := math.Min(15*math.Pow(2, math.Min(float64(count-1), 20)), float64(maxBackoff))
	now := time.Now()
	_, err := exec(s.App, `UPDATE feeds SET checked_at = {:now}, next_check_at = {:next}, parsing_error_message = {:msg},
		parsing_error_count = {:n}, failing_since = CASE WHEN failing_since = '' THEN {:now} ELSE failing_since END WHERE id = {:id}`,
		dbx.Params{
			"now": feedkit.SQLTime(now), "next": feedkit.SQLTime(now.Add(time.Duration(max(1, int(math.Round(backoff)))) * time.Minute)),
			"msg": message, "n": count, "id": feed.ID,
		})
	if err != nil {
		s.Log.Error("Could not record feed error", "feed_id", feed.ID, "error", err)
	}
}

// crawlUnfetchedEntries fetches the full text of entries whose content_fetched is 0 (new entries and ones whose flag
// a policy change reset), at most 20 a refresh. One at a time with a pause between, on purpose: the per-domain pacing
// of the client is what keeps the target site calm, and a sequential crawl keeps the load predictable. Sets
// content_fetched so opening the story does not fetch again.
func (s *Service) crawlUnfetchedEntries(ctx context.Context, feed *Feed) {
	if feed.SourceType != "rss" {
		return
	}
	wpm := settingInt(s.Settings, "content.reading_time_wpm", 265)
	delay := time.Duration(settingInt(s.Settings, "crawler.request_delay_ms", 500)) * time.Millisecond
	maxKB := settingInt(s.Settings, "crawler.max_content_length_kb", 512)
	var rows []dbx.NullStringMap
	err := s.App.DB().NewQuery(`SELECT id, url, content FROM entries WHERE feed_id = {:f} AND content_fetched = 0 AND url != '' ORDER BY published_at DESC LIMIT 20`).
		Bind(dbx.Params{"f": feed.ID}).All(&rows)
	if err != nil || len(rows) == 0 {
		return
	}
	s.Log.Debug("Crawler: fetching full content for unfetched entries", "feed_id", feed.ID, "count", len(rows))
	opts := ExtractOptions{ScraperRules: feed.ScraperRules, UserAgent: feed.UserAgent, Cookie: feed.Cookie, ContentSource: feed.ContentSource}
	markFetched := func(id string) {
		_, _ = exec(s.App, `UPDATE entries SET content_fetched = 1 WHERE id = {:id}`, dbx.Params{"id": id})
	}
	for _, r := range rows {
		if ctx.Err() != nil {
			return
		}
		id, pageURL, stored := str(r, "id"), str(r, "url"), str(r, "content")
		// A Hacker News item link: crawl the article its feed text names; with none (Ask HN) the feed's text stays.
		if _, hn := HNItemID(pageURL); hn {
			article, ok, err := ResolveHackerNewsEntry(s.App, id, pageURL, stored)
			if err != nil || !ok {
				markFetched(id)
				continue
			}
			pageURL = article
		}
		extracted, err := s.Extractor.Extract(ctx, pageURL, opts)
		switch {
		case err != nil:
			if htmlx.HasFullArticleText(stored) {
				markFetched(id)
			}
			s.Log.Debug("Crawler: failed to fetch content", "entry_id", id, "url", pageURL, "error", err)
		case extracted != nil && extracted.Content != "":
			content := extracted.Content
			if len(content) > maxKB*1024 {
				content = truncateUTF8(content, maxKB*1024)
			}
			_, err := exec(s.App, `UPDATE entries SET content = {:c}, reading_time = {:r}, content_fetched = 1,
				image_url = CASE WHEN image_url = '' THEN {:i} ELSE image_url END, changed_at = {:now} WHERE id = {:id}`,
				dbx.Params{"c": content, "r": feedkit.EstimateReadingTime(content, wpm), "i": extracted.ImageURL, "now": feedkit.SQLNow(), "id": id})
			if err != nil {
				s.Log.Error("Crawler: could not store content", "entry_id", id, "error", err)
			}
		case htmlx.HasFullArticleText(stored):
			// The scrape got nothing (paywall, bot block, unparseable page) but the feed already syndicated the
			// whole article: mark it fetched so opening the entry does not retry a doomed request.
			markFetched(id)
		}
		if delay > 0 {
			select {
			case <-time.After(delay):
			case <-ctx.Done():
				return
			}
		}
	}
}

// truncateUTF8 cuts s to at most n bytes without splitting a character.
func truncateUTF8(s string, n int) string {
	if len(s) <= n {
		return s
	}
	for n > 0 && s[n]&0xC0 == 0x80 {
		n--
	}
	return s[:n]
}

// RunRetentionCleanup removes entries older than retention.max_age_days (180), keeps the newest
// retention.max_entries_per_feed (500) of each feed (starred entries are exempt while retention.keep_starred is on; entries with highlights always are; the age rule also spares followed playlists and queued items),
// removes what the entry filters now reject, runs the media sweep, and vacuums after a cleanup that deleted more than
// 100 rows (database.vacuum_on_cleanup). Errors are logged, never returned: the scheduler goes on.
func (s *Service) RunRetentionCleanup() {
	maxAge := settingInt(s.Settings, "retention.max_age_days", 180)
	maxPerFeed := settingInt(s.Settings, "retention.max_entries_per_feed", 500)
	keepStarred := settingBool(s.Settings, "retention.keep_starred", true)
	vacuum := settingBool(s.Settings, "database.vacuum_on_cleanup", true)
	// A story with a highlight is never pruned: the highlight would lose its source.
	starred := ` AND id NOT IN (SELECT entry_id FROM entry_highlights)`
	if keepStarred {
		starred += " AND starred = 0"
	}
	total := int64(0)

	cutoff := feedkit.CutoffISO(time.Now(), max(1, maxAge))
	// A followed playlist keeps its videos whatever their age (they were published long ago by design), and so does
	// anything waiting in a queue (Up next, Watch later).
	n, err := deleteEntryRows(s.App, `published_at < {:cutoff}`+starred+
		` AND feed_id NOT IN (SELECT id FROM feeds WHERE feed_url LIKE '%playlist_id=%')`+
		` AND id NOT IN (SELECT entry_id FROM queue_items WHERE entry_id != '')`, dbx.Params{"cutoff": cutoff})
	if err != nil {
		s.Log.Error("Retention cleanup error", "error", err)
		return
	}
	total += n

	// The per-feed limit in one statement: rank each feed's entries newest first and delete the excess.
	n, err = deleteEntryRows(s.App, `id IN (SELECT id FROM (
		SELECT id, ROW_NUMBER() OVER (PARTITION BY feed_id ORDER BY published_at DESC) AS rn FROM entries WHERE 1 = 1`+starred+`
	) WHERE rn > {:max})`, dbx.Params{"max": maxPerFeed})
	if err != nil {
		s.Log.Error("Retention cleanup error", "error", err)
		return
	}
	total += n

	if removed, err := s.RunFilterCleanup(); err != nil {
		s.Log.Error("Filter cleanup error", "error", err)
	} else {
		for _, c := range removed {
			total += int64(c)
		}
	}

	// New entries older than 14 days go to the library, with one media_sweeps row per user for Undo.
	if swept, err := s.Media.Sweep(s.App, time.Now()); err != nil {
		s.Log.Error("Media sweep error", "error", err)
	} else if swept > 0 {
		s.Log.Info("Media sweep moved stale New entries to the library", "count", swept)
	}

	// Rows whose entry is gone (deleted by something that did not clean up after itself).
	if _, err := exec(s.App, `DELETE FROM enclosures WHERE entry_id NOT IN (SELECT id FROM entries)`, nil); err != nil {
		s.Log.Error("Retention cleanup error", "error", err)
	}

	if s.AfterCleanup != nil {
		s.AfterCleanup()
	}

	if vacuum && total > 100 {
		if err := s.vacuum(); err != nil {
			s.Log.Error("Vacuum failed", "error", err)
		} else {
			s.Log.Info("Database vacuumed after cleanup")
		}
	}
	if total > 0 {
		s.Log.Info("Retention cleanup complete", "deleted", total)
	}
}

// vacuum reclaims space. entries has no integer primary key, so VACUUM may renumber its rowids, which the FTS table
// is keyed on: it is rebuilt afterwards.
func (s *Service) vacuum() error {
	db := s.App.NonconcurrentDB()
	if _, err := db.NewQuery(`VACUUM`).Execute(); err != nil {
		return err
	}
	_, err := db.NewQuery(`INSERT INTO entries_fts(entries_fts) VALUES('rebuild')`).Execute()
	return err
}
