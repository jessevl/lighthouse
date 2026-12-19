// @file routes_entries.go
// @description Entry routes: the listing, one entry, bulk status, Read later, reading progress (the handoff between devices) and fetch-content (full text through the Extractor seam).
// Used by: RegisterRoutes.
//
// An entry that is not the user's is a 404. Reading progress and playback positions share one table, entry_progress,
// one row per user and entry; the columns cannot hold NULL, so "no paragraph", "no seconds" and "no duration" are
// stored as 0 and read back as null.
package feeds

import (
	"context"
	"math"
	"net/http"
	"strconv"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/htmlx"
	"lighthouse/internal/httperr"
)

func (s *Service) listEntries(e *core.RequestEvent) error {
	out, err := QueryEntries(s.App, userID(e), queryParams(e))
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, out)
}

// ownEntryRow loads one entry in the listing shape, or a 404.
func (s *Service) ownEntryRow(uid, id string) (dbx.NullStringMap, error) {
	var rows []dbx.NullStringMap
	if err := s.App.DB().NewQuery(entrySelect + ` WHERE e.id = {:id} AND e.user_id = {:u}`).Bind(dbx.Params{"id": id, "u": uid}).All(&rows); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, httperr.NotFound("Entry not found")
	}
	return rows[0], nil
}

func (s *Service) getEntry(e *core.RequestEvent) error {
	row, err := s.ownEntryRow(userID(e), e.Request.PathValue("id"))
	if err != nil {
		return err
	}
	encl, err := enclosuresFor(s.App, []string{str(row, "id")})
	if err != nil {
		return err
	}
	out := formatEntry(row, encl[str(row, "id")])
	if also, err := alsoFor(s.App, userID(e), []dbx.NullStringMap{row}); err == nil && len(also[str(row, "id")]) > 0 {
		out["also"] = also[str(row, "id")]
	}
	return e.JSON(http.StatusOK, out)
}

func (s *Service) bulkStatus(e *core.RequestEvent) error {
	var body struct {
		EntryIDs []any  `json:"entry_ids"`
		Status   string `json:"status"`
	}
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	if len(body.EntryIDs) == 0 || body.Status == "" {
		return httperr.BadRequest("entry_ids and status are required")
	}
	if body.Status != "read" && body.Status != "unread" && body.Status != "removed" {
		return httperr.BadRequest("Invalid status. Must be read, unread, or removed.")
	}
	ids := make([]string, 0, len(body.EntryIDs))
	for _, v := range body.EntryIDs {
		if id := stringID(v); id != "" {
			ids = append(ids, id)
		}
	}
	now := feedkit.SQLNow()
	err := s.App.RunInTransaction(func(tx core.App) error {
		for _, chunk := range chunks(ids, 400) {
			params := dbx.Params{"st": body.Status, "now": now, "u": userID(e)}
			if _, err := exec(tx, `UPDATE entries SET status = {:st}, changed_at = {:now} WHERE id IN (`+inList("i", chunk, params)+`) AND user_id = {:u}`, params); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	return e.NoContent(http.StatusNoContent)
}

// bookmark sets starred from an optional {starred} body, else toggles it; an absent, empty or malformed body toggles.
func (s *Service) bookmark(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	var existing int
	if err := s.App.DB().NewQuery(`SELECT starred FROM entries WHERE id = {:id} AND user_id = {:u}`).Bind(dbx.Params{"id": id, "u": uid}).Row(&existing); err != nil {
		return httperr.NotFound("Entry not found")
	}
	var body struct {
		Starred *bool `json:"starred"`
	}
	_ = readJSON(e, &body, 0)
	next := existing == 0
	if body.Starred != nil {
		next = *body.Starred
	}
	if _, err := exec(s.App, `UPDATE entries SET starred = {:s}, changed_at = {:now} WHERE id = {:id} AND user_id = {:u}`,
		dbx.Params{"s": next, "now": feedkit.SQLNow(), "id": id, "u": uid}); err != nil {
		return err
	}
	return e.NoContent(http.StatusNoContent)
}

func finite(v any) (float64, bool) {
	f, ok := v.(float64)
	return f, ok && !math.IsNaN(f) && !math.IsInf(f, 0)
}

// putProgress upserts where this user stopped in a story or a media file.
func (s *Service) putProgress(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	var exists string
	if err := s.App.DB().NewQuery(`SELECT id FROM entries WHERE id = {:id} AND user_id = {:u}`).Bind(dbx.Params{"id": id, "u": uid}).Row(&exists); err != nil {
		return httperr.NotFound("Entry not found")
	}
	var body map[string]any
	if err := readJSON(e, &body, 0); err != nil {
		return httperr.BadRequest("A JSON body is required")
	}
	var seconds, duration *float64
	if f, ok := finite(body["seconds"]); ok && f >= 0 {
		seconds = &f
	}
	if f, ok := finite(body["duration"]); ok && f >= 0 {
		duration = &f
	}
	// Media sends seconds and duration; the fraction follows from them when it is left out.
	rawFraction, hasFraction := finite(body["fraction"])
	if !hasFraction && seconds != nil && duration != nil && *duration > 0 {
		rawFraction, hasFraction = *seconds / *duration, true
	}
	if !hasFraction {
		return httperr.BadRequest("fraction is required")
	}
	fraction := math.Min(1, math.Max(0, rawFraction))
	var paragraph *int
	if f, ok := finite(body["paragraph"]); ok && f >= 0 && f == math.Trunc(f) {
		n := int(f)
		paragraph = &n
	}
	short := func(v any) *string {
		if s, ok := v.(string); ok {
			if len(s) > 64 {
				s = s[:64]
			}
			return &s
		}
		return nil
	}
	deviceID, deviceName := short(body["device_id"]), short(body["device_name"])
	updatedAt := nowMillis()

	rec, err := s.App.FindFirstRecordByFilter("entry_progress", "user_id = {:u} && entry_id = {:e}", dbx.Params{"u": uid, "e": id})
	if err != nil {
		col, err := s.App.FindCollectionByNameOrId("entry_progress")
		if err != nil {
			return err
		}
		rec = core.NewRecord(col)
		rec.Set("user_id", uid)
		rec.Set("entry_id", id)
	}
	rec.Set("fraction", fraction)
	rec.Set("paragraph", deref(paragraph))
	rec.Set("seconds", derefF(seconds))
	rec.Set("duration", derefF(duration))
	rec.Set("device_id", derefS(deviceID))
	rec.Set("device_name", derefS(deviceName))
	rec.Set("updated_at", updatedAt)
	if err := s.App.Save(rec); err != nil {
		return err
	}
	return e.JSON(http.StatusOK, map[string]any{
		"entry_id": id, "fraction": fraction, "paragraph": ptrOrNil(paragraph), "seconds": ptrOrNil(seconds),
		"duration": ptrOrNil(duration), "device_id": ptrOrNil(deviceID), "device_name": ptrOrNil(deviceName), "updated_at": updatedAt,
	})
}

func deref(p *int) int {
	if p == nil {
		return 0
	}
	return *p
}
func derefF(p *float64) float64 {
	if p == nil {
		return 0
	}
	return *p
}
func derefS(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}
func ptrOrNil[T any](p *T) any {
	if p == nil {
		return nil
	}
	return *p
}

// listProgress is the handoff: reading positions, newest first, newer than ?since (ms).
func (s *Service) listProgress(e *core.RequestEvent) error {
	q := e.Request.URL.Query()
	since, _ := strconv.ParseFloat(q.Get("since"), 64)
	if math.IsNaN(since) || since < 0 {
		since = 0
	}
	limit := 50
	if n, err := strconv.Atoi(q.Get("limit")); err == nil {
		limit = min(max(n, 1), 200)
	}
	var rows []dbx.NullStringMap
	err := s.App.DB().NewQuery(`SELECT entry_id, fraction, paragraph, seconds, duration, device_id, device_name, updated_at
		FROM entry_progress WHERE user_id = {:u} AND updated_at > {:since} ORDER BY updated_at DESC LIMIT {:n}`).
		Bind(dbx.Params{"u": userID(e), "since": int64(since), "n": limit}).All(&rows)
	if err != nil {
		return err
	}
	out := make([]map[string]any, len(rows))
	for i, r := range rows {
		out[i] = map[string]any{
			"entry_id": str(r, "entry_id"), "fraction": num(r, "fraction"), "paragraph": zeroToNil(r, "paragraph"),
			"seconds": zeroToNil(r, "seconds"), "duration": zeroToNil(r, "duration"),
			"device_id": nilIfEmpty(str(r, "device_id")), "device_name": nilIfEmpty(str(r, "device_name")),
			"updated_at": int64(num(r, "updated_at")),
		}
	}
	return e.JSON(http.StatusOK, out)
}

func nilIfEmpty(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// fetchContent returns the stored full text, or fetches and stores it through the Extractor.
func (s *Service) fetchContent(e *core.RequestEvent) error {
	out, err := s.fullText(context.WithoutCancel(e.Request.Context()), userID(e), e.Request.PathValue("id"), e.Request.URL.Query().Get("force") == "true")
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, out)
}

// FullText fetches and stores a story's full article as GET /v1/entries/:id/fetch-content does (once; the stored copy
// afterwards) and returns the story's content. The Compass worker calls it before summarising a feed's preview.
func (s *Service) FullText(ctx context.Context, uid, id string) (string, error) {
	out, err := s.fullText(ctx, uid, id, false)
	if err != nil {
		return "", err
	}
	c, _ := out["content"].(string)
	return c, nil
}

// fullText is the work of fetch-content: the answer's fields, or an error (404 for another person's entry).
func (s *Service) fullText(ctx context.Context, uid, id string, force bool) (map[string]any, error) {
	var rows []dbx.NullStringMap
	err := s.App.DB().NewQuery(`SELECT e.*, f.source_type, f.scraper_rules, f.user_agent AS feed_user_agent, f.cookie AS feed_cookie,
		f.content_source AS feed_content_source FROM entries e JOIN feeds f ON e.feed_id = f.id WHERE e.id = {:id} AND e.user_id = {:u}`).
		Bind(dbx.Params{"id": id, "u": uid}).All(&rows)
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, httperr.NotFound("Entry not found")
	}
	row := rows[0]
	content, entryURL := str(row, "content"), str(row, "url")
	commentsURL, imageURL := str(row, "comments_url"), str(row, "image_url")
	full := func() (map[string]any, error) {
		return map[string]any{"content": content, "url": entryURL, "comments_url": commentsURL, "image_url": imageURL}, nil
	}
	// Only crawl standard RSS entries: other sources build their own content, and extraction would corrupt it.
	if st := or(str(row, "source_type"), "rss"); st != "rss" && st != "saved" {
		return map[string]any{"content": content}, nil
	}
	// Already extracted during sync: return it, unless ?force=true asks for a fresh extraction.
	if boolean(row, "content_fetched") && !force {
		return full()
	}
	// A story that links to a Hacker News item: read the article its feed text names and keep the HN page as the
	// story's discussion. With no article (Ask HN) the feed's text is the story.
	if _, hn := HNItemID(entryURL); hn {
		article, ok, err := ResolveHackerNewsEntry(s.App, id, entryURL, content)
		if err != nil {
			return nil, err
		}
		if commentsURL == "" {
			commentsURL = entryURL
		}
		if !ok {
			if _, err := exec(s.App, `UPDATE entries SET content_fetched = 1 WHERE id = {:id}`, dbx.Params{"id": id}); err != nil {
				return nil, err
			}
			return full()
		}
		entryURL = article
	}
	if entryURL == "" {
		s.Log.Warn("Entry has no URL, cannot fetch content", "entry_id", id)
		return full()
	}
	extracted, err := s.Extractor.Extract(ctx, entryURL, ExtractOptions{
		ScraperRules: str(row, "scraper_rules"), UserAgent: str(row, "feed_user_agent"), Cookie: str(row, "feed_cookie"),
		ContentSource: str(row, "feed_content_source"),
	})
	switch {
	case err != nil:
		// Return the existing content on failure.
		s.Log.Warn("Content extraction failed", "entry_id", id, "url", entryURL, "error", err)
	case extracted != nil && extracted.Content != "":
		reading := feedkit.EstimateReadingTime(extracted.Content, 0)
		_, err := exec(s.App, `UPDATE entries SET content = {:c}, reading_time = {:r}, content_fetched = 1,
			image_url = CASE WHEN image_url = '' THEN {:i} ELSE image_url END, changed_at = {:now} WHERE id = {:id}`,
			dbx.Params{"c": extracted.Content, "r": reading, "i": extracted.ImageURL, "now": feedkit.SQLNow(), "id": id})
		if err != nil {
			return nil, err
		}
		content = extracted.Content
		if imageURL == "" {
			imageURL = extracted.ImageURL
		}
	case htmlx.HasFullArticleText(content):
		// Extraction failed but the feed already gave the whole article: mark it fetched so a blocked or
		// unparseable page is not retried every time the entry is opened.
		if _, err := exec(s.App, `UPDATE entries SET content_fetched = 1 WHERE id = {:id}`, dbx.Params{"id": id}); err != nil {
			return nil, err
		}
	default:
		s.Log.Warn("Content extraction returned no content", "entry_id", id, "url", entryURL)
	}
	return full()
}
