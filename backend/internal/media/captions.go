// @file captions.go
// @description A video's captions without an API key, so the app can draw them itself (the IFrame API cannot move YouTube's own caption line off our control bar). The watch page already fetched for the comments (Comments.config) names the caption tracks in `captions.playerCaptionsTracklistRenderer.captionTracks`: each has a `baseUrl` on youtube.com/api/timedtext, a language code, a name and `kind: "asr"` when the track is auto-generated. GET .../captions lists them (the baseUrl never leaves the server); GET .../captions/{lang}?auto=1 fetches that track as json3 through ThrottledFetch (a fixed host, only /api/timedtext is ever requested) and returns timed cues {s, e, t} in milliseconds, cached for 30 minutes. Like the comments it fails soft: anything wrong is {tracks: [], unavailable: true} or {cues: [], unavailable: true}.
package media

import (
	"bytes"
	"context"
	"encoding/json"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"lighthouse/internal/netguard"
)

const (
	maxCaptionTracks = 40
	maxCaptionCues   = 6000
	maxCaptionAnswer = 4 * 1024 * 1024
	maxCueText       = 400
)

var captionLangRe = regexp.MustCompile(`^[A-Za-z0-9-]{1,16}$`)

// CaptionTrack is one track of a watch page (BaseURL stays on the server).
type CaptionTrack struct {
	BaseURL string `json:"-"`
	Lang    string `json:"lang"`
	Name    string `json:"name"`
	Auto    bool   `json:"auto"`
}

// CaptionTracks is the answer of the list route.
type CaptionTracks struct {
	Tracks      []CaptionTrack `json:"tracks"`
	Unavailable bool           `json:"unavailable,omitempty"`
}

// Cue is one line of captions, in milliseconds.
type Cue struct {
	S int    `json:"s"`
	E int    `json:"e"`
	T string `json:"t"`
}

// CaptionCues is the answer of the cue route.
type CaptionCues struct {
	Cues        []Cue `json:"cues"`
	Unavailable bool  `json:"unavailable,omitempty"`
}

type rawTrack struct {
	BaseURL string `json:"baseUrl"`
	Name    struct {
		SimpleText string `json:"simpleText"`
		Runs       []struct {
			Text string `json:"text"`
		} `json:"runs"`
	} `json:"name"`
	LanguageCode string `json:"languageCode"`
	Kind         string `json:"kind"`
}

// readCaptionTracks reads the track list out of a watch page; nil without one.
func readCaptionTracks(html string) []CaptionTrack {
	i := strings.Index(html, `"captionTracks":`)
	if i < 0 {
		return nil
	}
	var raw []rawTrack
	if json.NewDecoder(strings.NewReader(html[i+len(`"captionTracks":`):])).Decode(&raw) != nil {
		return nil
	}
	var out []CaptionTrack
	for _, r := range raw {
		if len(out) >= maxCaptionTracks || !captionLangRe.MatchString(r.LanguageCode) || !strings.Contains(r.BaseURL, "/api/timedtext") {
			continue
		}
		name := r.Name.SimpleText
		if name == "" {
			for _, run := range r.Name.Runs {
				name += run.Text
			}
		}
		if name == "" {
			name = r.LanguageCode
		}
		out = append(out, CaptionTrack{BaseURL: r.BaseURL, Lang: r.LanguageCode, Name: name, Auto: r.Kind == "asr"})
	}
	return out
}

// ParseJSON3Cues turns a json3 timed-text answer into cues: segments joined, blank events and the auto-generated
// captions' line-break-only events dropped, text trimmed and capped, cues capped in number.
func ParseJSON3Cues(data []byte) []Cue {
	var doc struct {
		Events []struct {
			Start int `json:"tStartMs"`
			Dur   int `json:"dDurationMs"`
			Segs  []struct {
				Text string `json:"utf8"`
			} `json:"segs"`
		} `json:"events"`
	}
	if json.Unmarshal(data, &doc) != nil {
		return nil
	}
	cues := []Cue{}
	for _, ev := range doc.Events {
		var b strings.Builder
		for _, s := range ev.Segs {
			b.WriteString(s.Text)
		}
		t := strings.Join(strings.Fields(strings.ReplaceAll(b.String(), "\n", " ")), " ")
		if t == "" || ev.Dur <= 0 || ev.Start < 0 {
			continue
		}
		if len(t) > maxCueText {
			t = t[:maxCueText]
		}
		cues = append(cues, Cue{S: ev.Start, E: ev.Start + ev.Dur, T: t})
		if len(cues) >= maxCaptionCues {
			break
		}
	}
	return cues
}

type cachedCues struct {
	at   time.Time
	cues []Cue
}

// CaptionTracks lists a video's tracks from its (cached) watch page.
func (c *Comments) CaptionTracks(ctx context.Context, videoID string) CaptionTracks {
	none := CaptionTracks{Tracks: []CaptionTrack{}, Unavailable: true}
	if !IsVideoID(videoID) {
		return none
	}
	cfg, ok := c.config(ctx, videoID)
	if !ok {
		return none
	}
	if len(cfg.Captions) == 0 {
		return CaptionTracks{Tracks: []CaptionTrack{}}
	}
	return CaptionTracks{Tracks: cfg.Captions}
}

func (c *Comments) fetchTimedText(ctx context.Context, u string) ([]byte, bool) {
	if c.FetchText != nil {
		b, ok := c.FetchText(ctx, u)
		return b, ok
	}
	res, err := c.HTTP.ThrottledFetch(ctx, u, netguard.Request{
		Timeout: 10 * time.Second,
		Headers: map[string]string{"User-Agent": netguard.BrowserUserAgent, "Cookie": "SOCS=CAI", "Accept-Language": "en-US,en;q=0.9"},
	})
	if err != nil {
		return nil, false
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return nil, false
	}
	data, err := netguard.ReadCapped(res, maxCaptionAnswer)
	return data, err == nil
}

// CaptionCues fetches one track's cues (json3), cached for 30 minutes.
func (c *Comments) CaptionCues(ctx context.Context, videoID, lang string, auto bool) CaptionCues {
	none := CaptionCues{Cues: []Cue{}, Unavailable: true}
	if !IsVideoID(videoID) || !captionLangRe.MatchString(lang) {
		return none
	}
	key := videoID + "|" + lang + "|" + strconv.FormatBool(auto)
	c.mu.Lock()
	if hit, ok := c.cues[key]; ok && c.now().Sub(hit.at) < CommentsCacheTTL {
		c.mu.Unlock()
		return CaptionCues{Cues: hit.cues}
	}
	c.mu.Unlock()
	cfg, ok := c.config(ctx, videoID)
	if !ok {
		return none
	}
	var track *CaptionTrack
	for i := range cfg.Captions {
		if cfg.Captions[i].Lang == lang && cfg.Captions[i].Auto == auto {
			track = &cfg.Captions[i]
		}
	}
	if track == nil {
		return none
	}
	u, err := url.Parse(track.BaseURL)
	if err != nil || !strings.HasPrefix(track.BaseURL, c.host()+"/api/timedtext") {
		return none
	}
	q := u.Query()
	q.Set("fmt", "json3")
	u.RawQuery = q.Encode()
	data, ok := c.fetchTimedText(ctx, u.String())
	if !ok || len(bytes.TrimSpace(data)) == 0 {
		return none
	}
	cues := ParseJSON3Cues(data)
	if len(cues) == 0 {
		return none
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.cues == nil || len(c.cues) > maxCommentsCache {
		c.cues = map[string]cachedCues{}
	}
	c.cues[key] = cachedCues{at: c.now(), cues: cues}
	return CaptionCues{Cues: cues}
}
