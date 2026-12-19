// @file directory.go
// @description The Apple Podcasts directory: search and id lookup through the iTunes Search API, with a one-day in-memory cache of searches, and the helpers that mark results the user already follows.
// Used by: artwork.go; internal/feeds (GET /v1/podcasts/search and POST /v1/resolve call Search, Lookup and WithSubscribed); internal/server.
//
// Cache: a search is kept 24 hours by its lower-cased, trimmed query, at most 300 queries. Upstream failures give an
// empty list and are not cached. Pacing and read caps come from outside.Client; the host is fixed (iTunes).
package podcasts

import (
	"context"
	"encoding/json"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/outside"
)

// ITunesHost is the iTunes API base.
const ITunesHost = "https://itunes.apple.com"

const (
	// SearchTTL is how long a search is served from memory.
	SearchTTL   = 24 * time.Hour
	searchMax   = 300
	itunesBody  = 2 << 20
	itunesLimit = 8 * time.Second
)

// Result is one show of the directory.
type Result struct {
	Title            string `json:"title"`
	Author           string `json:"author"`
	FeedURL          string `json:"feed_url"`
	ArtworkURL       string `json:"artwork_url"`
	Genre            string `json:"genre"`
	Episodes         int    `json:"episodes"`
	SubscribedFeedID string `json:"subscribed_feed_id,omitempty"`
}

// Directory searches the Apple Podcasts directory.
type Directory struct {
	Client *outside.Client
	// Host is the API base (tests point it at a stub); empty means ITunesHost.
	Host string

	searches outside.Cache[[]Result]
	charts   outside.Cache[[]Result]
}

// NewDirectory returns a Directory on a client.
func NewDirectory(c *outside.Client) *Directory {
	return &Directory{Client: c, searches: outside.Cache[[]Result]{TTL: SearchTTL, Max: searchMax}, charts: outside.Cache[[]Result]{TTL: ChartsTTL, Max: 120}}
}

func (d *Directory) host() string {
	if d.Host != "" {
		return d.Host
	}
	return ITunesHost
}

func asString(v any) string { s, _ := v.(string); return s }

// MapResult turns one iTunes result into a Result; false for results without a feed URL.
func MapResult(item map[string]any) (Result, bool) {
	feed := asString(item["feedUrl"])
	if feed == "" {
		return Result{}, false
	}
	first := func(keys ...string) string {
		for _, k := range keys {
			if s := asString(item[k]); s != "" {
				return s
			}
		}
		return ""
	}
	genre := asString(item["primaryGenreName"])
	if genre == "" {
		if gs, ok := item["genres"].([]any); ok {
			for _, g := range gs {
				if s := asString(g); s != "" && s != "Podcasts" {
					genre = s
					break
				}
			}
		}
	}
	return Result{
		Title:      first("collectionName", "trackName"),
		Author:     asString(item["artistName"]),
		FeedURL:    feed,
		ArtworkURL: first("artworkUrl600", "artworkUrl100", "artworkUrl60"),
		Genre:      genre,
		Episodes:   trackCount(item["trackCount"]),
	}, true
}

// trackCount is JS's Number(x) || 0 for the values iTunes sends (a number or a numeric string).
func trackCount(v any) int {
	switch n := v.(type) {
	case float64:
		return int(n)
	case string:
		if f, err := strconv.ParseFloat(strings.TrimSpace(n), 64); err == nil {
			return int(f)
		}
	}
	return 0
}

// MapResults reads the `results` array of an iTunes answer.
func MapResults(data any) []Result {
	out := []Result{}
	root, _ := data.(map[string]any)
	list, _ := root["results"].([]any)
	for _, it := range list {
		if m, ok := it.(map[string]any); ok {
			if r, ok := MapResult(m); ok {
				out = append(out, r)
			}
		}
	}
	return out
}

// Search finds shows; results are cached for a day. A failed search is an empty list (and not cached).
func (d *Directory) Search(ctx context.Context, q string) []Result {
	q = strings.TrimSpace(q)
	res, err := d.searches.Do(strings.ToLower(q), func() ([]Result, error) {
		u := d.host() + "/search?media=podcast&limit=20&term=" + url.QueryEscape(q)
		body, err := d.Client.Get(context.WithoutCancel(ctx), u, itunesBody, itunesLimit, "application/json")
		if err != nil {
			return nil, err
		}
		var data any
		if err := json.Unmarshal(body, &data); err != nil {
			return nil, err
		}
		return MapResults(data), nil
	})
	if err != nil {
		return []Result{}
	}
	return res
}

// ClearSearchCache empties the cache (tests).
func (d *Directory) ClearSearchCache() { d.searches.Clear() }

var appleIDRe = regexp.MustCompile(`^\d+$`)

// Lookup finds one show by its Apple Podcasts id; false when unknown or on failure.
func (d *Directory) Lookup(ctx context.Context, id string) (Result, bool) {
	if !appleIDRe.MatchString(id) {
		return Result{}, false
	}
	body, err := d.Client.Get(ctx, d.host()+"/lookup?entity=podcast&id="+id, itunesBody, itunesLimit, "application/json")
	if err != nil {
		return Result{}, false
	}
	var data any
	if json.Unmarshal(body, &data) != nil {
		return Result{}, false
	}
	if rs := MapResults(data); len(rs) > 0 {
		return rs[0], true
	}
	return Result{}, false
}

var schemeWWW = regexp.MustCompile(`^https?://(www\.)?`)

// NormalizeFeedURL makes the same feed compare equal across scheme, a leading www and a trailing slash.
func NormalizeFeedURL(u string) string {
	u = schemeWWW.ReplaceAllString(strings.ToLower(strings.TrimSpace(u)), "")
	return strings.TrimRight(u, "/")
}

// userFeedURLs maps normalised feed URLs to the user's feed ids.
func userFeedURLs(app core.App, userID string) (map[string]string, error) {
	var rows []struct {
		ID      string `db:"id"`
		FeedURL string `db:"feed_url"`
	}
	if err := app.DB().NewQuery(`SELECT id, feed_url FROM feeds WHERE user_id = {:u}`).Bind(dbx.Params{"u": userID}).All(&rows); err != nil {
		return nil, err
	}
	m := make(map[string]string, len(rows))
	for _, r := range rows {
		if _, dup := m[NormalizeFeedURL(r.FeedURL)]; !dup {
			m[NormalizeFeedURL(r.FeedURL)] = r.ID
		}
	}
	return m, nil
}

// SubscribedFeedID is the id of the user's feed with this URL, or "".
func SubscribedFeedID(app core.App, userID, feedURL string) (string, error) {
	m, err := userFeedURLs(app, userID)
	if err != nil {
		return "", err
	}
	return m[NormalizeFeedURL(feedURL)], nil
}

// WithSubscribed marks the results the user already follows (SubscribedFeedID), without changing the input.
func WithSubscribed(app core.App, userID string, items []Result) ([]Result, error) {
	if len(items) == 0 {
		return items, nil
	}
	m, err := userFeedURLs(app, userID)
	if err != nil {
		return nil, err
	}
	out := make([]Result, len(items))
	for i, it := range items {
		it.SubscribedFeedID = m[NormalizeFeedURL(it.FeedURL)]
		out[i] = it
	}
	return out, nil
}
