// @file readingtime.go
// @description Words in HTML (CountWords) and reading time in minutes from HTML: words after the tags are stripped, divided by words per minute, at least 1.
// Used by: internal/feeds (upsert, crawler, fetch-content).
package feedkit

import (
	"math"
	"regexp"
	"strings"
)

var (
	tagPattern   = regexp.MustCompile(`<[^>]+>`)
	spacePattern = regexp.MustCompile(`\s+`)
)

// CountWords is the number of words in html once the tags are stripped.
func CountWords(html string) int {
	text := strings.TrimSpace(spacePattern.ReplaceAllString(tagPattern.ReplaceAllString(html, " "), " "))
	if text == "" {
		return 0
	}
	return len(strings.Split(text, " "))
}

// EstimateReadingTime returns the minutes (at least 1) to read html at wpm words per minute (default 265).
func EstimateReadingTime(html string, wpm int) int {
	if wpm <= 0 {
		wpm = 265
	}
	words := CountWords(html)
	// Math.round: halves go up.
	minutes := int(math.Floor(float64(words)/float64(wpm) + 0.5))
	if minutes < 1 {
		return 1
	}
	return minutes
}
