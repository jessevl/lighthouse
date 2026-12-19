// @file resolve.go
// @description From iptv-org's index (streams.json, feeds.json, logos.json) to the lineup's channels, as a pure step
// (the files are read row by row, keeping only the lineup's channels: ReadRows):
// each pick keeps the streams of its channel that come from an allowed host over https, belong to a feed in one of
// its languages (English by default; a stream without a feed belongs to the channel's main feed), need no special
// user agent or referrer (a browser cannot send them) and are not marked geo-blocked or not 24/7, best quality first.
// A pick with no such stream is left out, unless it plays through a service's redirect (Via), which the service
// resolves before the streams are checked. The logo is the channel's widest raster one, preferring a feed of its
// language.
// Used by: service.go.
package tv

import (
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"sort"
	"strconv"
	"strings"
)

// IndexStream is one row of streams.json.
type IndexStream struct {
	Channel   *string  `json:"channel"`
	Feed      *string  `json:"feed"`
	URL       string   `json:"url"`
	Quality   *string  `json:"quality"`
	Labels    []string `json:"labels"`
	UserAgent *string  `json:"user_agent"`
	Referrer  *string  `json:"referrer"`
}

// IndexFeed is one row of feeds.json.
type IndexFeed struct {
	Channel   string   `json:"channel"`
	ID        string   `json:"id"`
	IsMain    bool     `json:"is_main"`
	Languages []string `json:"languages"`
}

// IndexLogo is one row of logos.json.
type IndexLogo struct {
	Channel string  `json:"channel"`
	Feed    *string `json:"feed"`
	URL     string  `json:"url"`
	Width   int     `json:"width"`
	Format  *string `json:"format"`
}

// Index is the part of iptv-org's index the lineup reads.
type Index struct {
	Streams []IndexStream
	Feeds   []IndexFeed
	Logos   []IndexLogo
}

// ReadRows reads a JSON array one row at a time and keeps the rows keep accepts (nil keeps all). iptv-org's files are
// some 18 MB of rows for tens of thousands of channels, of which the lineup wants a few dozen: read this way, the rest
// is never held.
func ReadRows[T any](r io.Reader, keep func(*T) bool) ([]T, error) {
	dec := json.NewDecoder(r)
	if tok, err := dec.Token(); err != nil {
		return nil, err
	} else if d, ok := tok.(json.Delim); !ok || d != '[' {
		return nil, errors.New("not a JSON array")
	}
	var out []T
	for dec.More() {
		var row T
		if err := dec.Decode(&row); err != nil {
			return nil, err
		}
		if keep == nil || keep(&row) {
			out = append(out, row)
		}
	}
	if _, err := dec.Token(); err != nil {
		return nil, err
	}
	return out, nil
}

// Channel is what the app gets for one pick.
type Channel struct {
	ID       string   `json:"id"`
	Name     string   `json:"name"`
	Group    Group    `json:"group"`
	Language string   `json:"language"`
	Logo     string   `json:"logo"`
	Quality  string   `json:"quality"`
	Streams  []string `json:"streams"`
	// Codecs are each stream's codecs as its playlist names them ("avc1.640029,mp4a.40.2"; empty when it does not), so
	// the app can leave out what its browser cannot decode (HEVC, most often).
	Codecs []string `json:"codecs"`
	// via is the pick's Via, resolved to a stream by the service (service.go) before the streams are checked.
	via string
}

// MaxStreams is how many streams a channel keeps (the app tries them in order when one fails).
const MaxStreams = 4

type feedKey struct{ channel, feed string }

func (p Pick) languages() []string {
	if len(p.Languages) > 0 {
		return p.Languages
	}
	return []string{"eng"}
}

func (p Pick) allows(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" {
		return false
	}
	for _, h := range p.Hosts {
		if h.MatchString(u.Hostname()) {
			return true
		}
	}
	return false
}

// qualityRank turns "1080p" into 1080; unknown is 0.
func qualityRank(q *string) int {
	if q == nil {
		return 0
	}
	n, _ := strconv.Atoi(strings.TrimSuffix(strings.TrimSpace(*q), "p"))
	return n
}

func hasLabel(labels []string, want ...string) bool {
	for _, l := range labels {
		for _, w := range want {
			if strings.EqualFold(l, w) {
				return true
			}
		}
	}
	return false
}

func overlaps(a, b []string) string {
	for _, x := range a {
		for _, y := range b {
			if x == y {
				return x
			}
		}
	}
	return ""
}

// Resolve gives the lineup's channels found in the index, in lineup order.
func Resolve(lineup []Pick, ix Index) []Channel {
	feedLangs := map[feedKey][]string{}
	mainFeed := map[string]string{}
	for _, f := range ix.Feeds {
		feedLangs[feedKey{f.Channel, f.ID}] = f.Languages
		if f.IsMain {
			mainFeed[f.Channel] = f.ID
		}
	}
	type candidate struct {
		url     string
		quality int
		feed    string
	}
	byChannel := map[string][]candidate{}
	for _, s := range ix.Streams {
		if s.Channel == nil || (s.UserAgent != nil && *s.UserAgent != "") || (s.Referrer != nil && *s.Referrer != "") {
			continue
		}
		if hasLabel(s.Labels, "Geo-blocked", "Not 24/7") {
			continue
		}
		feed := mainFeed[*s.Channel]
		if s.Feed != nil && *s.Feed != "" {
			feed = *s.Feed
		}
		byChannel[*s.Channel] = append(byChannel[*s.Channel], candidate{url: strings.TrimSpace(s.URL), quality: qualityRank(s.Quality), feed: feed})
	}
	var out []Channel
	for _, p := range lineup {
		var keep []candidate
		lang := ""
		feeds := map[string]bool{}
		for _, c := range byChannel[p.ID] {
			l := overlaps(p.languages(), feedLangs[feedKey{p.ID, c.feed}])
			if l == "" || !p.allows(c.url) {
				continue
			}
			if lang == "" {
				lang = l
			}
			feeds[c.feed] = true
			keep = append(keep, c)
		}
		if len(keep) == 0 && p.Via == "" {
			continue
		}
		if lang == "" {
			lang = p.languages()[0]
		}
		sort.SliceStable(keep, func(i, j int) bool { return keep[i].quality > keep[j].quality })
		ch := Channel{ID: p.ID, Name: p.Name, Group: p.Group, Language: lang, Logo: logoFor(p.ID, feeds, ix.Logos), via: p.Via}
		if len(keep) > 0 && keep[0].quality > 0 {
			ch.Quality = strconv.Itoa(keep[0].quality) + "p"
		}
		seen := map[string]bool{}
		for _, c := range keep {
			if !seen[c.url] && len(ch.Streams) < MaxStreams {
				seen[c.url] = true
				ch.Streams = append(ch.Streams, c.url)
			}
		}
		out = append(out, ch)
	}
	return out
}

// logoFor picks the widest raster logo over https, one for a kept feed first, then the channel's own.
func logoFor(channel string, feeds map[string]bool, logos []IndexLogo) string {
	best, bestScore := "", -1
	for _, l := range logos {
		if l.Channel != channel || !strings.HasPrefix(l.URL, "https://") {
			continue
		}
		if l.Format != nil && strings.EqualFold(*l.Format, "SVG") {
			continue
		}
		score := l.Width
		if l.Feed != nil && *l.Feed != "" {
			if !feeds[*l.Feed] {
				continue
			}
			score += 10000
		}
		if score > bestScore {
			best, bestScore = l.URL, score
		}
	}
	return best
}
