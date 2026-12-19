// @file routes_misc.go
// @description Icons, OPML export and import (as articles in folders, or as shows or channels for Listen and Watch), and the search proxies for the Add sheet (YouTube channels through Piped and Invidious, Reddit subreddits).
// Used by: RegisterRoutes.
//
// Icons are shared by hash across feeds and users, so GET /v1/icons/:id is not user-scoped (it holds
// only a favicon). The search proxies call fixed outside services, so they use ThrottledFetch, not SafeFetch.
package feeds

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/httperr"
	"lighthouse/internal/netguard"
)

func (s *Service) getIcon(e *core.RequestEvent) error {
	var rows []dbx.NullStringMap
	if err := s.App.DB().NewQuery(`SELECT * FROM icons WHERE id = {:id} AND id IN (
		SELECT fi.icon_id FROM feed_icons fi JOIN feeds f ON f.id = fi.feed_id WHERE f.user_id = {:u})`).Bind(dbx.Params{"id": e.Request.PathValue("id"), "u": userID(e)}).All(&rows); err != nil {
		return err
	}
	if len(rows) == 0 {
		return httperr.NotFound("Icon not found")
	}
	return e.JSON(http.StatusOK, map[string]any{"id": str(rows[0], "id"), "data": str(rows[0], "data"), "mime_type": str(rows[0], "mime_type")})
}

func (s *Service) exportOPML(e *core.RequestEvent) error {
	var rows []dbx.NullStringMap
	err := s.App.DB().NewQuery(`SELECT f.title, f.feed_url, f.site_url, c.title AS category_title FROM feeds f
		JOIN categories c ON f.category_id = c.id WHERE f.user_id = {:u} AND f.source_type = 'rss' ORDER BY c.title, f.title`).
		Bind(dbx.Params{"u": userID(e)}).All(&rows)
	if err != nil {
		return err
	}
	feeds := make([]feedkit.OPMLFeed, len(rows))
	for i, r := range rows {
		feeds[i] = feedkit.OPMLFeed{Title: str(r, "title"), FeedURL: str(r, "feed_url"), SiteURL: str(r, "site_url"), Category: str(r, "category_title")}
	}
	h := e.Response.Header()
	h.Set("Content-Type", "text/xml; charset=UTF-8")
	h.Set("Content-Disposition", `attachment; filename="lighthouse-feeds.opml"`)
	e.Response.WriteHeader(http.StatusOK)
	_, err = e.Response.Write([]byte(feedkit.GenerateOPML(feeds)))
	return err
}

const maxOPMLBytes = 10 << 20

// importNoun is what an import of a kind counts in its message: "Imported 3 shows", "Imported 1 show".
var importNoun = map[string]string{"articles": "feed", "show": "show", "channel": "channel"}

func importMessage(n int, kind string) string {
	noun := importNoun[kind]
	if n != 1 {
		noun += "s"
	}
	return fmt.Sprintf("Imported %d %s", n, noun)
}

// importOPML follows every feed of an OPML file. `?kind=` says what they become: articles (the default) keep the
// file's folders, as the Feeds view imports; show or channel (an import from Listen or Watch) makes each one a show
// or a channel in the default folder, so the reader's article views never list them, and the file's folders are not
// made. `?arrival=` sets where new episodes or videos of those go, as the Add dialog's choice does for one feed.
func (s *Service) importOPML(e *core.RequestEvent) error {
	uid := userID(e)
	q := e.Request.URL.Query()
	kind := or(q.Get("kind"), "articles")
	if !contains(FeedKinds, kind) {
		return httperr.BadRequest("kind must be articles, show or channel")
	}
	var media *RulesPatch
	if arrival := q.Get("arrival"); arrival != "" {
		if kind == "articles" {
			return httperr.BadRequest("arrival is for shows and channels")
		}
		p, err := ValidateRulesPatch(map[string]any{"arrival": arrival})
		if err != nil {
			return err
		}
		media = &p
	}
	raw, err := readAll(e, maxOPMLBytes)
	if err != nil {
		return err
	}
	ct := e.Request.Header.Get("Content-Type")
	xml := raw
	if !strings.Contains(ct, "text/xml") && !strings.Contains(ct, "application/xml") {
		// A JSON body with an opml field, or the raw text.
		var body struct {
			OPML string `json:"opml"`
		}
		if json.Unmarshal([]byte(raw), &body) == nil && body.OPML != "" {
			xml = body.OPML
		}
	}
	if xml == "" || !strings.Contains(xml, "<opml") {
		return httperr.BadRequest("Invalid OPML content")
	}
	feeds := feedkit.ParseOPML(xml)
	if len(feeds) == 0 {
		return httperr.BadRequest("No feeds found in OPML")
	}

	// New feeds start with the default full-text policy (Settings, Reading), like a feed added on its own.
	policy := s.DefaultFetchPolicy(userID(e))
	var imported []string
	err = s.App.RunInTransaction(func(tx core.App) error {
		col, err := tx.FindCollectionByNameOrId("feeds")
		if err != nil {
			return err
		}
		for _, f := range feeds {
			var categoryID string
			var err error
			if f.Category == "" || kind != "articles" {
				// Unfoldered feeds, and every show or channel, go to the default folder (first by title, or a new "Feeds").
				categoryID, err = DefaultFolderID(tx, uid)
			} else {
				categoryID, err = folderIDByTitle(tx, uid, f.Category)
			}
			if err != nil {
				return err
			}
			var dup string
			if tx.DB().NewQuery(`SELECT id FROM feeds WHERE user_id = {:u} AND feed_url = {:url}`).Bind(dbx.Params{"u": uid, "url": f.FeedURL}).Row(&dup) == nil {
				continue // already subscribed
			}
			rec := core.NewRecord(col)
			rec.Set("user_id", uid)
			rec.Set("category_id", categoryID)
			rec.Set("source_type", "rss")
			rec.Set("source_config", types.JSONRaw("{}"))
			rec.Set("feed_url", f.FeedURL)
			rec.Set("site_url", f.SiteURL)
			rec.Set("title", or(f.Title, f.FeedURL))
			rec.Set("content_fetch_policy", policy)
			rec.Set("crawler", policy == "always")
			rec.Set("content_source", "site")
			rec.Set("kind", kind)
			rec.Set("created_at", feedkit.SQLNow())
			if err := tx.Save(rec); err != nil {
				continue // a duplicate or an unusable row: skip it
			}
			if media != nil {
				if err := WriteRules(tx, rec.Id, *media, ""); err != nil {
					return err
				}
			}
			imported = append(imported, rec.Id)
		}
		return nil
	})
	if err != nil {
		return err
	}
	// In the background: an icon and a first fetch for every imported feed.
	for _, id := range imported {
		id := id
		s.Go(func(ctx context.Context) {
			f, err := s.LoadFeed(id)
			if err != nil {
				return
			}
			if iconURL := or(f.SiteURL, f.FeedURL); iconURL != "" {
				s.DiscoverAndStoreIcon(ctx, id, iconURL)
			}
			s.Refresh(ctx, f)
		})
	}
	return e.JSON(http.StatusOK, map[string]any{"message": importMessage(len(imported), kind)})
}

func readAll(e *core.RequestEvent, limit int64) (string, error) {
	var buf strings.Builder
	r := http.MaxBytesReader(e.Response, e.Request.Body, limit)
	b := make([]byte, 32<<10)
	for {
		n, err := r.Read(b)
		buf.Write(b[:n])
		if err != nil {
			if err.Error() == "EOF" {
				return buf.String(), nil
			}
			return "", httperr.BadRequest("The body is too large or unreadable")
		}
	}
}

// ─── YouTube channel search ─────────────────────────────────────────────

// Piped and Invidious instances: individual ones go down, so each is tried in turn.
var (
	pipedInstances = []string{
		"https://pipedapi.kavin.rocks", "https://pipedapi.adminforge.de", "https://api.piped.privacydev.net", "https://pipedapi.in.projectsegfau.lt",
	}
	invidiousInstances = []string{
		"https://vid.puffyan.us", "https://invidious.lunar.icu", "https://yt.artemislena.eu", "https://invidious.privacydev.net", "https://inv.tux.pizza",
	}
)

// YouTubeChannelResult is one channel of the search. The JSON names are part of the API.
type YouTubeChannelResult struct {
	ID              string `json:"id"`
	Title           string `json:"title"`
	Description     string `json:"description"`
	ThumbnailURL    string `json:"thumbnailUrl"`
	SubscriberCount string `json:"subscriberCount,omitempty"`
}

func formatSubCount(n float64) string {
	switch {
	case n >= 1_000_000:
		return fmt.Sprintf("%.1fM", n/1_000_000)
	case n >= 1_000:
		return fmt.Sprintf("%.1fK", n/1_000)
	}
	return fmt.Sprintf("%d", int64(n))
}

func jsonStr(m map[string]any, k string) string {
	s, _ := m[k].(string)
	return s
}

// getJSON fetches a fixed outside URL and decodes the JSON; ok is false on any failure.
func (s *Service) getJSON(ctx context.Context, rawURL string, headers map[string]string, timeout time.Duration) (any, bool) {
	res, err := s.HTTP.ThrottledFetch(ctx, rawURL, netguard.Request{Headers: headers, Timeout: timeout})
	if err != nil {
		return nil, false
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return nil, false
	}
	body, err := netguard.ReadCapped(res, 2<<20)
	if err != nil {
		return nil, false
	}
	var v any
	if json.Unmarshal(body, &v) != nil {
		return nil, false
	}
	return v, true
}

func (s *Service) searchViaPiped(ctx context.Context, q string) []YouTubeChannelResult {
	for _, instance := range pipedInstances {
		data, ok := s.getJSON(ctx, instance+"/search?q="+url.QueryEscape(q)+"&filter=channels", map[string]string{"User-Agent": netguard.BrowserUserAgent}, 6*time.Second)
		if !ok {
			continue
		}
		items, _ := data.([]any)
		if obj, isObj := data.(map[string]any); isObj {
			if l, ok := obj["items"].([]any); ok {
				items = l
			}
		}
		if len(items) == 0 {
			continue
		}
		var out []YouTubeChannelResult
		for _, it := range items {
			m, _ := it.(map[string]any)
			link := jsonStr(m, "url")
			if jsonStr(m, "type") != "channel" && !strings.HasPrefix(link, "/channel/") {
				continue
			}
			ch := YouTubeChannelResult{
				ID: strings.TrimPrefix(link, "/channel/"), Title: jsonStr(m, "name"), Description: jsonStr(m, "description"),
				ThumbnailURL: jsonStr(m, "thumbnail"),
			}
			if link == "" {
				ch.ID = jsonStr(m, "id")
			}
			if ch.Title == "" {
				ch.Title = jsonStr(m, "title")
			}
			if ch.ThumbnailURL == "" {
				ch.ThumbnailURL = jsonStr(m, "avatarUrl")
			}
			switch v := m["subscribers"].(type) {
			case float64:
				ch.SubscriberCount = formatSubCount(v)
			case string:
				ch.SubscriberCount = v
			}
			if ch.ID != "" {
				out = append(out, ch)
			}
			if len(out) == 10 {
				break
			}
		}
		return out
	}
	return nil
}

func (s *Service) searchViaInvidious(ctx context.Context, q string) []YouTubeChannelResult {
	for _, instance := range invidiousInstances {
		data, ok := s.getJSON(ctx, instance+"/api/v1/search?q="+url.QueryEscape(q)+"&type=channel", map[string]string{"User-Agent": netguard.BrowserUserAgent}, 6*time.Second)
		if !ok {
			continue
		}
		items, _ := data.([]any)
		if len(items) == 0 {
			continue
		}
		var out []YouTubeChannelResult
		for _, it := range items {
			m, _ := it.(map[string]any)
			if jsonStr(m, "type") != "channel" {
				continue
			}
			ch := YouTubeChannelResult{ID: jsonStr(m, "authorId"), Title: jsonStr(m, "author"), Description: jsonStr(m, "description")}
			if thumbs, _ := m["authorThumbnails"].([]any); len(thumbs) > 0 {
				last, _ := thumbs[len(thumbs)-1].(map[string]any)
				first, _ := thumbs[0].(map[string]any)
				ch.ThumbnailURL = jsonStr(last, "url")
				if ch.ThumbnailURL == "" {
					ch.ThumbnailURL = jsonStr(first, "url")
				}
			}
			if n, ok := m["subCount"].(float64); ok && n != 0 {
				ch.SubscriberCount = formatSubCount(n)
			}
			if ch.ID != "" {
				out = append(out, ch)
			}
			if len(out) == 10 {
				break
			}
		}
		return out
	}
	return nil
}

func (s *Service) searchYouTube(e *core.RequestEvent) error {
	q := e.Request.URL.Query().Get("q")
	if q == "" {
		return httperr.BadRequest("Missing query parameter: q")
	}
	ctx := context.WithoutCancel(e.Request.Context())
	// Piped first (tends to be more reliable), then Invidious.
	channels := s.searchViaPiped(ctx, q)
	if len(channels) == 0 {
		channels = s.searchViaInvidious(ctx, q)
	}
	if channels == nil {
		channels = []YouTubeChannelResult{}
	}
	return e.JSON(http.StatusOK, map[string]any{"results": channels})
}

// ─── Reddit subreddit search ────────────────────────────────────────────

func (s *Service) searchReddit(e *core.RequestEvent) error {
	q := e.Request.URL.Query().Get("q")
	if q == "" {
		return httperr.BadRequest("Missing query parameter: q")
	}
	empty := map[string]any{"results": []any{}}
	data, ok := s.getJSON(context.WithoutCancel(e.Request.Context()),
		"https://www.reddit.com/subreddits/search.json?q="+url.QueryEscape(q)+"&limit=10&raw_json=1",
		map[string]string{"User-Agent": "Lighthouse/1.0 (Feed Reader)", "Accept": "application/json"}, 8*time.Second)
	if !ok {
		return e.JSON(http.StatusOK, empty)
	}
	root, _ := data.(map[string]any)
	d, _ := root["data"].(map[string]any)
	children, _ := d["children"].([]any)
	if children == nil {
		return e.JSON(http.StatusOK, empty)
	}
	results := []map[string]any{}
	for _, c := range children {
		child, _ := c.(map[string]any)
		if jsonStr(child, "kind") != "t5" {
			continue
		}
		cd, _ := child["data"].(map[string]any)
		name := jsonStr(cd, "display_name")
		subs, _ := cd["subscribers"].(float64)
		var icon any
		if v := jsonStr(cd, "icon_img"); v != "" {
			icon = v
		} else if cs, ok := cd["community_icon"].(string); ok && cs != "" {
			icon = strings.SplitN(cs, "?", 2)[0]
		}
		over18, _ := cd["over18"].(bool)
		results = append(results, map[string]any{
			"name": name, "title": or(jsonStr(cd, "title"), name), "description": jsonStr(cd, "public_description"),
			"subscribers": int64(subs), "iconUrl": icon, "over18": over18,
		})
	}
	return e.JSON(http.StatusOK, map[string]any{"results": results})
}
