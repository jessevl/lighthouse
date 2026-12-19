// @file hackernews.go
// @description Hacker News links: some HN feeds link each story to its item page rather than the article (hnrss with link=comments), and Ask HN posts only have the HN page. The feed text names the article ("Article URL: <a href=...>" in hnrss items), so the story's url moves to it and the HN page becomes its comments link. No request to Hacker News is made.
// Used by: the RSS source (at ingest), the fetch-content route and the crawler (for stories stored before this was in place).
package feeds

import (
	"regexp"
	"strconv"
	"strings"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/feedkit"
)

var (
	hnItem = regexp.MustCompile(`(?i)^https?://news\.ycombinator\.com/item\?id=(\d+)`)
	// hnrss: `Article URL: <a href="...">...</a>`, or the same line once the tags are stripped.
	articleURL = regexp.MustCompile(`(?i)Article URL:\s*(?:<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']|(https?://[^\s<"']+))`)
	httpPrefix = regexp.MustCompile(`(?i)^https?://`)
)

// HNItemID is the item id of a Hacker News item link; ok is false for any other URL.
func HNItemID(u string) (int, bool) {
	m := hnItem.FindStringSubmatch(u)
	if m == nil {
		return 0, false
	}
	n, err := strconv.Atoi(m[1])
	return n, err == nil
}

// ArticleURLFromFeed is the article a Hacker News feed item names in its text; ok is false when it names none or
// only the HN page (Ask HN).
func ArticleURLFromFeed(content string) (string, bool) {
	m := articleURL.FindStringSubmatch(content)
	if m == nil {
		return "", false
	}
	u := m[1]
	if u == "" {
		u = m[2]
	}
	u = strings.TrimSpace(strings.ReplaceAll(u, "&amp;", "&"))
	if httpPrefix.MatchString(u) {
		if _, hn := HNItemID(u); !hn {
			return u, true
		}
	}
	return "", false
}

// ResolveHackerNewsEntry moves a stored story that links to an HN item to the article its feed text names, keeping
// the HN page as its comments link. It returns the article, or ok false when the story does not link to HN or names
// no article.
func ResolveHackerNewsEntry(app core.App, entryID, entryURL, content string) (string, bool, error) {
	if _, ok := HNItemID(entryURL); !ok {
		return "", false, nil
	}
	article, ok := ArticleURLFromFeed(content)
	if !ok {
		return "", false, nil
	}
	_, err := app.NonconcurrentDB().NewQuery(
		`UPDATE entries SET url = {:url}, comments_url = CASE WHEN comments_url = '' THEN {:hn} ELSE comments_url END, changed_at = {:now} WHERE id = {:id}`,
	).Bind(dbx.Params{"url": article, "hn": entryURL, "now": feedkit.SQLNow(), "id": entryID}).Execute()
	return article, err == nil, err
}
