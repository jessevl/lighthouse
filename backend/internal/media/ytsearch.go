// @file ytsearch.go
// @description YouTube search without an API key, through YouTube's own web endpoint (youtubei/v1/search, the same approach as the comments): the answer is walked for videoRenderer and channelRenderer objects wherever they sit (so a layout change moves nothing), reduced to the few fields the Search YouTube mode shows, cached for 15 minutes and failing soft (an upstream failure is `unavailable`, never an error). The request goes through netguard's ThrottledFetch. Shorts, playlists and ads in the answer are ignored.
// Used by: Routes (GET /v1/youtube/search).
package media

import (
	"bytes"
	"context"
	"encoding/json"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"lighthouse/internal/feeds"
	"lighthouse/internal/netguard"
	"lighthouse/internal/outside"
)

// SearchCacheTTL is how long a search is served from memory.
const SearchCacheTTL = 15 * time.Minute

const maxSearchQuery = 200

// SearchVideo is one video result.
type SearchVideo struct {
	VideoID      string `json:"video_id"`
	Title        string `json:"title"`
	ChannelID    string `json:"channel_id"`
	ChannelTitle string `json:"channel_title"`
	Duration     int    `json:"duration"`  // seconds; 0 when unknown (a live stream)
	Published    string `json:"published"` // "3 weeks ago" as YouTube words it
	Views        string `json:"views"`
	Thumbnail    string `json:"thumbnail"`
	Live         bool   `json:"live,omitempty"`
}

// SearchChannel is one channel result.
type SearchChannel struct {
	ChannelID   string `json:"channel_id"`
	Title       string `json:"title"`
	Handle      string `json:"handle"`
	Avatar      string `json:"avatar"`
	Subscribers string `json:"subscribers"`
	Description string `json:"description"`
	FeedURL     string `json:"feed_url"`
}

// SearchResult is the answer of the route.
type SearchResult struct {
	Videos      []SearchVideo   `json:"videos"`
	Channels    []SearchChannel `json:"channels"`
	Unavailable bool            `json:"unavailable,omitempty"`
}

// YouTubeSearch runs and caches searches.
type YouTubeSearch struct {
	HTTP *netguard.Client
	// Host is the YouTube origin (default DefaultYouTubeHost).
	Host string
	Now  func() time.Time
	// Post replaces the real request (tests): it gets the request body and returns the decoded answer.
	Post func(ctx context.Context, body map[string]any) (any, bool)

	once  sync.Once
	cache outside.Cache[SearchResult]
}

func (s *YouTubeSearch) host() string {
	if s.Host != "" {
		return strings.TrimRight(s.Host, "/")
	}
	return DefaultYouTubeHost
}

func (s *YouTubeSearch) post(ctx context.Context, body map[string]any) (any, bool) {
	if s.Post != nil {
		return s.Post(ctx, body)
	}
	raw, err := json.Marshal(body)
	if err != nil || s.HTTP == nil {
		return nil, false
	}
	res, err := s.HTTP.ThrottledFetch(ctx, s.host()+"/youtubei/v1/search?prettyPrint=false", netguard.Request{
		Method: "POST", Body: bytes.NewReader(raw), Timeout: 10 * time.Second,
		Headers: map[string]string{
			"User-Agent": netguard.BrowserUserAgent, "Content-Type": "application/json", "Cookie": "SOCS=CAI",
			"Accept-Language": "en-US,en;q=0.9", "Origin": "https://www.youtube.com",
			"X-Youtube-Client-Name": "1", "X-Youtube-Client-Version": fallbackClientVer,
		},
	})
	if err != nil {
		return nil, false
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return nil, false
	}
	data, err := netguard.ReadCapped(res, maxInnertubeAnswer)
	if err != nil {
		return nil, false
	}
	var doc any
	if json.Unmarshal(data, &doc) != nil {
		return nil, false
	}
	return doc, true
}

// Search answers a query; it never fails (unavailable is set instead).
func (s *YouTubeSearch) Search(ctx context.Context, q string) SearchResult {
	q = strings.Join(strings.Fields(q), " ")
	if q == "" || len(q) > maxSearchQuery {
		return SearchResult{Videos: []SearchVideo{}, Channels: []SearchChannel{}}
	}
	s.once.Do(func() { s.cache.TTL, s.cache.Max, s.cache.Now = SearchCacheTTL, 200, s.Now })
	res, err := s.cache.Do(strings.ToLower(q), func() (SearchResult, error) {
		doc, ok := s.post(ctx, map[string]any{
			"context": map[string]any{"client": map[string]any{"clientName": "WEB", "clientVersion": fallbackClientVer, "hl": "en", "gl": "US"}},
			"query":   q,
		})
		if !ok {
			return SearchResult{}, errSearchDown
		}
		out := ParseSearchResponse(doc)
		if len(out.Videos) == 0 && len(out.Channels) == 0 {
			return SearchResult{}, errSearchDown
		}
		return out, nil
	})
	if err != nil {
		return SearchResult{Videos: []SearchVideo{}, Channels: []SearchChannel{}, Unavailable: true}
	}
	return res
}

type searchDown struct{}

func (searchDown) Error() string { return "youtube search unavailable" }

var errSearchDown error = searchDown{}

// --- Parsing --------------------------------------------------------------------------------------------------------

func sm(v any) map[string]any { x, _ := v.(map[string]any); return x }

func sarr(v any) []any { x, _ := v.([]any); return x }

func stext(v any) string {
	o := sm(v)
	if o == nil {
		return ""
	}
	if s, ok := o["simpleText"].(string); ok {
		return s
	}
	var b strings.Builder
	for _, r := range sarr(o["runs"]) {
		if t, ok := sm(r)["text"].(string); ok {
			b.WriteString(t)
		}
	}
	return b.String()
}

func lastThumb(v any) string {
	list := sarr(sm(v)["thumbnails"])
	if len(list) == 0 {
		return ""
	}
	u, _ := sm(list[len(list)-1])["url"].(string)
	if strings.HasPrefix(u, "//") {
		u = "https:" + u
	}
	if !strings.HasPrefix(u, "https://") {
		return ""
	}
	return u
}

var clockRe = regexp.MustCompile(`^\d+(:\d{1,2}){1,2}$`)

// ClockSeconds reads "12:34" or "1:02:03" (0 when it is not a clock).
func ClockSeconds(s string) int {
	if !clockRe.MatchString(s) {
		return 0
	}
	n := 0
	for _, p := range strings.Split(s, ":") {
		v := 0
		for _, c := range p {
			v = v*10 + int(c-'0')
		}
		n = n*60 + v
	}
	return n
}

// ParseSearchResponse walks a youtubei search answer for video and channel results, in the order they appear.
func ParseSearchResponse(doc any) SearchResult {
	out := SearchResult{Videos: []SearchVideo{}, Channels: []SearchChannel{}}
	seenV, seenC := map[string]bool{}, map[string]bool{}
	var walk func(v any)
	walk = func(v any) {
		switch x := v.(type) {
		case map[string]any:
			if r := sm(x["videoRenderer"]); r != nil {
				if id, _ := r["videoId"].(string); IsVideoID(id) && !seenV[id] {
					seenV[id] = true
					var chID string
					if runs := sarr(sm(r["ownerText"])["runs"]); len(runs) > 0 {
						chID, _ = sm(sm(sm(runs[0])["navigationEndpoint"])["browseEndpoint"])["browseId"].(string)
					}
					length := stext(r["lengthText"])
					out.Videos = append(out.Videos, SearchVideo{
						VideoID: id, Title: stext(r["title"]), ChannelID: chID, ChannelTitle: stext(r["ownerText"]),
						Duration: ClockSeconds(length), Published: stext(r["publishedTimeText"]), Views: stext(r["viewCountText"]),
						Thumbnail: lastThumb(r["thumbnail"]), Live: length == "",
					})
				}
				return
			}
			if r := sm(x["channelRenderer"]); r != nil {
				if id, _ := r["channelId"].(string); feeds.IsChannelID(id) && !seenC[id] {
					seenC[id] = true
					handle, _ := sm(sm(r["navigationEndpoint"])["browseEndpoint"])["canonicalBaseUrl"].(string)
					// YouTube swaps these two: one holds the @handle, the other "6.9M subscribers".
					subs := ""
					for _, t := range []string{stext(r["subscriberCountText"]), stext(r["videoCountText"])} {
						switch {
						case strings.HasPrefix(t, "@"):
							handle = t
						case strings.Contains(t, "subscriber"):
							subs = t
						}
					}
					out.Channels = append(out.Channels, SearchChannel{
						ChannelID: id, Title: stext(r["title"]), Handle: strings.TrimPrefix(handle, "/"), Avatar: lastThumb(r["thumbnail"]),
						Subscribers: subs, Description: stext(r["descriptionSnippet"]),
						FeedURL: "https://www.youtube.com/feeds/videos.xml?channel_id=" + url.QueryEscape(id),
					})
				}
				return
			}
			for _, c := range x {
				walk(c)
			}
		case []any:
			for _, c := range x {
				walk(c)
			}
		}
	}
	walk(doc)
	return out
}
