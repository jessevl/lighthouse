// @file routes_feeds.go
// @description Feed routes: list with health fields, counters, create (SSRF-checked, with a metadata fetch), update (SSRF-checked new addresses, secrets kept unless replaced), delete, refresh, mark all read, icon, stats, entries, discovery and the default full-text policy.
// Used by: RegisterRoutes.
//
// A feed's password and cookie never leave the server: the fields are sent empty beside has_password and has_cookie,
// and a PUT with an empty or missing field keeps the stored secret (a string replaces it, null clears it).
package feeds

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/httperr"
	"lighthouse/internal/netguard"
)

// Full-text policies and sources.
var (
	FetchPolicies  = []string{"rss_only", "on_demand", "always"}
	ContentSources = []string{"site", "archive_today"}
)

// DefaultFetchPolicy is the full-text policy a new feed starts with: Settings, Reading, "Fetch the full page"
// (always when unset).
func (s *Service) DefaultFetchPolicy(userID string) string {
	if v, ok := userSetting(s.Settings, userID, "feeds.default_content_fetch_policy"); ok {
		if str, ok := v.(string); ok && contains(FetchPolicies, str) {
			return str
		}
	}
	return "always"
}

// SecretUpdate reads a PUT's value for a secret field: a non-empty string replaces it, nil (JSON null) clears it, and
// an empty string, a missing field or any other type leaves it unchanged (ok false).
func SecretUpdate(present bool, v any) (value string, ok bool) {
	if !present {
		return "", false
	}
	if v == nil {
		return "", true
	}
	if s, isString := v.(string); isString && s != "" {
		return s, true
	}
	return "", false
}

const feedSelect = `
	SELECT f.*, c.title AS category_title, c.hide_globally AS category_hide_globally, fi.icon_id%s
	FROM feeds f
	JOIN categories c ON f.category_id = c.id
	LEFT JOIN feed_icons fi ON f.id = fi.feed_id%s
`

// formatFeed is the feed JSON from a feedSelect row; health says the row carries last_entry_at and entries_30d.
func formatFeed(row dbx.NullStringMap, health bool) map[string]any {
	var sourceConfig any = map[string]any{}
	if raw := str(row, "source_config"); raw != "" {
		var v any
		if json.Unmarshal([]byte(raw), &v) == nil && v != nil {
			sourceConfig = v
		}
	}
	var failing any
	if f := str(row, "failing_since"); f != "" {
		failing = f
	}
	contentSource := str(row, "content_source")
	if !contains(ContentSources, contentSource) {
		contentSource = "site"
	}
	out := map[string]any{
		"id": str(row, "id"), "user_id": str(row, "user_id"), "feed_url": str(row, "feed_url"), "site_url": str(row, "site_url"),
		"title": str(row, "title"), "description": str(row, "description"), "checked_at": str(row, "checked_at"),
		"next_check_at": str(row, "next_check_at"), "etag_header": str(row, "etag_header"),
		"last_modified_header": str(row, "last_modified_header"), "parsing_error_message": str(row, "parsing_error_message"),
		"parsing_error_count": integer(row, "parsing_error_count"), "failing_since": failing,
		"scraper_rules": str(row, "scraper_rules"), "blocklist_rules": str(row, "blocklist_rules"), "keeplist_rules": str(row, "keeplist_rules"),
		"crawler": boolean(row, "crawler"), "content_fetch_policy": or(str(row, "content_fetch_policy"), "rss_only"),
		"content_source": contentSource, "user_agent": str(row, "user_agent"),
		// Secrets never leave the server: the fields stay, empty, beside a flag.
		"cookie": "", "has_cookie": str(row, "cookie") != "", "username": str(row, "username"), "password": "",
		"has_password": str(row, "password") != "", "disabled": boolean(row, "disabled"),
		"no_media_player": boolean(row, "no_media_player"), "ignore_http_cache": boolean(row, "ignore_http_cache"),
		"hide_globally": boolean(row, "hide_globally"), "source_type": or(str(row, "source_type"), "rss"),
		"kind": or(str(row, "kind"), "articles"), "artwork_url": str(row, "artwork_url"), "source_config": sourceConfig,
		"category": map[string]any{
			"id": str(row, "category_id"), "title": str(row, "category_title"), "user_id": str(row, "user_id"),
			"hide_globally": boolean(row, "category_hide_globally"),
		},
	}
	if icon := str(row, "icon_id"); icon != "" {
		out["icon"] = map[string]any{"feed_id": str(row, "id"), "icon_id": icon}
	}
	if health {
		out["last_entry_at"] = nullable(row, "last_entry_at")
		out["entries_30d"] = integer(row, "entries_30d")
	}
	return out
}

// ownFeedRow loads one feed with its folder and icon, or a 404.
func (s *Service) ownFeedRow(uid, id string) (dbx.NullStringMap, error) {
	var rows []dbx.NullStringMap
	err := s.App.DB().NewQuery(fmt.Sprintf(feedSelect, "", "") + ` WHERE f.id = {:id} AND f.user_id = {:u}`).Bind(dbx.Params{"id": id, "u": uid}).All(&rows)
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, httperr.NotFound("Feed not found")
	}
	return rows[0], nil
}

func (s *Service) listFeeds(e *core.RequestEvent) error {
	uid := userID(e)
	since := feedkit.ToISO(time.Now().Add(-30 * 24 * time.Hour))
	var rows []dbx.NullStringMap
	// One grouped pass over entries instead of per-row subqueries.
	err := s.App.DB().NewQuery(fmt.Sprintf(feedSelect,
		", s.last_entry_at, COALESCE(s.entries_30d, 0) AS entries_30d",
		` LEFT JOIN (
		SELECT feed_id, MAX(published_at) AS last_entry_at, SUM(CASE WHEN published_at >= {:since} THEN 1 ELSE 0 END) AS entries_30d
		FROM entries WHERE user_id = {:u} GROUP BY feed_id
	) s ON s.feed_id = f.id`) + ` WHERE f.user_id = {:u} AND f.source_type != 'saved' ORDER BY f.title ASC`).Bind(dbx.Params{"since": since, "u": uid}).All(&rows)
	if err != nil {
		return err
	}
	out := make([]map[string]any, len(rows))
	for i, r := range rows {
		out[i] = formatFeed(r, true)
	}
	return e.JSON(http.StatusOK, out)
}

func (s *Service) feedCounters(e *core.RequestEvent) error {
	var rows []dbx.NullStringMap
	err := s.App.DB().NewQuery(`SELECT feed_id, status, COUNT(*) AS count FROM entries WHERE user_id = {:u} GROUP BY feed_id, status`).Bind(dbx.Params{"u": userID(e)}).All(&rows)
	if err != nil {
		return err
	}
	reads, unreads := map[string]int{}, map[string]int{}
	for _, r := range rows {
		switch str(r, "status") {
		case "read":
			reads[str(r, "feed_id")] += integer(r, "count")
		case "unread":
			unreads[str(r, "feed_id")] += integer(r, "count")
		}
	}
	return e.JSON(http.StatusOK, map[string]any{"reads": reads, "unreads": unreads})
}

func (s *Service) refreshAll(e *core.RequestEvent) error {
	// Every feed of the user is due on the next tick, and a tick starts now.
	if _, err := exec(s.App, `UPDATE feeds SET next_check_at = {:now} WHERE user_id = {:u} AND disabled = 0`, dbx.Params{"now": feedkit.SQLNow(), "u": userID(e)}); err != nil {
		return err
	}
	s.Go(func(ctx context.Context) { s.Tick(ctx) })
	return e.NoContent(http.StatusNoContent)
}

func (s *Service) setFetchPolicy(e *core.RequestEvent) error {
	var body struct {
		Policy any `json:"policy"`
	}
	_ = readJSON(e, &body, 0)
	policy, _ := body.Policy.(string)
	if !contains(FetchPolicies, policy) {
		return httperr.BadRequest("policy must be rss_only, on_demand or always")
	}
	n, err := exec(s.App, `UPDATE feeds SET content_fetch_policy = {:p}, crawler = {:c} WHERE user_id = {:u} AND source_type = 'rss'`,
		dbx.Params{"p": policy, "c": policy == "always", "u": userID(e)})
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, map[string]any{"updated": n})
}

func (s *Service) discover(e *core.RequestEvent) error {
	var body struct {
		URL string `json:"url"`
	}
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	if body.URL == "" {
		return httperr.BadRequest("url is required")
	}
	ctx := e.Request.Context()
	if err := s.HTTP.AssertPublicURL(ctx, body.URL, true); err != nil {
		return err
	}
	found, err := (&Discoverer{HTTP: s.HTTP}).Discover(ctx, body.URL)
	if err != nil {
		if _, ok := httperr.As(err); ok {
			return err
		}
		return httperr.BadRequest(err.Error())
	}
	return e.JSON(http.StatusOK, found)
}

func (s *Service) getFeed(e *core.RequestEvent) error {
	row, err := s.ownFeedRow(userID(e), e.Request.PathValue("id"))
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, formatFeed(row, false))
}

var rawTitleRe = regexp.MustCompile(`(?is)<title[^>]*>(?:<!\[CDATA\[)?\s*(.*?)\s*(?:\]\]>)?</title>`)
var looksLikeURL = regexp.MustCompile(`(?i)^https?://`)

// peekFeed fetches a feed far enough to name it: its title and site. Failures are not errors (the feed is saved
// with defaults and the scheduler reports the problem).
func (s *Service) peekFeed(ctx context.Context, feedURL, userAgent string) (title, site string) {
	res, err := s.HTTP.SafeFetch(ctx, feedURL, netguard.Request{Headers: netguard.FeedFetchHeaders(netguard.FeedHeaderSource{UserAgent: userAgent})})
	if err != nil {
		return "", ""
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return "", ""
	}
	body, err := netguard.ReadCapped(res, 0)
	if err != nil {
		return "", ""
	}
	if parsed, err := ParseFeed(body, feedURL, time.Now()); err == nil {
		return parsed.Title, parsed.SiteURL
	}
	// Not parseable as a feed: the first <title> of the raw text is better than nothing.
	if m := rawTitleRe.FindStringSubmatch(strings.ToValidUTF8(string(body), "")); m != nil {
		return strings.TrimSpace(m[1]), ""
	}
	return "", ""
}

func (s *Service) createFeed(e *core.RequestEvent) error {
	uid := userID(e)
	var body struct {
		FeedURL            string         `json:"feed_url"`
		CategoryID         any            `json:"category_id"`
		Crawler            bool           `json:"crawler"`
		UserAgent          string         `json:"user_agent"`
		Username           string         `json:"username"`
		Password           string         `json:"password"`
		ScraperRules       string         `json:"scraper_rules"`
		BlocklistRules     string         `json:"blocklist_rules"`
		KeeplistRules      string         `json:"keeplist_rules"`
		ContentFetchPolicy string         `json:"content_fetch_policy"`
		SourceType         string         `json:"source_type"`
		SourceConfig       map[string]any `json:"source_config"`
		Title              string         `json:"title"`
		Kind               *string        `json:"kind"`
		Media              any            `json:"media"`
		Start              any            `json:"start"`
	}
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	sourceType := or(body.SourceType, "rss")
	if body.FeedURL == "" && sourceType == "rss" {
		return httperr.BadRequest("feed_url is required")
	}
	ctx := e.Request.Context()
	if body.FeedURL != "" {
		if err := s.HTTP.AssertPublicURL(ctx, body.FeedURL, true); err != nil {
			return err
		}
	}
	// Kind: given, else a YouTube feed URL is a channel and anything else is articles (the refresh refines it).
	kind := "articles"
	if body.Kind != nil {
		if !contains(FeedKinds, *body.Kind) {
			return httperr.BadRequest("kind must be articles, show or channel")
		}
		kind = *body.Kind
	} else if regexp.MustCompile(`(?i)youtube[.]com[/]feeds`).MatchString(body.FeedURL) {
		kind = "channel"
	}
	var mediaPatch *RulesPatch
	if body.Media != nil {
		p, err := ValidateRulesPatch(body.Media)
		if err != nil {
			return err
		}
		mediaPatch = &p
	}
	start := ""
	if body.Start != nil {
		v, err := ValidateStart(body.Start)
		if err != nil {
			return err
		}
		start = v
	}

	// Every feed needs a parent folder: the first by title, creating "Feeds" when the user has none yet.
	categoryID := stringID(body.CategoryID)
	if categoryID == "" || categoryID == "0" {
		var err error
		if categoryID, err = DefaultFolderID(s.App, uid); err != nil {
			return err
		}
	}
	if _, err := s.ownCategory(uid, categoryID); err != nil {
		return httperr.NotFound("Category not found")
	}

	// Only use a user-supplied title when it does not look like a URL; else the feed's own title.
	title, siteURL := "", ""
	if body.Title != "" && !looksLikeURL.MatchString(body.Title) {
		title = body.Title
	}
	if body.FeedURL != "" && sourceType == "rss" {
		fetched, site := s.peekFeed(ctx, body.FeedURL, body.UserAgent)
		if title == "" {
			title = fetched
			// "World news | The Guardian" becomes "The Guardian", unless a feed of that name is followed already.
			if short := ShortTitle(fetched, site, body.FeedURL); short != fetched && !s.hasFeedTitled(uid, short) {
				title = short
			}
		}
		siteURL = site
	}
	if title == "" {
		title = or(body.FeedURL, sourceType)
	}
	policy := body.ContentFetchPolicy
	if policy == "" {
		policy = s.DefaultFetchPolicy(userID(e))
		if body.Crawler {
			policy = "always"
		}
	}
	sourceConfig := []byte("{}")
	if body.SourceConfig != nil {
		sourceConfig, _ = json.Marshal(body.SourceConfig)
	}

	if body.FeedURL != "" && sourceType == "rss" {
		// A channel whose videos were opened from search is followed in place: its quiet source becomes the feed.
		if adopted, err := s.adoptOpenedFeed(uid, body.FeedURL); err != nil {
			return err
		} else if adopted != "" {
			if _, err := exec(s.App, `UPDATE feeds SET category_id = {:c}, title = {:t}, kind = {:k}, content_fetch_policy = {:p} WHERE id = {:id}`,
				dbx.Params{"c": categoryID, "t": title, "k": kind, "p": policy, "id": adopted}); err != nil {
				return err
			}
			if start != "" || mediaPatch != nil {
				var patch RulesPatch
				if mediaPatch != nil {
					patch = *mediaPatch
				}
				if err := WriteRules(s.App, adopted, patch, start); err != nil {
					return err
				}
			}
			s.refreshInBackground(adopted)
			row, err := s.ownFeedRow(uid, adopted)
			if err != nil {
				return err
			}
			out := formatFeed(row, false)
			out["feed_id"] = adopted
			return e.JSON(http.StatusCreated, out)
		}
	}

	col, err := s.App.FindCollectionByNameOrId("feeds")
	if err != nil {
		return err
	}
	rec := core.NewRecord(col)
	rec.Set("user_id", uid)
	rec.Set("category_id", categoryID)
	rec.Set("source_type", sourceType)
	rec.Set("source_config", types.JSONRaw(sourceConfig))
	rec.Set("feed_url", body.FeedURL)
	rec.Set("site_url", siteURL)
	rec.Set("title", title)
	rec.Set("crawler", body.Crawler)
	rec.Set("content_fetch_policy", policy)
	rec.Set("content_source", "site")
	rec.Set("user_agent", body.UserAgent)
	rec.Set("username", body.Username)
	rec.Set("password", body.Password)
	rec.Set("scraper_rules", body.ScraperRules)
	rec.Set("blocklist_rules", body.BlocklistRules)
	rec.Set("keeplist_rules", body.KeeplistRules)
	rec.Set("kind", kind)
	rec.Set("created_at", feedkit.SQLNow())
	if err := s.App.Save(rec); err != nil {
		if isUnique(err) || strings.Contains(err.Error(), "constraint") {
			return httperr.Conflict("Feed already exists")
		}
		return err
	}
	// Media rules and the first-fetch choice live in feed_media (ingestion reads `start`, then resets it to 'none').
	if mediaPatch != nil || start != "" {
		var patch RulesPatch
		if mediaPatch != nil {
			patch = *mediaPatch
		}
		if err := WriteRules(s.App, rec.Id, patch, start); err != nil {
			return err
		}
	}

	// In the background: an icon for the new feed (prefer the site URL) and the first fetch.
	iconURL := or(siteURL, body.FeedURL)
	if iconURL != "" {
		id := rec.Id
		s.Go(func(ctx context.Context) { s.DiscoverAndStoreIcon(ctx, id, iconURL) })
	}
	s.refreshInBackground(rec.Id)

	row, err := s.ownFeedRow(uid, rec.Id)
	if err != nil {
		return err
	}
	out := formatFeed(row, false)
	out["feed_id"] = rec.Id
	return e.JSON(http.StatusCreated, out)
}

// refreshInBackground refreshes a feed by id once the caller has returned.
func (s *Service) refreshInBackground(id string) {
	s.Go(func(ctx context.Context) {
		if f, err := s.LoadFeed(id); err == nil {
			s.Refresh(ctx, f)
		}
	})
}

// LoadFeed reads a feed by id.
func (s *Service) LoadFeed(id string) (*Feed, error) {
	var rows []dbx.NullStringMap
	if err := s.App.DB().NewQuery(`SELECT * FROM feeds WHERE id = {:id}`).Bind(dbx.Params{"id": id}).All(&rows); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, httperr.NotFound("Feed not found")
	}
	return feedFromRow(rows[0]), nil
}

// textFields and boolFields are the columns a PUT may set, in the order they are checked.
var (
	updatableText = []string{"feed_url", "site_url", "title", "description", "content_fetch_policy", "content_source", "scraper_rules",
		"blocklist_rules", "keeplist_rules", "user_agent", "cookie", "username", "password", "kind"}
	updatableBool = []string{"crawler", "disabled", "no_media_player", "ignore_http_cache", "hide_globally"}
	// Changes to these affect content fetching and trigger a refresh.
	contentAffecting = map[string]bool{"crawler": true, "content_fetch_policy": true, "content_source": true, "scraper_rules": true,
		"user_agent": true, "cookie": true, "feed_url": true}
)

func (s *Service) updateFeed(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	var body map[string]any
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	existingRow, err := s.ownFeedRow(uid, id)
	if err != nil {
		return err
	}
	ctx := e.Request.Context()
	var sets []string
	args := dbx.Params{"id": id, "u": uid}
	needsRefresh := false
	old := func(k string) string {
		v := str(existingRow, k)
		switch k {
		case "content_fetch_policy":
			return or(v, "rss_only")
		case "content_source":
			return or(v, "site")
		}
		return v
	}
	set := func(k string, v any) {
		sets = append(sets, k+" = {:"+k+"}")
		args[k] = v
	}

	for _, k := range updatableText {
		raw, present := body[k]
		if !present {
			continue
		}
		var value string
		if k == "password" || k == "cookie" {
			v, ok := SecretUpdate(true, raw)
			if !ok {
				continue
			}
			value = v
		} else if raw == nil {
			value = ""
		} else if sv, ok := raw.(string); ok {
			value = sv
		} else {
			value = fmt.Sprint(raw)
		}
		// A new address passes the same SSRF check as POST /v1/feeds (the scheduler and the icon fetch use them).
		if (k == "feed_url" || k == "site_url") && value != str(existingRow, k) && value != "" {
			if _, isString := raw.(string); !isString {
				return httperr.BadRequest(k + " must be a string")
			}
			if err := s.HTTP.AssertPublicURL(ctx, value, true); err != nil {
				return err
			}
		}
		if k == "kind" && !contains(FeedKinds, value) {
			return httperr.BadRequest("kind must be articles, show or channel")
		}
		if k == "content_source" && !contains(ContentSources, value) {
			return httperr.BadRequest("content_source must be site or archive_today")
		}
		if k == "content_fetch_policy" && !contains(FetchPolicies, value) {
			return httperr.BadRequest("content_fetch_policy must be rss_only, on_demand or always")
		}
		if contentAffecting[k] && old(k) != value {
			needsRefresh = true
		}
		set(k, value)
	}
	for _, k := range updatableBool {
		raw, present := body[k]
		if !present {
			continue
		}
		b, ok := raw.(bool)
		if !ok {
			return httperr.BadRequest(k + " must be true or false")
		}
		if contentAffecting[k] && boolean(existingRow, k) != b {
			needsRefresh = true
		}
		set(k, b)
	}
	if raw, present := body["category_id"]; present {
		catID := stringID(raw)
		if _, err := s.ownCategory(uid, catID); err != nil {
			return httperr.NotFound("Category not found")
		}
		set("category_id", catID)
	}
	if raw, present := body["source_config"]; present {
		var text []byte
		switch v := raw.(type) {
		case string:
			if !json.Valid([]byte(v)) {
				return httperr.BadRequest("source_config must be JSON")
			}
			text = []byte(v)
		default:
			text, _ = json.Marshal(v)
		}
		set("source_config", string(text))
	}

	if len(sets) > 0 {
		if _, err := exec(s.App, `UPDATE feeds SET `+strings.Join(sets, ", ")+` WHERE id = {:id} AND user_id = {:u}`, args); err != nil {
			if isUnique(err) {
				return httperr.Conflict("Feed already exists")
			}
			return err
		}
	}
	// A change that affects content asks for every story's full text again and refreshes now.
	if needsRefresh {
		if _, err := exec(s.App, `UPDATE entries SET content_fetched = 0 WHERE feed_id = {:id} AND user_id = {:u}`, dbx.Params{"id": id, "u": uid}); err != nil {
			return err
		}
		s.refreshInBackground(id)
		s.Log.Info("Feed settings changed, triggered refresh", "feed_id", id)
	}
	row, err := s.ownFeedRow(uid, id)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, formatFeed(row, false))
}

func (s *Service) deleteFeed(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	if _, err := s.ownFeedRow(uid, id); err != nil {
		return err
	}
	if err := s.App.RunInTransaction(func(tx core.App) error { return deleteFeedRows(tx, id) }); err != nil {
		return err
	}
	return e.NoContent(http.StatusNoContent)
}

func (s *Service) refreshFeed(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	if _, err := s.ownFeedRow(uid, id); err != nil {
		return err
	}
	f, err := s.LoadFeed(id)
	if err != nil {
		return err
	}
	// Refresh now and wait for it; the client going away does not stop it half way.
	s.Refresh(context.WithoutCancel(e.Request.Context()), f)
	return e.NoContent(http.StatusNoContent)
}

func (s *Service) markFeedRead(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	if _, err := s.ownFeedRow(uid, id); err != nil {
		return err
	}
	_, err := exec(s.App, `UPDATE entries SET status = 'read', changed_at = {:now} WHERE feed_id = {:f} AND user_id = {:u} AND status = 'unread'`,
		dbx.Params{"now": feedkit.SQLNow(), "f": id, "u": uid})
	if err != nil {
		return err
	}
	return e.NoContent(http.StatusNoContent)
}

func (s *Service) feedIcon(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	var rows []dbx.NullStringMap
	err := s.App.DB().NewQuery(`SELECT i.* FROM icons i JOIN feed_icons fi ON i.id = fi.icon_id
		WHERE fi.feed_id = {:id} AND EXISTS (SELECT 1 FROM feeds WHERE id = {:id} AND user_id = {:u})`).Bind(dbx.Params{"id": id, "u": uid}).All(&rows)
	if err != nil {
		return err
	}
	if len(rows) == 0 {
		return httperr.NotFound("Icon not found")
	}
	return e.JSON(http.StatusOK, map[string]any{"id": str(rows[0], "id"), "data": str(rows[0], "data"), "mime_type": str(rows[0], "mime_type")})
}

// feedStats is the feed's front page: cadence, unread, the newest 40 and the best of the month.
func (s *Service) feedStats(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	if _, err := s.ownFeedRow(uid, id); err != nil {
		return err
	}
	now := time.Now()
	since30 := feedkit.ToISO(now.Add(-30 * 24 * time.Hour))
	since8w := feedkit.ToISO(now.Add(-56 * 24 * time.Hour))

	var aggRows []dbx.NullStringMap
	err := s.App.DB().NewQuery(`SELECT MAX(published_at) AS last_entry_at,
		SUM(CASE WHEN published_at >= {:s30} THEN 1 ELSE 0 END) AS entries_30d,
		SUM(CASE WHEN published_at >= {:s8w} THEN 1 ELSE 0 END) AS entries_8w,
		SUM(CASE WHEN status = 'unread' THEN 1 ELSE 0 END) AS unread
		FROM entries WHERE user_id = {:u} AND feed_id = {:f}`).Bind(dbx.Params{"s30": since30, "s8w": since8w, "u": uid, "f": id}).All(&aggRows)
	if err != nil {
		return err
	}
	var agg dbx.NullStringMap
	if len(aggRows) > 0 {
		agg = aggRows[0]
	}
	var newest []dbx.NullStringMap
	if err := s.App.DB().NewQuery(`SELECT id, status FROM entries WHERE user_id = {:u} AND feed_id = {:f} ORDER BY published_at DESC, rowid DESC LIMIT 40`).Bind(dbx.Params{"u": uid, "f": id}).All(&newest); err != nil {
		return err
	}
	var best []dbx.NullStringMap
	if err := s.App.DB().NewQuery(`SELECT id, title, reading_time, published_at, image_url, starred FROM entries
		WHERE user_id = {:u} AND feed_id = {:f} AND published_at >= {:s30}
		ORDER BY starred DESC, reading_time DESC, published_at DESC LIMIT 3`).Bind(dbx.Params{"u": uid, "f": id, "s30": since30}).All(&best); err != nil {
		return err
	}
	n40 := make([]map[string]any, len(newest))
	for i, r := range newest {
		n40[i] = map[string]any{"id": str(r, "id"), "status": str(r, "status")}
	}
	b30 := make([]map[string]any, len(best))
	for i, r := range best {
		b30[i] = map[string]any{
			"id": str(r, "id"), "title": titleTagRe.ReplaceAllString(str(r, "title"), ""), "reading_time": integer(r, "reading_time"),
			"published_at": str(r, "published_at"), "image_url": str(r, "image_url"), "starred": boolean(r, "starred"),
		}
	}
	perWeek := float64(int(float64(integer(agg, "entries_8w"))/8*10+0.5)) / 10
	return e.JSON(http.StatusOK, map[string]any{
		"entries_30d": integer(agg, "entries_30d"), "per_week": perWeek, "last_entry_at": nullable(agg, "last_entry_at"),
		"unread": integer(agg, "unread"), "newest_40": n40, "best_30d": b30,
	})
}

func (s *Service) feedEntries(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	if _, err := s.ownFeedRow(uid, id); err != nil {
		return err
	}
	params := queryParams(e)
	params["feed_id"] = id
	out, err := QueryEntries(s.App, uid, params)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, out)
}

// hasFeedTitled reports whether the user already follows a feed with this title (letter case ignored).
func (s *Service) hasFeedTitled(uid, title string) bool {
	var n int
	err := s.App.DB().NewQuery(`SELECT COUNT(*) FROM feeds WHERE user_id = {:uid} AND LOWER(title) = LOWER({:title})`).
		Bind(dbx.Params{"uid": uid, "title": title}).Row(&n)
	return err == nil && n > 0
}
