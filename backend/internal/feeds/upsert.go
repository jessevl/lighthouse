// @file upsert.go
// @description Storing a fetch: entry filter, newest-first cap, deduplication by hash, podcast episodes of article feeds stored as removed, sanitised content, reading time, enclosures, the media seam's arrival rules, and the repair of stored teasers.
// Used by: Service.Refresh, tests.
//
// One transaction per fetch. The media seam is asked in three places (see MediaIngester): PlanArrivals before the
// transaction decides media_state for the new entries of a show or channel, and FillStored and AfterInsert run inside
// it. With the no-op ingester an entry is stored with media_state "" and arrived_at 0.
package feeds

import (
	"encoding/json"
	"sort"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/htmlx"
)

func publishedTime(s string) time.Time {
	t, _ := feedkit.ParseDate(s)
	return t
}

type existingEntry struct {
	id             string
	content        string
	contentFetched bool
	duration       int
	mediaMeta      string
	imageURL       string
}

// UpsertEntries stores the entries of one fetch for a feed and returns how many were new.
func (s *Service) UpsertEntries(feed *Feed, entries []NewEntry) (int, error) {
	if len(entries) == 0 {
		return 0, nil
	}
	wpm := settingInt(s.Settings, "content.reading_time_wpm", 265)
	maxPerFeed := settingInt(s.Settings, "retention.max_entries_per_feed", 500)

	// Puzzles, games and per-feed blocklist and keeplist matches are dropped before anything is stored.
	isFiltered := NewEntryFilter(feed.BlocklistRules, feed.KeeplistRules, FilterOptions{HidePuzzles: s.hidePuzzles(feed.UserID)},
		func(rule string) { s.Log.Warn("[entry-filter] Ignoring invalid filter rule", "rule", rule) })
	var err error
	kept := make([]NewEntry, 0, len(entries))
	for _, e := range entries {
		if !isFiltered(e.Title, e.URL) {
			kept = append(kept, e)
		}
	}
	if len(kept) < len(entries) {
		s.Log.Debug("Filtered entries at ingestion", "feed_id", feed.ID, "dropped", len(entries)-len(kept))
	}
	if len(kept) == 0 {
		return 0, nil
	}
	// Mute rules (Settings, Filters) hide or mark read what matches; article feeds only.
	var mutes []*MuteRule
	if feed.Kind == "" || feed.Kind == "articles" || feed.Kind == "channel" {
		if mutes, err = s.muteRules(feed.UserID); err != nil {
			s.Log.Warn("Mute rules not read", "error", err)
		}
	}
	// Newest first, capped, so a podcast feed with a thousand episodes is not ingested only to be pruned.
	sort.SliceStable(kept, func(i, j int) bool {
		return publishedTime(kept[i].PublishedAt).After(publishedTime(kept[j].PublishedAt))
	})
	if len(kept) > maxPerFeed {
		kept = kept[:maxPerFeed]
	}

	existing, err := s.existingEntries(feed.ID, kept)
	if err != nil {
		return 0, err
	}

	var kind string
	_ = s.App.DB().NewQuery(`SELECT kind FROM feeds WHERE id = {:id}`).Bind(dbx.Params{"id": feed.ID}).Row(&kind)
	if kind == "" {
		kind = feed.Kind
	}
	mediaKind := kind == "show" || kind == "channel"
	var arrivals map[string]Arrival
	if mediaKind {
		seen := map[string]bool{}
		var fresh []NewEntry
		for _, e := range kept {
			if _, ok := existing[e.Hash]; ok || seen[e.Hash] {
				continue
			}
			seen[e.Hash] = true
			fresh = append(fresh, e)
		}
		if arrivals, err = s.Media.PlanArrivals(s.App, feed, fresh); err != nil {
			return 0, err
		}
	}

	inserted := 0
	now := time.Now()
	err = s.App.RunInTransaction(func(tx core.App) error {
		entries, err := tx.FindCollectionByNameOrId("entries")
		if err != nil {
			return err
		}
		enclosures, err := tx.FindCollectionByNameOrId("enclosures")
		if err != nil {
			return err
		}
		var stored []StoredEntry
		for _, e := range kept {
			if ex, ok := existing[e.Hash]; ok {
				if ex != nil {
					s.upgradeTeaser(tx, ex, e, wpm)
					s.followPicture(tx, ex, e)
					if mediaKind {
						if err := s.Media.FillStored(tx, ex.id, ex.duration, ex.mediaMeta, e); err != nil {
							s.Log.Error("Media fill failed", "entry_id", ex.id, "error", err)
						}
					}
				}
				continue
			}
			rec := core.NewRecord(entries)
			arrival, planned := arrivals[e.Hash]
			status := "unread"
			if e.Removed {
				status = "removed"
			} else if feed.Kind == "channel" {
				if (arrival.State == "new" || arrival.State == "library") && VideoMuted(mutes, feed.ID, e.Title) {
					arrival.State = "skipped"
				}
			} else if (kind == "" || kind == "articles") && IsPodcastEntry(e) {
				// A news site's own podcast episode: hidden like a muted story (Listen follows shows, not news feeds).
				status = "removed"
			} else if len(mutes) > 0 {
				if st := MuteStatus(mutes, feed.ID, feed.CategoryID, e.Title, e.Content); st != "" {
					status = st
				}
			}
			tags, _ := json.Marshal(orEmpty(e.Tags))
			meta := []byte("{}")
			if !e.MediaMeta.IsEmpty() {
				meta, _ = json.Marshal(e.MediaMeta)
			}
			rec.Set("user_id", feed.UserID)
			rec.Set("feed_id", feed.ID)
			rec.Set("hash", e.Hash)
			rec.Set("title", e.Title)
			rec.Set("url", e.URL)
			rec.Set("comments_url", e.CommentsURL)
			rec.Set("author", e.Author)
			rec.Set("content", e.Content)
			rec.Set("image_url", e.ImageURL)
			rec.Set("published_at", e.PublishedAt)
			rec.Set("reading_time", feedkit.EstimateReadingTime(e.Content, wpm))
			rec.Set("tags", types.JSONRaw(tags))
			rec.Set("status", status)
			rec.Set("media_state", arrival.State)
			if planned {
				rec.Set("arrived_at", now.UnixMilli())
			}
			rec.Set("duration", e.Duration)
			rec.Set("media_meta", types.JSONRaw(meta))
			rec.Set("created_at", feedkit.SQLTime(now))
			rec.Set("changed_at", feedkit.SQLTime(now))
			if err := tx.Save(rec); err != nil {
				// A duplicate (feed_id, hash) is skipped silently; anything else is worth a log line.
				if !isUnique(err) {
					s.Log.Error("Entry insert error", "error", err)
				}
				continue
			}
			for _, enc := range e.Enclosures {
				er := core.NewRecord(enclosures)
				er.Set("user_id", feed.UserID)
				er.Set("entry_id", rec.Id)
				er.Set("url", enc.URL)
				er.Set("mime_type", enc.MimeType)
				er.Set("size", enc.Size)
				if err := tx.Save(er); err != nil {
					s.Log.Error("Enclosure insert error", "entry_id", rec.Id, "error", err)
				}
			}
			existing[e.Hash] = nil // later duplicates in this batch are existing
			inserted++
			stored = append(stored, StoredEntry{ID: rec.Id, Hash: e.Hash, PublishedAt: publishedTime(e.PublishedAt), Arrival: arrival})
		}
		if mediaKind && len(stored) > 0 {
			return s.Media.AfterInsert(tx, feed, stored)
		}
		return nil
	})
	return inserted, err
}

func orEmpty(t []string) []string {
	if t == nil {
		return []string{}
	}
	return t
}

// existingEntries finds the stored entries of the feed with the hashes of this batch.
func (s *Service) existingEntries(feedID string, entries []NewEntry) (map[string]*existingEntry, error) {
	hashes := make([]string, len(entries))
	for i, e := range entries {
		hashes[i] = e.Hash
	}
	out := map[string]*existingEntry{}
	for _, chunk := range chunks(hashes, 400) {
		params := dbx.Params{"f": feedID}
		var rows []dbx.NullStringMap
		err := s.App.DB().NewQuery(`SELECT id, hash, content, content_fetched, duration, media_meta, image_url FROM entries WHERE feed_id = {:f} AND hash IN (` + inList("h", chunk, params) + `)`).
			Bind(params).All(&rows)
		if err != nil {
			return nil, err
		}
		for _, r := range rows {
			out[str(r, "hash")] = &existingEntry{
				id: str(r, "id"), content: str(r, "content"), contentFetched: boolean(r, "content_fetched"),
				duration: integer(r, "duration"), mediaMeta: str(r, "media_meta"), imageURL: str(r, "image_url"),
			}
		}
	}
	return out, nil
}

// followPicture keeps a stored entry's picture in step with what the feed gives now: a better reading of the same
// feed (the widest media:content picture, a larger BBC size) reaches stories stored before it, at their next fetch.
// A feed that stops giving one does not take it away. The crawler only fills a picture the feed did not give
// (scheduler.go), so a stored picture is the feed's own whether or not the article was fetched.
func (s *Service) followPicture(tx core.App, ex *existingEntry, e NewEntry) {
	if e.ImageURL == "" || e.ImageURL == ex.imageURL {
		return
	}
	if _, err := exec(tx, `UPDATE entries SET image_url = {:i} WHERE id = {:id}`, dbx.Params{"i": e.ImageURL, "id": ex.id}); err != nil {
		s.Log.Error("Picture update failed", "entry_id", ex.id, "error", err)
	}
}

// upgradeTeaser replaces a stored teaser with the full article when the feed now carries one. Feeds normally hand
// an entry over once, so a stored body is never revisited; that leaves two cases stuck on a summary: publishers that
// push a teaser first and fill in the text later, and entries stored before the feed's own content was read. It only
// ever upgrades a teaser to a full article and never touches an entry the crawler has extracted.
func (s *Service) upgradeTeaser(tx core.App, ex *existingEntry, e NewEntry, wpm int) {
	if ex.contentFetched || htmlx.HasFullArticleText(ex.content) || !htmlx.HasFullArticleText(e.Content) {
		return
	}
	_, err := exec(tx, `UPDATE entries SET content = {:c}, reading_time = {:r},
		image_url = CASE WHEN image_url = '' THEN {:i} ELSE image_url END, changed_at = {:now} WHERE id = {:id}`,
		dbx.Params{"c": e.Content, "r": feedkit.EstimateReadingTime(e.Content, wpm), "i": e.ImageURL, "now": feedkit.SQLNow(), "id": ex.id})
	if err != nil {
		s.Log.Error("Teaser upgrade failed", "entry_id", ex.id, "error", err)
		return
	}
	s.Log.Debug("Upgraded stored teaser to full feed content", "entry_id", ex.id)
}
