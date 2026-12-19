// @file rss.go
// @description The RSS source: fetches a feed with conditional GET through SafeFetch, parses RSS, Atom and JSON Feed with gofeed, and maps the podcast, iTunes, YouTube and Media RSS extensions to entries.
// Used by: Service (refresh), the feed routes (metadata of a new feed), resolve and discovery.
//
// What the content is: the feed's own markup, richest first (RSS content:encoded, then description; Atom content,
// then summary), because publishers that syndicate full text give better text than a scrape. Atom content of type
// text is escaped; content with only a src has no inline body. The entry hash is SHA-256 of the item's link (of
// "title:description" without one), computed before the Hacker News rewrite, so it never depends on the body.
package feeds

import (
	"context"
	"fmt"
	"html"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/mmcdole/gofeed"
	"github.com/mmcdole/gofeed/atom"
	ext "github.com/mmcdole/gofeed/extensions"
	"github.com/mmcdole/gofeed/rss"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/htmlx"
	"lighthouse/internal/netguard"
)

// RSSSource fetches and parses feed URLs.
type RSSSource struct {
	HTTP *netguard.Client
}

var transcriptRank = []string{"vtt", "srt", "json", "html"}

func transcriptKind(typ, u string) string {
	t := strings.ToLower(typ)
	switch {
	case strings.Contains(t, "vtt"):
		return "vtt"
	case strings.Contains(t, "srt"), strings.Contains(t, "subrip"):
		return "srt"
	case strings.Contains(t, "json"):
		return "json"
	case strings.Contains(t, "html"):
		return "html"
	}
	m := transcriptExt.FindStringSubmatch(u)
	if m == nil {
		return ""
	}
	e := strings.ToLower(m[1])
	if e == "htm" {
		return "html"
	}
	return e
}

var transcriptExt = regexp.MustCompile(`(?i)[.](vtt|srt|json|html?)(?:$|[?#])`)

// Transcript is a podcast:transcript reference.
type Transcript struct{ URL, Type string }

func rank(t string) int {
	for i, r := range transcriptRank {
		if r == t {
			return i
		}
	}
	return len(transcriptRank)
}

// PickTranscript chooses the best podcast:transcript of an item: vtt, then srt, json and html. Each element is
// {url, type} (as the extension's attributes); ok is false when none is usable.
func PickTranscript(list []ext.Extension) (Transcript, bool) {
	var best Transcript
	found := false
	for _, e := range list {
		u := e.Attrs["url"]
		if u == "" {
			continue
		}
		t := transcriptKind(e.Attrs["type"], u)
		if t == "" {
			continue
		}
		if !found || rank(t) < rank(best.Type) {
			best, found = Transcript{URL: u, Type: t}, true
		}
	}
	return best, found
}

var urlRe = regexp.MustCompile(`https?://[^\s<]+`)
var trailPunct = regexp.MustCompile(`[.,;:!?)]+$`)

var htmlEscaper = strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;")

// DescriptionToHTML turns a plain description into HTML: paragraphs, line breaks and links.
func DescriptionToHTML(text string) string {
	link := func(s string) string {
		return urlRe.ReplaceAllStringFunc(htmlEscaper.Replace(s), func(u string) string {
			trail := trailPunct.FindString(u)
			clean := strings.TrimSuffix(u, trail)
			return `<a href="` + clean + `">` + clean + `</a>` + trail
		})
	}
	var out strings.Builder
	for _, p := range regexp.MustCompile(`\n\s*\n`).Split(strings.TrimSpace(text), -1) {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		lines := strings.Split(p, "\n")
		for i := range lines {
			lines[i] = link(lines[i])
		}
		out.WriteString("<p>" + strings.Join(lines, "<br>") + "</p>")
	}
	return out.String()
}

// ItemMediaFields are the duration, podcast namespace, iTunes and YouTube fields of one raw feed item.
type ItemMediaFields struct {
	Duration int
	Meta     MediaMeta
	// Description is the YouTube video description as plain text.
	Description string
	Thumbnail   string
}

func extFirst(exts ext.Extensions, prefix, name string) (ext.Extension, bool) {
	if l := exts[prefix][name]; len(l) > 0 {
		return l[0], true
	}
	return ext.Extension{}, false
}

func extText(exts ext.Extensions, prefix, name string) string {
	if e, ok := extFirst(exts, prefix, name); ok {
		return strings.TrimSpace(e.Value)
	}
	return ""
}

func extAttr(exts ext.Extensions, prefix, name, attr string) string {
	if e, ok := extFirst(exts, prefix, name); ok {
		return e.Attrs[attr]
	}
	return ""
}

// wideMediaImage is the width from which a media:content picture is preferred to the item's thumbnail.
const wideMediaImage = 400

// widestMediaImage is the widest picture among an item's media:content elements (also inside media:group) and its
// width; a picture without a width counts as 0, so with no widths given the first one wins.
func widestMediaImage(exts ext.Extensions) (string, int) {
	var all []ext.Extension
	all = append(all, exts["media"]["content"]...)
	for _, g := range exts["media"]["group"] {
		all = append(all, g.Children["content"]...)
	}
	best, bestW := "", -1
	for _, c := range all {
		u := strings.TrimSpace(c.Attrs["url"])
		if u == "" {
			continue
		}
		medium, typ := strings.ToLower(c.Attrs["medium"]), strings.ToLower(c.Attrs["type"])
		if medium != "" && medium != "image" {
			continue
		}
		if medium == "" && typ != "" && !strings.HasPrefix(typ, "image/") {
			continue
		}
		w, _ := strconv.Atoi(strings.TrimSpace(c.Attrs["width"]))
		if w > bestW {
			best, bestW = u, w
		}
	}
	if bestW < 0 {
		bestW = 0
	}
	return best, bestW
}

// ExtractMediaFields reads the media fields from an item's extensions.
func ExtractMediaFields(exts ext.Extensions) ItemMediaFields {
	var f ItemMediaFields
	if v := extText(exts, "yt", "videoId"); v != "" {
		f.Meta.VideoID = v
	}
	if v := extText(exts, "yt", "channelId"); IsChannelID(v) {
		f.Meta.ChannelID = v
	}
	if u := extAttr(exts, "podcast", "chapters", "url"); u != "" {
		f.Meta.ChaptersURL = u
	}
	if tr, ok := PickTranscript(exts["podcast"]["transcript"]); ok {
		f.Meta.TranscriptURL, f.Meta.TranscriptType = tr.URL, tr.Type
	}
	var group ext.Extension
	if g, ok := extFirst(exts, "media", "group"); ok {
		group = g
	}
	childText := func(name string) string {
		if l := group.Children[name]; len(l) > 0 {
			return strings.TrimSpace(l[0].Value)
		}
		return ""
	}
	childAttr := func(name, attr string) string {
		if l := group.Children[name]; len(l) > 0 {
			return l[0].Attrs[attr]
		}
		return ""
	}
	f.Description = childText("description")
	if f.Description == "" {
		f.Description = extText(exts, "media", "description")
	}
	f.Thumbnail = childAttr("thumbnail", "url")
	if f.Thumbnail == "" {
		f.Thumbnail = extAttr(exts, "media", "thumbnail", "url")
	}
	if f.Thumbnail == "" {
		f.Thumbnail = extAttr(exts, "itunes", "image", "href")
	}
	f.Duration = feedkit.ParseDuration(extText(exts, "itunes", "duration"))
	return f
}

// ChannelArtwork is the channel artwork: itunes:image, then the RSS <image><url>.
func ChannelArtwork(feed *gofeed.Feed) string {
	if u := extAttr(feed.Extensions, "itunes", "image", "href"); u != "" {
		return u
	}
	if feed.ITunesExt != nil && feed.ITunesExt.Image != "" {
		return feed.ITunesExt.Image
	}
	if feed.FeedType == "rss" && feed.Image != nil {
		return strings.TrimSpace(feed.Image.URL)
	}
	return ""
}

var stripTagsRe = regexp.MustCompile(`<[^>]*>`)

// plainDescription is the tag-stripped description, cut at 210 characters, that stands in for a link in the hash of
// an item that has none.
func plainDescription(html string) string {
	s := strings.TrimSpace(stripTagsRe.ReplaceAllString(html, ""))
	if r := []rune(s); len(r) > 210 {
		s = string(r[:210])
	}
	return s
}

func atomContentHTML(c *atom.Content) string {
	if c == nil || c.Src != "" {
		return ""
	}
	v := strings.TrimSpace(c.Value)
	if v == "" {
		return ""
	}
	if t := strings.ToLower(c.Type); t == "text" || t == "text/plain" {
		return htmlEscaper.Replace(v)
	}
	return v
}

// rawBody is the richest markup of an item and the text its hash falls back to.
func rawBody(it *gofeed.Item, orig any) (html, plain string) {
	switch o := orig.(type) {
	case *rss.Item:
		html = strings.TrimSpace(o.Content)
		if html == "" {
			html = strings.TrimSpace(o.Description)
		}
		plain = plainDescription(o.Description)
		if plain == "" {
			plain = plainDescription(o.Content)
		}
	case *atom.Entry:
		html = atomContentHTML(o.Content)
		if html == "" {
			html = strings.TrimSpace(o.Summary)
		}
		plain = plainDescription(o.Summary)
		if plain == "" && o.Content != nil {
			plain = plainDescription(o.Content.Value)
		}
	default:
		html = strings.TrimSpace(it.Content)
		if html == "" {
			html = strings.TrimSpace(it.Description)
		}
		plain = plainDescription(it.Description)
	}
	return html, plain
}

func atoiLoose(s string) int {
	n, _ := strconv.Atoi(strings.TrimSpace(s))
	return n
}

func enclosuresOf(it *gofeed.Item, orig any) []Enclosure {
	var out []Enclosure
	switch o := orig.(type) {
	case *rss.Item:
		if o.Enclosure != nil && o.Enclosure.URL != "" {
			out = append(out, Enclosure{URL: o.Enclosure.URL, MimeType: o.Enclosure.Type, Size: atoiLoose(o.Enclosure.Length)})
		}
	default:
		for _, e := range it.Enclosures {
			if e != nil && e.URL != "" {
				out = append(out, Enclosure{URL: e.URL, MimeType: e.Type, Size: atoiLoose(e.Length)})
			}
		}
	}
	for _, m := range it.Extensions["media"]["content"] {
		if u := m.Attrs["url"]; u != "" {
			mime := m.Attrs["type"]
			if mime == "" {
				mime = m.Attrs["medium"]
			}
			out = append(out, Enclosure{URL: u, MimeType: mime, Size: atoiLoose(m.Attrs["fileSize"])})
		}
	}
	return out
}

func authorOf(it *gofeed.Item) string {
	for _, p := range it.Authors {
		if p == nil {
			continue
		}
		if n := strings.TrimSpace(p.Name); n != "" {
			return n
		}
		if e := strings.TrimSpace(p.Email); e != "" {
			return e
		}
	}
	return ""
}

func linkOf(it *gofeed.Item) string {
	if l := strings.TrimSpace(it.Link); l != "" {
		return l
	}
	if g := strings.TrimSpace(it.GUID); httpPrefix.MatchString(g) {
		return g
	}
	return ""
}

// mediaFieldsOf is the duration and media_meta of an entry. Chapters from the notes only count when the feed names
// no chapters file.
func mediaFieldsOf(f ItemMediaFields, notes string, hasEnclosure bool) (int, *MediaMeta) {
	if !(hasEnclosure || f.Duration > 0 || f.Meta.VideoID != "") {
		return 0, nil
	}
	meta := f.Meta
	if meta.ChaptersURL == "" {
		if ch := feedkit.ParseChaptersFromText(notes); len(ch) > 0 {
			meta.Chapters = ch
		}
	}
	return f.Duration, &meta
}

// ParseFeed turns feed bytes into entries. baseURL (the feed's site, else its address) resolves relative links.
func ParseFeed(body []byte, baseURL string, now time.Time) (*FetchResult, error) {
	p := gofeed.NewParser()
	p.KeepOriginalFeed = true
	parsed, err := p.ParseString(string(body))
	if err != nil {
		return nil, fmt.Errorf("parse feed: %w", err)
	}
	res := &FetchResult{
		ArtworkURL: ChannelArtwork(parsed),
		Title:      strings.TrimSpace(parsed.Title),
		SiteURL:    strings.TrimSpace(parsed.Link),
	}
	var rssItems []*rss.Item
	var atomEntries []*atom.Entry
	switch o := parsed.OriginalFeed().(type) {
	case *rss.Feed:
		rssItems = o.Items
	case *atom.Feed:
		atomEntries = o.Entries
	}
	for i, it := range parsed.Items {
		var orig any
		switch {
		case i < len(rssItems):
			orig = rssItems[i]
		case i < len(atomEntries):
			orig = atomEntries[i]
		}
		link := linkOf(it)
		title := plainTitle(it.Title)
		if title == "" {
			title = "Untitled"
		}
		contentHTML, plain := rawBody(it, orig)
		media := ExtractMediaFields(it.Extensions)
		content := contentHTML
		// YouTube puts the description in media:group, which is not the item's body.
		if content == "" && media.Description != "" {
			content = DescriptionToHTML(media.Description)
		}
		notes := media.Description
		if notes == "" {
			notes = content
		}
		if content != "" {
			content = htmlx.ResolveLazyImages(content)
			content = htmlx.ResolveRelativeURLs(content, baseURL)
			content = htmlx.SanitizeHTML(content) // last: nothing a rewrite copied can slip past it
		}
		// The hash stays on the item's own link (before any Hacker News rewrite) or its text, never on the body.
		hashInput := link
		if hashInput == "" {
			hashInput = title + ":" + plain
		}
		published, dateKnown := now, false
		if it.PublishedParsed != nil {
			published, dateKnown = *it.PublishedParsed, true
		} else if it.UpdatedParsed != nil {
			published, dateKnown = *it.UpdatedParsed, true
		}
		encl := enclosuresOf(it, orig)
		comments := ""
		if o, ok := orig.(*rss.Item); ok {
			comments = strings.TrimSpace(o.Comments)
		}
		entryURL := link
		_, isHN := HNItemID(link)
		if isHN {
			if article, ok := ArticleURLFromFeed(content); ok {
				entryURL = article
			}
			if comments == "" {
				comments = link
			}
		}
		// The preview image: media:thumbnail (or itunes:image), then the first picture of the text.
		// A wide media:content picture (The Guardian lists 140, 460 and 700 px) beats a thumbnail.
		wide, wideW := widestMediaImage(it.Extensions)
		image := media.Thumbnail
		if image == "" {
			image = extAttr(it.Extensions, "media", "thumbnail", "url")
		}
		if image == "" || (wide != "" && wideW >= wideMediaImage) {
			if wide != "" {
				image = wide
			} else if image == "" {
				image = extAttr(it.Extensions, "media", "content", "url")
			}
		}
		if image == "" && len(encl) > 0 && orig != nil {
			if first := firstEnclosureOf(it, orig); first != nil && !isMediaMime(first.MimeType) {
				image = first.URL
			}
		}
		if image == "" && content != "" {
			image = htmlx.ExtractFirstImage(content, baseURL)
		}
		image = htmlx.LargerImage(htmlx.UnescapeAmp(image))
		duration, meta := mediaFieldsOf(media, notes, len(encl) > 0)
		res.Entries = append(res.Entries, NewEntry{
			Hash: feedkit.ContentHash(hashInput), Title: title, URL: entryURL, Author: authorOf(it),
			Content: content, PublishedAt: feedkit.ToISO(published), DateKnown: dateKnown, ImageURL: image, CommentsURL: comments,
			Enclosures: encl, Tags: []string{}, Duration: duration, MediaMeta: meta,
		})
	}
	return res, nil
}

var mediaMime = regexp.MustCompile(`^(audio|video)`)

func isMediaMime(m string) bool { return mediaMime.MatchString(m) }

// firstEnclosureOf is the enclosure a thumbnail may come from: the RSS <enclosure> (the first), not a media:content.
func firstEnclosureOf(it *gofeed.Item, orig any) *Enclosure {
	if o, ok := orig.(*rss.Item); ok && o.Enclosure != nil && o.Enclosure.URL != "" {
		return &Enclosure{URL: o.Enclosure.URL, MimeType: o.Enclosure.Type}
	}
	return nil
}

// Fetch downloads and parses the feed. A 304 gives NotModified; any other non-2xx status is an error.
func (s *RSSSource) Fetch(ctx context.Context, feed *Feed) (*FetchResult, error) {
	headers := netguard.FeedFetchHeaders(netguard.FeedHeaderSource{
		ETag: feed.ETag, LastModified: feed.LastModified, IgnoreHTTPCache: feed.IgnoreHTTPCache,
		UserAgent: feed.UserAgent, Cookie: feed.Cookie, Username: feed.Username, Password: feed.Password,
	})
	res, err := s.HTTP.SafeFetch(ctx, feed.FeedURL, netguard.Request{Headers: headers})
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotModified {
		return &FetchResult{NotModified: true}, nil
	}
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return nil, fmt.Errorf("HTTP %d: %s", res.StatusCode, http.StatusText(res.StatusCode))
	}
	body, err := netguard.ReadCapped(res, 0)
	if err != nil {
		return nil, err
	}
	base := feed.SiteURL
	if base == "" {
		base = feed.FeedURL
	}
	out, err := ParseFeed(body, base, time.Now())
	if err != nil {
		return nil, err
	}
	out.ETag = res.Header.Get("ETag")
	out.LastModified = res.Header.Get("Last-Modified")
	return out, nil
}

// leftoverEntity matches a character reference still in a title after the parser decoded it once.
var leftoverEntity = regexp.MustCompile(`&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]{1,30});`)

// plainTitle trims a title and decodes character references a feed escaped twice (NRC sends "&amp;#8216;", which
// the parser turns into the literal "&#8216;"). Titles are plain text everywhere in the app, never HTML.
func plainTitle(raw string) string {
	t := strings.TrimSpace(raw)
	if leftoverEntity.MatchString(t) {
		t = strings.TrimSpace(html.UnescapeString(t))
	}
	return t
}
