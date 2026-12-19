// @file dbutil.go
// @description Small database helpers shared by the ingest code: parameter lists for IN clauses, record id generation, and the feed delete (entries go through internal/entrystore).
// Used by: upsert, scheduler, the routes.
package feeds

import (
	"fmt"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/entrystore"
)

// inList returns "{:p0},{:p1},..." and fills params with the values, for `col IN (...)`.
func inList(prefix string, values []string, params dbx.Params) string {
	parts := make([]string, len(values))
	for i, v := range values {
		k := fmt.Sprintf("%s%d", prefix, i)
		parts[i] = "{:" + k + "}"
		params[k] = v
	}
	return strings.Join(parts, ",")
}

// chunks splits ids into slices of at most n.
func chunks(ids []string, n int) [][]string {
	var out [][]string
	for len(ids) > n {
		out = append(out, ids[:n])
		ids = ids[n:]
	}
	if len(ids) > 0 {
		out = append(out, ids)
	}
	return out
}

// exec runs a write statement on the single writer connection.
func exec(app core.App, sql string, params dbx.Params) (int64, error) {
	res, err := app.NonconcurrentDB().NewQuery(sql).Bind(params).Execute()
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return n, nil
}

// deleteEntryRows deletes the entries matching where with their dependents (entrystore).
func deleteEntryRows(app core.App, where string, params dbx.Params) (int64, error) {
	return entrystore.Delete(app, where, params)
}

// deleteEntriesByID is deleteEntryRows for a list of ids.
func deleteEntriesByID(app core.App, ids []string) error {
	_, err := entrystore.DeleteByID(app, ids)
	return err
}

// deleteFeedRows deletes a feed with its entries and the rows that hang off it.
func deleteFeedRows(app core.App, feedID string) error {
	p := dbx.Params{"f": feedID}
	if _, err := deleteEntryRows(app, `feed_id = {:f}`, p); err != nil {
		return err
	}
	for _, table := range []string{"feed_icons", "feed_media", "podcast_artwork"} {
		if _, err := exec(app, `DELETE FROM `+table+` WHERE feed_id = {:f}`, p); err != nil {
			return err
		}
	}
	_, err := exec(app, `DELETE FROM feeds WHERE id = {:f}`, dbx.Params{"f": feedID})
	return err
}

func nowMillis() int64 { return time.Now().UnixMilli() }

// isUnique says whether a save failed on a unique index: PocketBase's own validation says "Value must be unique",
// and SQLite's constraint error names UNIQUE.
func isUnique(err error) bool {
	if err == nil {
		return false
	}
	m := err.Error()
	return strings.Contains(m, "UNIQUE") || strings.Contains(m, "must be unique")
}
