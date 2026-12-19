// @file queries.go
// @description The shared entry listing and the JSON shapes of feeds, categories and entries: queryEntries with its filters, ordering and paging, the FTS5 search condition, and the formatters.
// Used by: the entry, feed and category routes.
//
// Every query is scoped by the signed-in user; ids are PocketBase's text ids and travel as bound parameters. Ids
// are random, so they say nothing about order: `before_entry_id` and
// `after_entry_id` compare insertion order (the entries' rowid, which numbers rows as they are stored), and
// `order=id` sorts by it too.
package feeds

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/httperr"
)

// idPattern is PocketBase's default id: 15 lowercase letters and digits.
var idPattern = regexp.MustCompile(`^[a-z0-9]{15}$`)

const entrySelect = `
	SELECT
	  e.*,
	  f.title AS feed_title, f.feed_url, f.site_url, f.hide_globally AS feed_hide_globally,
	  f.source_type, f.no_media_player, f.content_fetch_policy, f.kind AS feed_kind, f.artwork_url AS feed_artwork_url,
	  cat.id AS category_id, cat.title AS category_title, cat.hide_globally AS category_hide_globally,
	  fi.icon_id,
	  ep.seconds AS p_seconds, ep.fraction AS p_fraction, ep.duration AS p_duration, ep.updated_at AS p_updated_at,
	  ait.output AS ai_output, ait.model AS ai_model, ea.grp AS ai_grp
	FROM entries e
	JOIN feeds f ON e.feed_id = f.id
	JOIN categories cat ON f.category_id = cat.id
	LEFT JOIN feed_icons fi ON f.id = fi.feed_id
	LEFT JOIN entry_progress ep ON ep.entry_id = e.id AND ep.user_id = e.user_id
	LEFT JOIN entry_ai ea ON ea.entry_id = e.id
	LEFT JOIN ai_texts ait ON ait.key = ea.summary_key AND ea.summary_key != ''
`

// nullable gives the column's value, or nil for SQL NULL.
func nullable(m dbx.NullStringMap, k string) any {
	if !m[k].Valid {
		return nil
	}
	return m[k].String
}

func parseJSONObject(raw string) map[string]any {
	if raw == "" {
		return map[string]any{}
	}
	var v any
	if json.Unmarshal([]byte(raw), &v) != nil {
		return map[string]any{}
	}
	if o, ok := v.(map[string]any); ok {
		return o
	}
	return map[string]any{}
}

func parseJSONList(raw string) []any {
	var v []any
	if raw == "" || json.Unmarshal([]byte(raw), &v) != nil || v == nil {
		return []any{}
	}
	return v
}

// zeroToNil maps the stored 0 of "not set" to JSON null.
func zeroToNil(m dbx.NullStringMap, k string) any {
	if f := num(m, k); f != 0 {
		return jsonNumber(f)
	}
	return nil
}

func jsonNumber(f float64) any {
	if f == float64(int64(f)) {
		return int64(f)
	}
	return f
}

var titleTagRe = regexp.MustCompile(`<[^>]+>`)

func formatCategory(m dbx.NullStringMap) map[string]any {
	return map[string]any{
		"id": str(m, "id"), "title": str(m, "title"), "user_id": str(m, "user_id"),
		"hide_globally": boolean(m, "hide_globally"), "position": integer(m, "position"),
	}
}

func formatEnclosure(m dbx.NullStringMap) map[string]any {
	return map[string]any{
		"id": str(m, "id"), "user_id": str(m, "user_id"), "entry_id": str(m, "entry_id"), "url": str(m, "url"),
		"mime_type": str(m, "mime_type"), "size": integer(m, "size"), "media_progression": num(m, "media_progression"),
	}
}

// formatEntry is the entry JSON; row is a result of entrySelect, enclosures the entry's formatted enclosures (nil
// sends null).
func formatEntry(row dbx.NullStringMap, enclosures []map[string]any) map[string]any {
	title := titleTagRe.ReplaceAllString(str(row, "title"), "")
	var encl any
	if len(enclosures) > 0 {
		encl = enclosures
	}
	var arrived any
	if a := num(row, "arrived_at"); a != 0 {
		arrived = int64(a)
	}
	var state any
	if st := str(row, "media_state"); st != "" {
		state = st
	}
	var progress any
	if row["p_updated_at"].Valid && str(row, "p_updated_at") != "" {
		progress = map[string]any{
			"seconds": zeroToNil(row, "p_seconds"), "fraction": num(row, "p_fraction"),
			"duration": zeroToNil(row, "p_duration"), "updated_at": int64(num(row, "p_updated_at")),
		}
	}
	savedFrom := ""
	if str(row, "source_type") == "saved" {
		savedFrom = savedSiteName(str(row, "url"), str(row, "media_meta"))
	}
	e := map[string]any{
		"id": str(row, "id"), "user_id": str(row, "user_id"), "feed_id": str(row, "feed_id"), "status": str(row, "status"),
		"hash": str(row, "hash"), "title": title, "url": str(row, "url"), "comments_url": str(row, "comments_url"),
		"published_at": str(row, "published_at"), "created_at": str(row, "created_at"), "changed_at": str(row, "changed_at"),
		"content": str(row, "content"), "author": str(row, "author"), "share_code": str(row, "share_code"),
		"starred": boolean(row, "starred"), "reading_time": integer(row, "reading_time"), "image_url": str(row, "image_url"),
		"download_failed": boolean(row, "download_failed"), "media_state": state, "arrived_at": arrived,
		"duration": integer(row, "duration"), "media_meta": parseJSONObject(str(row, "media_meta")),
		"progress": progress, "enclosures": encl, "tags": parseJSONList(str(row, "tags")),
	}
	if ai := formatAI(row); ai != nil {
		e["ai"] = ai
	}
	if str(row, "feed_title") != "" {
		feed := map[string]any{
			"id": str(row, "feed_id"), "user_id": str(row, "user_id"), "feed_url": str(row, "feed_url"), "site_url": str(row, "site_url"),
			"title": str(row, "feed_title"), "source_type": or(str(row, "source_type"), "rss"),
			"hide_globally": boolean(row, "feed_hide_globally"), "no_media_player": boolean(row, "no_media_player"),
			"content_fetch_policy": or(str(row, "content_fetch_policy"), "rss_only"), "kind": or(str(row, "feed_kind"), "articles"),
			"artwork_url": str(row, "feed_artwork_url"),
			"category": map[string]any{
				"id": str(row, "category_id"), "title": str(row, "category_title"), "user_id": str(row, "user_id"),
				"hide_globally": boolean(row, "category_hide_globally"),
			},
		}
		if icon := str(row, "icon_id"); icon != "" {
			feed["icon"] = map[string]any{"feed_id": str(row, "feed_id"), "icon_id": icon}
		}
		if savedFrom != "" {
			feed["title"] = savedFrom
		}
		e["feed"] = feed
	}
	return e
}

// enclosuresFor loads and formats the enclosures of the entries, keyed by entry id.
func enclosuresFor(app core.App, entryIDs []string) (map[string][]map[string]any, error) {
	out := map[string][]map[string]any{}
	for _, chunk := range chunks(entryIDs, 400) {
		params := dbx.Params{}
		var rows []dbx.NullStringMap
		if err := app.DB().NewQuery(`SELECT * FROM enclosures WHERE entry_id IN (` + inList("e", chunk, params) + `)`).Bind(params).All(&rows); err != nil {
			return nil, err
		}
		for _, r := range rows {
			out[str(r, "entry_id")] = append(out[str(r, "entry_id")], formatEnclosure(r))
		}
	}
	return out, nil
}

func csv(v string) []string {
	var out []string
	for _, p := range strings.Split(v, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func intParam(params map[string]string, name string) (int, bool, error) {
	v, ok := params[name]
	if !ok || v == "" {
		return 0, false, nil
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return 0, false, httperr.BadRequest(fmt.Sprintf("%s must be an integer", name))
	}
	return n, true, nil
}

// ftsQuote turns free text into an FTS5 query of quoted terms (ANDed), so punctuation and operators the user typed
// are searched for rather than interpreted.
func ftsQuote(q string) string {
	var terms []string
	for _, t := range strings.Fields(q) {
		terms = append(terms, `"`+strings.ReplaceAll(t, `"`, `""`)+`"`)
	}
	return strings.Join(terms, " ")
}

func isFTSSyntaxError(err error) bool {
	m := strings.ToLower(err.Error())
	return strings.Contains(m, "fts5") || strings.Contains(m, "no such column") || strings.Contains(m, "unterminated string") || strings.Contains(m, "unknown special query")
}

// QueryEntries lists a user's entries for the given query parameters and returns {total, entries}.
//
// `search` is an FTS5 MATCH expression over title, content, URL and author. When SQLite rejects it (an unbalanced
// quote, a bare operator, "C++", "foo:bar" naming no column) the query is retried once as quoted terms, so typing
// ordinary text never fails; if that is rejected too the answer is 400, never 500.
func QueryEntries(app core.App, userID string, params map[string]string) (map[string]any, error) {
	run := func(search string) (map[string]any, error) { return queryEntries(app, userID, params, search) }
	search, hasSearch := params["search"]
	if !hasSearch || search == "" {
		return run("")
	}
	out, err := run(search)
	if err == nil || !isFTSSyntaxError(err) {
		return out, err
	}
	if quoted := ftsQuote(search); quoted != "" && quoted != search {
		if out, err = run(quoted); err == nil || !isFTSSyntaxError(err) {
			return out, err
		}
	}
	return nil, httperr.BadRequest("Invalid search query")
}

func queryEntries(app core.App, userID string, params map[string]string, search string) (map[string]any, error) {
	where := []string{"e.user_id = {:uid}"}
	args := dbx.Params{"uid": userID}

	if v := params["status"]; v != "" {
		where = append(where, "e.status = {:status}")
		args["status"] = v
	} else {
		// A hidden story (muted) is stored as removed; no list without an explicit status shows one. Shows and
		// channels keep their own use of removed (left-out videos).
		where = append(where, "(e.status != 'removed' OR f.kind != 'articles')")
	}
	starred := params["starred"] == "true" || params["starred"] == "1"
	if starred {
		where = append(where, "e.starred = 1")
	}
	// Links saved from outside (the "Saved" source) belong to Read later: no other list shows them, search and the
	// Read later list do.
	if !starred && params["feed_id"] == "" && search == "" && params["entry_ids"] == "" {
		where = append(where, "f.source_type != 'saved'")
	}
	if v, ok := params["entry_ids"]; ok {
		parts := strings.Split(v, ",")
		for i := range parts {
			parts[i] = strings.TrimSpace(parts[i])
		}
		for _, p := range parts {
			if !idPattern.MatchString(p) {
				return nil, httperr.BadRequest("entry_ids must be a comma list of at most 500 entry ids")
			}
		}
		if len(parts) > 500 {
			return nil, httperr.BadRequest("entry_ids must be a comma list of at most 500 entry ids")
		}
		where = append(where, "e.id IN ("+inList("eid", parts, args)+")")
	}
	if v := params["category_id"]; v != "" {
		where = append(where, "f.category_id = {:cat}")
		args["cat"] = v
	}
	if v := params["feed_id"]; v != "" {
		where = append(where, "e.feed_id = {:feed}")
		args["feed"] = v
	}
	// published_at is ISO text ("2026-03-14T10:00:00.000Z"), so the bounds are written in the same shape. Against
	// datetime() text ("2026-03-14 10:00:00") the "T" sorts after the space, and entries of the bound's own day would
	// fall on the wrong side.
	if n, ok, err := intParam(params, "before"); err != nil {
		return nil, err
	} else if ok {
		where = append(where, "e.published_at < strftime('%Y-%m-%dT%H:%M:%fZ', {:before}, 'unixepoch')")
		args["before"] = n
	}
	if n, ok, err := intParam(params, "after"); err != nil {
		return nil, err
	} else if ok {
		where = append(where, "e.published_at > strftime('%Y-%m-%dT%H:%M:%fZ', {:after}, 'unixepoch')")
		args["after"] = n
	}
	if v := params["before_entry_id"]; v != "" {
		where = append(where, "e.rowid < (SELECT rowid FROM entries WHERE id = {:be} AND user_id = {:uid})")
		args["be"] = v
	}
	if v := params["after_entry_id"]; v != "" {
		where = append(where, "e.rowid > (SELECT rowid FROM entries WHERE id = {:ae} AND user_id = {:uid})")
		args["ae"] = v
	}
	if v := params["kind"]; v != "" {
		kinds := csv(v)
		for _, k := range kinds {
			if !contains(FeedKinds, k) {
				return nil, httperr.BadRequest("kind must be a comma list of articles, show, channel")
			}
		}
		if len(kinds) == 0 {
			return nil, httperr.BadRequest("kind must be a comma list of articles, show, channel")
		}
		where = append(where, "f.kind IN ("+inList("k", kinds, args)+")")
	}
	if v := params["media_state"]; v != "" {
		states := csv(v)
		for _, k := range states {
			if !contains(MediaStates, k) {
				return nil, httperr.BadRequest("media_state must be a comma list of " + joinList(MediaStates))
			}
		}
		if len(states) == 0 {
			return nil, httperr.BadRequest("media_state must be a comma list of " + joinList(MediaStates))
		}
		where = append(where, "e.media_state IN ("+inList("ms", states, args)+")")
	}
	if search != "" {
		where = append(where, "e.rowid IN (SELECT rowid FROM entries_fts WHERE entries_fts MATCH {:q})")
		args["q"] = search
	}
	cond := strings.Join(where, " AND ")

	var total int
	if err := app.DB().NewQuery(`SELECT COUNT(*) FROM entries e JOIN feeds f ON e.feed_id = f.id WHERE ` + cond).Bind(args).Row(&total); err != nil {
		return nil, err
	}

	orderCol := "e.published_at"
	switch params["order"] {
	case "id":
		orderCol = "e.rowid"
	case "status":
		orderCol = "e.status"
	case "created_at":
		orderCol = "e.created_at"
	case "category_title":
		orderCol = "cat.title"
	}
	dir := "DESC"
	if strings.EqualFold(params["direction"], "asc") {
		dir = "ASC"
	}
	limit := 100
	if n, ok, err := intParam(params, "limit"); err != nil {
		return nil, err
	} else if ok && n >= 0 {
		limit = n
	}
	if limit > 1000 {
		limit = 1000
	}
	offset := 0
	if n, ok, err := intParam(params, "offset"); err != nil {
		return nil, err
	} else if ok && n > 0 {
		offset = n
	}
	args["limit"], args["offset"] = limit, offset

	var rows []dbx.NullStringMap
	if err := app.DB().NewQuery(entrySelect + ` WHERE ` + cond + ` ORDER BY ` + orderCol + ` ` + dir + `, e.rowid ` + dir + ` LIMIT {:limit} OFFSET {:offset}`).
		Bind(args).All(&rows); err != nil {
		return nil, err
	}
	ids := make([]string, len(rows))
	for i, r := range rows {
		ids[i] = str(r, "id")
	}
	encl, err := enclosuresFor(app, ids)
	if err != nil {
		return nil, err
	}
	also, err := alsoFor(app, userID, rows)
	if err != nil {
		return nil, err
	}
	entries := make([]map[string]any, len(rows))
	for i, r := range rows {
		entries[i] = formatEntry(r, encl[str(r, "id")])
		if a := also[str(r, "id")]; len(a) > 0 {
			entries[i]["also"] = a
		}
	}
	return map[string]any{"total": total, "entries": entries}, nil
}
