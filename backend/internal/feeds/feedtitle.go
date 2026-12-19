// @file feedtitle.go
// @description A feed's own title is often "Section | Site" or "Site - a tagline" ("World news | The Guardian",
// "Nieuws, achtergronden en onderzoeksjournalistiek - NRC", "All Top News -- ScienceDaily"), which fills every
// kicker, row and opener line it appears in. ShortTitle keeps only the part that names the site, and only when one
// part clearly does: it matches the name in the site's (or feed's) address. Anything else stays as the feed wrote it.
// Used on follow (routes_feeds.go) and for the Add dialog's preview (routes_resolve.go); a title the person typed
// is never touched. ResolvedTitle names a feed whose title never resolved (it is empty or is the feed's own address,
// as after an OPML import or a follow that could not reach the feed): the first fetch that has the feed's own title
// replaces it.
package feeds

import (
	"net/url"
	"regexp"
	"strings"
	"unicode"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// titleSeparators split a title into parts: a pipe, a dash or long dash with spaces, a double dash, a middle dot,
// a guillemet or a double colon. A bare colon or hyphen is part of a name too often ("Hacker News: Front Page").
var titleSeparators = regexp.MustCompile(`\s+(?:\||-{1,2}|–|—|·|»|::)\s+`)

// secondLevel are the labels that sit between a site's name and a country code ("bbc.co.uk", "abc.net.au").
var secondLevel = map[string]bool{"co": true, "com": true, "org": true, "net": true, "ac": true, "gov": true, "edu": true}

// ShortTitle returns the part of title that names the site at siteURL (or feedURL when siteURL is empty), or the
// title as it is.
func ShortTitle(title, siteURL, feedURL string) string {
	title = strings.TrimSpace(title)
	parts := titleSeparators.Split(title, -1)
	if len(parts) < 2 {
		return title
	}
	name := siteName(siteURL)
	if name == "" {
		name = siteName(feedURL)
	}
	if len(name) < 2 {
		return title
	}
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if len([]rune(p)) >= 2 && squash(p) == name {
			return p
		}
	}
	return title
}

// siteName is the name in an address, squashed: "https://www.theguardian.com/world" → "guardian",
// "https://feeds.bbci.co.uk/news" → "bbci", "https://www.nrc.nl" → "nrc".
func siteName(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Hostname() == "" {
		return ""
	}
	labels := strings.Split(strings.ToLower(u.Hostname()), ".")
	if len(labels) < 2 {
		return ""
	}
	labels = labels[:len(labels)-1] // the top-level domain
	if len(labels) >= 2 && secondLevel[labels[len(labels)-1]] {
		labels = labels[:len(labels)-1]
	}
	return squash(labels[len(labels)-1])
}

// squash lowercases, keeps letters and digits, and drops a leading "the", so "The Guardian" and "theguardian" meet.
func squash(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
		}
	}
	out := b.String()
	if len(out) > 3 {
		out = strings.TrimPrefix(out, "the")
	}
	return out
}

// ResolvedTitle is the title to store for a feed on a fetch: the feed's own title (the `<title>` of a YouTube feed
// is the channel's name) when the stored one is empty, is the feed's address or looks like any address; "" when
// nothing should change (a real title stays, a fetched title that is empty or an address too is no better).
func ResolvedTitle(stored, feedURL, fetched string) string {
	stored, fetched = strings.TrimSpace(stored), strings.TrimSpace(fetched)
	if stored != "" && stored != feedURL && !looksLikeURL.MatchString(stored) {
		return ""
	}
	if fetched == "" || fetched == feedURL || looksLikeURL.MatchString(fetched) {
		return ""
	}
	return fetched
}

// MarkUnnamedDue makes every enabled feed whose title never resolved due for a check, so the next scheduler tick
// fetches it and ResolvedTitle names it (feeds that were followed or imported while their site was unreachable). Cheap and safe to
// run on every start: a feed that has a name does not match.
func MarkUnnamedDue(app core.App) (int64, error) {
	return exec(app, `UPDATE feeds SET next_check_at = '' WHERE disabled = 0 AND (title = '' OR title LIKE 'http://%' OR title LIKE 'https://%')`, nil)
}
