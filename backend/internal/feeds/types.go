// @file types.go
// @description The shapes the ingest code passes around: the feed as the scheduler reads it, a parsed entry before it is stored, the media_meta document, and a fetch result.
// Used by: every file of this package.
package feeds

import (
	"strconv"

	"ganigeorgiev.com/pocketbase/dbx"

	"lighthouse/internal/feedkit"
)

// MediaMeta is the media_meta JSON stored on show and channel entries. The RSS source fills what the feed carries;
// the media ingester adds the YouTube probe's results (short, live, left_out, probed_at).
type MediaMeta struct {
	VideoID        string            `json:"video_id,omitempty"`
	ChaptersURL    string            `json:"chapters_url,omitempty"`
	TranscriptURL  string            `json:"transcript_url,omitempty"`
	TranscriptType string            `json:"transcript_type,omitempty"` // vtt, srt, json or html
	Chapters       []feedkit.Chapter `json:"chapters,omitempty"`
	Short          bool              `json:"short,omitempty"`
	Live           string            `json:"live,omitempty"`     // upcoming or live
	LeftOut        string            `json:"left_out,omitempty"` // short or live
	// ProbedAt is the millisecond time of the last re-probe of a held entry.
	ProbedAt int64 `json:"probed_at,omitempty"`
	// Pos is the 1-based place in a followed playlist's feed when the video arrived (0 for channels): YouTube's feed lists the playlist in its order.
	Pos int `json:"pos,omitempty"`
	// ChannelID is the YouTube channel that published the video (yt:channelId): a playlist holds other channels' videos, so the tile names and draws the real channel.
	ChannelID string `json:"channel_id,omitempty"`
}

// IsEmpty says whether nothing is set, so an item with no media fields stores {}.
func (m *MediaMeta) IsEmpty() bool {
	return m == nil || (m.VideoID == "" && m.ChaptersURL == "" && m.TranscriptURL == "" && m.TranscriptType == "" &&
		len(m.Chapters) == 0 && !m.Short && m.Live == "" && m.LeftOut == "" && m.ProbedAt == 0 && m.Pos == 0 && m.ChannelID == "")
}

// Enclosure is an attached file of an entry.
type Enclosure struct {
	URL      string
	MimeType string
	Size     int
}

// NewEntry is one parsed feed item, before it is stored.
type NewEntry struct {
	Hash        string
	Title       string
	URL         string
	Author      string
	Content     string
	PublishedAt string // ISO 8601 as JavaScript's toISOString writes it
	// DateKnown is false when the feed gave no date and PublishedAt is the time of the fetch (discovery's posting
	// rate ignores such entries).
	DateKnown   bool
	ImageURL    string
	CommentsURL string
	Enclosures  []Enclosure
	Tags        []string
	// Duration is in seconds, from itunes:duration or the YouTube watch page.
	Duration  int
	MediaMeta *MediaMeta
	// Removed is set by the media ingester's probe: store as removed (a Short the channel does not allow).
	Removed bool
}

// FetchResult is what a source returns for one feed.
type FetchResult struct {
	Entries      []NewEntry
	ETag         string
	LastModified string
	// ArtworkURL is the channel artwork (itunes:image or the RSS channel image).
	ArtworkURL string
	// Title and SiteURL are the feed's own, as parsed.
	Title   string
	SiteURL string
	// NotModified is true for a 304: there is nothing new and the stored etag stays.
	NotModified bool
}

// Feed is the feeds row as the scheduler and the routes read it.
type Feed struct {
	ID                 string
	UserID             string
	CategoryID         string
	SourceType         string
	SourceConfig       string
	FeedURL            string
	SiteURL            string
	Title              string
	Description        string
	ETag               string
	LastModified       string
	UserAgent          string
	Cookie             string
	Username           string
	Password           string
	Crawler            bool
	ScraperRules       string
	BlocklistRules     string
	KeeplistRules      string
	ContentFetchPolicy string
	ContentSource      string
	Kind               string
	ArtworkURL         string
	IgnoreHTTPCache    bool
	CheckedAt          string
}

func feedFromRow(m dbx.NullStringMap) *Feed {
	return &Feed{
		ID: str(m, "id"), UserID: str(m, "user_id"), CategoryID: str(m, "category_id"),
		SourceType: or(str(m, "source_type"), "rss"), SourceConfig: str(m, "source_config"),
		FeedURL: str(m, "feed_url"), SiteURL: str(m, "site_url"), Title: str(m, "title"), Description: str(m, "description"),
		ETag: str(m, "etag_header"), LastModified: str(m, "last_modified_header"),
		UserAgent: str(m, "user_agent"), Cookie: str(m, "cookie"), Username: str(m, "username"), Password: str(m, "password"),
		Crawler: boolean(m, "crawler"), ScraperRules: str(m, "scraper_rules"),
		BlocklistRules: str(m, "blocklist_rules"), KeeplistRules: str(m, "keeplist_rules"),
		ContentFetchPolicy: str(m, "content_fetch_policy"), ContentSource: str(m, "content_source"),
		Kind: or(str(m, "kind"), "articles"), ArtworkURL: str(m, "artwork_url"),
		IgnoreHTTPCache: boolean(m, "ignore_http_cache"), CheckedAt: str(m, "checked_at"),
	}
}

// str, num and boolean read a column of a row scanned as text (SQLite hands numbers and booleans over as text here).
func str(m dbx.NullStringMap, k string) string { return m[k].String }

func num(m dbx.NullStringMap, k string) float64 {
	f, _ := strconv.ParseFloat(m[k].String, 64)
	return f
}

func integer(m dbx.NullStringMap, k string) int { return int(num(m, k)) }

func boolean(m dbx.NullStringMap, k string) bool {
	s := m[k].String
	return s == "1" || s == "true"
}

func or(a, b string) string {
	if a != "" {
		return a
	}
	return b
}
