// @file links.go
// @description What a story's link and text say about it. linkKey names the article a link points at, so the same
// article from two feeds (Hacker News and Lobsters both link it) is bound once. aggregatorCounts reads an aggregator's
// points and comments from the item's text ("Article URL: … Points: 77 # Comments: 40"). Pure.
// Used by: select.go, card.go.
package edition

import (
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

// linkKey is the article a link points at: host without `www.`, path without a trailing slash, the query kept, the
// fragment dropped, lower case. "" for a link that names no one article (no path, or not http), which is never merged.
func linkKey(raw string) string {
	if raw == "" {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return ""
	}
	path := strings.TrimRight(u.EscapedPath(), "/")
	if path == "" {
		return ""
	}
	q := ""
	if u.RawQuery != "" {
		q = "?" + u.RawQuery
	}
	return strings.ToLower(strings.TrimPrefix(u.Hostname(), "www.") + path + q)
}

var (
	pointsRe   = regexp.MustCompile(`(?i)Points:\s*(\d+)`)
	commentsRe = regexp.MustCompile(`(?i)#\s*Comments:\s*(\d+)`)
	tagRe      = regexp.MustCompile(`<[^>]*>`)
)

// hasLinkLine: the text has an aggregator's "Article URL:" or "Comments URL:" (any case). A scan for the colon, which a
// case-blind expression would do many times slower over a long body.
func hasLinkLine(s string) bool {
	for i := 0; ; {
		j := strings.IndexByte(s[i:], ':')
		if j < 0 {
			return false
		}
		at := i + j
		for _, label := range [...]string{"Article URL", "Comments URL"} {
			if at >= len(label) && strings.EqualFold(s[at-len(label):at], label) {
				return true
			}
		}
		i = at + 1
	}
}

// aggregatorCounts is an aggregator's points and comments from the item's text, each only when present.
func aggregatorCounts(content string) (points, comments *int) {
	if !hasLinkLine(content) {
		return nil, nil
	}
	text := tagRe.ReplaceAllString(content, " ")
	num := func(re *regexp.Regexp) *int {
		if m := re.FindStringSubmatch(text); m != nil {
			if n, err := strconv.Atoi(m[1]); err == nil {
				return &n
			}
		}
		return nil
	}
	return num(pointsRe), num(commentsRe)
}
