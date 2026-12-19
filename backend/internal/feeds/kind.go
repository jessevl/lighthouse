// @file kind.go
// @description Feed kinds and media states: the allowed values, audio-enclosure detection and DetectKind (a YouTube feed URL is a channel; at least 60 % audio of at least 3 items is a show; a show or channel never downgrades), and IsPodcastEntry (a podcast episode inside an article feed). Pure rules, shared by the Add sheet's resolve route and the ingester.
// Used by: resolve, the feed and entry routes (validation), internal/media.
package feeds

import (
	"regexp"
	"strings"

	"lighthouse/internal/feedkit"
)

// Feed kinds and entry media states, as the API accepts them.
var (
	FeedKinds   = []string{"articles", "show", "channel"}
	MediaStates = []string{"new", "queued", "skipped", "library", "played", "held"}
)

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

// IsAudioEnclosure says whether an enclosure is audio: by its MIME type when it has one, else by its file extension.
func IsAudioEnclosure(e Enclosure) bool { return feedkit.IsAudio(e.URL, e.MimeType) }

// IsPodcastEntry says whether an item is a podcast episode (feedkit.IsPodcastItem). In an article feed one is stored
// as removed: Listen follows the shows themselves, and the reader's article views and Today are for reading.
func IsPodcastEntry(e NewEntry) bool {
	audio := false
	for _, enc := range e.Enclosures {
		if IsAudioEnclosure(enc) {
			audio = true
			break
		}
	}
	return feedkit.IsPodcastItem(e.Title, e.URL, e.Content, e.Tags, audio)
}

var ytFeedURL = regexp.MustCompile(`(?i)^https?://(?:www\.)?youtube\.com/feeds/videos\.xml`)

// IsPlaylistFeedURL says whether the URL is YouTube's feed of a playlist (a followed playlist is a source of videos like a channel).
func IsPlaylistFeedURL(u string) bool {
	return IsYouTubeFeedURL(u) && strings.Contains(u, "playlist_id=")
}

// IsYouTubeFeedURL says whether the URL is a YouTube channel or playlist feed.
func IsYouTubeFeedURL(u string) bool { return ytFeedURL.MatchString(u) }

// DetectKind is the kind a feed should have. Never downgrades: a show or channel stays what it is.
func DetectKind(feedURL, current string, entries []NewEntry) string {
	if current == "show" || current == "channel" {
		return current
	}
	if IsYouTubeFeedURL(feedURL) {
		return "channel"
	}
	if len(entries) >= 3 {
		audio := 0
		for _, e := range entries {
			for _, enc := range e.Enclosures {
				if IsAudioEnclosure(enc) {
					audio++
					break
				}
			}
		}
		if float64(audio)/float64(len(entries)) >= 0.6 {
			return "show"
		}
	}
	return "articles"
}
