// @file entrystore.go
// @description The one way to delete entries: the entries matching a condition together with every row that points at them (enclosures, reading and playback progress, queue items). The full-text index follows through its AFTER DELETE trigger.
// Used by: internal/feeds (retention, per-feed limit, filter cleanup, feed and folder deletes, unsubscribing), internal/settings (cleanup older than N days).
//
// Why raw SQL: PocketBase's cascadeDelete runs only when a record is deleted through the app, and a retention pass
// removes thousands of rows in a few statements instead of one record, one cascade and one hook each. The collections
// have no SQL foreign keys, so every dependent is listed here; a new collection that holds an entry_id must be added
// to Dependents, and the test of this package fails until it is (it reads the schema).
package entrystore

import (
	"fmt"
	"strings"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// Dependents are the tables with an entry_id column, children of an entry.
var Dependents = []string{"enclosures", "entry_ai", "entry_highlights", "entry_progress", "queue_items"}

// Delete removes the entries matching where (a condition on the entries table, with bound params only) and their
// dependents, and returns the number of entries deleted. Dependents go first; a failure between the steps leaves
// entries without their progress, never rows that point at a missing entry.
func Delete(app core.App, where string, params dbx.Params) (int64, error) {
	for _, table := range Dependents {
		if _, err := run(app, `DELETE FROM `+table+` WHERE entry_id IN (SELECT id FROM entries WHERE `+where+`)`, params); err != nil {
			return 0, fmt.Errorf("delete %s of entries: %w", table, err)
		}
	}
	n, err := run(app, `DELETE FROM entries WHERE `+where, params)
	if err != nil {
		return 0, fmt.Errorf("delete entries: %w", err)
	}
	return n, nil
}

// DeleteByID is Delete for a list of ids, in chunks that stay under SQLite's variable limit.
func DeleteByID(app core.App, ids []string) (int64, error) {
	var total int64
	for len(ids) > 0 {
		chunk := ids[:min(len(ids), 400)]
		ids = ids[len(chunk):]
		params := dbx.Params{}
		marks := make([]string, len(chunk))
		for i, id := range chunk {
			k := fmt.Sprintf("d%d", i)
			marks[i] = "{:" + k + "}"
			params[k] = id
		}
		n, err := Delete(app, "id IN ("+strings.Join(marks, ",")+")", params)
		if err != nil {
			return total, err
		}
		total += n
	}
	return total, nil
}

// run executes on the single writer connection.
func run(app core.App, sql string, params dbx.Params) (int64, error) {
	res, err := app.NonconcurrentDB().NewQuery(sql).Bind(params).Execute()
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return n, nil
}
