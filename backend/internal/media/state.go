// @file state.go
// @description Media state transitions and queue positions: setting media_state on a user's own entries (played also marks them read, skipped, library and played leave both queues) and adding an entry to a queue at first, next or last. Queue positions are REAL midpoints so a move rewrites one row.
// Used by: the ingester (queue appends, held releases), the queue and media-state routes.
//
// Every statement is scoped by user_id. The caller decides media_state when it adds to a queue; AddEntryToQueue only
// places the row.
package media

import (
	"fmt"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/feeds"
	"lighthouse/internal/httperr"
)

// Queue names, kinds and places the API accepts.
var (
	Queues = []string{"up_next", "watch_later"}
	Kinds  = []string{"episode", "story", "video"}
	Places = []string{"first", "next", "last"}
)

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

// ParseMediaState validates a media_state value from a request.
func ParseMediaState(v any) (string, error) {
	s, ok := v.(string)
	if !ok || !contains(feeds.MediaStates, s) {
		return "", httperr.BadRequest("state must be one of " + strings.Join(feeds.MediaStates, ", "))
	}
	return s, nil
}

// inList returns "{:p0},{:p1},..." and fills params, for `col IN (...)`.
func inList(prefix string, values []string, params dbx.Params) string {
	parts := make([]string, len(values))
	for i, v := range values {
		k := fmt.Sprintf("%s%d", prefix, i)
		parts[i] = "{:" + k + "}"
		params[k] = v
	}
	return strings.Join(parts, ",")
}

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

// SetMediaState sets media_state on the user's own entries among ids and returns the ids it changed, in the order
// given. `played` also marks the entry read; `skipped`, `library` and `played` take it out of both queues.
func SetMediaState(app core.App, userID string, ids []string, state string) ([]string, error) {
	owned, err := ownedEntries(app, userID, ids)
	if err != nil || len(owned) == 0 {
		return []string{}, err
	}
	err = app.RunInTransaction(func(tx core.App) error {
		for _, chunk := range chunks(owned, 400) {
			p := dbx.Params{"s": state, "u": userID, "now": feedkit.SQLNow()}
			extra := ""
			if state == "played" {
				extra = ", status = 'read'"
			}
			in := inList("i", chunk, p)
			if _, err := tx.NonconcurrentDB().NewQuery(`UPDATE entries SET media_state = {:s}` + extra + `, changed_at = {:now} WHERE user_id = {:u} AND id IN (` + in + `)`).Bind(p).Execute(); err != nil {
				return err
			}
			if state == "skipped" || state == "library" || state == "played" {
				q := dbx.Params{"u": userID}
				if _, err := tx.NonconcurrentDB().NewQuery(`DELETE FROM queue_items WHERE user_id = {:u} AND entry_id IN (` + inList("i", chunk, q) + `)`).Bind(q).Execute(); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return owned, nil
}

// ownedEntries keeps the ids that are entries of the user, in the order given and without repeats.
func ownedEntries(app core.App, userID string, ids []string) ([]string, error) {
	have := map[string]bool{}
	for _, chunk := range chunks(ids, 400) {
		p := dbx.Params{"u": userID}
		var found []string
		if err := app.DB().NewQuery(`SELECT id FROM entries WHERE user_id = {:u} AND id IN (` + inList("i", chunk, p) + `)`).Bind(p).Column(&found); err != nil {
			return nil, err
		}
		for _, id := range found {
			have[id] = true
		}
	}
	out := []string{}
	for _, id := range ids {
		if have[id] {
			out = append(out, id)
			delete(have, id)
		}
	}
	return out, nil
}

// QueuePosition is where an item lands among the others: others are their positions in order. `next` goes right
// after the first; with one other it goes after it, otherwise at the midpoint of the first two.
func QueuePosition(others []float64, at string) float64 {
	if len(others) == 0 {
		return 1
	}
	switch at {
	case "first":
		return others[0] - 1
	case "last":
		return others[len(others)-1] + 1
	}
	if len(others) == 1 {
		return others[0] + 1
	}
	return (others[0] + others[1]) / 2
}

// queuePositions are the positions of the user's queue in order, leaving out one row (the item being moved).
func queuePositions(app core.App, userID, queue, exceptID string) ([]float64, error) {
	var out []float64
	err := app.DB().NewQuery(`SELECT position FROM queue_items WHERE user_id = {:u} AND queue = {:q} AND id != {:x} ORDER BY position ASC, rowid ASC`).
		Bind(dbx.Params{"u": userID, "q": queue, "x": exceptID}).Column(&out)
	return out, err
}

// queueItemFor finds the queue row of an entry, "" when it is not queued there.
func queueItemFor(app core.App, userID, queue, entryID string) (string, error) {
	var ids []string
	err := app.DB().NewQuery(`SELECT id FROM queue_items WHERE user_id = {:u} AND queue = {:q} AND entry_id = {:e}`).
		Bind(dbx.Params{"u": userID, "q": queue, "e": entryID}).Column(&ids)
	if err != nil || len(ids) == 0 {
		return "", err
	}
	return ids[0], nil
}

// AddEntryToQueue adds an entry to a queue, or moves it when it is already there; the caller sets media_state.
func AddEntryToQueue(app core.App, userID, queue, kind, entryID, at string) error {
	existing, err := queueItemFor(app, userID, queue, entryID)
	if err != nil {
		return err
	}
	others, err := queuePositions(app, userID, queue, existing)
	if err != nil {
		return err
	}
	_, err = placeQueueItem(app, userID, queue, kind, entryID, existing, "", "", QueuePosition(others, at))
	return err
}

// placeQueueItem moves the existing row or inserts a new one and returns its id.
func placeQueueItem(app core.App, userID, queue, kind, entryID, existing, ref, title string, position float64) (string, error) {
	if existing != "" {
		_, err := app.NonconcurrentDB().NewQuery(`UPDATE queue_items SET position = {:p} WHERE id = {:id} AND user_id = {:u}`).
			Bind(dbx.Params{"p": position, "id": existing, "u": userID}).Execute()
		return existing, err
	}
	col, err := app.FindCollectionByNameOrId("queue_items")
	if err != nil {
		return "", err
	}
	rec := core.NewRecord(col)
	rec.Set("user_id", userID)
	rec.Set("queue", queue)
	rec.Set("kind", kind)
	rec.Set("entry_id", entryID)
	rec.Set("ref", ref)
	rec.Set("title", title)
	rec.Set("position", position)
	rec.Set("added_at", time.Now().UnixMilli())
	if err := app.Save(rec); err != nil {
		return "", err
	}
	return rec.Id, nil
}
