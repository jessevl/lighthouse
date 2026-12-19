// @file routes_resolve.go
// @description The Add sheet's lookups and the player's chapters: POST /v1/resolve (what feed does this link lead to: an Apple Podcasts page, a YouTube address or any site), GET /v1/podcasts/search, and GET /v1/entries/:id/chapters (stored chapters first, else the chapters file is fetched once and kept). The directory itself (iTunes search and lookup, the 24 h cache, the subscribed marks) is internal/podcasts.
// Used by: RegisterRoutes.
//
// Every URL that came from a user goes through SafeFetch; the iTunes calls are to a fixed service.
package feeds

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/httperr"
	"lighthouse/internal/netguard"
	"lighthouse/internal/podcasts"
)

// ResolveCandidate is one feed the link may lead to. The JSON names are part of the API.
type ResolveCandidate struct {
	FeedURL          string   `json:"feed_url"`
	Title            string   `json:"title"`
	Kind             string   `json:"kind"`
	SiteURL          string   `json:"site_url"`
	ArtworkURL       string   `json:"artwork_url"`
	Description      string   `json:"description"`
	PerWeek          *float64 `json:"per_week,omitempty"`
	AvgMinutes       *int     `json:"avg_minutes,omitempty"`
	Episodes         *int     `json:"episodes,omitempty"`
	SubscribedFeedID string   `json:"subscribed_feed_id,omitempty"`
}

var schemeRe = regexp.MustCompile(`(?i)^[a-z][a-z0-9+.-]*://`)

// NormalizeInputURL adds https:// to a bare host and trims; anything that is not a URL is a 400.
func NormalizeInputURL(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", httperr.BadRequest("url is required")
	}
	if !schemeRe.MatchString(s) {
		s = "https://" + s
	}
	u, err := url.Parse(s)
	if err != nil || u.Host == "" {
		return "", httperr.BadRequest("Invalid URL: " + raw)
	}
	if u.Path == "" {
		u.Path = "/" // as URL.href writes a bare origin
	}
	return u.String(), nil
}

var appleID = regexp.MustCompile(`/id(\d+)(?:[/?#]|$)`)

// peek is a feed described far enough for the Add sheet.
type peek struct {
	title, site, kind, artwork string
	perWeek                    *float64
	avgMinutes, episodes       *int
}

// peekFeed fetches and parses a feed far enough to describe it; nil when it cannot be read.
func (s *Service) peekFeedFull(ctx context.Context, feedURL string) *peek {
	if err := s.HTTP.ValidateFeedURL(feedURL); err != nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	r, err := s.source.Fetch(ctx, &Feed{FeedURL: feedURL})
	if err != nil || r.NotModified {
		if err != nil {
			s.Log.Debug("Resolve: could not read feed", "feed_url", feedURL, "error", err)
		}
		return nil
	}
	kind := DetectKind(feedURL, "", r.Entries)
	p := &peek{title: ShortTitle(r.Title, r.SiteURL, feedURL), site: r.SiteURL, kind: kind, artwork: r.ArtworkURL}
	if sum := summaryOf(r); sum.PerWeek != 0 {
		pw := sum.PerWeek
		p.perWeek = &pw
	}
	if kind != "articles" {
		n := len(r.Entries)
		p.episodes = &n
		total, count := 0, 0
		for _, e := range r.Entries {
			if e.Duration > 0 {
				total += e.Duration
				count++
			}
		}
		if count > 0 {
			avg := int(float64(total)/float64(count)/60 + 0.5)
			p.avgMinutes = &avg
		}
	}
	return p
}

func candidate(feedURL string, p *peek, base ResolveCandidate) ResolveCandidate {
	c := ResolveCandidate{FeedURL: feedURL, Description: base.Description}
	pick := func(vals ...string) string {
		for _, v := range vals {
			if v != "" {
				return v
			}
		}
		return ""
	}
	var pTitle, pKind, pSite, pArt string
	if p != nil {
		pTitle, pKind, pSite, pArt = p.title, p.kind, p.site, p.artwork
	}
	c.Title = pick(base.Title, pTitle, feedURL)
	c.Kind = pick(base.Kind, pKind, "articles")
	c.SiteURL = pick(base.SiteURL, pSite)
	c.ArtworkURL = pick(base.ArtworkURL, pArt)
	if p != nil {
		c.PerWeek, c.AvgMinutes = p.perWeek, p.avgMinutes
	}
	c.Episodes = base.Episodes
	if c.Episodes == nil && p != nil {
		c.Episodes = p.episodes
	}
	return c
}

func (s *Service) resolveYouTube(ctx context.Context, t *YouTubeTarget) []ResolveCandidate {
	var feedURL, site string
	base := ResolveCandidate{Kind: "channel"}
	switch t.Type {
	case "channel_id":
		feedURL, site = ChannelFeedURL(t.ChannelID), "https://www.youtube.com/channel/"+t.ChannelID
	case "playlist":
		feedURL, site = PlaylistFeedURL(t.PlaylistID), "https://www.youtube.com/playlist?list="+t.PlaylistID
	default:
		pageURL := t.URL
		if t.Type == "video" {
			pageURL = "https://www.youtube.com/watch?v=" + url.QueryEscape(t.VideoID)
		}
		page := FetchYouTubePage(ctx, s.HTTP, pageURL)
		id := ""
		if page != "" {
			id = ExtractChannelID(page)
		}
		if page == "" || id == "" {
			return nil
		}
		feedURL, site = ChannelFeedURL(id), "https://www.youtube.com/channel/"+id
		// A channel page's title, picture and blurb describe the channel; a watch page's describe the video.
		if t.Type == "page" {
			info := ExtractPageInfo(page)
			base.Title, base.ArtworkURL, base.Description = info.Title, info.ArtworkURL, info.Description
		}
	}
	// A channel found from a video, or from its id, has no picture yet (the feed names none and a watch page's og:image is the video's): the channel's own page has it, as a pasted @handle's does. A playlist has none either: its page's og:image is the playlist's own picture.
	if base.ArtworkURL == "" && site != "" {
		if page := FetchYouTubePage(ctx, s.HTTP, site); page != "" {
			base.ArtworkURL = ExtractPageInfo(page).ArtworkURL
		}
	}
	p := s.peekFeedFull(ctx, feedURL)
	// Videos in a playlist are shown as a channel too: they are watched, not read.
	base.Kind, base.SiteURL = "channel", site
	return []ResolveCandidate{candidate(feedURL, p, base)}
}

func (s *Service) resolveOther(ctx context.Context, link string) ([]ResolveCandidate, error) {
	found, err := (&Discoverer{HTTP: s.HTTP}).Discover(ctx, link)
	if err != nil {
		return nil, err
	}
	if len(found) > 6 {
		found = found[:6]
	}
	peeks := make([]*peek, len(found))
	done := make(chan struct{}, len(found))
	for i, f := range found {
		go func() {
			defer func() { done <- struct{}{} }()
			peeks[i] = s.peekFeedFull(ctx, f.URL)
		}()
	}
	for range found {
		<-done
	}
	out := make([]ResolveCandidate, len(found))
	for i, f := range found {
		c := candidate(f.URL, peeks[i], ResolveCandidate{Title: f.Title, SiteURL: f.SiteURL})
		if c.PerWeek == nil && f.PerWeek != nil && *f.PerWeek != 0 {
			c.PerWeek = f.PerWeek
		}
		out[i] = c
	}
	return out, nil
}

func (s *Service) resolve(e *core.RequestEvent) error {
	uid := userID(e)
	var body struct {
		URL any `json:"url"`
	}
	if err := readJSON(e, &body, 0); err != nil {
		return httperr.BadRequest("url is required")
	}
	raw, ok := body.URL.(string)
	if !ok {
		return httperr.BadRequest("url is required")
	}
	link, err := NormalizeInputURL(raw)
	if err != nil {
		return err
	}
	ctx := e.Request.Context()
	if err := s.HTTP.AssertPublicURL(ctx, link, true); err != nil {
		return err
	}

	candidates := []ResolveCandidate{}
	u, _ := url.Parse(link)
	switch {
	case strings.EqualFold(u.Hostname(), "podcasts.apple.com") && appleID.MatchString(u.Path):
		id := appleID.FindStringSubmatch(u.Path)[1]
		if show, ok := s.Directory.Lookup(ctx, id); ok {
			p := s.peekFeedFull(ctx, show.FeedURL)
			base := ResolveCandidate{Title: show.Title, Kind: "show", ArtworkURL: show.ArtworkURL, Description: show.Author}
			if show.Episodes > 0 {
				n := show.Episodes
				base.Episodes = &n
			}
			candidates = []ResolveCandidate{candidate(show.FeedURL, p, base)}
		}
	default:
		if target := ClassifyYouTubeURL(link); target != nil {
			candidates = s.resolveYouTube(ctx, target)
		} else if found, err := s.resolveOther(ctx, link); err != nil {
			s.Log.Debug("Resolve failed", "url", link, "error", err)
		} else {
			candidates = found
		}
	}
	for i := range candidates {
		id, err := podcasts.SubscribedFeedID(s.App, uid, candidates[i].FeedURL)
		if err != nil {
			return err
		}
		candidates[i].SubscribedFeedID = id
	}
	if candidates == nil {
		candidates = []ResolveCandidate{}
	}
	return e.JSON(http.StatusOK, map[string]any{"candidates": candidates})
}

func (s *Service) podcastSearch(e *core.RequestEvent) error {
	q := strings.TrimSpace(e.Request.URL.Query().Get("q"))
	if q == "" {
		return httperr.BadRequest("Missing query parameter: q")
	}
	results, err := podcasts.WithSubscribed(s.App, userID(e), s.Directory.Search(e.Request.Context(), q))
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, results)
}

// podcastTop answers Browse: the top shows of a country (default us) and an optional category (an Apple genre id), with the ones the user follows marked.
func (s *Service) podcastTop(e *core.RequestEvent) error {
	q := e.Request.URL.Query()
	country := q.Get("country")
	if country == "" {
		country = "us"
	}
	results, err := podcasts.WithSubscribed(s.App, userID(e), s.Directory.Top(e.Request.Context(), country, q.Get("category")))
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, results)
}

// chapters returns the entry's chapters: the stored ones, else the chapters file named in media_meta, fetched once
// and kept.
func (s *Service) chapters(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	var raw string
	if err := s.App.DB().NewQuery(`SELECT media_meta FROM entries WHERE id = {:id} AND user_id = {:u}`).Bind(dbx.Params{"id": id, "u": uid}).Row(&raw); err != nil {
		return httperr.NotFound("Entry not found")
	}
	meta := parseJSONObject(raw)
	if list, ok := meta["chapters"].([]any); ok && len(list) > 0 {
		return e.JSON(http.StatusOK, list)
	}
	chaptersURL, _ := meta["chapters_url"].(string)
	if chaptersURL == "" {
		return e.JSON(http.StatusOK, []any{})
	}
	empty := func() error { return e.JSON(http.StatusOK, []any{}) }
	if err := s.HTTP.ValidateFeedURL(chaptersURL); err != nil {
		s.Log.Debug("Chapters fetch failed", "entry_id", id, "error", err)
		return empty()
	}
	res, err := s.HTTP.SafeFetch(context.WithoutCancel(e.Request.Context()), chaptersURL, netguard.Request{
		Headers: map[string]string{"User-Agent": netguard.BrowserUserAgent, "Accept": "application/json, */*"}, Timeout: 8 * time.Second,
	})
	if err != nil {
		s.Log.Debug("Chapters fetch failed", "entry_id", id, "error", err)
		return empty()
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return empty()
	}
	body, err := netguard.ReadCapped(res, 2<<20)
	if err != nil {
		return empty()
	}
	var data any
	if json.Unmarshal(body, &data) != nil {
		return empty()
	}
	chapters := feedkit.ParseChaptersJSON(data)
	if len(chapters) > 0 {
		meta["chapters"] = chapters
		merged, _ := json.Marshal(meta)
		if _, err := exec(s.App, `UPDATE entries SET media_meta = {:m} WHERE id = {:id} AND user_id = {:u}`,
			dbx.Params{"m": types.JSONRaw(merged).String(), "id": id, "u": uid}); err != nil {
			return err
		}
	}
	return e.JSON(http.StatusOK, chapters)
}
