// @file storyboard.go
// @description A video's storyboards: the sheets of small frames YouTube shows over its own progress bar, which the
// app uses for the light round the video (VideoAmbient) and a picture over the scrubber. The watch page names them in
// the player's `playerStoryboardSpecRenderer.spec`, read from the same cached watch page as the comments' config
// (Comments.config), so a video's page is fetched once for both. The spec is
// `base|level|level…`, each level `width#height#count#cols#rows#intervalMs#name#sigh`; level i's sheet j is the base
// with $L = i, $N = the name with $M = j, and `&sigh=` the signature. Level 0 is a single "default" picture with no
// interval and is left out. Only sheets on https://i.ytimg.com/sb/ are ever handed on, so a page can never point the
// app's images anywhere else. Like the comments it fails soft: anything wrong is {levels: [], unavailable: true}.
package media

import (
	"context"
	"encoding/json"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// StoryboardLevel is one size of frames: sheets of cols × rows frames, one frame every IntervalMs.
type StoryboardLevel struct {
	Width      int      `json:"width"`
	Height     int      `json:"height"`
	Count      int      `json:"count"`
	Cols       int      `json:"cols"`
	Rows       int      `json:"rows"`
	IntervalMs int      `json:"interval_ms"`
	Sheets     []string `json:"sheets"`
}

// Storyboard is the answer of GET /v1/youtube/:videoId/storyboard, smallest frames first.
type Storyboard struct {
	Levels []StoryboardLevel `json:"levels"`
	// PaidPromoMs is how long YouTube's own "Includes paid promotion" notice shows at the start; 0 or absent when the video has none.
	PaidPromoMs int  `json:"paid_promo_ms,omitempty"`
	Unavailable bool `json:"unavailable,omitempty"`
}

const (
	storyboardHost  = "https://i.ytimg.com/sb/"
	maxSheets       = 600
	maxFrameSide    = 640
	maxStoryboardIn = 8 * 1024
)

var (
	storyboardSpecRe = regexp.MustCompile(`"playerStoryboardSpecRenderer":\{"spec":("(?:[^"\\]|\\.)*")`)
	sheetNameRe      = regexp.MustCompile(`^[\w$]+$`)
	sighRe           = regexp.MustCompile(`^[\w$-]+$`)
)

// paidPromoRe finds the duration of the player response's paid-promotion overlay, which YouTube draws over the first seconds.
var paidPromoRe = regexp.MustCompile(`"paidContentOverlay":\{"paidContentOverlayRenderer":\{[^{}]*(?:\{[^{}]*\}[^{}]*)*?"durationMs":"(\d{1,6})"`)

// readPaidPromoMs is the length of the "Includes paid promotion" notice in ms, 0 without one; a notice that names no length counts as 10 s, and no notice is shown for more than a minute.
func readPaidPromoMs(html string) int {
	if m := paidPromoRe.FindStringSubmatch(html); m != nil {
		ms, _ := strconv.Atoi(m[1])
		return min(ms, 60000)
	}
	if strings.Contains(html, `"paidContentOverlay":{"paidContentOverlayRenderer":{`) {
		return 10000
	}
	return 0
}

// readStoryboardSpec finds the spec in a watch page and undoes its JSON escaping; "" without one.
func readStoryboardSpec(html string) string {
	m := storyboardSpecRe.FindStringSubmatch(html)
	if m == nil || len(m[1]) > maxStoryboardIn {
		return ""
	}
	var spec string
	if json.Unmarshal([]byte(m[1]), &spec) != nil {
		return ""
	}
	return spec
}

// ParseStoryboardSpec turns a spec into levels with their sheet addresses; nil when it is not one we trust.
func ParseStoryboardSpec(spec string) []StoryboardLevel {
	parts := strings.Split(spec, "|")
	if len(parts) < 2 {
		return nil
	}
	base := parts[0]
	if !strings.HasPrefix(base, storyboardHost) || !strings.Contains(base, "$L") || !strings.Contains(base, "$N") || strings.ContainsAny(base, " \"'<>\\") {
		return nil
	}
	var levels []StoryboardLevel
	for i, raw := range parts[1:] {
		f := strings.Split(raw, "#")
		if len(f) != 8 {
			continue
		}
		n := make([]int, 6)
		ok := true
		for k := range n {
			v, err := strconv.Atoi(f[k])
			if err != nil || v < 0 {
				ok = false
				break
			}
			n[k] = v
		}
		w, h, count, cols, rows, interval := n[0], n[1], n[2], n[3], n[4], n[5]
		if !ok || interval == 0 || w == 0 || h == 0 || count == 0 || cols == 0 || rows == 0 || w > maxFrameSide || h > maxFrameSide {
			continue
		}
		name, sigh := f[6], f[7]
		if !sheetNameRe.MatchString(name) || !sighRe.MatchString(sigh) {
			continue
		}
		sheets := int(math.Ceil(float64(count) / float64(cols*rows)))
		if sheets > maxSheets {
			continue
		}
		u := strings.ReplaceAll(strings.ReplaceAll(base, "$L", strconv.Itoa(i)), "$N", name) + "&sigh=" + sigh
		lv := StoryboardLevel{Width: w, Height: h, Count: count, Cols: cols, Rows: rows, IntervalMs: interval, Sheets: make([]string, sheets)}
		for j := range sheets {
			lv.Sheets[j] = strings.ReplaceAll(u, "$M", strconv.Itoa(j))
		}
		levels = append(levels, lv)
	}
	return levels
}

// Storyboard returns a video's storyboards from its (cached) watch page.
func (c *Comments) Storyboard(ctx context.Context, videoID string) Storyboard {
	none := Storyboard{Levels: []StoryboardLevel{}, Unavailable: true}
	if !IsVideoID(videoID) {
		return none
	}
	cfg, ok := c.config(ctx, videoID)
	if !ok {
		return none
	}
	none.PaidPromoMs = cfg.PaidPromoMs
	levels := ParseStoryboardSpec(cfg.Storyboard)
	if len(levels) == 0 {
		return none
	}
	return Storyboard{Levels: levels, PaidPromoMs: cfg.PaidPromoMs}
}
