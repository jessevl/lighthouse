// @file dictionary.go
// @description Looks a word up in Wiktionary's REST definition endpoint (en.wiktionary.org/api/rest_v1/page/definition/<word>), fetched by the server so the reader's browser talks only to Lighthouse. The English Wiktionary describes words of every language, keyed by language code in one answer, so the book's language picks the section (a Dutch book gets the Dutch entry); the answer is cut down to part of speech, up to three definitions each and one example, with the markup stripped.
// Used by: routes.go (GET /v1/dictionary/:lang/:word).
//
// The host is fixed in code (Hosts.Wiktionary); the word and language are validated before they reach the URL. An answer is kept 24 hours in memory (at most 2,000 words); a word without an entry is kept too (a 404 is a fact), a failure is not. A capitalised word that has no entry is tried once more in lower case ("Huis" at a sentence start).
package outside

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/net/html"
)

const (
	dictionaryTTL     = 24 * time.Hour
	dictionaryMax     = 2000
	dictionaryBodyMax = 2 << 20
	dictionaryTimeout = 8 * time.Second
	maxSenses         = 3
	maxParts          = 4
)

// DictSense is one definition and, when the entry has one, an example.
type DictSense struct {
	Definition string `json:"definition"`
	Example    string `json:"example,omitempty"`
}

// DictPart is the senses of one part of speech.
type DictPart struct {
	PartOfSpeech string      `json:"part_of_speech"`
	Senses       []DictSense `json:"senses"`
}

// DictEntry is the answer of GET /v1/dictionary/:lang/:word.
type DictEntry struct {
	Word     string     `json:"word"`
	Language string     `json:"language"`
	Parts    []DictPart `json:"parts"`
	// URL is the word's page on Wiktionary, for "Open Wiktionary".
	URL string `json:"url"`
}

// Dictionary fetches and caches definitions.
type Dictionary struct {
	Client *Client
	// Host is the base of the service (tests point it at a stub).
	Host  string
	cache Cache[*DictEntry]
}

// DefaultWiktionary is the real service.
const DefaultWiktionary = "https://en.wiktionary.org"

// NewDictionary returns the service on a client; an empty host is the real Wiktionary.
func NewDictionary(c *Client, host string) *Dictionary {
	if host == "" {
		host = DefaultWiktionary
	}
	return &Dictionary{Client: c, Host: host, cache: Cache[*DictEntry]{TTL: dictionaryTTL, Max: dictionaryMax}}
}

var langRe = regexp.MustCompile(`^[a-z]{2,3}$`)

// NormalizeLang turns a book's language tag ("nl-NL", "EN_gb") into the two or three letter code, or "".
func NormalizeLang(tag string) string {
	tag = strings.ToLower(strings.TrimSpace(tag))
	if i := strings.IndexAny(tag, "-_"); i > 0 {
		tag = tag[:i]
	}
	if langRe.MatchString(tag) {
		return tag
	}
	return ""
}

// CleanWord trims what a selection brings along (quotes, punctuation) and refuses anything that is not a word or a
// short phrase of letters, marks, apostrophes, hyphens and spaces.
func CleanWord(w string) string {
	w = strings.TrimFunc(strings.TrimSpace(w), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsNumber(r) })
	if w == "" || utf8.RuneCountInString(w) > 60 {
		return ""
	}
	for _, r := range w {
		if !unicode.IsLetter(r) && !unicode.IsMark(r) && !unicode.IsNumber(r) && r != '\'' && r != '’' && r != '-' && r != ' ' {
			return ""
		}
	}
	return strings.Join(strings.Fields(w), " ")
}

type wiktSense struct {
	Definition     string   `json:"definition"`
	Examples       []string `json:"examples"`
	ParsedExamples []struct {
		Example string `json:"example"`
	} `json:"parsedExamples"`
}

type wiktPart struct {
	PartOfSpeech string      `json:"partOfSpeech"`
	Definitions  []wiktSense `json:"definitions"`
}

// Lookup returns the entry for word in language lang, ErrNotFound when Wiktionary has none, ErrUnavailable when it
// cannot be reached.
func (d *Dictionary) Lookup(ctx context.Context, lang, word string) (*DictEntry, error) {
	key := lang + "\x00" + word
	e, err := d.cache.Do(key, func() (*DictEntry, error) { return d.fetch(ctx, lang, word) })
	if err != nil && errors.Is(err, ErrNotFound) {
		if lower := strings.ToLower(word); lower != word {
			return d.Lookup(ctx, lang, lower)
		}
	}
	return e, err
}

func (d *Dictionary) fetch(ctx context.Context, lang, word string) (*DictEntry, error) {
	u := d.Host + "/api/rest_v1/page/definition/" + url.PathEscape(word)
	body, err := d.Client.Get(ctx, u, dictionaryBodyMax, dictionaryTimeout, "application/json")
	if err != nil {
		return nil, err
	}
	var all map[string][]wiktPart
	if err := json.Unmarshal(body, &all); err != nil {
		return nil, ErrUnavailable
	}
	entry := &DictEntry{Word: word, Language: lang, Parts: []DictPart{}, URL: d.Host + "/wiki/" + url.PathEscape(word)}
	for _, p := range all[lang] {
		part := DictPart{PartOfSpeech: strings.ToLower(plain(p.PartOfSpeech)), Senses: []DictSense{}}
		for _, s := range p.Definitions {
			text := plain(s.Definition)
			if text == "" {
				continue
			}
			sense := DictSense{Definition: text}
			for _, ex := range s.ParsedExamples {
				if t := plain(ex.Example); t != "" {
					sense.Example = t
					break
				}
			}
			if sense.Example == "" {
				for _, ex := range s.Examples {
					if t := plain(ex); t != "" {
						sense.Example = t
						break
					}
				}
			}
			part.Senses = append(part.Senses, sense)
			if len(part.Senses) == maxSenses {
				break
			}
		}
		if len(part.Senses) > 0 {
			entry.Parts = append(entry.Parts, part)
		}
		if len(entry.Parts) == maxParts {
			break
		}
	}
	if len(entry.Parts) == 0 {
		return nil, ErrNotFound
	}
	return entry, nil
}

// plain is the text of an HTML fragment, spaces collapsed.
func plain(fragment string) string {
	nodes, err := html.ParseFragment(strings.NewReader(fragment), nil)
	if err != nil {
		return strings.TrimSpace(fragment)
	}
	var b strings.Builder
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.TextNode {
			b.WriteString(n.Data)
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			walk(c)
		}
	}
	for _, n := range nodes {
		walk(n)
	}
	return strings.Join(strings.Fields(b.String()), " ")
}
