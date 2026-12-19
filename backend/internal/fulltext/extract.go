// @file extract.go
// @description Pulling the article out of a page that is already fetched: pre-processing, noise removal, the per-feed and predefined selector rules, Readability on a fresh parse, the broad fallback selectors, the standfirst and the lead image.
// Used by: extractor.go, archive.go.
//
// Strategy order: (1) selector rules (the feed's own, else the site's predefined one) on the page with noise
// removed, (2) go-readability v2 on a separate, untouched parse (it needs nav, header and footer to score blocks),
// (3) the broad containers. docs/architecture.md, "Full text and media", has the whole path.
package fulltext

import (
	"bytes"
	"log/slog"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"

	"codeberg.org/readeck/go-readability/v2"
	"golang.org/x/net/html"

	"lighthouse/internal/htmlx"
)

var (
	scriptRe    = regexp.MustCompile(`(?is)<script\b[^>]*>.*?</script>`)
	styleRe     = regexp.MustCompile(`(?is)<style\b[^>]*>.*?</style>`)
	noscriptRe  = regexp.MustCompile(`(?is)<noscript\b[^>]*>(.*?)</noscript>`)
	noscriptImg = regexp.MustCompile(`(?is)<img\b[^>]*\bsrc=["'][^"']+["'][^>]*/?>`)
	commentRe   = regexp.MustCompile(`(?s)<!--.*?-->`)

	removeSels   = mustSels(removeSelectors)
	dekSels      = mustSels(dekSelectors)
	fallbackSels = mustSels(fallbackSelectors)

	metaImageSels = mustSels([]string{
		`meta[property="og:image"]`, `meta[name="og:image"]`, `meta[property="og:image:secure_url"]`,
		`meta[name="twitter:image"]`, `meta[name="twitter:image:src"]`, `meta[property="twitter:image"]`,
		`meta[itemprop="image"]`,
	})
	metaDescSels = mustSels([]string{`meta[property="og:description"]`, `meta[name="description"]`, `meta[name="twitter:description"]`})
	siteNameSel  = mustSel(`meta[property="og:site_name"]`)
	ogTitleSel   = mustSel(`meta[property="og:title"]`)
	titleSel     = mustSel(`title`)
)

// preProcess strips scripts, styles and comments, and keeps the <img> tags of <noscript> fallbacks: many sites
// lazy-load their pictures and leave the real src only there.
func preProcess(page string) string {
	page = scriptRe.ReplaceAllString(page, "")
	page = styleRe.ReplaceAllString(page, "")
	page = noscriptRe.ReplaceAllStringFunc(page, func(m string) string {
		inner := noscriptRe.FindStringSubmatch(m)[1]
		return strings.Join(noscriptImg.FindAllString(inner, -1), "")
	})
	return commentRe.ReplaceAllString(page, "")
}

// selectorQuery is what cascadia.Selector offers.
type selectorQuery interface {
	MatchAll(*html.Node) []*html.Node
	MatchFirst(*html.Node) *html.Node
}

func metaImage(doc *html.Node, base string) string {
	for _, sel := range metaImageSels {
		if el := sel.MatchFirst(doc); el != nil {
			if c := attr(el, "content"); c != "" {
				if abs, err := resolveRef(base, c); err == nil {
					return abs
				}
				return c
			}
		}
	}
	return ""
}

func metaDescription(doc *html.Node) string {
	for _, sel := range metaDescSels {
		if el := sel.MatchFirst(doc); el != nil {
			if c := strings.TrimSpace(attr(el, "content")); c != "" {
				return c
			}
		}
	}
	return ""
}

func metaOf(doc *html.Node, sel selectorQuery) string {
	if el := sel.MatchFirst(doc); el != nil {
		return strings.TrimSpace(attr(el, "content"))
	}
	return ""
}

// extractDek returns the article's standfirst as text, or "".
func extractDek(doc *html.Node) string {
	for _, sel := range dekSels {
		if el := sel.MatchFirst(doc); el != nil {
			t := strings.TrimSpace(textContent(el))
			if n := utf8.RuneCountInString(t); n > 15 && n < 500 {
				return t
			}
		}
	}
	return ""
}

// selectorExtraction runs a rule: the feed's own, else the predefined one of the host. The rule is a
// comma-separated list; the first selector with matches that hold enough text wins, and every match of it is
// joined (a paginated article has several).
func selectorExtraction(doc *html.Node, host, custom string, log *slog.Logger) string {
	domain := strings.TrimPrefix(host, "www.")
	rule := custom
	if rule == "" {
		rule = predefinedRules[domain]
	}
	if rule == "" {
		return ""
	}
	for _, s := range strings.Split(rule, ",") {
		s = strings.TrimSpace(s)
		if s == "" {
			continue
		}
		sel, err := compileSel(s)
		if err != nil {
			continue
		}
		var parts []string
		for _, el := range sel.MatchAll(doc) {
			if h := strings.TrimSpace(innerHTML(el)); utf8.RuneCountInString(h) > 50 {
				parts = append(parts, h)
			}
		}
		if len(parts) > 0 {
			if combined := strings.Join(parts, "\n"); utf8.RuneCountInString(combined) > 100 {
				log.Debug("Selector rule matched", "domain", domain, "selector", s, "elements", len(parts), "custom", custom != "")
				return combined
			}
		}
	}
	return ""
}

func escapeText(s string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;").Replace(s)
}

// extractFromHTML finds the article in a page; nil when no strategy finds one. finalURL is where the page came
// from: relative links resolve against it and its host picks the predefined rule.
func extractFromHTML(page, finalURL, scraperRules string, log *slog.Logger) *Result {
	clean := preProcess(page)
	doc, err := html.Parse(strings.NewReader(clean))
	if err != nil {
		return nil
	}
	host := ""
	if u, err := url.Parse(finalURL); err == nil {
		host = u.Hostname()
	}

	// Metadata first: removing noise below would take some of it away.
	image := metaImage(doc, finalURL)
	description := metaDescription(doc)
	siteName := metaOf(doc, siteNameSel)

	// The standfirst too: Wired and others keep it inside a header block that the noise selectors remove.
	dek := extractDek(doc)

	for _, sel := range removeSels {
		for _, el := range sel.MatchAll(doc) {
			remove(el)
		}
	}

	content := selectorExtraction(doc, host, scraperRules, log)
	var title, author, excerpt string

	if content == "" {
		if fresh, err := html.Parse(strings.NewReader(clean)); err == nil {
			if u, err := url.Parse(finalURL); err == nil {
				p := readability.NewParser()
				p.CharThresholds = 50
				// The page is a fresh parse nobody reads afterwards, so the parser may mutate it.
				article, err := p.ParseAndMutate(fresh, u)
				var buf bytes.Buffer
				if err == nil && article.Node != nil {
					err = article.RenderHTML(&buf)
				}
				if err == nil && buf.Len() > 0 {
					content, title, author, excerpt = buf.String(), article.Title(), article.Byline(), article.Excerpt()
					if n := article.SiteName(); n != "" {
						siteName = n
					}
				} else if err != nil {
					log.Debug("Readability parse error", "url", finalURL, "error", err)
				}
			}
		}
	}

	if content == "" {
		for _, sel := range fallbackSels {
			if el := sel.MatchFirst(doc); el != nil {
				if h := innerHTML(el); utf8.RuneCountInString(strings.TrimSpace(h)) > 200 {
					content = h
					log.Debug("Fallback selector matched", "url", finalURL)
					break
				}
			}
		}
	}
	if content == "" {
		log.Debug("All extraction strategies failed", "url", finalURL)
		return nil
	}

	if title == "" {
		if el := titleSel.MatchFirst(doc); el != nil {
			title = strings.TrimSpace(textContent(el))
		}
	}
	if title == "" {
		title = metaOf(doc, ogTitleSel)
	}
	if excerpt == "" {
		excerpt = description
	}

	content = postProcess(content, finalURL)
	if content == "" {
		log.Debug("Post-processed content was empty", "url", finalURL)
		return nil
	}

	// Prepend the standfirst unless the text already opens with it. Priority: a dek selector, the Readability
	// excerpt, og:description.
	stand := dek
	if stand == "" {
		stand = excerpt
	}
	if utf8.RuneCountInString(stand) > 20 {
		early := html.UnescapeString(firstRunes(content, 600))
		if !strings.Contains(strings.ToLower(early), strings.ToLower(firstRunes(stand, 40))) {
			content = `<p class="article-standfirst" data-standfirst="1">` + escapeText(stand) + "</p>\n" + content
		}
	}

	// og:image is the publisher's canonical picture, so it wins over the first one in the text.
	if image == "" {
		image = htmlx.ExtractFirstImage(content, finalURL)
	}
	return &Result{Title: title, Content: content, Author: author, Excerpt: excerpt, SiteName: siteName, ImageURL: image}
}

func firstRunes(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	i := 0
	for c := 0; c < n; c++ {
		_, w := utf8.DecodeRuneInString(s[i:])
		i += w
	}
	return s[:i]
}
