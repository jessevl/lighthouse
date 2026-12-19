// @file opml.go
// @description OPML generation and parsing. Generation writes one outline per folder and one per feed. When parsing, a top-level outline with xmlUrl is a feed in no folder, a top-level outline with children is a folder, and only its direct children count.
// Used by: internal/feeds routes (GET /v1/export, POST /v1/import).
package feedkit

import (
	"encoding/xml"
	"io"
	"strings"
)

// OPMLFeed is one feed of an OPML file.
type OPMLFeed struct {
	Title    string
	FeedURL  string
	SiteURL  string
	Category string
}

var xmlEscaper = strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;", "'", "&apos;")

// GenerateOPML writes the feeds grouped by category, in the order the categories first appear.
func GenerateOPML(feeds []OPMLFeed) string {
	var order []string
	groups := map[string][]OPMLFeed{}
	for _, f := range feeds {
		cat := f.Category
		if cat == "" {
			cat = "Uncategorized"
		}
		if _, ok := groups[cat]; !ok {
			order = append(order, cat)
		}
		groups[cat] = append(groups[cat], f)
	}
	lines := []string{
		`<?xml version="1.0" encoding="UTF-8"?>`,
		`<opml version="2.0">`,
		`  <head><title>Lighthouse Feeds</title></head>`,
		`  <body>`,
	}
	for _, cat := range order {
		e := xmlEscaper.Replace(cat)
		lines = append(lines, `    <outline text="`+e+`" title="`+e+`">`)
		for _, f := range groups[cat] {
			t := xmlEscaper.Replace(f.Title)
			lines = append(lines, `      <outline type="rss" text="`+t+`" title="`+t+`" xmlUrl="`+xmlEscaper.Replace(f.FeedURL)+`" htmlUrl="`+xmlEscaper.Replace(f.SiteURL)+`" />`)
		}
		lines = append(lines, `    </outline>`)
	}
	lines = append(lines, `  </body>`, `</opml>`)
	return strings.Join(lines, "\n")
}

type outline struct {
	attrs    map[string]string
	children []*outline
}

// ParseOPML reads feeds and their folders from OPML text. Text that is not readable XML gives no feeds.
func ParseOPML(text string) []OPMLFeed {
	dec := xml.NewDecoder(strings.NewReader(text))
	dec.Strict = false
	dec.CharsetReader = func(_ string, in io.Reader) (io.Reader, error) { return in, nil }
	var (
		top    []*outline
		stack  []*outline
		inBody bool
	)
	for {
		tok, err := dec.Token()
		if err != nil {
			break
		}
		switch t := tok.(type) {
		case xml.StartElement:
			name := strings.ToLower(t.Name.Local)
			if name == "body" {
				inBody = true
				continue
			}
			if name != "outline" || !inBody {
				continue
			}
			o := &outline{attrs: map[string]string{}}
			for _, a := range t.Attr {
				o.attrs[strings.ToLower(a.Name.Local)] = a.Value
			}
			if len(stack) > 0 {
				stack[len(stack)-1].children = append(stack[len(stack)-1].children, o)
			} else {
				top = append(top, o)
			}
			stack = append(stack, o)
		case xml.EndElement:
			name := strings.ToLower(t.Name.Local)
			if name == "outline" && inBody && len(stack) > 0 {
				stack = stack[:len(stack)-1]
			}
			if name == "body" {
				inBody = false
			}
		}
	}
	first := func(o *outline, keys ...string) string {
		for _, k := range keys {
			if v := o.attrs[k]; v != "" {
				return v
			}
		}
		return ""
	}
	var feeds []OPMLFeed
	for _, n := range top {
		if xmlURL := first(n, "xmlurl"); xmlURL != "" {
			feeds = append(feeds, OPMLFeed{Title: first(n, "title", "text"), FeedURL: xmlURL, SiteURL: first(n, "htmlurl")})
			continue
		}
		if len(n.children) == 0 {
			continue
		}
		category := first(n, "text", "title")
		for _, c := range n.children {
			if xmlURL := first(c, "xmlurl"); xmlURL != "" {
				feeds = append(feeds, OPMLFeed{Title: first(c, "title", "text"), FeedURL: xmlURL, SiteURL: first(c, "htmlurl"), Category: category})
			}
		}
	}
	return feeds
}
