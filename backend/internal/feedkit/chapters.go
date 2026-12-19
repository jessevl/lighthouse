// @file chapters.go
// @description Chapter and duration parsing for shows and videos: itunes:duration text, timestamps in show notes, and podcast-namespace chapters JSON. Pure functions, no I/O.
// Used by: internal/feeds (RSS source, the chapters route).
package feedkit

import (
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// Chapter is a start time in seconds and a title, the shape stored in media_meta and sent by /v1/entries/:id/chapters.
type Chapter struct {
	T     int    `json:"t"`
	Title string `json:"title"`
}

var (
	plainNumber  = regexp.MustCompile(`^\d+(\.\d+)?$`)
	clockPattern = regexp.MustCompile(`^\d{1,3}(:\d{1,2}){1,2}(\.\d+)?$`)
)

func round(f float64) int { return int(math.Floor(f + 0.5)) }

// ParseDuration reads "3600", "90.5", "12:30" or "1:02:03" as whole seconds; anything else is 0.
func ParseDuration(raw string) int {
	s := strings.TrimSpace(raw)
	if s == "" {
		return 0
	}
	if plainNumber.MatchString(s) {
		f, _ := strconv.ParseFloat(s, 64)
		return round(f)
	}
	if !clockPattern.MatchString(s) {
		return 0
	}
	parts := strings.Split(s, ":")
	nums := make([]float64, len(parts))
	for i, p := range parts {
		nums[i], _ = strconv.ParseFloat(p, 64)
	}
	if len(nums) == 3 {
		return round(nums[0]*3600 + nums[1]*60 + nums[2])
	}
	return round(nums[0]*60 + nums[1])
}

var entities = map[string]string{"amp": "&", "lt": "<", "gt": ">", "quot": `"`, "apos": "'", "nbsp": " ", "mdash": "—", "ndash": "–"}

var (
	brRe      = regexp.MustCompile(`(?i)<br\s*/?>`)
	blockRe   = regexp.MustCompile(`(?i)</(p|li|div|h\d)>`)
	numEntRe  = regexp.MustCompile(`&#(\d+);`)
	namedRe   = regexp.MustCompile(`(?i)&([a-z]+);`)
	newlineRe = regexp.MustCompile(`\r?\n`)
)

// toLines turns show notes into plain lines: block tags become newlines, other tags go, common entities decode.
func toLines(html string) []string {
	s := brRe.ReplaceAllString(html, "\n")
	s = blockRe.ReplaceAllString(s, "\n")
	s = tagPattern.ReplaceAllString(s, "")
	s = numEntRe.ReplaceAllStringFunc(s, func(m string) string {
		n, _ := strconv.Atoi(numEntRe.FindStringSubmatch(m)[1])
		return string(rune(n))
	})
	s = namedRe.ReplaceAllStringFunc(s, func(m string) string {
		if r, ok := entities[strings.ToLower(namedRe.FindStringSubmatch(m)[1])]; ok {
			return r
		}
		return m
	})
	return newlineRe.Split(s, -1)
}

// A line that starts with a timestamp (optionally bracketed or bulleted), then the title.
var chapterLine = regexp.MustCompile(`^\s*(?:[-*•]\s*)?[\[(]?(\d{1,2}(?::\d{2}){1,2})[\])]?\s*(?:[-–—:|.]\s*)?(.+?)\s*$`)

// ParseChaptersFromText reads chapters from timestamps in show notes or a video description. It needs at least three
// timestamps and the first must be 0:00, or the text is ordinary prose.
func ParseChaptersFromText(text string) []Chapter {
	var chapters []Chapter
	for _, line := range toLines(text) {
		m := chapterLine.FindStringSubmatch(line)
		if m == nil {
			continue
		}
		title := strings.TrimSpace(m[2])
		if title == "" {
			continue
		}
		chapters = append(chapters, Chapter{T: ParseDuration(m[1]), Title: title})
	}
	if len(chapters) < 3 {
		return nil
	}
	sort.SliceStable(chapters, func(i, j int) bool { return chapters[i].T < chapters[j].T })
	if chapters[0].T != 0 {
		return nil
	}
	return chapters
}

// ParseChaptersJSON converts podcast-namespace chapters, {chapters:[{startTime,title}]}, to the Lighthouse shape,
// sorted by start. Entries without a numeric start or a title are dropped. data is a decoded JSON value.
func ParseChaptersJSON(data any) []Chapter {
	obj, ok := data.(map[string]any)
	if !ok {
		return []Chapter{}
	}
	list, ok := obj["chapters"].([]any)
	if !ok {
		return []Chapter{}
	}
	out := []Chapter{}
	for _, c := range list {
		m, ok := c.(map[string]any)
		if !ok {
			continue
		}
		var t float64
		switch v := m["startTime"].(type) {
		case float64:
			t = v
		case string:
			f, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
			if err != nil || strings.TrimSpace(v) == "" {
				continue
			}
			t = f
		default:
			continue
		}
		title := ""
		if s, ok := m["title"].(string); ok {
			title = strings.TrimSpace(s)
		}
		if t >= 0 && !math.IsInf(t, 0) && !math.IsNaN(t) && title != "" {
			out = append(out, Chapter{T: int(t), Title: title})
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].T < out[j].T })
	return out
}
