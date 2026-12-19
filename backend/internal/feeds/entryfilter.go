// @file entryfilter.go
// @description The entry filter: which feed items are never stored. Applied at ingestion (upsert), so a filtered entry never reaches the database and so never shows in lists, unread counts, search, Today, offline copies or on any device; the same predicates drive the cleanup that removes what was stored before the filter existed.
// Used by: upsert, the retention cleanup.
//
// Three layers, in order: the built-in puzzle and game rules (a URL path pattern, optionally for one site; matching is
// on the path, never on title words, so a news story about quizzes is not caught; the global switch filters.hide_puzzles,
// default on), the feed's blocklist (a match drops the entry) and its keeplist (when non-empty, anything that does
// not match is dropped). Per-feed rules follow Miniflux: one regular expression per line, case-insensitive, tested
// against the title and the URL; an invalid line is logged and ignored. Go's regular expressions are RE2: a pattern
// with lookahead or a backreference, valid in JavaScript, is ignored like any other invalid line.
package feeds

import (
	"net/url"
	"regexp"
	"strings"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

type puzzleRule struct {
	host string // matches it and its subdomains; empty for any host
	path *regexp.Regexp
}

// builtinPuzzleRules is the one list of built-in puzzle and game URL rules. Add new publishers here.
var builtinPuzzleRules = []puzzleRule{
	{"nrc.nl", regexp.MustCompile(`(?i)^/puzzels(/|$)`)},
	{"newyorker.com", regexp.MustCompile(`(?i)^/puzzles-and-games-dept(/|$)`)},
	{"nytimes.com", regexp.MustCompile(`(?i)^/(crosswords|games|puzzles)(/|$)`)},
}

// IsPuzzleURL says whether the URL points at a puzzle or game page.
func IsPuzzleURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	for _, r := range builtinPuzzleRules {
		if r.host != "" && host != r.host && !strings.HasSuffix(host, "."+r.host) {
			continue
		}
		if r.path.MatchString(u.Path) {
			return true
		}
	}
	return false
}

// ParseRules compiles newline-separated rules case-insensitively, skipping invalid ones.
func ParseRules(text string, onInvalid func(rule string)) []*regexp.Regexp {
	var out []*regexp.Regexp
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(strings.TrimSuffix(raw, "\r"))
		if line == "" {
			continue
		}
		re, err := regexp.Compile("(?i)" + line)
		if err != nil {
			if onInvalid != nil {
				onInvalid(line)
			}
			continue
		}
		out = append(out, re)
	}
	return out
}

func matchesAny(rules []*regexp.Regexp, title, u string) bool {
	for _, r := range rules {
		if r.MatchString(title) || r.MatchString(u) {
			return true
		}
	}
	return false
}

// FilterOptions tune a filter.
type FilterOptions struct {
	HidePuzzles bool
	// IgnoreKeeplist is for the retroactive cleanup, which must never wipe a feed.
	IgnoreKeeplist bool
}

// NewEntryFilter builds the predicate for one feed (true means drop); the rules are compiled once.
func NewEntryFilter(blocklist, keeplist string, opts FilterOptions, onInvalid func(string)) func(title, url string) bool {
	block := ParseRules(blocklist, onInvalid)
	var keep []*regexp.Regexp
	if !opts.IgnoreKeeplist {
		keep = ParseRules(keeplist, onInvalid)
	}
	return func(title, u string) bool {
		if opts.HidePuzzles && IsPuzzleURL(u) {
			return true
		}
		if len(block) > 0 && matchesAny(block, title, u) {
			return true
		}
		if len(keep) > 0 && !matchesAny(keep, title, u) {
			return true
		}
		return false
	}
}

// hidePuzzles is the person's own choice (Settings, Feeds and storage); on when unset.
func (s *Service) hidePuzzles(userID string) bool {
	if v, ok := userSetting(s.Settings, userID, "filters.hide_puzzles"); ok {
		if b, ok := v.(bool); ok {
			return b
		}
	}
	return true
}

// RunFilterCleanup removes already-stored entries the filters would now reject. Idempotent, safe on every retention
// pass. Starred entries (Read later) are never deleted and the keeplist is not applied retroactively. It returns
// the number removed per feed id.
func (s *Service) RunFilterCleanup() (map[string]int, error) {
	removed := map[string]int{}
	var feeds []dbx.NullStringMap
	if err := s.App.DB().NewQuery(`SELECT id, user_id, title, blocklist_rules, keeplist_rules FROM feeds`).All(&feeds); err != nil {
		return nil, err
	}
	for _, f := range feeds {
		hide := s.hidePuzzles(str(f, "user_id"))
		drop := NewEntryFilter(str(f, "blocklist_rules"), str(f, "keeplist_rules"),
			FilterOptions{HidePuzzles: hide, IgnoreKeeplist: true},
			func(rule string) { s.Log.Warn("[entry-filter] Ignoring invalid filter rule", "rule", rule) })
		var rows []dbx.NullStringMap
		if err := s.App.DB().NewQuery(`SELECT id, title, url FROM entries WHERE feed_id = {:f} AND starred = 0 AND id NOT IN (SELECT entry_id FROM entry_highlights)`).Bind(dbx.Params{"f": str(f, "id")}).All(&rows); err != nil {
			return removed, err
		}
		var doomed []string
		for _, r := range rows {
			if drop(str(r, "title"), str(r, "url")) {
				doomed = append(doomed, str(r, "id"))
			}
		}
		if len(doomed) == 0 {
			continue
		}
		err := s.App.RunInTransaction(func(tx core.App) error { return deleteEntriesByID(tx, doomed) })
		if err != nil {
			return removed, err
		}
		removed[str(f, "id")] = len(doomed)
		s.Log.Info("[entry-filter] Removed filtered entries", "feed_id", str(f, "id"), "feed", str(f, "title"), "removed", len(doomed))
	}
	return removed, nil
}
