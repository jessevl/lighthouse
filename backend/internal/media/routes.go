// @file routes.go
// @description The Listen and Watch routes of /v1: the queues (Up next and Watch later, each emptied at once by DELETE /queue), the media summary and sweep undo, a feed's media rules, the media-state routes of entries (single and bulk), the progress of an enclosure, YouTube comments, and a video's storyboards. Ids are strings.
// Used by: internal/server (Register on the /v1 group, after the signed-in-user middleware).
//
// Every handler reads the user from e.Auth and scopes every query by it; a row of another user is a 404. Library errors
// are *httperr.Error and become {error_message}; the comments route never fails (an upstream failure is `unavailable`).
package media

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"github.com/jessevl/frameer/go/apierr"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/feeds"
	"lighthouse/internal/httperr"
	"lighthouse/internal/netguard"
)

// Routes serves the Listen and Watch routes.
type Routes struct {
	App      core.App
	Comments *Comments
	// Search is the Search YouTube mode's lookup (nil answers unavailable).
	Search *YouTubeSearch
	// Avatars reads the picture of a channel by id (nil answers an empty avatar).
	Avatars *ChannelAvatars
	// Files fetches an enclosure for a download (the feeds' client: SSRF-checked on every hop, private networks only
	// when the server allows them for feeds).
	Files *netguard.Client
	// QueueChanged, when set, is told that something was added to a queue (the Compass worker makes a story's voice
	// ahead). It must not block.
	QueueChanged func()
}

// Register adds the routes to the /v1 group.
func (r *Routes) Register(g *router.RouterGroup[*core.RequestEvent]) {
	g.GET("/queue", api(r.listQueue))
	g.POST("/queue", api(func(e *core.RequestEvent) error {
		err := r.addToQueue(e)
		if err == nil && r.QueueChanged != nil {
			r.QueueChanged()
		}
		return err
	}))
	g.PUT("/queue/order", api(r.orderQueue))
	g.DELETE("/queue/{id}", api(r.removeFromQueue))
	g.DELETE("/queue", api(r.clearQueue))

	g.GET("/media/summary", api(r.summary))
	g.POST("/media/sweep/undo", api(r.undoSweep))
	g.GET("/feeds/{id}/media", api(r.getRules))
	g.PUT("/feeds/{id}/media", api(r.putRules))

	// Two segments with a literal second one never meet the {id} routes of entries.
	g.PUT("/entries/media-state", api(r.bulkMediaState))
	g.PUT("/entries/{id}/media-state", api(r.entryMediaState))

	g.PUT("/enclosures/{id}", api(r.enclosureProgress))
	g.GET("/enclosures/{id}/file", api(r.enclosureFile))
	g.GET("/youtube/search", r.ytSearch)
	g.GET("/youtube-avatar/{channelId}", r.channelAvatar)
	g.GET("/youtube/{videoId}/comments", r.comments)
	g.GET("/youtube/{videoId}/storyboard", r.storyboard)
	g.GET("/youtube/{videoId}/captions", r.captionTracks)
	g.GET("/youtube/{videoId}/captions/{lang}", r.captionCues)
}

type handlerFunc func(e *core.RequestEvent) error

// api turns an httperr error into {error_message} with its status; anything else is left to the group's middleware.
func api(fn handlerFunc) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		err := fn(e)
		if err == nil {
			return nil
		}
		if he, ok := httperr.As(err); ok {
			return apierr.Write(e, he.Status, he.Message)
		}
		return err
	}
}

func userID(e *core.RequestEvent) string { return e.Auth.Id }

const maxBody = 1 << 20

// readObject decodes the request body as a JSON object; ok is false when it is missing, malformed or not an object.
func readObject(e *core.RequestEvent) (map[string]any, bool) {
	var v any
	if err := json.NewDecoder(http.MaxBytesReader(e.Response, e.Request.Body, maxBody)).Decode(&v); err != nil && !errors.Is(err, io.EOF) {
		return nil, false
	}
	m, ok := v.(map[string]any)
	return m, ok
}

// idList reads a JSON array of non-empty strings.
func idList(v any) ([]string, bool) {
	arr, ok := v.([]any)
	if !ok {
		return nil, false
	}
	out := make([]string, len(arr))
	for i, x := range arr {
		s, ok := x.(string)
		if !ok || s == "" {
			return nil, false
		}
		out[i] = s
	}
	return out, true
}

// --- Queues ---------------------------------------------------------------------------------------------------------

func parseQueue(v any) (string, error) {
	s, ok := v.(string)
	if !ok || !contains(Queues, s) {
		return "", httperr.BadRequest("queue must be up_next or watch_later")
	}
	return s, nil
}

// listItems is the queue in position order with each entry embedded (full entry with feed and enclosures, or null).
func (r *Routes) listItems(uid, queue string) ([]map[string]any, error) {
	var rows []dbx.NullStringMap
	err := r.App.DB().NewQuery(`SELECT id, queue, kind, entry_id, ref, title, position, added_at FROM queue_items WHERE user_id = {:u} AND queue = {:q} ORDER BY position ASC, rowid ASC`).
		Bind(dbx.Params{"u": uid, "q": queue}).All(&rows)
	if err != nil {
		return nil, err
	}
	var ids []string
	seen := map[string]bool{}
	for _, row := range rows {
		if id := row["entry_id"].String; id != "" && !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	byID := map[string]map[string]any{}
	for _, chunk := range chunks(ids, 500) {
		res, err := feeds.QueryEntries(r.App, uid, map[string]string{"entry_ids": strings.Join(chunk, ","), "limit": "1000"})
		if err != nil {
			return nil, err
		}
		for _, en := range res["entries"].([]map[string]any) {
			byID[en["id"].(string)] = en
		}
	}
	out := make([]map[string]any, len(rows))
	for i, row := range rows {
		var entryID, entry any
		if id := row["entry_id"].String; id != "" {
			entryID = id
			if en, ok := byID[id]; ok {
				entry = en
			}
		}
		var position float64
		if f, ok := parseFloat(row["position"].String); ok {
			position = f
		}
		added, _ := parseInt(row["added_at"].String)
		out[i] = map[string]any{
			"id": row["id"].String, "queue": row["queue"].String, "kind": row["kind"].String, "entry_id": entryID,
			"ref": row["ref"].String, "title": row["title"].String, "position": position, "added_at": added, "entry": entry,
		}
	}
	return out, nil
}

// GET /v1/queue?queue=up_next|watch_later -> { items }
func (r *Routes) listQueue(e *core.RequestEvent) error {
	q, err := parseQueue(e.Request.URL.Query().Get("queue"))
	if err != nil {
		return err
	}
	items, err := r.listItems(userID(e), q)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, map[string]any{"items": items})
}

func truncate(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}

// POST /v1/queue { queue, kind, entry_id?, ref?, title?, at } -> the item (201 when new, 200 when an existing one moved)
func (r *Routes) addToQueue(e *core.RequestEvent) error {
	uid := userID(e)
	body, ok := readObject(e)
	if !ok {
		return httperr.BadRequest("A JSON body is required")
	}
	queue, err := parseQueue(body["queue"])
	if err != nil {
		return err
	}
	kind, ok := body["kind"].(string)
	if !ok || !contains(Kinds, kind) {
		return httperr.BadRequest("kind must be episode, story or video")
	}
	at, ok := body["at"].(string)
	if !ok || !contains(Places, at) {
		return httperr.BadRequest("at must be first, next or last")
	}
	ref, _ := body["ref"].(string)
	title, _ := body["title"].(string)
	ref, title = truncate(ref, 500), truncate(title, 300)

	entryID := ""
	if v, present := body["entry_id"]; present && v != nil {
		s, ok := v.(string)
		if !ok || s == "" {
			return httperr.BadRequest("entry_id must be an entry id")
		}
		entryID = s
		if owned, err := ownedEntries(r.App, uid, []string{entryID}); err != nil {
			return err
		} else if len(owned) == 0 {
			return httperr.NotFound("Entry not found")
		}
	}
	if (kind == "episode" || kind == "video") && entryID == "" {
		return httperr.BadRequest("entry_id is required for episodes and videos")
	} else if kind == "story" && entryID == "" && ref == "" {
		return httperr.BadRequest("A story needs an entry_id or a ref")
	}

	existing := ""
	if entryID != "" {
		if existing, err = queueItemFor(r.App, uid, queue, entryID); err != nil {
			return err
		}
	}
	// Positions of the other items decide where this one lands.
	others, err := queuePositions(r.App, uid, queue, existing)
	if err != nil {
		return err
	}
	position := QueuePosition(others, at)

	var id string
	err = r.App.RunInTransaction(func(tx core.App) error {
		var err error
		if id, err = placeQueueItem(tx, uid, queue, kind, entryID, existing, ref, title, position); err != nil {
			return err
		}
		if (kind == "episode" || kind == "video") && entryID != "" {
			_, err = tx.NonconcurrentDB().NewQuery(`UPDATE entries SET media_state = 'queued', changed_at = {:now} WHERE id = {:id} AND user_id = {:u}`).
				Bind(dbx.Params{"now": feedkit.SQLNow(), "id": entryID, "u": uid}).Execute()
		}
		return err
	})
	if err != nil {
		return err
	}
	items, err := r.listItems(uid, queue)
	if err != nil {
		return err
	}
	status := http.StatusCreated
	if existing != "" {
		status = http.StatusOK
	}
	for _, it := range items {
		if it["id"] == id {
			return e.JSON(status, it)
		}
	}
	return httperr.NotFound("Queue item not found")
}

// PUT /v1/queue/order { queue, ids } -> { items }. Positions become 1..n in the order given; items not named follow
// in their old order.
func (r *Routes) orderQueue(e *core.RequestEvent) error {
	uid := userID(e)
	body, _ := readObject(e)
	queue, err := parseQueue(body["queue"])
	if err != nil {
		return err
	}
	ids, ok := idList(body["ids"])
	distinct := map[string]bool{}
	for _, id := range ids {
		distinct[id] = true
	}
	if !ok || len(distinct) != len(ids) {
		return httperr.BadRequest("ids must be a list of distinct ids")
	}
	var current []string
	if err := r.App.DB().NewQuery(`SELECT id FROM queue_items WHERE user_id = {:u} AND queue = {:q} ORDER BY position ASC, rowid ASC`).
		Bind(dbx.Params{"u": uid, "q": queue}).Column(&current); err != nil {
		return err
	}
	mine := map[string]bool{}
	for _, id := range current {
		mine[id] = true
	}
	for _, id := range ids {
		if !mine[id] {
			return httperr.BadRequest("ids must all be items in this queue")
		}
	}
	full := append([]string{}, ids...)
	for _, id := range current {
		if !distinct[id] {
			full = append(full, id)
		}
	}
	err = r.App.RunInTransaction(func(tx core.App) error {
		for i, id := range full {
			if _, err := tx.NonconcurrentDB().NewQuery(`UPDATE queue_items SET position = {:p} WHERE id = {:id} AND user_id = {:u}`).
				Bind(dbx.Params{"p": float64(i + 1), "id": id, "u": uid}).Execute(); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	items, err := r.listItems(uid, queue)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, map[string]any{"items": items})
}

// DELETE /v1/queue/:id -> 204. An entry still `queued` (and in no other queue) goes back to the library.
func (r *Routes) removeFromQueue(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	var rows []dbx.NullStringMap
	if err := r.App.DB().NewQuery(`SELECT id, entry_id FROM queue_items WHERE id = {:id} AND user_id = {:u}`).Bind(dbx.Params{"id": id, "u": uid}).All(&rows); err != nil {
		return err
	}
	if len(rows) == 0 {
		return httperr.NotFound("Queue item not found")
	}
	entryID := rows[0]["entry_id"].String
	err := r.App.RunInTransaction(func(tx core.App) error {
		if _, err := tx.NonconcurrentDB().NewQuery(`DELETE FROM queue_items WHERE id = {:id}`).Bind(dbx.Params{"id": id}).Execute(); err != nil {
			return err
		}
		if entryID == "" {
			return nil
		}
		var still []string
		if err := tx.DB().NewQuery(`SELECT id FROM queue_items WHERE user_id = {:u} AND entry_id = {:e} LIMIT 1`).Bind(dbx.Params{"u": uid, "e": entryID}).Column(&still); err != nil {
			return err
		}
		if len(still) == 0 {
			_, err := tx.NonconcurrentDB().NewQuery(`UPDATE entries SET media_state = 'library', changed_at = {:now} WHERE id = {:e} AND user_id = {:u} AND media_state = 'queued'`).
				Bind(dbx.Params{"now": feedkit.SQLNow(), "e": entryID, "u": uid}).Execute()
			return err
		}
		return nil
	})
	if err != nil {
		return err
	}
	return e.NoContent(http.StatusNoContent)
}

// DELETE /v1/queue?queue=up_next|watch_later -> 204. Empties one queue in one transaction; an entry still `queued`
// and left in no queue goes back to the library, as with a single removal.
func (r *Routes) clearQueue(e *core.RequestEvent) error {
	q, err := parseQueue(e.Request.URL.Query().Get("queue"))
	if err != nil {
		return err
	}
	uid := userID(e)
	err = r.App.RunInTransaction(func(tx core.App) error {
		var entries []string
		if err := tx.DB().NewQuery(`SELECT DISTINCT entry_id FROM queue_items WHERE user_id = {:u} AND queue = {:q} AND entry_id != ''`).Bind(dbx.Params{"u": uid, "q": q}).Column(&entries); err != nil {
			return err
		}
		if _, err := tx.NonconcurrentDB().NewQuery(`DELETE FROM queue_items WHERE user_id = {:u} AND queue = {:q}`).Bind(dbx.Params{"u": uid, "q": q}).Execute(); err != nil {
			return err
		}
		for _, entryID := range entries {
			_, err := tx.NonconcurrentDB().NewQuery(`UPDATE entries SET media_state = 'library', changed_at = {:now} WHERE id = {:e} AND user_id = {:u} AND media_state = 'queued'
				AND NOT EXISTS (SELECT 1 FROM queue_items WHERE user_id = {:u} AND entry_id = {:e})`).
				Bind(dbx.Params{"now": feedkit.SQLNow(), "e": entryID, "u": uid}).Execute()
			if err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	return e.NoContent(http.StatusNoContent)
}

// --- Summary, sweep, rules ------------------------------------------------------------------------------------------

func (r *Routes) count(sql string, p dbx.Params) (int, error) {
	var n int
	err := r.App.DB().NewQuery(sql).Bind(p).Row(&n)
	return n, err
}

// GET /v1/media/summary
func (r *Routes) summary(e *core.RequestEvent) error {
	uid := userID(e)
	newBy := func(kind string) (int, error) {
		return r.count(`SELECT COUNT(*) FROM entries e JOIN feeds f ON f.id = e.feed_id WHERE e.user_id = {:u} AND f.kind = {:k} AND e.media_state = 'new'`, dbx.Params{"u": uid, "k": kind})
	}
	queued := func(q string) (int, error) {
		return r.count(`SELECT COUNT(*) FROM queue_items WHERE user_id = {:u} AND queue = {:q}`, dbx.Params{"u": uid, "q": q})
	}
	// The last 14 days, by arrival (created_at when arrived_at is not set).
	base := `FROM entries e JOIN feeds f ON f.id = e.feed_id WHERE e.user_id = {:u} AND f.kind = 'channel' AND
		(CASE WHEN e.arrived_at > 0 THEN e.arrived_at ELSE CAST(strftime('%s', e.created_at) AS INTEGER) * 1000 END) >= {:since}`
	p := dbx.Params{"u": uid, "since": nowMillis() - 14*dayMs}

	var out struct{ listenNew, upNext, watchNew, later, shorts, live int }
	var err error
	for _, step := range []struct {
		dst *int
		fn  func() (int, error)
	}{
		{&out.listenNew, func() (int, error) { return newBy("show") }},
		{&out.upNext, func() (int, error) { return queued("up_next") }},
		{&out.watchNew, func() (int, error) { return newBy("channel") }},
		{&out.later, func() (int, error) { return queued("watch_later") }},
		{&out.shorts, func() (int, error) {
			return r.count(`SELECT COUNT(*) `+base+` AND e.status = 'removed' AND json_extract(e.media_meta, '$.left_out') = 'short'`, p)
		}},
		{&out.live, func() (int, error) { return r.count(`SELECT COUNT(*) `+base+` AND e.media_state = 'held'`, p) }},
	} {
		if *step.dst, err = step.fn(); err != nil {
			return err
		}
	}

	var rows []dbx.NullStringMap
	if err := r.App.DB().NewQuery(`SELECT id, at, entry_ids FROM media_sweeps WHERE user_id = {:u} AND undone = 0 ORDER BY at DESC, rowid DESC LIMIT 1`).
		Bind(dbx.Params{"u": uid}).All(&rows); err != nil {
		return err
	}
	var lastSweep any
	if len(rows) > 0 {
		var ids []any
		_ = json.Unmarshal([]byte(rows[0]["entry_ids"].String), &ids)
		at, _ := parseInt(rows[0]["at"].String)
		lastSweep = map[string]any{"id": rows[0]["id"].String, "at": at, "count": len(ids)}
	}
	return e.JSON(http.StatusOK, map[string]any{
		"listen":     map[string]any{"new": out.listenNew, "up_next": out.upNext},
		"watch":      map[string]any{"new": out.watchNew, "watch_later": out.later, "left_out": map[string]any{"shorts": out.shorts, "live": out.live}},
		"last_sweep": lastSweep,
	})
}

// POST /v1/media/sweep/undo { id } -> { restored: ids }. Entries still in the library go back to new.
func (r *Routes) undoSweep(e *core.RequestEvent) error {
	uid := userID(e)
	body, _ := readObject(e)
	id, ok := body["id"].(string)
	if !ok || id == "" {
		return httperr.BadRequest("id is required")
	}
	var rows []dbx.NullStringMap
	if err := r.App.DB().NewQuery(`SELECT id, entry_ids, undone FROM media_sweeps WHERE id = {:id} AND user_id = {:u}`).Bind(dbx.Params{"id": id, "u": uid}).All(&rows); err != nil {
		return err
	}
	if len(rows) == 0 {
		return httperr.NotFound("Sweep not found")
	}
	var ids []string
	var parsed []any
	if json.Unmarshal([]byte(rows[0]["entry_ids"].String), &parsed) == nil {
		for _, v := range parsed {
			if s, ok := v.(string); ok {
				ids = append(ids, s)
			}
		}
	}
	restored := []string{}
	if u := rows[0]["undone"].String; u != "1" && u != "true" {
		err := r.App.RunInTransaction(func(tx core.App) error {
			for _, chunk := range chunks(ids, 400) {
				p := dbx.Params{"u": uid}
				var inLibrary []string
				if err := tx.DB().NewQuery(`SELECT id FROM entries WHERE user_id = {:u} AND media_state = 'library' AND id IN (` + inList("i", chunk, p) + `)`).Bind(p).Column(&inLibrary); err != nil {
					return err
				}
				if len(inLibrary) == 0 {
					continue
				}
				have := map[string]bool{}
				for _, x := range inLibrary {
					have[x] = true
				}
				q := dbx.Params{"u": uid, "now": feedkit.SQLNow()}
				if _, err := tx.NonconcurrentDB().NewQuery(`UPDATE entries SET media_state = 'new', changed_at = {:now} WHERE user_id = {:u} AND id IN (` + inList("i", inLibrary, q) + `)`).Bind(q).Execute(); err != nil {
					return err
				}
				for _, x := range chunk {
					if have[x] {
						restored = append(restored, x)
					}
				}
			}
			_, err := tx.NonconcurrentDB().NewQuery(`UPDATE media_sweeps SET undone = 1 WHERE id = {:id}`).Bind(dbx.Params{"id": id}).Execute()
			return err
		})
		if err != nil {
			return err
		}
	}
	return e.JSON(http.StatusOK, map[string]any{"restored": restored})
}

func (r *Routes) ownFeed(uid, id string) error {
	var ids []string
	if err := r.App.DB().NewQuery(`SELECT id FROM feeds WHERE id = {:id} AND user_id = {:u}`).Bind(dbx.Params{"id": id, "u": uid}).Column(&ids); err != nil {
		return err
	}
	if len(ids) == 0 {
		return httperr.NotFound("Feed not found")
	}
	return nil
}

func rulesJSON(r feeds.FeedMediaRules) map[string]any {
	return map[string]any{
		"arrival": r.Arrival, "play_order": r.PlayOrder, "speed": r.Speed, "skip_intro": r.SkipIntro, "skip_outro": r.SkipOutro,
		"keep_downloads": r.KeepDownloads, "skip_sponsors": r.SkipSponsors, "allow_shorts": r.AllowShorts, "position": r.Position,
		"trim_silence": r.TrimSilence, "voice_boost": r.VoiceBoost,
	}
}

// GET /v1/feeds/:id/media -> the rules (defaults when the feed has none)
func (r *Routes) getRules(e *core.RequestEvent) error {
	id := e.Request.PathValue("id")
	if err := r.ownFeed(userID(e), id); err != nil {
		return err
	}
	return e.JSON(http.StatusOK, rulesJSON(feeds.ReadRules(r.App, id)))
}

// PUT /v1/feeds/:id/media: a partial update, returns the full rules
func (r *Routes) putRules(e *core.RequestEvent) error {
	id := e.Request.PathValue("id")
	if err := r.ownFeed(userID(e), id); err != nil {
		return err
	}
	var body any
	_ = json.NewDecoder(http.MaxBytesReader(e.Response, e.Request.Body, maxBody)).Decode(&body)
	patch, err := feeds.ValidateRulesPatch(body)
	if err != nil {
		return err
	}
	if err := feeds.WriteRules(r.App, id, patch, ""); err != nil {
		return err
	}
	return e.JSON(http.StatusOK, rulesJSON(feeds.ReadRules(r.App, id)))
}

// --- Media state of entries -----------------------------------------------------------------------------------------

// PUT /v1/entries/media-state { entry_ids, state } -> { updated: ids }
func (r *Routes) bulkMediaState(e *core.RequestEvent) error {
	body, _ := readObject(e)
	ids, ok := idList(body["entry_ids"])
	if !ok || len(ids) == 0 || len(ids) > 500 {
		return httperr.BadRequest("entry_ids must be a list of 1 to 500 entry ids")
	}
	state, err := ParseMediaState(body["state"])
	if err != nil {
		return err
	}
	updated, err := SetMediaState(r.App, userID(e), ids, state)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, map[string]any{"updated": updated})
}

// PUT /v1/entries/:id/media-state { state } -> { id, media_state }
func (r *Routes) entryMediaState(e *core.RequestEvent) error {
	id := e.Request.PathValue("id")
	body, _ := readObject(e)
	state, err := ParseMediaState(body["state"])
	if err != nil {
		return err
	}
	updated, err := SetMediaState(r.App, userID(e), []string{id}, state)
	if err != nil {
		return err
	}
	if len(updated) == 0 {
		return httperr.NotFound("Entry not found")
	}
	return e.JSON(http.StatusOK, map[string]any{"id": id, "media_state": state})
}

// --- Enclosures -----------------------------------------------------------------------------------------------------

// PUT /v1/enclosures/:id { media_progression } -> 204. The fraction played of one audio or video file.
func (r *Routes) enclosureProgress(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	body, ok := readObject(e)
	if !ok {
		return httperr.BadRequest("A JSON body is required")
	}
	v, present := body["media_progression"]
	if !present {
		return httperr.BadRequest("media_progression is required")
	}
	progression, ok := v.(float64)
	if !ok {
		return httperr.BadRequest("media_progression must be a number")
	}
	var found []string
	if err := r.App.DB().NewQuery(`SELECT id FROM enclosures WHERE id = {:id} AND user_id = {:u}`).Bind(dbx.Params{"id": id, "u": uid}).Column(&found); err != nil {
		return err
	}
	if len(found) == 0 {
		return httperr.NotFound("Enclosure not found")
	}
	if _, err := r.App.NonconcurrentDB().NewQuery(`UPDATE enclosures SET media_progression = {:p} WHERE id = {:id} AND user_id = {:u}`).
		Bind(dbx.Params{"p": progression, "id": id, "u": uid}).Execute(); err != nil {
		return err
	}
	return e.NoContent(http.StatusNoContent)
}

// MaxEnclosureBytes caps a download through the server (a three hour episode at 320 kbit/s is about 430 MB).
const MaxEnclosureBytes = 2 << 30

// enclosureTimeout bounds one download through the server.
const enclosureTimeout = 60 * time.Minute

// GET /v1/enclosures/:id/file -> the audio or video file, streamed. The app downloads an episode from its host first;
// many hosts send no CORS headers, so the app falls back to this route, and the server fetches the file instead.
func (r *Routes) enclosureFile(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	var row struct {
		URL  string `db:"url"`
		Mime string `db:"mime_type"`
	}
	err := r.App.DB().NewQuery(`SELECT url, mime_type FROM enclosures WHERE id = {:id} AND user_id = {:u}`).
		Bind(dbx.Params{"id": id, "u": uid}).One(&row)
	if errors.Is(err, sql.ErrNoRows) {
		return httperr.NotFound("Enclosure not found")
	}
	if err != nil {
		return err
	}
	if r.Files == nil {
		return httperr.NotFound("Downloads through the server are off")
	}
	res, err := r.Files.SafeFetch(e.Request.Context(), row.URL, netguard.Request{Timeout: enclosureTimeout})
	if err != nil {
		return httperr.New(http.StatusBadGateway, "Could not reach the show's host")
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return httperr.New(http.StatusBadGateway, fmt.Sprintf("The show's host answered %d", res.StatusCode))
	}
	if res.ContentLength > MaxEnclosureBytes {
		return httperr.New(http.StatusBadGateway, "The file is too large to download through the server")
	}
	h := e.Response.Header()
	ct := res.Header.Get("Content-Type")
	if ct == "" || strings.HasPrefix(ct, "application/octet-stream") || strings.HasPrefix(ct, "binary/") {
		ct = row.Mime
	}
	if ct == "" {
		ct = "application/octet-stream"
	}
	h.Set("Content-Type", ct)
	h.Set("Cache-Control", "private, no-store")
	h.Set("X-Content-Type-Options", "nosniff")
	if res.ContentLength > 0 {
		h.Set("Content-Length", strconv.FormatInt(res.ContentLength, 10))
	}
	e.Response.WriteHeader(http.StatusOK)
	_, _ = io.Copy(e.Response, io.LimitReader(res.Body, MaxEnclosureBytes))
	return nil
}

// GET /v1/youtube/:videoId/storyboard -> { levels: [{width, height, count, cols, rows, interval_ms, sheets}], unavailable? }
func (r *Routes) storyboard(e *core.RequestEvent) error {
	videoID := e.Request.PathValue("videoId")
	if !IsVideoID(videoID) {
		return apierr.BadRequest(e, "Invalid video id")
	}
	sb := r.Comments.Storyboard(e.Request.Context(), videoID)
	e.Response.Header().Set("Cache-Control", "private, max-age=3600")
	return e.JSON(http.StatusOK, sb)
}

// GET /v1/youtube/:videoId/captions -> { tracks: [{lang, name, auto}], unavailable? }
func (r *Routes) captionTracks(e *core.RequestEvent) error {
	videoID := e.Request.PathValue("videoId")
	if !IsVideoID(videoID) {
		return apierr.BadRequest(e, "Invalid video id")
	}
	out := r.Comments.CaptionTracks(e.Request.Context(), videoID)
	e.Response.Header().Set("Cache-Control", "private, max-age=3600")
	return e.JSON(http.StatusOK, out)
}

// GET /v1/youtube/:videoId/captions/:lang?auto=1 -> { cues: [{s, e, t}], unavailable? } (milliseconds)
func (r *Routes) captionCues(e *core.RequestEvent) error {
	videoID, lang := e.Request.PathValue("videoId"), e.Request.PathValue("lang")
	if !IsVideoID(videoID) || !captionLangRe.MatchString(lang) {
		return apierr.BadRequest(e, "Invalid video id or language")
	}
	out := r.Comments.CaptionCues(e.Request.Context(), videoID, lang, e.Request.URL.Query().Get("auto") == "1")
	e.Response.Header().Set("Cache-Control", "private, max-age=3600")
	return e.JSON(http.StatusOK, out)
}

// --- YouTube comments -----------------------------------------------------------------------------------------------

// GET /v1/youtube/:videoId/comments?continuation= -> { comments, next, sort, count?, unavailable? }
func (r *Routes) comments(e *core.RequestEvent) error {
	videoID := e.Request.PathValue("videoId")
	if !IsVideoID(videoID) {
		return apierr.BadRequest(e, "Invalid video id")
	}
	continuation := e.Request.URL.Query().Get("continuation")
	if continuation != "" && !IsContinuation(continuation) {
		return apierr.BadRequest(e, "Invalid continuation")
	}
	page := r.Comments.Get(e.Request.Context(), videoID, continuation)
	e.Response.Header().Set("Cache-Control", "private, max-age=600")
	return e.JSON(http.StatusOK, page)
}

// GET /v1/youtube/search?q= -> { videos, channels, unavailable? }; never fails upstream (see ytsearch.go).
func (r *Routes) ytSearch(e *core.RequestEvent) error {
	q := strings.TrimSpace(e.Request.URL.Query().Get("q"))
	if q == "" {
		return apierr.BadRequest(e, "q is required")
	}
	res := SearchResult{Videos: []SearchVideo{}, Channels: []SearchChannel{}, Unavailable: true}
	if r.Search != nil {
		res = r.Search.Search(e.Request.Context(), q)
	}
	e.Response.Header().Set("Cache-Control", "private, max-age=300")
	return e.JSON(http.StatusOK, res)
}
