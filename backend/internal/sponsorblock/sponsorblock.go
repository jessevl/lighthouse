// @file sponsorblock.go
// @description GET /v1/sponsorblock/{videoId}?categories=a,b: the skip segments of a YouTube video from SponsorBlock, cached per video in the sponsor_cache collection.
// Used by: internal/server (registers the route on the /v1 group).
//
// The privacy-preserving hash-prefix API is used (only the first 4 hex characters of the video id's SHA-256 leave the
// server, and the answer holds other videos too, which FilterSegments drops). Everything is fetched and cached for all
// categories; the request's categories only filter the answer. Cache life: 6 hours for videos younger than 3 days
// (segments are still being submitted), 7 days for older ones, by the published time of the user's own entry for that
// video. Upstream errors answer an empty list and are not cached.
package sponsorblock

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
	"github.com/jessevl/frameer/go/apierr"

	"lighthouse/internal/outside"
)

// Segment is one span to skip.
type Segment struct {
	Start    float64 `json:"start"`
	End      float64 `json:"end"`
	Category string  `json:"category"`
}

// AllCategories are fetched and cached for every video.
var AllCategories = []string{"sponsor", "selfpromo", "interaction", "intro", "outro", "preview", "music_offtopic", "filler"}

const (
	hour = time.Hour
	day  = 24 * time.Hour
)

// Host is SponsorBlock's API.
const Host = "https://sponsor.ajay.app"

var videoIDRe = regexp.MustCompile(`^[A-Za-z0-9_-]{6,20}$`)

// CacheTTL is 6 hours for videos younger than 3 days, 7 days for older ones (and 6 hours when the age is unknown).
func CacheTTL(published *time.Time, now time.Time) time.Duration {
	if published != nil && now.Sub(*published) >= 3*day {
		return 7 * day
	}
	return 6 * hour
}

// HashPrefix is the first four hex characters of the SHA-256 of the video id.
func HashPrefix(videoID string) string {
	sum := sha256.Sum256([]byte(videoID))
	return hex.EncodeToString(sum[:])[:4]
}

// FilterSegments keeps the exact video's skip segments from a hash-prefix response, sorted by start. data is the
// decoded JSON; anything else gives an empty list.
func FilterSegments(data any, videoID string) []Segment {
	out := []Segment{}
	list, _ := data.([]any)
	for _, v := range list {
		video, _ := v.(map[string]any)
		if video["videoID"] != videoID {
			continue
		}
		segs, _ := video["segments"].([]any)
		for _, sv := range segs {
			s, _ := sv.(map[string]any)
			span, _ := s["segment"].([]any)
			if len(span) < 2 {
				continue
			}
			start, ok1 := span[0].(float64)
			end, ok2 := span[1].(float64)
			if !ok1 || !ok2 || end <= start {
				continue
			}
			if at, _ := s["actionType"].(string); at != "" && at != "skip" {
				continue
			}
			cat, ok := s["category"].(string)
			if !ok {
				continue
			}
			out = append(out, Segment{Start: start, End: end, Category: cat})
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Start < out[j].Start })
	return out
}

// ParseCategories returns the requested categories, or nil for an invalid list. Empty means the default (sponsor).
func ParseCategories(raw string) []string {
	var list []string
	for _, p := range strings.Split(raw, ",") {
		if p = strings.TrimSpace(p); p != "" && !slices.Contains(list, p) {
			list = append(list, p)
		}
	}
	if len(list) == 0 {
		return []string{"sponsor"}
	}
	for _, c := range list {
		if !slices.Contains(AllCategories, c) {
			return nil
		}
	}
	return list
}

// Routes serves the route.
type Routes struct {
	Client *outside.Client
	// Host is the API base (tests point it at a stub); empty means Host.
	Host string
	// Now is the clock (tests).
	Now func() time.Time
}

func (r *Routes) now() time.Time {
	if r.Now != nil {
		return r.Now()
	}
	return time.Now()
}

// Register adds the route to the /v1 group.
func (r *Routes) Register(g *router.RouterGroup[*core.RequestEvent]) {
	g.GET("/sponsorblock/{videoId}", r.get)
}

// fetch asks SponsorBlock; ok is false on an upstream failure (not cached).
func (r *Routes) fetch(ctx context.Context, videoID string) (segs []Segment, ok bool) {
	host := r.Host
	if host == "" {
		host = Host
	}
	cats, _ := json.Marshal(AllCategories)
	u := host + "/api/skipSegments/" + HashPrefix(videoID) + "?categories=" + url.QueryEscape(string(cats))
	body, err := r.Client.Get(ctx, u, 2<<20, 8*time.Second, "application/json")
	if err == outside.ErrNotFound {
		return []Segment{}, true // nobody has submitted anything under this prefix
	}
	if err != nil {
		return nil, false
	}
	var data any
	if json.Unmarshal(body, &data) != nil {
		return nil, false
	}
	return FilterSegments(data, videoID), true
}

func parsePublished(s string) *time.Time {
	s = strings.TrimSpace(s)
	for _, layout := range []string{time.RFC3339Nano, "2006-01-02 15:04:05"} {
		if t, err := time.ParseInLocation(layout, s, time.UTC); err == nil {
			return &t
		}
	}
	return nil
}

func pick(all []Segment, cats []string) []Segment {
	out := []Segment{}
	for _, s := range all {
		if slices.Contains(cats, s.Category) {
			out = append(out, s)
		}
	}
	return out
}

func (r *Routes) get(e *core.RequestEvent) error {
	videoID := e.Request.PathValue("videoId")
	if !videoIDRe.MatchString(videoID) {
		return apierr.BadRequest(e, "Invalid video id")
	}
	cats := ParseCategories(e.Request.URL.Query().Get("categories"))
	if cats == nil {
		return apierr.BadRequest(e, "Unknown category")
	}

	cached, err := e.App.FindFirstRecordByFilter("sponsor_cache", "video_id = {:v}", dbx.Params{"v": videoID})
	if err == nil {
		// How old the video is comes from the user's own entry for it, if they have one.
		var published *time.Time
		var pub string
		if e.App.DB().NewQuery(`SELECT published_at FROM entries WHERE user_id = {:u} AND url = {:url} ORDER BY published_at DESC LIMIT 1`).
			Bind(dbx.Params{"u": e.Auth.Id, "url": "https://www.youtube.com/watch?v=" + videoID}).Row(&pub) == nil {
			published = parsePublished(pub)
		}
		fetched := time.UnixMilli(int64(cached.GetFloat("fetched_at")))
		if r.now().Sub(fetched) < CacheTTL(published, r.now()) {
			var all []Segment
			if json.Unmarshal([]byte(cached.GetString("segments")), &all) == nil {
				return e.JSON(http.StatusOK, pick(all, cats))
			}
		}
	}

	fresh, ok := r.fetch(e.Request.Context(), videoID)
	if !ok {
		return e.JSON(http.StatusOK, []Segment{}) // upstream errors give an empty list and are not cached
	}
	raw, _ := json.Marshal(fresh)
	rec := cached
	if rec == nil {
		col, err := e.App.FindCollectionByNameOrId("sponsor_cache")
		if err != nil {
			return apierr.Internal(e, err)
		}
		rec = core.NewRecord(col)
		rec.Set("video_id", videoID)
	}
	rec.Set("segments", types.JSONRaw(raw))
	rec.Set("fetched_at", r.now().UnixMilli())
	if err := e.App.Save(rec); err != nil {
		// Two requests for a new video can race on the unique index; the answer is still right.
		e.App.Logger().Debug("sponsorblock: cache write failed", "error", err)
	}
	return e.JSON(http.StatusOK, pick(fresh, cats))
}
