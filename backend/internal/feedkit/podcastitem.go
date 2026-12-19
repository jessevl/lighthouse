// @file podcastitem.go
// @description Whether one item of an article feed is a podcast episode: it carries audio with only show notes (under
// ArticleWords words; a long body is an article with a read-aloud version, and stays), is tagged Podcast, links to
// a podcast page (a path segment "podcast" or "podcasts", Apple Podcasts, a Spotify episode) or is titled as one
// ("Podcast: …", "[Podcast] …", "… Podcast #12"). News sites mix their own shows into the news feed; Listen follows
// the shows themselves, so the reader's article views leave these items out. An article about podcasts is not one:
// the words must mark the item, not appear in it.
// Used by: internal/feeds (ingest), migration 050 (the backfill).
package feedkit

import (
	"net/url"
	"regexp"
	"strings"
)

var (
	audioExt     = regexp.MustCompile(`(?i)[.](mp3|m4a|aac|ogg|opus|wav|flac)(?:$|[?#])`)
	podcastTag   = regexp.MustCompile(`(?i)(^|[^\p{L}\p{N}])podcasts?([^\p{L}\p{N}]|$)`)
	podcastTitle = regexp.MustCompile(`(?i)^\s*podcast\s*[:|–—-]|[\[(]podcast[\])]|\bpodcast\s*#\s*\d`)
)

// IsAudio says whether an enclosure is audio: by its MIME type when it has one, else by its file extension.
func IsAudio(enclosureURL, mimeType string) bool {
	if mime := strings.ToLower(strings.TrimSpace(mimeType)); mime != "" {
		return strings.HasPrefix(mime, "audio/")
	}
	return audioExt.MatchString(enclosureURL)
}

// ArticleWords is the length from which an item with audio is an article read aloud, not an episode's show notes.
const ArticleWords = 400

// IsPodcastItem says whether an article feed's item is a podcast episode. body is its HTML; hasAudio is true when
// any of its enclosures is audio (IsAudio).
func IsPodcastItem(title, link, body string, tags []string, hasAudio bool) bool {
	if podcastTitle.MatchString(title) || (hasAudio && CountWords(body) < ArticleWords) {
		return true
	}
	for _, t := range tags {
		if podcastTag.MatchString(t) {
			return true
		}
	}
	return isPodcastLink(link)
}

func isPodcastLink(link string) bool {
	u, err := url.Parse(strings.TrimSpace(link))
	if err != nil || u.Host == "" {
		return false
	}
	host := strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
	path := strings.ToLower(u.Path)
	if host == "podcasts.apple.com" || (host == "open.spotify.com" && strings.HasPrefix(path, "/episode/")) {
		return true
	}
	for _, seg := range strings.Split(path, "/") {
		if seg == "podcast" || seg == "podcasts" {
			return true
		}
	}
	return false
}
