// @file card.go
// @description Story cards: what an edition shows of a story (the shape of the app's StoryCard), built by the server
// when it answers, so the picture and text are the story's as they are now. Also the rules selection needs from a
// story's text: whether its picture is strong enough to lead a page, and the real blockquote a Quote page may set. Pure.
// Used by: select.go, service.go.
package edition

import (
	"html"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"lighthouse/internal/htmlx"
)

const (
	// LongReadMinutes makes a story a long read.
	LongReadMinutes = 12
	quoteMin        = 40
	quoteMax        = 240
	excerptMax      = 240
	excerptRead     = 4096 // bytes of HTML read first for an excerpt
	excerptSlack    = 64   // characters of text past the excerpt a cut part must have
	maxTags         = 6
	strongWidth     = 480
)

// Card is what the app draws a story's tile from (lib/edition/types.ts StoryCard).
type Card struct {
	ID            string   `json:"id"`
	FeedID        string   `json:"feedId"`
	FeedTitle     string   `json:"feedTitle"`
	FolderID      *string  `json:"folderId"`
	Title         string   `json:"title"`
	Excerpt       string   `json:"excerpt"`
	Picture       *string  `json:"picture"`
	StrongPicture bool     `json:"strongPicture"`
	Minutes       int      `json:"minutes"`
	PublishedAt   string   `json:"publishedAt"`
	URL           string   `json:"url"`
	Quote         *string  `json:"quote"`
	Points        *int     `json:"points,omitempty"`
	Comments      *int     `json:"comments,omitempty"`
	Tags          []string `json:"tags,omitempty"`
	FolderName    string   `json:"folderName,omitempty"`
}

var (
	blockEndRe   = regexp.MustCompile(`(?i)</(?:p|div|li|h[1-6]|blockquote|figcaption|figure|tr|td|th|dd|dt|section|article|header|footer|aside|pre|ul|ol|table)\s*>|<br\s*/?>`)
	plumbingRe   = regexp.MustCompile(`(?i)\b(?:Article URL|Comments URL):\s*\S+|\bPoints:\s*\d+|#\s*Comments:\s*\d+`)
	spaceRe      = regexp.MustCompile(`\s+`)
	blockquoteRe = regexp.MustCompile(`(?is)<blockquote[^>]*>(.*?)</blockquote>`)
	imgTagRe     = regexp.MustCompile(`(?i)<img\b[^>]*>`)
	trackingRe   = regexp.MustCompile(`(?i)(pixel|track|1x1|gravatar|emoji|feedburner)`)
)

// textOf is the text of some HTML: blocks and breaks end in a space, tags go, entities are read, spaces collapse.
func textOf(s string) string {
	s = blockEndRe.ReplaceAllString(s, "$0 ")
	s = tagRe.ReplaceAllString(s, " ")
	return strings.TrimSpace(spaceRe.ReplaceAllString(html.UnescapeString(s), " "))
}

// excerptOf is at most 240 characters of a story's text, an aggregator's link lines left out, "…" when cut. Only the
// start of the HTML is read (4 KB, then more while it gives too little text): a long read's whole body is many times the
// work for the same 240 characters.
func excerptOf(content string) string {
	for n := excerptRead; ; n *= 4 {
		part, whole := headOf(content, n)
		t := strings.TrimSpace(spaceRe.ReplaceAllString(plumbingRe.ReplaceAllString(textOf(part), " "), " "))
		// A cut part needs room past the excerpt, so a link line cut in two at its end never reaches the excerpt.
		if whole || utf8.RuneCountInString(t) > excerptMax+excerptSlack {
			if utf8.RuneCountInString(t) <= excerptMax {
				return t
			}
			return strings.TrimSpace(string([]rune(t)[:excerptMax])) + "…"
		}
	}
}

// headOf is about the first n bytes of some HTML, ended after a tag so no tag or entity is cut; whole when it is all.
func headOf(s string, n int) (string, bool) {
	if n >= len(s) {
		return s, true
	}
	end := strings.LastIndexByte(s[:n], '>')
	if end < 0 {
		return s[:0], false
	}
	return s[:end+1], false
}

// quoteOf is the text of the first <blockquote> of 40 to 240 characters, else "". Never generated.
func quoteOf(content string) string {
	for _, m := range blockquoteRe.FindAllStringSubmatch(content, -1) {
		t := textOf(m[1])
		if n := utf8.RuneCountInString(t); n >= quoteMin && n <= quoteMax {
			return t
		}
	}
	return ""
}

// pictureOf is the feed's own image, else the first meaningful one in the text; "" when there is none.
func pictureOf(imageURL, content, base string) string {
	if imageURL != "" {
		return imageURL
	}
	return htmlx.ExtractFirstImage(content, base)
}

var attrRes = map[string]*regexp.Regexp{
	"src":   regexp.MustCompile(`(?i)\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))`),
	"width": regexp.MustCompile(`(?i)\swidth\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))`),
}

func attr(tag, name string) (string, bool) {
	m := attrRes[name].FindStringSubmatch(tag)
	if m == nil {
		return "", false
	}
	return m[1] + m[2] + m[3], true
}

// strongPicture: the feed's own image, or a text image at least 480 px wide (or without a size) that does not look
// like a tracker or an avatar.
func strongPicture(imageURL, content, picture string) bool {
	if imageURL != "" {
		return true
	}
	if picture == "" {
		return false
	}
	tags := imgTagRe.FindAllString(content, -1)
	tag := ""
	for _, t := range tags {
		if src, _ := attr(t, "src"); src == picture {
			tag = t
			break
		}
	}
	if tag == "" && len(tags) > 0 {
		tag = tags[0]
	}
	src := picture
	if tag != "" {
		if s, ok := attr(tag, "src"); ok {
			src = s
		}
	}
	if trackingRe.MatchString(src) {
		return false
	}
	if tag == "" {
		return true
	}
	w, ok := attr(tag, "width")
	if !ok || w == "" {
		return true
	}
	n, err := strconv.Atoi(strings.TrimRight(strings.TrimSpace(w), "px"))
	return err != nil || n >= strongWidth
}

// cardOf builds the card of a story.
func cardOf(s *Story) Card {
	c := Card{
		ID: s.ID, FeedID: s.FeedID, FeedTitle: s.FeedTitle, Title: s.Title, Excerpt: excerptOf(s.Content),
		StrongPicture: s.strong(), PublishedAt: s.Published, URL: s.URL, FolderName: s.FolderTitle,
	}
	if s.FolderID != "" {
		id := s.FolderID
		c.FolderID = &id
	}
	if p := s.picture(); p != "" {
		c.Picture = &p
	}
	if s.Minutes > 0 {
		c.Minutes = s.Minutes
	}
	if q := quoteOf(s.Content); q != "" {
		c.Quote = &q
	}
	c.Points, c.Comments = aggregatorCounts(s.Content)
	if len(s.Tags) > 0 {
		c.Tags = s.Tags[:min(len(s.Tags), maxTags)]
	}
	return c
}
