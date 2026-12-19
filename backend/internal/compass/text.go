// @file text.go
// @description The words Compass is given from a story: its paragraphs (block text of the sanitised HTML, without
// pictures, captions, code or navigation), the plain text, a word count, the hash a summary is keyed by, and the passages
// read aloud (one sentence, then a little more, then up to 320 characters each).
// Used by: the worker (summaries, embeddings), the translate and speech routes.
package compass

import (
	"crypto/sha256"
	"encoding/hex"
	"regexp"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/html"
)

var skipTags = map[string]bool{
	"script": true, "style": true, "nav": true, "header": true, "footer": true, "aside": true, "figure": true,
	"figcaption": true, "pre": true, "code": true, "noscript": true, "svg": true, "iframe": true, "button": true, "form": true,
}

var blockTags = map[string]bool{
	"p": true, "div": true, "li": true, "blockquote": true, "h1": true, "h2": true, "h3": true, "h4": true, "h5": true,
	"h6": true, "section": true, "article": true, "td": true, "dd": true, "dt": true, "table": true, "ul": true, "ol": true,
}

var spaceRe = regexp.MustCompile(`\s+`)

// Paragraphs returns the block texts of an HTML story, whitespace collapsed, empty blocks left out.
func Paragraphs(src string) []string {
	z := html.NewTokenizer(strings.NewReader(src))
	var out []string
	var cur strings.Builder
	skip := 0
	flush := func() {
		t := strings.TrimSpace(spaceRe.ReplaceAllString(cur.String(), " "))
		if t != "" {
			out = append(out, t)
		}
		cur.Reset()
	}
	for {
		tt := z.Next()
		switch tt {
		case html.ErrorToken:
			flush()
			return out
		case html.StartTagToken, html.SelfClosingTagToken:
			name, _ := z.TagName()
			n := string(name)
			if skipTags[n] && tt == html.StartTagToken {
				skip++
				continue
			}
			if blockTags[n] {
				flush()
			} else if n == "br" {
				cur.WriteByte(' ')
			}
		case html.EndTagToken:
			name, _ := z.TagName()
			n := string(name)
			if skipTags[n] {
				if skip > 0 {
					skip--
				}
				continue
			}
			if blockTags[n] {
				flush()
			}
		case html.TextToken:
			if skip == 0 {
				cur.Write(z.Text())
			}
		}
	}
}

// PlainText is the paragraphs joined by blank lines.
func PlainText(src string) string { return strings.Join(Paragraphs(src), "\n\n") }

// Words counts the words of plain text.
func Words(s string) int { return len(strings.Fields(s)) }

// FirstWords cuts s after n words.
func FirstWords(s string, n int) string {
	f := strings.Fields(s)
	if len(f) <= n {
		return strings.Join(f, " ")
	}
	return strings.Join(f[:n], " ")
}

// Hash is the hex SHA-256 of the parts joined by a zero byte.
func Hash(parts ...string) string {
	h := sha256.Sum256([]byte(strings.Join(parts, "\x00")))
	return hex.EncodeToString(h[:])
}

// SummaryInputWords is how much of a story the summary is made from (Compass reads 900 words).
const SummaryInputWords = 900

// SummaryKey is the key of a story's summary: the task, the title and the words the summary is made from. Two people
// following the same story share it.
func SummaryKey(title, text string) string {
	return "summary:" + Hash(strings.TrimSpace(title), FirstWords(text, SummaryInputWords))
}

// MaxPassageChars and RampChars cut a story into passages: the first two are short so the first words come soon.
const MaxPassageChars = 320

var rampChars = []int{140, 220}

var (
	urlRe       = regexp.MustCompile(`https?://\S+`)
	sentenceEnd = regexp.MustCompile(`([.!?]["'”’]?)\s+`)
)

// SpeechText is the text of a story as spoken: its paragraphs without links written out, at most 50,000 characters.
func SpeechText(src string) []string {
	var out []string
	total := 0
	for _, p := range Paragraphs(src) {
		p = strings.TrimSpace(spaceRe.ReplaceAllString(urlRe.ReplaceAllString(p, ""), " "))
		if p == "" {
			continue
		}
		if total+len(p) > 50000 {
			break
		}
		total += len(p)
		out = append(out, p)
	}
	return out
}

// sentences cuts a paragraph after ., ! or ? (with a closing quote) followed by space.
func sentences(p string) []string {
	var out []string
	last := 0
	for _, m := range sentenceEnd.FindAllStringSubmatchIndex(p, -1) {
		out = append(out, strings.TrimSpace(p[last:m[3]]))
		last = m[1]
	}
	if rest := strings.TrimSpace(p[last:]); rest != "" {
		out = append(out, rest)
	}
	return out
}

// Passages cuts the spoken paragraphs into passages of whole sentences: the first at most 140 characters, the second
// 220, the rest 320 (a longer sentence is a passage of its own). Paragraphs that share a passage are joined by a blank
// line, so the voice pauses.
func Passages(paragraphs []string) []string {
	var out []string
	cur := ""
	capFor := func(i int) int {
		if i < len(rampChars) {
			return rampChars[i]
		}
		return MaxPassageChars
	}
	for _, p := range paragraphs {
		for i, s := range sentences(p) {
			joiner := " "
			if i == 0 {
				joiner = "\n\n"
			}
			candidate := s
			if cur != "" {
				candidate = cur + joiner + s
			}
			if utf8.RuneCountInString(candidate) <= capFor(len(out)) {
				cur = candidate
				continue
			}
			if cur != "" {
				out = append(out, cur)
			}
			cur = s
		}
	}
	if cur != "" {
		out = append(out, cur)
	}
	return out
}
