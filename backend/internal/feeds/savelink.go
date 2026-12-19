// @file savelink.go
// @description Save a link from anywhere: POST /v1/save {url} stores any web address as a story in Read later. The page is fetched to full text through the extractor (netguard.Client.SafeFetch; the address is checked by name first), and the story lands in the user's "Saved" source, a feed row with source_type "saved" that is never fetched, never listed as a followed feed and never shown in All feeds, a folder or Today: only Read later and search show it. A page that cannot be read still saves, as its address, so the link is not lost; reading it later tries again (fetch-content). Saving the same address twice keeps one story.
// Used by: RegisterRoutes.
package feeds

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/httperr"
)

const savedFeedURL = "lighthouse://saved"

// savedSiteName is the name a saved story shows as its source: the page's own site name when it gave one, else the
// address's host without "www.".
func savedSiteName(rawURL, mediaMeta string) string {
	if meta := parseJSONObject(mediaMeta); meta != nil {
		if site, ok := meta["site"].(string); ok && strings.TrimSpace(site) != "" {
			return strings.TrimSpace(site)
		}
	}
	if u, err := url.Parse(rawURL); err == nil {
		return strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
	}
	return "Saved"
}

// savedFeed finds the user's Saved source or makes it, in their first folder (a feed always has a folder).
func (s *Service) savedFeed(uid string) (string, error) {
	var id string
	if err := s.App.DB().NewQuery(`SELECT id FROM feeds WHERE user_id = {:u} AND source_type = 'saved'`).Bind(dbx.Params{"u": uid}).Row(&id); err == nil && id != "" {
		return id, nil
	}
	folders, err := s.categoryRows(uid)
	if err != nil {
		return "", err
	}
	var folder string
	if len(folders) > 0 {
		folder = str(folders[0], "id")
	} else {
		row, err := createFolder(s.App, uid, "Saved")
		if err != nil {
			return "", err
		}
		folder = str(row, "id")
	}
	col, err := s.App.FindCollectionByNameOrId("feeds")
	if err != nil {
		return "", err
	}
	rec := core.NewRecord(col)
	rec.Set("user_id", uid)
	rec.Set("category_id", folder)
	rec.Set("source_type", "saved")
	rec.Set("source_config", types.JSONRaw([]byte("{}")))
	rec.Set("feed_url", savedFeedURL)
	rec.Set("title", "Saved")
	rec.Set("kind", "articles")
	rec.Set("disabled", true)
	rec.Set("content_fetch_policy", "rss_only")
	rec.Set("content_source", "site")
	rec.Set("created_at", feedkit.SQLNow())
	if err := s.App.Save(rec); err != nil {
		return "", err
	}
	return rec.Id, nil
}

// rehomeSavedFeed moves the Saved source out of a folder that is being deleted: to the user's first other folder, or
// away with its stories' source when it was the last folder (a feed needs one).
func (s *Service) rehomeSavedFeed(uid, folderID string) error {
	var saved string
	if err := s.App.DB().NewQuery(`SELECT id FROM feeds WHERE user_id = {:u} AND source_type = 'saved' AND category_id = {:c}`).Bind(dbx.Params{"u": uid, "c": folderID}).Row(&saved); err != nil || saved == "" {
		return nil
	}
	var other string
	if err := s.App.DB().NewQuery(`SELECT id FROM categories WHERE user_id = {:u} AND id != {:c} ORDER BY position ASC LIMIT 1`).Bind(dbx.Params{"u": uid, "c": folderID}).Row(&other); err == nil && other != "" {
		_, err := exec(s.App, `UPDATE feeds SET category_id = {:o} WHERE id = {:f}`, dbx.Params{"o": other, "f": saved})
		return err
	}
	return deleteFeedRows(s.App, saved)
}

func (s *Service) saveLink(e *core.RequestEvent) error {
	uid := userID(e)
	var body struct {
		URL string `json:"url"`
	}
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	raw := strings.TrimSpace(body.URL)
	if raw == "" || len(raw) > 2000 {
		return httperr.BadRequest("url is required")
	}
	if err := s.HTTP.ValidateFeedURL(raw); err != nil {
		return httperr.BadRequest("That address cannot be saved: " + err.Error())
	}
	feedID, err := s.savedFeed(uid)
	if err != nil {
		return err
	}
	hash := feedkit.ContentHash(raw)
	var existing string
	if err := s.App.DB().NewQuery(`SELECT id FROM entries WHERE feed_id = {:f} AND hash = {:h}`).Bind(dbx.Params{"f": feedID, "h": hash}).Row(&existing); err == nil && existing != "" {
		if _, err := exec(s.App, `UPDATE entries SET starred = 1, changed_at = {:now} WHERE id = {:id}`, dbx.Params{"now": feedkit.SQLNow(), "id": existing}); err != nil {
			return err
		}
		return s.respondSaved(e, uid, existing, http.StatusOK)
	}

	ctx, cancel := context.WithTimeout(context.WithoutCancel(e.Request.Context()), 30*time.Second)
	defer cancel()
	title, content, image, author, site := "", "", "", "", ""
	fetched := false
	if x, err := s.Extractor.Extract(ctx, raw, ExtractOptions{}); err != nil {
		s.Log.Warn("Saved link could not be read", "url", raw, "error", err)
	} else if x != nil && x.Content != "" {
		title, content, image, author, site, fetched = x.Title, x.Content, x.ImageURL, x.Author, x.SiteName, true
	}
	if strings.TrimSpace(title) == "" {
		title = raw
	}
	meta := []byte("{}")
	if strings.TrimSpace(site) != "" {
		meta, _ = json.Marshal(map[string]any{"site": strings.TrimSpace(site)})
	}
	now := time.Now()
	col, err := s.App.FindCollectionByNameOrId("entries")
	if err != nil {
		return err
	}
	rec := core.NewRecord(col)
	rec.Set("user_id", uid)
	rec.Set("feed_id", feedID)
	rec.Set("hash", hash)
	rec.Set("title", title)
	rec.Set("url", raw)
	rec.Set("author", author)
	rec.Set("content", content)
	rec.Set("image_url", image)
	rec.Set("published_at", now.UTC().Format("2006-01-02T15:04:05.000Z"))
	rec.Set("reading_time", feedkit.EstimateReadingTime(content, settingInt(s.Settings, "content.reading_time_wpm", 265)))
	rec.Set("tags", types.JSONRaw([]byte("[]")))
	rec.Set("status", "unread")
	rec.Set("starred", true)
	rec.Set("content_fetched", fetched)
	rec.Set("media_meta", types.JSONRaw(meta))
	rec.Set("created_at", feedkit.SQLTime(now))
	rec.Set("changed_at", feedkit.SQLTime(now))
	if err := s.App.Save(rec); err != nil {
		return err
	}
	return s.respondSaved(e, uid, rec.Id, http.StatusCreated)
}

func (s *Service) respondSaved(e *core.RequestEvent, uid, id string, status int) error {
	row, err := s.ownEntryRow(uid, id)
	if err != nil {
		return err
	}
	encl, err := enclosuresFor(s.App, []string{id})
	if err != nil {
		return err
	}
	return e.JSON(status, formatEntry(row, encl[id]))
}
