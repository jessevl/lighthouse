// @file transcript.go
// @description Transcript parsers for the podcast namespace's `podcast:transcript` files: WebVTT, SubRip (SRT), the namespace's JSON and plain HTML. Each becomes a list of timed segments (`t` and `end` in seconds, an optional speaker, the text); HTML without times gives segments with `t` -1 (readable, not followable). The kind is sniffed from the body, with the stored type as a hint only, because hosts label files loosely.
// Used by: internal/feeds (GET /v1/entries/:id/transcript).
package feedkit

import (
	"encoding/json"
	"html"
	"regexp"
	"strconv"
	"strings"
)

// Segment is one line of a transcript.
type Segment struct {
	T       float64 `json:"t"`
	End     float64 `json:"end,omitempty"`
	Speaker string  `json:"speaker,omitempty"`
	Text    string  `json:"text"`
}

// MaxSegments caps one transcript (a three hour episode has about five thousand cues).
const MaxSegments = 20000

var (
	cueTime   = regexp.MustCompile(`(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})`)
	cueTag    = regexp.MustCompile(`<[^>]*>`)
	vttVoice  = regexp.MustCompile(`<v(?:\.[^ >]*)?\s+([^>]+)>`)
	htmlBlock = regexp.MustCompile(`(?is)<\s*/?\s*(?:p|div|li|br|h[1-6]|tr|blockquote)\b[^>]*>`)
	htmlDrop  = regexp.MustCompile(`(?is)<(script|style|head)\b.*?</(script|style|head)>`)
	leadTime  = regexp.MustCompile(`^[\[(]?(?:(\d+):)?(\d{1,2}):(\d{2})(?:\.\d+)?[\])]?\s*[-–—:]?\s*`)
	spaces    = regexp.MustCompile(`\s+`)
)

// ParseTranscript reads a transcript body. `hint` is the stored type (vtt, srt, json or html), used only when the body does not say.
func ParseTranscript(hint string, body []byte) []Segment {
	text := strings.TrimPrefix(string(body), "\ufeff")
	trimmed := strings.TrimSpace(text)
	var out []Segment
	switch {
	case strings.HasPrefix(trimmed, "WEBVTT"):
		out = parseCues(trimmed)
	case strings.HasPrefix(trimmed, "{") || strings.HasPrefix(trimmed, "["):
		out = parseTranscriptJSON(body)
	case strings.Contains(trimmed, "-->") && !strings.Contains(trimmed[:min(len(trimmed), 200)], "<html"):
		out = parseCues(trimmed)
	case hint == "json":
		out = parseTranscriptJSON(body)
	default:
		out = parseTranscriptHTML(trimmed)
	}
	if len(out) > MaxSegments {
		out = out[:MaxSegments]
	}
	if out == nil {
		return []Segment{}
	}
	return out
}

func clockSeconds(m []string) float64 {
	h, _ := strconv.Atoi(m[1])
	mi, _ := strconv.Atoi(m[2])
	s, _ := strconv.Atoi(m[3])
	frac := 0.0
	if len(m) > 4 && m[4] != "" {
		f, _ := strconv.ParseFloat("0."+m[4], 64)
		frac = f
	}
	return float64(h*3600+mi*60+s) + frac
}

// parseCues reads WebVTT and SubRip: blocks separated by blank lines, a "start --> end" line, then the text.
func parseCues(text string) []Segment {
	text = strings.ReplaceAll(strings.ReplaceAll(text, "\r\n", "\n"), "\r", "\n")
	var out []Segment
	for _, block := range strings.Split(text, "\n\n") {
		lines := strings.Split(strings.TrimSpace(block), "\n")
		at := -1
		for i, l := range lines {
			if strings.Contains(l, "-->") {
				at = i
				break
			}
		}
		if at < 0 {
			continue
		}
		parts := strings.SplitN(lines[at], "-->", 2)
		start, end := cueTime.FindStringSubmatch(parts[0]), cueTime.FindStringSubmatch(parts[1])
		if start == nil {
			continue
		}
		raw := strings.Join(lines[at+1:], " ")
		speaker := ""
		if v := vttVoice.FindStringSubmatch(raw); v != nil {
			speaker = strings.TrimSpace(html.UnescapeString(v[1]))
		}
		clean := strings.TrimSpace(spaces.ReplaceAllString(html.UnescapeString(cueTag.ReplaceAllString(raw, "")), " "))
		if clean == "" {
			continue
		}
		seg := Segment{T: clockSeconds(start), Speaker: speaker, Text: clean}
		if end != nil {
			seg.End = clockSeconds(end)
		}
		out = append(out, seg)
	}
	return out
}

// parseTranscriptJSON reads the namespace's JSON: {"segments":[{"speaker","startTime","endTime","body"}]}.
func parseTranscriptJSON(body []byte) []Segment {
	var doc struct {
		Segments []struct {
			Speaker   string  `json:"speaker"`
			StartTime float64 `json:"startTime"`
			EndTime   float64 `json:"endTime"`
			Body      string  `json:"body"`
		} `json:"segments"`
	}
	if json.Unmarshal(body, &doc) != nil {
		return nil
	}
	var out []Segment
	for _, s := range doc.Segments {
		text := strings.TrimSpace(spaces.ReplaceAllString(s.Body, " "))
		if text == "" {
			continue
		}
		out = append(out, Segment{T: s.StartTime, End: s.EndTime, Speaker: strings.TrimSpace(s.Speaker), Text: text})
	}
	return out
}

// parseTranscriptHTML reads a page of text: one segment per block; a block that starts with a time ("[01:02:03]", "12:34") is timed, the rest are not (t -1).
func parseTranscriptHTML(page string) []Segment {
	page = htmlDrop.ReplaceAllString(page, " ")
	page = htmlBlock.ReplaceAllString(page, "\n")
	page = cueTag.ReplaceAllString(page, "")
	var out []Segment
	for _, line := range strings.Split(html.UnescapeString(page), "\n") {
		line = strings.TrimSpace(spaces.ReplaceAllString(line, " "))
		if line == "" {
			continue
		}
		seg := Segment{T: -1, Text: line}
		if m := leadTime.FindStringSubmatch(line); m != nil {
			seg.T = clockSeconds([]string{"", m[1], m[2], m[3]})
			seg.Text = strings.TrimSpace(line[len(m[0]):])
		}
		if seg.Text != "" {
			out = append(out, seg)
		}
	}
	return out
}
