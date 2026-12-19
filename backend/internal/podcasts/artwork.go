// @file artwork.go
// @description GET /v1/podcast-artwork/{feedId}: cover art URLs for the user's podcast feeds. A feed's own artwork_url (from itunes:image) wins; otherwise iTunes is searched by title and the answer is kept in the podcast_artwork collection for 30 days.
// Used by: internal/server (registers the routes on the /v1 group).
//
// The routes return URLs (resized by rewriting iTunes' /600x600bb path); no image goes through the server. Feeds that
// are not the user's 404. A failed iTunes call is not cached
// as "no artwork": only an answer is cached (found or not found).
package podcasts

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"github.com/jessevl/frameer/go/apierr"

	"lighthouse/internal/outside"
)

const (
	artworkTTL  = 30 * 24 * time.Hour
	timeFormat  = "2006-01-02 15:04:05"
	defaultSize = 600
)

var (
	feedIDRe      = regexp.MustCompile(`^[A-Za-z0-9]{1,32}$`)
	sizeSegmentRe = regexp.MustCompile(`/\d+x\d+bb`)
	audioVideoRe  = regexp.MustCompile(`(?i)\s*\((?:Audio|Video|HD|HQ)\)\s*`)
	dashSuffixRe  = regexp.MustCompile(`(?i)\s*-\s*(?:Audio|Video)\s*$`)
)

// Artwork serves the artwork routes.
type Artwork struct {
	Client *outside.Client
	// Host is the iTunes API base (tests point it at a stub); empty means ITunesHost.
	Host string
	// Now is the clock (tests).
	Now func() time.Time
}

func (a *Artwork) now() time.Time {
	if a.Now != nil {
		return a.Now()
	}
	return time.Now()
}

// Register adds the route to the /v1 group.
func (a *Artwork) Register(g *router.RouterGroup[*core.RequestEvent]) {
	g.GET("/podcast-artwork/{feedId}", a.single)
}

// ResizeURL rewrites the size in an iTunes artwork URL (/100x100bb.jpg to /<size>x<size>bb.jpg), first match only.
func ResizeURL(u string, size int) string {
	loc := sizeSegmentRe.FindStringIndex(u)
	if loc == nil {
		return u
	}
	return u[:loc[0]] + "/" + strconv.Itoa(size) + "x" + strconv.Itoa(size) + "bb" + u[loc[1]:]
}

// CleanTitle drops "(Audio)", "(Video)", "(HD)", "(HQ)" and a trailing "- Audio" or "- Video" from a feed title.
func CleanTitle(title string) string {
	s := audioVideoRe.ReplaceAllString(title, " ")
	s = dashSuffixRe.ReplaceAllString(s, "")
	return strings.TrimSpace(s)
}

// PickBest chooses the result for a cleaned title: exact name, then a name that contains or is contained by it, then
// the first result. The URL is the largest artwork iTunes sends.
func PickBest(results []map[string]any, cleaned string) string {
	if len(results) == 0 {
		return ""
	}
	lower := strings.ToLower(cleaned)
	name := func(r map[string]any) string { return strings.ToLower(asString(r["collectionName"])) }
	best := results[0]
	found := false
	for _, r := range results {
		if name(r) == lower {
			best, found = r, true
			break
		}
	}
	if !found {
		for _, r := range results {
			if n := name(r); n != "" && (strings.Contains(n, lower) || strings.Contains(lower, n)) {
				best = r
				break
			}
		}
	}
	for _, k := range []string{"artworkUrl600", "artworkUrl100", "artworkUrl60"} {
		if s := asString(best[k]); s != "" {
			return s
		}
	}
	return ""
}

// search asks iTunes for the artwork of a title. ok is false on a failure (nothing to cache).
func (a *Artwork) search(ctx context.Context, title string) (artwork string, ok bool) {
	cleaned := CleanTitle(title)
	if cleaned == "" {
		return "", true
	}
	host := a.Host
	if host == "" {
		host = ITunesHost
	}
	u := host + "/search?" + url.Values{"term": {cleaned}, "media": {"podcast"}, "limit": {"3"}}.Encode()
	body, err := a.Client.Get(ctx, u, itunesBody, itunesLimit, "application/json")
	if err != nil {
		return "", false
	}
	var data struct {
		Results []map[string]any `json:"results"`
	}
	if json.Unmarshal(body, &data) != nil {
		return "", false
	}
	return PickBest(data.Results, cleaned), true
}

// artworkFor returns the artwork URL (resized) of one of the user's feeds; found is false when the feed is not theirs.
func (a *Artwork) artworkFor(ctx context.Context, app core.App, userID, feedID string, size int) (found bool, artwork string, err error) {
	feed, ferr := app.FindFirstRecordByFilter("feeds", "id = {:id} && user_id = {:u}", dbx.Params{"id": feedID, "u": userID})
	if ferr != nil {
		return false, "", nil
	}
	if own := feed.GetString("artwork_url"); own != "" {
		return true, ResizeURL(own, size), nil
	}
	resize := func(u string) string {
		if u == "" {
			return ""
		}
		return ResizeURL(u, size)
	}
	cached, cerr := app.FindFirstRecordByFilter("podcast_artwork", "feed_id = {:id}", dbx.Params{"id": feedID})
	if cerr == nil {
		if at, perr := time.ParseInLocation(timeFormat, cached.GetString("cached_at"), time.UTC); perr == nil && a.now().Sub(at) < artworkTTL {
			return true, resize(cached.GetString("artwork_url")), nil
		}
	}
	art, ok := a.search(ctx, feed.GetString("title"))
	if !ok {
		return true, "", nil // unknown for now; asked again next time
	}
	rec := cached
	if rec == nil {
		col, err := app.FindCollectionByNameOrId("podcast_artwork")
		if err != nil {
			return false, "", err
		}
		rec = core.NewRecord(col)
		rec.Set("feed_id", feedID)
	}
	rec.Set("artwork_url", art) // "" means iTunes has nothing for this title; that answer is cached too
	rec.Set("cached_at", a.now().UTC().Format(timeFormat))
	if err := app.Save(rec); err != nil {
		app.Logger().Debug("podcast-artwork: cache write failed", "error", err)
	}
	return true, resize(art), nil
}

func sizeParam(e *core.RequestEvent) int {
	n, err := strconv.Atoi(e.Request.URL.Query().Get("size"))
	if err != nil || n < 16 || n > 4096 {
		return defaultSize
	}
	return n
}

// nullable renders "" as JSON null.
func nullable(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func (a *Artwork) single(e *core.RequestEvent) error {
	id := e.Request.PathValue("feedId")
	if !feedIDRe.MatchString(id) {
		return apierr.BadRequest(e, "Invalid feed ID")
	}
	found, url, err := a.artworkFor(e.Request.Context(), e.App, e.Auth.Id, id, sizeParam(e))
	if err != nil {
		return apierr.Internal(e, err)
	}
	if !found {
		return apierr.NotFound(e, "Feed not found")
	}
	return e.JSON(http.StatusOK, map[string]any{"artwork_url": nullable(url)})
}
