// @file images.go
// @description Picture finding in feed HTML: the first meaningful image (skipping pixels, badges, SVG and data URIs) and lazy-load resolution (data-src and friends, srcset).
// Used by: internal/feeds RSS source (preview image, lazy images), internal/fulltext.
package htmlx

import (
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

var (
	adTrackingDomains = regexp.MustCompile(`(?i)(?:^|/)(?:(?:ads?|pixel|tracker|analytics|beacon|stats?)\.|(?:doubleclick|googlesyndication|google-analytics|googleadservices|moatads|amazon-adsystem|facebook\.com/tr|platform\.twitter\.com/widgets|feeds\.feedburner\.com/~ff|feedsportal\.com|stats\.wp\.com|s\.gravatar\.com/avatar|i[0-9]\.wp\.com.*\?(?:resize=1|w=1|h=1)|fbcdn\.net))`)

	socialIconPatterns = regexp.MustCompile(`(?i)(?:/(?:share|social|follow|like|tweet|fb|facebook|twitter|linkedin|pinterest|whatsapp|telegram|email|rss)[-_]?(?:icon|button|badge|logo|count|btn|widget)|/(?:flattr|paypal|patreon)[-_]?(?:icon|button|badge)|(?:feedburner|feedblitz)(?:/|-)|(?:facebook|twitter|x-twitter|linkedin|pinterest|whatsapp|telegram|reddit|email|rss|mastodon)[-_](?:icon|logo|button|badge|share|btn)\.\w{3,4}(?:\?|$)|/(?:facebook|twitter|linkedin|pinterest|whatsapp|telegram|reddit|email|rss|mastodon|x-twitter)\.\w{3,4}(?:\?|$))`)

	figureRe   = regexp.MustCompile(`(?i)<(?:figure|picture)\b[^>]*>[\s\S]*?<img\s+[^>]*?(?:src|data-src)\s*=\s*["']([^"']+)["'][^>]*>[\s\S]*?</(?:figure|picture)>`)
	ogRe1      = regexp.MustCompile(`(?i)<meta\s+[^>]*?(?:property|name)\s*=\s*["']og:image["'][^>]*?content\s*=\s*["']([^"']+)["']`)
	ogRe2      = regexp.MustCompile(`(?i)<meta\s+[^>]*?content\s*=\s*["']([^"']+)["'][^>]*?(?:property|name)\s*=\s*["']og:image["']`)
	imgRe      = regexp.MustCompile(`(?i)<img\s+[^>]*?(?:src|data-src)\s*=\s*["']([^"']+)["'][^>]*>`)
	imgTagRe   = regexp.MustCompile(`(?i)<img\s+[^>]*>`)
	svgRe      = regexp.MustCompile(`(?i)\.svg(?:\?|$)`)
	sizeAttrRe = regexp.MustCompile(`(?i)(?:width|height)\s*=\s*["']?([01]|[0-9]{1,2})(?:px)?["']?`)
	widthRe    = regexp.MustCompile(`(?i)width\s*=\s*["']?(\d+)`)
	heightRe   = regexp.MustCompile(`(?i)height\s*=\s*["']?(\d+)`)
	trackTagRe = regexp.MustCompile(`(?i)\b(?:tracking|pixel|beacon|spacer|blank|transparent)\b`)
	trackURLRe = regexp.MustCompile(`(?i)\b(?:tracking|pixel|beacon|spacer)\b`)
	dataSrcRe  = regexp.MustCompile(`(?i)data-src\s*=\s*["']([^"']+)["']`)
	srcRe      = regexp.MustCompile(`(?i)\bsrc\s*=\s*["']([^"']+)["']`)
	srcAnyRe   = regexp.MustCompile(`(?i)\bsrc\s*=\s*["']([^"']*)["']`)
	dataSetRe  = regexp.MustCompile(`(?i)data-srcset\s*=\s*["']([^"']+)["']`)
	srcsetRe   = regexp.MustCompile(`(?i)\bsrcset\s*=\s*["']([^"']+)["']`)
	placeholRe = regexp.MustCompile(`(?i)(?:pixel|blank|spacer|placeholder|1[xX]1)`)
	hostPixel  = regexp.MustCompile(`(?i)^https?://[^/]+/[^/]*(?:pixel|blank|spacer)`)
	httpRe     = regexp.MustCompile(`(?i)^https?://`)
	mimeRe     = regexp.MustCompile(`(?i)^data:image/svg`)
)

// ExtractFirstImage returns the first meaningful image URL in the HTML: figure and picture elements first, then an
// og:image meta tag, then <img> tags; tracking pixels, tiny images, SVG, data: URIs and badges are skipped and
// lazy-loaded data-src and srcset are read. Relative URLs resolve against baseURL; "" when none.
func ExtractFirstImage(src, baseURL string) string {
	if src == "" {
		return ""
	}
	for _, m := range figureRe.FindAllString(src, -1) {
		if u := bestImgURL(m, baseURL); u != "" && isGoodImage(u, m) {
			return u
		}
	}
	m := ogRe1.FindStringSubmatch(src)
	if m == nil {
		m = ogRe2.FindStringSubmatch(src)
	}
	if m != nil {
		if u := resolveURL(m[1], baseURL); u != "" {
			return u
		}
	}
	for _, tag := range imgRe.FindAllString(src, -1) {
		if u := bestImgURL(tag, baseURL); u != "" && isGoodImage(u, tag) {
			return u
		}
	}
	return ""
}

func isGoodImage(u, tag string) bool {
	if svgRe.MatchString(u) || mimeRe.MatchString(u) || strings.HasPrefix(u, "data:") {
		return false
	}
	if adTrackingDomains.MatchString(u) || socialIconPatterns.MatchString(u) {
		return false
	}
	if sizeAttrRe.MatchString(tag) {
		w, h := 999, 999
		if m := widthRe.FindStringSubmatch(tag); m != nil {
			w, _ = strconv.Atoi(m[1])
		}
		if m := heightRe.FindStringSubmatch(tag); m != nil {
			h, _ = strconv.Atoi(m[1])
		}
		if w < 75 || h < 75 {
			return false
		}
	}
	return !trackTagRe.MatchString(tag) && !trackURLRe.MatchString(u)
}

// bestSrcset picks the widest candidate of a srcset value.
func bestSrcset(raw string) string {
	best, bestW := "", 0
	for _, part := range strings.Split(raw, ",") {
		fields := strings.Fields(strings.TrimSpace(part))
		if len(fields) == 0 {
			continue
		}
		w := 1
		if len(fields) > 1 && strings.HasSuffix(fields[1], "w") {
			n, _ := strconv.Atoi(strings.TrimSuffix(fields[1], "w"))
			w = n
		}
		if w > bestW {
			bestW, best = w, fields[0]
		}
	}
	return best
}

func srcsetOf(tag string) string {
	if m := dataSetRe.FindStringSubmatch(tag); m != nil {
		return m[1]
	}
	if m := srcsetRe.FindStringSubmatch(tag); m != nil {
		return m[1]
	}
	return ""
}

// bestImgURL reads the image of an <img> (or surrounding figure): data-src, then a real src, then the largest
// srcset entry when src is missing or a placeholder.
func bestImgURL(tag, baseURL string) string {
	u := ""
	if m := dataSrcRe.FindStringSubmatch(tag); m != nil && !strings.HasPrefix(m[1], "data:") {
		u = m[1]
	} else if m := srcRe.FindStringSubmatch(tag); m != nil && !strings.HasPrefix(m[1], "data:") {
		u = m[1]
	}
	if u == "" || placeholRe.MatchString(u) {
		if raw := srcsetOf(tag); raw != "" {
			if best := bestSrcset(raw); best != "" {
				u = best
			}
		}
	}
	if u == "" {
		return ""
	}
	return resolveURL(u, baseURL)
}

func resolveURL(u, baseURL string) string {
	u = UnescapeAmp(u)
	if u == "" {
		return ""
	}
	if httpRe.MatchString(u) {
		return u
	}
	if baseURL != "" {
		b, err := url.Parse(baseURL)
		if err != nil || b.Scheme == "" {
			return ""
		}
		r, err := b.Parse(u)
		if err != nil {
			return ""
		}
		return r.String()
	}
	return ""
}

var lazyAttrs = []string{
	"data-src", "data-original", "data-orig", "data-url",
	"data-lazy-src", "data-ori-file", "data-large-file",
	"data-medium-file", "data-2000src", "data-1000src", "data-800src",
	"data-655src", "data-500src", "data-380src",
}

var lazyAttrRes = func() []*regexp.Regexp {
	out := make([]*regexp.Regexp, len(lazyAttrs))
	for i, a := range lazyAttrs {
		out[i] = regexp.MustCompile(`(?i)` + regexp.QuoteMeta(a) + `\s*=\s*["']([^"']+)["']`)
	}
	return out
}()

var imgOpenRe = regexp.MustCompile(`(?i)<img\s`)

// ResolveLazyImages replaces a placeholder src (absent, empty, a data URI, a pixel or spacer) with the first lazy
// data-* attribute that has a real URL, else the largest srcset candidate.
func ResolveLazyImages(src string) string {
	return imgTagRe.ReplaceAllStringFunc(src, func(tag string) string {
		sm := srcAnyRe.FindStringSubmatch(tag)
		cur := ""
		if sm != nil {
			cur = sm[1]
		}
		placeholder := cur == "" || strings.HasPrefix(cur, "data:") || placeholRe.MatchString(cur) || hostPixel.MatchString(cur)
		if !placeholder {
			return tag
		}
		set := func(u string) string {
			if sm != nil {
				done := false
				return srcAnyRe.ReplaceAllStringFunc(tag, func(m string) string {
					if done {
						return m
					}
					done = true
					return `src="` + u + `"`
				})
			}
			return imgOpenRe.ReplaceAllStringFunc(tag, func(m string) string { return `<img src="` + u + `" ` })
		}
		for _, re := range lazyAttrRes {
			if m := re.FindStringSubmatch(tag); m != nil && m[1] != "" && !strings.HasPrefix(m[1], "data:") {
				return set(m[1])
			}
		}
		if raw := srcsetOf(tag); raw != "" {
			if best := bestSrcset(raw); best != "" {
				return set(best)
			}
		}
		return tag
	})
}

// ampEntity is an ampersand written as an entity: &amp;, &#38;, &#038; or &#x26;.
var ampEntity = regexp.MustCompile(`(?i)&(?:amp|#0*38|#x0*26);`)

// UnescapeAmp turns ampersand entities in an address back into "&". Attribute values found by pattern are never
// decoded, so "?resize=680&#038;ssl=1" would otherwise be stored and requested as it is. Only the ampersand is
// decoded: a full HTML unescape would also read "&copy=2" in a query as "©=2".
func UnescapeAmp(u string) string {
	if !strings.Contains(u, "&") {
		return u
	}
	return ampEntity.ReplaceAllString(u, "&")
}

// bbcImage is a BBC picture address with its width in the path: ichef.bbci.co.uk/ace/standard/240/… or
// ichef.bbci.co.uk/news/240/…; the server renders any width asked for.
var bbcImage = regexp.MustCompile(`^(https?://ichef\.bbci\.co\.uk/(?:ace/(?:standard|ws)|news))/(\d{2,4})/`)

// bbcWidth is the width BBC's own article pages use.
const bbcWidth = 976

// LargerImage asks a picture service that takes its size from the address for a larger copy: BBC News puts
// 240 px thumbnails in its feeds, which Today would otherwise stretch or drop. Other addresses come back as they
// are (signed ones, such as The Guardian's, cannot be changed).
func LargerImage(u string) string {
	m := bbcImage.FindStringSubmatch(u)
	if m == nil {
		return u
	}
	if w, err := strconv.Atoi(m[2]); err != nil || w >= bbcWidth {
		return u
	}
	return m[1] + "/" + strconv.Itoa(bbcWidth) + "/" + u[len(m[0]):]
}
