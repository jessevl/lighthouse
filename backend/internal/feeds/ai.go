// @file ai.go
// @description What the Compass work adds to an entry's JSON: `ai` (the story's summary: `dek`, `points`, `lang`,
// `topics`, `model`) when one is stored for its text, and `also` (the other stories that tell the same news, from other
// feeds, each `{id, feed_id, feed_title, title}`) when the story is in a group. Both are read from the tables
// `entry_ai` and `ai_texts`; the worker in internal/compass fills them.
// Used by: queries.go (formatEntry, queryEntries), routes_entries.go (getEntry).
package feeds

import (
	"encoding/json"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// formatAI is the entry's `ai` object, or nil when no summary is stored for it.
func formatAI(row dbx.NullStringMap) map[string]any {
	raw := str(row, "ai_output")
	if raw == "" {
		return nil
	}
	var out struct {
		Lang   string   `json:"lang"`
		Dek    string   `json:"dek"`
		Points []string `json:"points"`
		Topics []string `json:"topics"`
	}
	if json.Unmarshal([]byte(raw), &out) != nil || out.Dek == "" {
		return nil
	}
	if out.Points == nil {
		out.Points = []string{}
	}
	if out.Topics == nil {
		out.Topics = []string{}
	}
	return map[string]any{"dek": out.Dek, "points": out.Points, "lang": out.Lang, "topics": out.Topics, "model": str(row, "ai_model")}
}

// alsoFor finds, for each row in a group, the other stories of the person's group (readable ones: not removed), keyed
// by the row's id. Ordered by publication, oldest first.
func alsoFor(app core.App, userID string, rows []dbx.NullStringMap) (map[string][]map[string]any, error) {
	groups := map[string][]string{}
	for _, r := range rows {
		if g := str(r, "ai_grp"); g != "" {
			groups[g] = append(groups[g], str(r, "id"))
		}
	}
	out := map[string][]map[string]any{}
	if len(groups) == 0 {
		return out, nil
	}
	keys := make([]string, 0, len(groups))
	for g := range groups {
		keys = append(keys, g)
	}
	for _, chunk := range chunks(keys, 400) {
		params := dbx.Params{"uid": userID}
		var members []dbx.NullStringMap
		err := app.DB().NewQuery(`SELECT a.grp, e.id, e.feed_id, e.title, f.title AS feed_title FROM entry_ai a
			JOIN entries e ON e.id = a.entry_id JOIN feeds f ON f.id = e.feed_id
			WHERE a.user_id = {:uid} AND e.status != 'removed' AND a.grp IN (` + inList("g", chunk, params) + `)
			ORDER BY e.published_at ASC`).Bind(params).All(&members)
		if err != nil {
			return nil, err
		}
		for _, m := range members {
			for _, id := range groups[str(m, "grp")] {
				if id == str(m, "id") {
					continue
				}
				out[id] = append(out[id], map[string]any{
					"id": str(m, "id"), "feed_id": str(m, "feed_id"), "feed_title": str(m, "feed_title"),
					"title": titleTagRe.ReplaceAllString(str(m, "title"), ""),
				})
			}
		}
	}
	return out, nil
}
