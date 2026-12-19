// @file charts.go
// @description Browse in the Add sheet: Apple's public top-podcast charts by category and country. The chart (a fixed iTunes service, through the outside client) gives the ids in order; one iTunes lookup for those ids gives each show's feed address, so a result can be followed or previewed like a search result. Kept six hours per country and category (at most 120); a failed fetch is an empty list and is not kept.
// Used by: internal/feeds (GET /v1/podcasts/top).
package podcasts

import (
	"context"
	"encoding/json"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// ChartsTTL is how long a chart is served from memory.
const ChartsTTL = 6 * time.Hour

const chartSize = 30

var (
	countryRe = regexp.MustCompile(`^[a-z]{2}$`)
	genreRe   = regexp.MustCompile(`^\d{3,5}$`)
)

// ChartIDs reads the show ids, in rank order, from Apple's chart JSON (feed.entry[].id.attributes["im:id"]).
func ChartIDs(data any) []string {
	root, _ := data.(map[string]any)
	feed, _ := root["feed"].(map[string]any)
	var entries []any
	switch e := feed["entry"].(type) {
	case []any:
		entries = e
	case map[string]any: // a chart of one is an object
		entries = []any{e}
	}
	var ids []string
	for _, it := range entries {
		m, _ := it.(map[string]any)
		idObj, _ := m["id"].(map[string]any)
		attrs, _ := idObj["attributes"].(map[string]any)
		if id := asString(attrs["im:id"]); appleIDRe.MatchString(id) {
			ids = append(ids, id)
		}
	}
	return ids
}

// Top returns the chart of a country (two letters) and an optional genre id, in rank order. Bad input is an empty list.
func (d *Directory) Top(ctx context.Context, country, genre string) []Result {
	country = strings.ToLower(strings.TrimSpace(country))
	if !countryRe.MatchString(country) || (genre != "" && !genreRe.MatchString(genre)) {
		return []Result{}
	}
	res, err := d.charts.Do(country+"|"+genre, func() ([]Result, error) {
		u := d.host() + "/" + country + "/rss/toppodcasts/limit=" + strconv.Itoa(chartSize)
		if genre != "" {
			u += "/genre=" + genre
		}
		body, err := d.Client.Get(context.WithoutCancel(ctx), u+"/json", itunesBody, itunesLimit, "application/json")
		if err != nil {
			return nil, err
		}
		var chart any
		if err := json.Unmarshal(body, &chart); err != nil {
			return nil, err
		}
		ids := ChartIDs(chart)
		if len(ids) == 0 {
			return []Result{}, nil
		}
		look, err := d.Client.Get(context.WithoutCancel(ctx), d.host()+"/lookup?entity=podcast&id="+strings.Join(ids, ","), itunesBody, itunesLimit, "application/json")
		if err != nil {
			return nil, err
		}
		var data any
		if err := json.Unmarshal(look, &data); err != nil {
			return nil, err
		}
		byID := map[string]Result{}
		root, _ := data.(map[string]any)
		list, _ := root["results"].([]any)
		for _, it := range list {
			m, ok := it.(map[string]any)
			if !ok {
				continue
			}
			if r, ok := MapResult(m); ok {
				if n, ok := m["collectionId"].(float64); ok {
					byID[strconv.FormatInt(int64(n), 10)] = r
				}
			}
		}
		out := make([]Result, 0, len(ids))
		for _, id := range ids {
			if r, ok := byID[id]; ok {
				out = append(out, r)
			}
		}
		return out, nil
	})
	if err != nil {
		return []Result{}
	}
	return res
}
