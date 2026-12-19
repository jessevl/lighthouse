// @file youtube.go
// @description The YouTube helpers the Add sheet needs: what a YouTube URL points at, the channel and playlist feed URLs, channel id and page info from a page's HTML, and a page fetch with the consent cookie. The probes of internal/media (Shorts, live streams, premieres, channel avatars) are not here.
// Used by: resolve.
//
// The parsers are pure; the fetch fails soft (nil) so a blocked page never turns into an error.
package feeds

import (
	"context"
	"net/url"
	"regexp"
	"strings"
	"time"

	"lighthouse/internal/netguard"
)

var ytHosts = map[string]bool{"youtube.com": true, "www.youtube.com": true, "m.youtube.com": true, "music.youtube.com": true, "youtu.be": true}

// ChannelFeedURL is the RSS URL YouTube serves for a channel.
func ChannelFeedURL(channelID string) string {
	return "https://www.youtube.com/feeds/videos.xml?channel_id=" + channelID
}

// PlaylistFeedURL is the RSS URL YouTube serves for a playlist.
func PlaylistFeedURL(playlistID string) string {
	return "https://www.youtube.com/feeds/videos.xml?playlist_id=" + playlistID
}

// YouTubeTarget is what a YouTube URL points at. Type is channel_id, playlist, page or video.
type YouTubeTarget struct {
	Type       string
	ChannelID  string
	PlaylistID string
	VideoID    string
	URL        string
}

var channelIDRe = regexp.MustCompile(`^UC[\w-]{22}$`)

// ClassifyYouTubeURL says what a YouTube URL points at; nil when it is not a YouTube URL.
func ClassifyYouTubeURL(raw string) *YouTubeTarget {
	u, err := url.Parse(raw)
	if err != nil || !ytHosts[strings.ToLower(u.Hostname())] {
		return nil
	}
	var parts []string
	for _, p := range strings.Split(u.Path, "/") {
		if p != "" {
			parts = append(parts, p)
		}
	}
	part := func(i int) string {
		if i < len(parts) {
			return parts[i]
		}
		return ""
	}
	if strings.ToLower(u.Hostname()) == "youtu.be" {
		if part(0) != "" {
			return &YouTubeTarget{Type: "video", VideoID: part(0)}
		}
		return nil
	}
	switch {
	case part(0) == "channel" && channelIDRe.MatchString(part(1)):
		return &YouTubeTarget{Type: "channel_id", ChannelID: part(1)}
	case part(0) == "playlist":
		if list := u.Query().Get("list"); list != "" {
			return &YouTubeTarget{Type: "playlist", PlaylistID: list}
		}
		return nil
	case part(0) == "watch":
		if v := u.Query().Get("v"); v != "" {
			return &YouTubeTarget{Type: "video", VideoID: v}
		}
		return nil
	case part(0) == "shorts" && part(1) != "":
		return &YouTubeTarget{Type: "video", VideoID: part(1)}
	case strings.HasPrefix(part(0), "@") || part(0) == "c" || part(0) == "user":
		return &YouTubeTarget{Type: "page", URL: "https://www.youtube.com" + u.EscapedPath()}
	}
	return nil
}

var (
	canonicalChannel = regexp.MustCompile(`<link rel="canonical" href="https://www\.youtube\.com/channel/(UC[\w-]{22})"`)
	channelIDInPage  = regexp.MustCompile(`"(?:channelId|externalId)":"(UC[\w-]{22})"`)
)

// ExtractChannelID reads the channel id from a channel or watch page.
func ExtractChannelID(page string) string {
	if m := canonicalChannel.FindStringSubmatch(page); m != nil {
		return m[1]
	}
	if m := channelIDInPage.FindStringSubmatch(page); m != nil {
		return m[1]
	}
	return ""
}

// PageInfo is the title, picture and blurb of a channel or video page.
type PageInfo struct{ Title, ArtworkURL, Description string }

var attrDecoder = strings.NewReplacer("&amp;", "&", "&quot;", `"`, "&#39;", "'", "&lt;", "<", "&gt;", ">")

// ExtractPageInfo reads the og:title, og:image and og:description of a page.
func ExtractPageInfo(page string) PageInfo {
	meta := func(prop string) string {
		re := regexp.MustCompile(`(?i)<meta (?:property|name)="` + regexp.QuoteMeta(prop) + `" content="([^"]*)"`)
		if m := re.FindStringSubmatch(page); m != nil {
			return attrDecoder.Replace(m[1])
		}
		return ""
	}
	return PageInfo{Title: meta("og:title"), ArtworkURL: meta("og:image"), Description: meta("og:description")}
}

// FetchYouTubePage fetches a YouTube page (with the consent cookie) as HTML; "" on any failure.
func FetchYouTubePage(ctx context.Context, c *netguard.Client, pageURL string) string {
	res, err := c.SafeFetch(ctx, pageURL, netguard.Request{
		Headers: map[string]string{"User-Agent": netguard.BrowserUserAgent, "Cookie": "SOCS=CAI", "Accept-Language": "en-US,en;q=0.9"},
		Timeout: 10 * time.Second,
	})
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return ""
	}
	body, err := netguard.ReadTextCapped(res, netguard.MaxHTMLBytes)
	if err != nil {
		return ""
	}
	return body
}

// IsChannelID says whether s is a YouTube channel id (UC and 22 characters).
func IsChannelID(s string) bool { return channelIDRe.MatchString(s) }
