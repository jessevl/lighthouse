// @file discovery.go
// @description Feed discovery: given a URL, find RSS, Atom and JSON feeds. Tries the URL as a feed, then the <link rel="alternate"> tags of the page's head, then the common feed paths. Also summarises a parsed feed (the two newest headlines and the posting rate) for the Add sheet.
// Used by: POST /v1/discover, POST /v1/resolve.
//
// Every fetch goes through SafeFetch. HTML is read with the tokenizer, not a regex over the head.
package feeds

import (
	"context"
	"fmt"
	"math"
	"net/url"
	"sort"
	"strings"
	"time"

	"golang.org/x/net/html"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/netguard"
)

// DiscoveredFeed is one feed found at a URL. The JSON names are part of the API.
type DiscoveredFeed struct {
	URL     string `json:"url"`
	Title   string `json:"title"`
	Type    string `json:"type"` // rss, atom or json
	SiteURL string `json:"site_url,omitempty"`
	// Latest is the two newest headlines, newest first; PerWeek the estimated posts per week from the entry dates.
	Latest  []Headline `json:"latest,omitempty"`
	PerWeek *float64   `json:"per_week,omitempty"`
}

// Headline is a title and its date.
type Headline struct {
	Title       string `json:"title"`
	PublishedAt string `json:"published_at"`
}

// DatedTitle is an entry as the summary reads it: Published empty or unparseable means no date.
type DatedTitle struct {
	Title     string
	Published string
}

// Summary is what SummarizeEntries computes.
type Summary struct {
	Latest  []Headline
	PerWeek float64
}

const week = 7 * 24 * time.Hour

// SummarizeEntries gives the latest headlines and the posting rate of a parsed feed. The span runs from the oldest
// listed story to the newest (or to now when the newest is recent), so 10 stories over 14 days is 5 a week.
func SummarizeEntries(entries []DatedTitle, now time.Time) Summary {
	type dated struct {
		title string
		t     time.Time
	}
	var ds []dated
	for _, e := range entries {
		title := strings.TrimSpace(e.Title)
		t, ok := feedkit.ParseDate(e.Published)
		if title != "" && ok {
			ds = append(ds, dated{title, t})
		}
	}
	sort.SliceStable(ds, func(i, j int) bool { return ds[i].t.After(ds[j].t) })
	sum := Summary{Latest: []Headline{}}
	for i := 0; i < len(ds) && i < 2; i++ {
		sum.Latest = append(sum.Latest, Headline{Title: ds[i].title, PublishedAt: feedkit.ToISO(ds[i].t)})
	}
	if len(ds) >= 2 {
		oldest := ds[len(ds)-1].t
		newest := ds[0].t
		end := newest
		if recent := minTime(now, newest.Add(week)); recent.After(end) {
			end = recent
		}
		weeks := math.Max(float64(end.Sub(oldest))/float64(week), 1.0/7)
		sum.PerWeek = math.Round(float64(len(ds))/weeks*10) / 10
	}
	return sum
}

func minTime(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}

func summaryOf(res *FetchResult) Summary {
	var ds []DatedTitle
	for _, e := range res.Entries {
		if e.DateKnown {
			ds = append(ds, DatedTitle{e.Title, e.PublishedAt})
		}
	}
	return SummarizeEntries(ds, time.Now())
}

// Discoverer finds feeds.
type Discoverer struct{ HTTP *netguard.Client }

func looksLikeFeed(body string) bool {
	trimmed := strings.TrimLeft(body, " \t\r\n\uFEFF")
	if len(trimmed) > 500 {
		trimmed = trimmed[:500]
	}
	return strings.Contains(trimmed, "<rss") || strings.Contains(trimmed, "<feed") || strings.Contains(trimmed, "<RDF") ||
		strings.Contains(trimmed, "<?xml") ||
		(strings.HasPrefix(trimmed, "{") && (strings.Contains(trimmed, `"items"`) || strings.Contains(trimmed, `"feed_url"`)))
}

func isFeedContentType(ct string) bool {
	ct = strings.ToLower(ct)
	return strings.Contains(ct, "xml") || strings.Contains(ct, "rss") || strings.Contains(ct, "atom") || strings.Contains(ct, "feed+json")
}

func detectFeedType(body, contentType string) string {
	ct := strings.ToLower(contentType)
	if strings.Contains(ct, "atom") {
		return "atom"
	}
	if strings.Contains(ct, "json") {
		return "json"
	}
	trimmed := strings.TrimLeft(body, " \t\r\n\uFEFF")
	if len(trimmed) > 500 {
		trimmed = trimmed[:500]
	}
	if strings.Contains(trimmed, "<feed") {
		return "atom"
	}
	if strings.HasPrefix(trimmed, "{") {
		return "json"
	}
	return "rss"
}

// FeedLinksFromHTML reads the feed <link> tags of a page's head (the first 20,000 characters when there is no
// </head>), resolved against baseURL.
func FeedLinksFromHTML(page, baseURL string) []DiscoveredFeed {
	base, err := url.Parse(baseURL)
	if err != nil {
		return nil
	}
	head := page
	if i := strings.Index(page, "</head>"); i > -1 {
		head = page[:i]
	} else if len(head) > 20_000 {
		head = head[:20_000]
	}
	var feeds []DiscoveredFeed
	z := html.NewTokenizer(strings.NewReader(head))
	for {
		tt := z.Next()
		if tt == html.ErrorToken {
			return feeds
		}
		if tt != html.StartTagToken && tt != html.SelfClosingTagToken {
			continue
		}
		name, hasAttr := z.TagName()
		if string(name) != "link" {
			continue
		}
		attrs := map[string]string{}
		for hasAttr {
			var k, v []byte
			k, v, hasAttr = z.TagAttr()
			attrs[string(k)] = string(v)
		}
		typ := strings.ToLower(attrs["type"])
		if !strings.Contains(typ, "rss") && !strings.Contains(typ, "atom") && !strings.Contains(typ, "xml") && !strings.Contains(typ, "feed+json") {
			continue
		}
		href := attrs["href"]
		if href == "" || len(href) > 2000 {
			continue
		}
		feedType := "rss"
		if strings.Contains(typ, "atom") {
			feedType = "atom"
		} else if strings.Contains(typ, "json") {
			feedType = "json"
		}
		resolved, err := base.Parse(href)
		if err != nil {
			continue
		}
		title := attrs["title"]
		if title == "" || len(title) > 200 {
			title = resolved.String()
		}
		feeds = append(feeds, DiscoveredFeed{URL: resolved.String(), Title: title, Type: feedType})
	}
}

var commonFeedPaths = []string{
	"/feed", "/feed/", "/rss", "/rss/", "/rss.xml", "/atom.xml", "/feed.xml", "/index.xml",
	"/feeds/all.atom.xml", "/blog/feed", "/blog/rss", "/.rss", "/feed/rss",
}

func feedFromBody(feedURL, body, contentType string) (DiscoveredFeed, bool) {
	res, err := ParseFeed([]byte(body), feedURL, time.Now())
	if err != nil || len(res.Entries) == 0 {
		return DiscoveredFeed{}, false
	}
	title := res.Title
	if title == "" {
		title = feedURL
	}
	sum := summaryOf(res)
	d := DiscoveredFeed{URL: feedURL, Title: title, Type: detectFeedType(body, contentType), SiteURL: res.SiteURL, Latest: sum.Latest}
	pw := sum.PerWeek
	d.PerWeek = &pw
	return d, true
}

// Discover finds the feeds at a URL: the URL itself when it is a feed, else the feeds its page advertises, else the
// first of the common feed paths that is one. A bare host gets https://.
func (d *Discoverer) Discover(ctx context.Context, raw string) ([]DiscoveredFeed, error) {
	if !strings.HasPrefix(raw, "http") {
		raw = "https://" + raw
	}
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Host == "" {
		return nil, fmt.Errorf("Invalid URL: %s", raw)
	}
	if parsed.Path == "" {
		parsed.Path = "/"
	}
	normalized := parsed.String()
	found := []DiscoveredFeed{}
	seen := map[string]bool{}
	add := func(f DiscoveredFeed) {
		key := strings.TrimSuffix(f.URL, "/")
		if !seen[key] {
			seen[key] = true
			found = append(found, f)
		}
	}

	// Step 1: the URL as a feed; step 2: its HTML.
	if res, err := d.HTTP.SafeFetch(ctx, normalized, netguard.Request{Headers: map[string]string{"Accept": netguard.FeedAccept + ", text/html, */*"}}); err == nil {
		body, _ := netguard.ReadTextCapped(res, netguard.MaxHTMLBytes)
		res.Body.Close()
		ct := res.Header.Get("Content-Type")
		if res.StatusCode >= 200 && res.StatusCode <= 299 {
			if isFeedContentType(ct) || looksLikeFeed(body) {
				if f, ok := feedFromBody(normalized, body, ct); ok {
					add(f)
					return found, nil
				}
			}
			trimmed := strings.TrimLeft(body, " \t\r\n")
			if strings.Contains(ct, "text/html") || strings.HasPrefix(trimmed, "<!") || strings.HasPrefix(trimmed, "<html") {
				for _, f := range FeedLinksFromHTML(body, normalized) {
					add(f)
				}
			}
		}
	}

	// Step 3: the common paths.
	if len(found) == 0 {
		for _, p := range commonFeedPaths {
			feedURL := parsed.Scheme + "://" + parsed.Host + p
			res, err := d.HTTP.SafeFetch(ctx, feedURL, netguard.Request{Headers: map[string]string{"Accept": netguard.FeedAccept}, Timeout: 5 * time.Second})
			if err != nil {
				continue
			}
			body, _ := netguard.ReadTextCapped(res, netguard.MaxHTMLBytes)
			res.Body.Close()
			if res.StatusCode < 200 || res.StatusCode > 299 || !looksLikeFeed(body) {
				continue
			}
			if f, ok := feedFromBody(feedURL, body, res.Header.Get("Content-Type")); ok {
				add(f)
				break // found one: that is usually enough
			}
		}
	}
	return found, nil
}
