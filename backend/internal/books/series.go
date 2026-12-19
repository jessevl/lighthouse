// @file series.go
// @description Reads a book's series and its place in it from the OPF: calibre's <meta name="calibre:series" content="…"> with calibre:series_index, or EPUB 3's <meta property="belongs-to-collection"> refined by collection-type "series" and group-position. Pure: it takes the parsed metadata elements.
// Used by: epub.go (upload and the series backfill).
//
// A collection that is not a series (collection-type "set") is ignored. An index that is not a positive number is 0 ("no number"); the series name is trimmed and bounded.
package books

import (
	"strconv"
	"strings"
)

// extractSeries returns the series name and index of the first series the metadata declares.
func extractSeries(scope []*xmlElem) (string, float64) {
	// calibre first: it is the common case in libraries that were managed there.
	for _, e := range scope {
		if e.name == "meta" && strings.EqualFold(e.attrs["name"], "calibre:series") {
			name := clip(strings.TrimSpace(e.attrs["content"]), 500)
			if name == "" {
				continue
			}
			idx := 0.0
			for _, i := range scope {
				if i.name == "meta" && strings.EqualFold(i.attrs["name"], "calibre:series_index") {
					idx = parseIndex(i.attrs["content"])
					break
				}
			}
			return name, idx
		}
	}
	for _, e := range scope {
		if e.name != "meta" || e.attrs["property"] != "belongs-to-collection" {
			continue
		}
		name := clip(strings.TrimSpace(e.text), 500)
		if name == "" {
			continue
		}
		id := e.attrs["id"]
		kind, pos := "", ""
		for _, r := range scope {
			if r.name != "meta" || id == "" || strings.TrimPrefix(r.attrs["refines"], "#") != id {
				continue
			}
			switch r.attrs["property"] {
			case "collection-type":
				kind = strings.TrimSpace(r.text)
			case "group-position":
				pos = r.text
			}
		}
		// No type given: a series is the usual meaning.
		if kind != "" && kind != "series" {
			continue
		}
		return name, parseIndex(pos)
	}
	return "", 0
}

func parseIndex(s string) float64 {
	f, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if err != nil || f <= 0 || f > 100000 {
		return 0
	}
	return f
}
