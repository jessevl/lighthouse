// @file probes.go
// @description The YouTube probes of the ingester: whether a video is a Short (/shorts/{id} answers 200 for Shorts and redirects for everything else; 429 and 5xx say nothing), its length and live state from the watch page, and a channel's avatar and description from its page. The page parser is a pure function. Every probe fails soft, so a blocked request never stops a refresh.
// Used by: Ingester (through the Probes interface, which tests replace), the YouTube comments service (WatchHost).
//
// youtube.com is a fixed host, so the two page probes go through netguard's ThrottledFetch (pacing and the connect-time
// address refusal, no name lookup); the channel page goes through SafeFetch.
package media

import (
	"context"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"lighthouse/internal/feeds"
	"lighthouse/internal/netguard"
)

// DefaultYouTubeHost is where the probes and comments go; tests point it at a stub.
const DefaultYouTubeHost = "https://www.youtube.com"

// WatchInfo is what a watch page says about a video.
type WatchInfo struct {
	// Unavailable: the page says the video is gone, private or blocked.
	Unavailable bool
	// Duration is in seconds; 0 for a live stream or a premiere that has not started.
	Duration int
	// Live is "upcoming", "live" or "".
	Live string
}

// ChannelInfo is a channel's avatar and description.
type ChannelInfo struct{ ArtworkURL, Description string }

// Probes asks YouTube about videos and channels. Implementations fail soft.
type Probes interface {
	// Short reports whether the video is a Short; ok is false when the probe failed.
	Short(ctx context.Context, videoID string) (short, ok bool)
	// Watch reads the watch page; nil when the probe failed or the page had nothing to read.
	Watch(ctx context.Context, videoID string) *WatchInfo
	// Channel reads the channel page behind a channel feed URL; nil when there is nothing.
	Channel(ctx context.Context, feedURL string) *ChannelInfo
}

var (
	lengthRe    = regexp.MustCompile(`"lengthSeconds":"(\d+)"`)
	unplayableR = regexp.MustCompile(`"playabilityStatus":\{"status":"(?:ERROR|UNPLAYABLE)"`)
)

// ParseWatchPage reads length and live state from the HTML of a watch page; nil when it carries no video details.
func ParseWatchPage(html string) *WatchInfo {
	length := lengthRe.FindStringSubmatch(html)
	upcoming := strings.Contains(html, `"isUpcoming":true`)
	liveNow := strings.Contains(html, `"isLiveNow":true`)
	liveContent := strings.Contains(html, `"isLiveContent":true`)
	ended := strings.Contains(html, `"endTimestamp":"`)
	if unplayableR.MatchString(html) && !upcoming && !liveNow {
		return &WatchInfo{Unavailable: true}
	}
	if length == nil && !upcoming && !liveNow {
		return nil
	}
	duration := 0
	if length != nil {
		duration, _ = strconv.Atoi(length[1])
	}
	live := ""
	switch {
	case upcoming:
		live = "upcoming"
	case liveNow:
		live = "live"
	case liveContent && !ended && duration == 0:
		// A live recording that has not ended and has no length yet is still going out.
		live = "live"
	}
	return &WatchInfo{Duration: duration, Live: live}
}

// IsShortStatus says whether a /shorts/{id} status marks a Short.
func IsShortStatus(status int) bool { return status == http.StatusOK }

// YouTubeProbes is the real Probes.
type YouTubeProbes struct {
	HTTP *netguard.Client
	// Host is the YouTube origin (default DefaultYouTubeHost).
	Host string
}

func (p *YouTubeProbes) host() string {
	if p.Host != "" {
		return strings.TrimRight(p.Host, "/")
	}
	return DefaultYouTubeHost
}

func ytHeaders(extra map[string]string) map[string]string {
	h := map[string]string{"User-Agent": netguard.BrowserUserAgent, "Cookie": "SOCS=CAI"}
	for k, v := range extra {
		h[k] = v
	}
	return h
}

// Short implements Probes.
func (p *YouTubeProbes) Short(ctx context.Context, videoID string) (bool, bool) {
	res, err := p.HTTP.ThrottledFetch(ctx, p.host()+"/shorts/"+url.PathEscape(videoID), netguard.Request{
		Headers: ytHeaders(nil), Timeout: 8 * time.Second, Redirect: "manual",
	})
	if err != nil {
		return false, false
	}
	defer res.Body.Close()
	// 429 and 5xx say nothing about the video.
	if res.StatusCode == http.StatusTooManyRequests || res.StatusCode >= 500 {
		return false, false
	}
	return IsShortStatus(res.StatusCode), true
}

// Watch implements Probes.
func (p *YouTubeProbes) Watch(ctx context.Context, videoID string) *WatchInfo {
	current := p.host() + "/watch?v=" + url.QueryEscape(videoID)
	headers := ytHeaders(map[string]string{"Accept-Language": "en-US,en;q=0.9"})
	for hop := 0; hop < 4; hop++ {
		res, err := p.HTTP.ThrottledFetch(ctx, current, netguard.Request{Headers: headers, Timeout: 8 * time.Second})
		if err != nil {
			return nil
		}
		if loc := res.Header.Get("Location"); res.StatusCode >= 300 && res.StatusCode < 400 && loc != "" {
			res.Body.Close()
			base, _ := url.Parse(current)
			next, err := base.Parse(loc)
			if err != nil {
				return nil
			}
			current = next.String()
			continue
		}
		defer res.Body.Close()
		if res.StatusCode < 200 || res.StatusCode > 299 {
			return nil
		}
		page, err := netguard.ReadTextCapped(res, netguard.MaxHTMLBytes)
		if err != nil {
			return nil
		}
		return ParseWatchPage(page)
	}
	return nil
}

var avatarSize = regexp.MustCompile(`=s\d+(-|$)`)

// AvatarAtSize rewrites the size a yt3 avatar carries in its URL ("=s900-c-k-...").
func AvatarAtSize(u string, size int) string {
	return avatarSize.ReplaceAllString(u, "=s"+strconv.Itoa(size)+"$1")
}

// Channel implements Probes: a channel's avatar (smaller than the page's 900 px og:image) and description. Nil for a
// playlist feed or on failure. A playlist feed gets the playlist's own picture (its page's og:image, kept at the page's size).
func (p *YouTubeProbes) Channel(ctx context.Context, feedURL string) *ChannelInfo {
	u, err := url.Parse(feedURL)
	if err != nil {
		return nil
	}
	if list := u.Query().Get("playlist_id"); list != "" {
		page := feeds.FetchYouTubePage(ctx, p.HTTP, p.host()+"/playlist?list="+url.QueryEscape(list))
		if page == "" {
			return nil
		}
		info := feeds.ExtractPageInfo(page)
		if info.ArtworkURL == "" {
			return nil
		}
		return &ChannelInfo{ArtworkURL: info.ArtworkURL}
	}
	id := u.Query().Get("channel_id")
	if !feeds.IsChannelID(id) {
		return nil
	}
	page := feeds.FetchYouTubePage(ctx, p.HTTP, p.host()+"/channel/"+id)
	if page == "" {
		return nil
	}
	info := feeds.ExtractPageInfo(page)
	if info.ArtworkURL == "" {
		return nil
	}
	return &ChannelInfo{ArtworkURL: AvatarAtSize(info.ArtworkURL, 240), Description: info.Description}
}
