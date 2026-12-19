// @file htmlx.go
// @description HTML helpers for feed bodies: the sanitiser and the relative-URL rewrite (on the x/net/html tokenizer, not regexes with lookahead), lazy-image resolution, the first meaningful image and the "is this a whole article" test.
// Used by: internal/feeds (RSS source, upsert, scheduler, routes), later the full-text extractor.
//
// Why a tokenizer: ResolveRelativeURLs reads HTML as a browser does, and a token that needs no change is copied byte
// for byte. The sanitiser is an allowlist (bluemonday): only named elements and attributes survive, whatever the
// markup tricks (entities, odd quoting, nesting). The frontend sanitises its own external HTML sinks again.
package htmlx

import (
	"bytes"
	"net/url"
	"regexp"
	"strings"

	"github.com/microcosm-cc/bluemonday"
	"golang.org/x/net/html"
)

// fullArticleMinChars is the body text (characters) that makes stored content a complete article rather than a
// teaser: roughly 250 words, longer than any feed summary, shorter than any real article.
const fullArticleMinChars = 1500

var (
	tagRe   = regexp.MustCompile(`<[^>]+>`)
	spaceRe = regexp.MustCompile(`\s+`)
)

// StripTags replaces every tag with a space and collapses whitespace, as the reading time and article tests count words.
func StripTags(s string) string {
	return strings.TrimSpace(spaceRe.ReplaceAllString(tagRe.ReplaceAllString(s, " "), " "))
}

// HasFullArticleText says whether this HTML already holds a full article rather than a summary. Used to decide
// whether a failed scrape is worth retrying: publishers that syndicate full text give better content in the feed
// than a scrape can, often better than one we may fetch at all.
func HasFullArticleText(s string) bool {
	if s == "" {
		return false
	}
	return len([]rune(StripTags(s))) >= fullArticleMinChars
}

// rewrite runs fn on every start and self-closing tag; fn edits the attributes in place and reports whether it
// changed any. Unchanged tokens are copied raw. skipScript drops <script> elements entirely.
func rewrite(src string, skipScript bool, fn func(name string, attrs []html.Attribute) ([]html.Attribute, bool)) string {
	z := html.NewTokenizer(strings.NewReader(src))
	var out bytes.Buffer
	inScript := false
	for {
		tt := z.Next()
		if tt == html.ErrorToken {
			return out.String()
		}
		raw := z.Raw()
		if inScript {
			// Inside <script> the tokenizer yields the body as one text token, then the end tag.
			if tt == html.EndTagToken {
				if name, _ := z.TagName(); string(name) == "script" {
					inScript = false
				}
			}
			continue
		}
		switch tt {
		case html.StartTagToken, html.SelfClosingTagToken:
			nameB, hasAttr := z.TagName()
			name := string(nameB)
			if skipScript && name == "script" {
				inScript = tt == html.StartTagToken
				continue
			}
			var attrs []html.Attribute
			for hasAttr {
				var k, v []byte
				k, v, hasAttr = z.TagAttr()
				attrs = append(attrs, html.Attribute{Key: string(k), Val: string(v)})
			}
			newAttrs, changed := fn(name, attrs)
			if !changed {
				out.Write(raw)
				continue
			}
			writeTag(&out, name, newAttrs, tt == html.SelfClosingTagToken)
		case html.EndTagToken:
			if skipScript {
				if name, _ := z.TagName(); string(name) == "script" {
					continue // a stray </script>
				}
			}
			out.Write(raw)
		default:
			out.Write(raw)
		}
	}
}

var attrEscaper = strings.NewReplacer("&", "&amp;", `"`, "&quot;")

func writeTag(out *bytes.Buffer, name string, attrs []html.Attribute, selfClosing bool) {
	out.WriteByte('<')
	out.WriteString(name)
	for _, a := range attrs {
		out.WriteByte(' ')
		out.WriteString(a.Key)
		out.WriteString(`="`)
		out.WriteString(attrEscaper.Replace(a.Val))
		out.WriteByte('"')
	}
	if selfClosing {
		out.WriteString("/>")
	} else {
		out.WriteByte('>')
	}
}

// sanitizer is the allowlist policy for feed and page bodies. Anything not named here (script, style, svg, math,
// form, object, embed, base, meta, link, event handlers, style attributes, srcdoc) is dropped; the text of
// script and style elements goes with them.
var sanitizer = func() *bluemonday.Policy {
	p := bluemonday.NewPolicy()
	p.AllowElements(
		"a", "abbr", "acronym", "address", "article", "aside", "b", "bdi", "bdo", "big", "blockquote", "br", "caption",
		"center", "cite", "code", "col", "colgroup", "dd", "del", "details", "dfn", "div", "dl", "dt", "em",
		"figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "i", "ins",
		"kbd", "li", "main", "mark", "nav", "ol", "p", "picture", "pre", "q", "rp", "rt", "ruby", "s", "samp",
		"section", "small", "span", "strike", "strong", "sub", "summary", "sup", "table", "tbody", "td", "tfoot",
		"th", "thead", "time", "tr", "tt", "u", "ul", "var", "wbr",
		"img", "source", "audio", "video", "track", "iframe",
	)
	p.AllowURLSchemes("http", "https", "mailto")
	p.AllowRelativeURLs(true)
	p.AllowDataURIImages()
	p.AllowStandardAttributes() // dir, id (letters, digits, dashes), lang, title
	p.AllowAttrs("class").Matching(regexp.MustCompile(`^[\w\s:.-]{0,200}$`)).Globally()
	p.AllowAttrs("href").OnElements("a")
	p.AllowAttrs("target").Matching(regexp.MustCompile(`^_blank$`)).OnElements("a")
	p.RequireNoReferrerOnLinks(true)
	// No SVG pictures from data: URIs; every other scheme was checked above.
	p.AllowAttrs("src").Matching(regexp.MustCompile(`(?i)^(?:data:image/(?:png|gif|jpe?g|webp|avif|bmp)[;,]|[^:]*$|https?:)`)).OnElements("img")
	p.AllowAttrs("alt", "srcset", "sizes", "width", "height", "loading").OnElements("img")
	p.AllowAttrs("src", "srcset", "sizes", "media", "type").OnElements("source")
	p.AllowAttrs("src", "controls", "preload", "loop", "muted", "poster", "width", "height", "playsinline").OnElements("audio", "video")
	p.AllowAttrs("src", "kind", "srclang", "label", "default").OnElements("track")
	p.AllowAttrs("colspan", "rowspan", "headers", "scope", "span", "align").OnElements("td", "th", "col", "colgroup")
	p.AllowAttrs("start", "type", "reversed").OnElements("ol")
	p.AllowAttrs("datetime", "cite").OnElements("time", "del", "ins", "q", "blockquote")
	p.AllowAttrs("open").OnElements("details")
	// Video embeds only from the hosts the reader knows; the address is pinned, no srcdoc, no sandbox escape.
	p.AllowAttrs("src").Matching(embedSrc).OnElements("iframe")
	p.AllowAttrs("width", "height", "title", "allowfullscreen", "frameborder", "loading").OnElements("iframe")
	return p
}()

var embedSrc = regexp.MustCompile(`(?i)^(https:)?//(www\.youtube\.com|www\.youtube-nocookie\.com|youtube\.com|youtube-nocookie\.com|player\.vimeo\.com)/(embed|video)/[\w-]+(\?[\w=&%.:,-]*)?$`)

// SanitizeHTML reduces feed and page HTML to an allowlist of text, link, picture, table, media and video-embed
// elements and attributes (see sanitizer). Feed bodies are publisher-supplied and the reader renders them as HTML.
// Run it last, after any rewrite that copies attributes, so nothing it removes can come back.
func SanitizeHTML(src string) string {
	return readableQuotes(sanitizer.Sanitize(src))
}

var quoteEntities = strings.NewReplacer("&#34;", `"`, "&#39;", "'")

// readableQuotes turns the sanitiser's &#34; and &#39; in text back into plain quotes (mute rules and the reading
// time look at stored HTML); attribute values keep their escapes.
func readableQuotes(s string) string {
	if !strings.Contains(s, "&#3") {
		return s
	}
	z := html.NewTokenizer(strings.NewReader(s))
	var out bytes.Buffer
	for {
		tt := z.Next()
		if tt == html.ErrorToken {
			return out.String()
		}
		raw := z.Raw()
		if tt == html.TextToken {
			out.WriteString(quoteEntities.Replace(string(raw)))
		} else {
			out.Write(raw)
		}
	}
}

var skipRelative = []string{"http:", "https:", "data:", "mailto:", "#", "javascript:"}

// ResolveRelativeURLs rewrites relative src and href values (and attributes that end in them, like data-src and
// xlink:href) to absolute ones against baseURL. An empty or invalid base leaves the HTML alone.
func ResolveRelativeURLs(src, baseURL string) string {
	if baseURL == "" {
		return src
	}
	base, err := url.Parse(baseURL)
	if err != nil || base.Scheme == "" || base.Host == "" {
		return src
	}
	return rewrite(src, false, func(_ string, attrs []html.Attribute) ([]html.Attribute, bool) {
		changed := false
		for i, a := range attrs {
			key := strings.ToLower(a.Key)
			if !strings.HasSuffix(key, "src") && !strings.HasSuffix(key, "href") {
				continue
			}
			v := a.Val
			if strings.TrimSpace(v) == "" || strings.ContainsAny(v, `"'`) {
				continue
			}
			lv := strings.ToLower(v)
			skip := false
			for _, p := range skipRelative {
				if strings.HasPrefix(lv, p) {
					skip = true
					break
				}
			}
			if skip {
				continue
			}
			ref, err := base.Parse(strings.TrimSpace(v))
			if err != nil {
				continue
			}
			attrs[i].Val = ref.String()
			changed = true
		}
		return attrs, changed
	})
}
