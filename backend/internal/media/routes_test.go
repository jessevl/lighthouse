// @file routes_test.go
// @description Tests of the queues, the summary, sweep undo, feed media rules and media state (single and bulk) through the real router, and on every route: sign-in required, and another user's rows are never read, changed or counted.
package media_test

import (
	"encoding/json"
	"net/http/httptest"
	"reflect"
	"sort"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

func items(t *testing.T, e *env, queue string) []map[string]any {
	t.Helper()
	rec := e.do("GET", "/v1/queue?queue="+queue, nil)
	status(t, rec, 200)
	var out []map[string]any
	for _, x := range decode(t, rec)["items"].([]any) {
		out = append(out, x.(map[string]any))
	}
	return out
}

func entryIDs(its []map[string]any) []any {
	out := []any{}
	for _, i := range its {
		out = append(out, i["entry_id"])
	}
	return out
}

func TestQueue(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://q.example/f", "show")
	var eps []string
	for _, h := range []string{"a", "b", "c", "d"} {
		eps = append(eps, e.addEntry(feed, "q-"+h, field("media_state", "new")))
	}
	e.addEnclosure(eps[0], "https://q.example/a.mp3", "audio/mpeg")
	other, otherToken := e.newUser()
	foreign := e.addEntryFor(other, e.addFeedFor(other, "https://q.example/o", "show"), "q-foreign", field("media_state", "new"))
	add := func(entry, at, queue, kind string) *httptest.ResponseRecorder {
		return e.do("POST", "/v1/queue", map[string]any{"queue": queue, "kind": kind, "entry_id": entry, "at": at})
	}

	t.Run("requires sign-in", func(t *testing.T) {
		for _, c := range [][2]string{{"GET", "/v1/queue?queue=up_next"}, {"POST", "/v1/queue"}, {"PUT", "/v1/queue/order"}, {"DELETE", "/v1/queue/xxxxxxxxxxxxxxx"}} {
			status(t, e.doAs("", c[0], c[1], nil), 401)
		}
	})

	t.Run("rejects a bad queue, kind and place", func(t *testing.T) {
		status(t, e.do("GET", "/v1/queue?queue=nope", nil), 400)
		status(t, e.do("GET", "/v1/queue", nil), 400)
		status(t, e.do("POST", "/v1/queue", map[string]any{"queue": "up_next", "kind": "x", "entry_id": eps[0], "at": "last"}), 400)
		status(t, e.do("POST", "/v1/queue", map[string]any{"queue": "up_next", "kind": "episode", "entry_id": eps[0], "at": "middle"}), 400)
		status(t, e.do("POST", "/v1/queue", map[string]any{"queue": "up_next", "kind": "episode", "at": "last"}), 400)
		status(t, e.do("POST", "/v1/queue", map[string]any{"queue": "up_next", "kind": "episode", "entry_id": 5, "at": "last"}), 400)
		status(t, e.do("POST", "/v1/queue", "not json"), 400)
		status(t, e.do("POST", "/v1/queue", ""), 400)
		status(t, e.do("POST", "/v1/queue", map[string]any{"queue": "up_next", "kind": "story", "at": "last"}), 400)
	})

	t.Run("places first, next and last; marks entries queued; embeds the entry", func(t *testing.T) {
		status(t, add(eps[0], "last", "up_next", "episode"), 201)
		add(eps[1], "last", "up_next", "episode")
		add(eps[2], "first", "up_next", "episode")
		add(eps[3], "next", "up_next", "episode") // right after the first item
		list := items(t, e, "up_next")
		want := []any{eps[2], eps[3], eps[0], eps[1]}
		if got := entryIDs(list); !reflect.DeepEqual(got, want) {
			t.Fatalf("order %v, want %v", got, want)
		}
		if e.state(eps[0]) != "queued" {
			t.Fatal(e.state(eps[0]))
		}
		var withAudio map[string]any
		for _, i := range list {
			if i["entry_id"] == eps[0] {
				withAudio = i
			}
		}
		entry := withAudio["entry"].(map[string]any)
		if entry["enclosures"].([]any)[0].(map[string]any)["mime_type"] != "audio/mpeg" || entry["feed"].(map[string]any)["kind"] != "show" {
			t.Fatalf("entry %v", entry)
		}
		if withAudio["queue"] != "up_next" || withAudio["kind"] != "episode" || withAudio["ref"] != "" || withAudio["title"] != "" {
			t.Fatalf("item %v", withAudio)
		}
	})

	t.Run("positions are real numbers between neighbours", func(t *testing.T) {
		list := items(t, e, "up_next")
		if list[0]["position"].(float64) != 0 || list[1]["position"].(float64) != 0.5 {
			t.Fatalf("positions %v %v", list[0]["position"], list[1]["position"])
		}
	})

	t.Run("adding an entry already in the queue moves it", func(t *testing.T) {
		rec := add(eps[1], "first", "up_next", "episode")
		status(t, rec, 200)
		list := items(t, e, "up_next")
		if len(list) != 4 || list[0]["entry_id"] != eps[1] {
			t.Fatalf("%v", entryIDs(list))
		}
		if decode(t, rec)["entry_id"] != eps[1] {
			t.Fatal("the response is the moved item")
		}
	})

	t.Run("a next on a one-item queue goes after it", func(t *testing.T) {
		add(eps[0], "next", "watch_later", "video")
		add(eps[1], "next", "watch_later", "video")
		if got := entryIDs(items(t, e, "watch_later")); !reflect.DeepEqual(got, []any{eps[0], eps[1]}) {
			t.Fatal(got)
		}
	})

	t.Run("rejects the removed today kind", func(t *testing.T) {
		rec := e.do("POST", "/v1/queue", map[string]any{"queue": "up_next", "kind": "today", "title": "Today", "at": "last"})
		status(t, rec, 400)
		if decode(t, rec)["error_message"] != "kind must be episode, story or video" {
			t.Fatal(rec.Body.String())
		}
	})

	t.Run("a story can be a ref without an entry, and leaves the entry state alone", func(t *testing.T) {
		rec := e.do("POST", "/v1/queue", map[string]any{"queue": "up_next", "kind": "story", "ref": "https://blog.example/post", "title": "A story", "at": "last"})
		status(t, rec, 201)
		item := decode(t, rec)
		if item["entry_id"] != nil || item["entry"] != nil || item["ref"] != "https://blog.example/post" || item["kind"] != "story" {
			t.Fatalf("%v", item)
		}
		status(t, e.do("DELETE", "/v1/queue/"+item["id"].(string), nil), 204)
	})

	t.Run("rejects another user entry", func(t *testing.T) {
		status(t, add(foreign, "last", "up_next", "episode"), 404)
		if e.state(foreign) != "new" {
			t.Fatal("the other user's entry was changed")
		}
	})

	t.Run("reorders, and rejects foreign or unknown ids", func(t *testing.T) {
		list := items(t, e, "up_next")
		var ids []any
		for i := len(list) - 1; i >= 0; i-- {
			ids = append(ids, list[i]["id"])
		}
		status(t, e.do("PUT", "/v1/queue/order", map[string]any{"queue": "up_next", "ids": ids}), 200)
		after := items(t, e, "up_next")
		var gotIDs []any
		var pos []any
		for _, i := range after {
			gotIDs = append(gotIDs, i["id"])
			pos = append(pos, i["position"])
		}
		if !reflect.DeepEqual(gotIDs, ids) || !reflect.DeepEqual(pos, []any{1.0, 2.0, 3.0, 4.0}) {
			t.Fatalf("ids %v positions %v", gotIDs, pos)
		}
		// Items left out follow in their old order.
		status(t, e.do("PUT", "/v1/queue/order", map[string]any{"queue": "up_next", "ids": []any{ids[3]}}), 200)
		if got := items(t, e, "up_next"); got[0]["id"] != ids[3] || got[1]["id"] != ids[0] {
			t.Fatalf("left-out items did not keep their order")
		}
		wl := items(t, e, "watch_later")
		status(t, e.do("PUT", "/v1/queue/order", map[string]any{"queue": "up_next", "ids": []any{wl[0]["id"]}}), 400)
		status(t, e.do("PUT", "/v1/queue/order", map[string]any{"queue": "up_next", "ids": []any{"zzzzzzzzzzzzzzz"}}), 400)
		status(t, e.do("PUT", "/v1/queue/order", map[string]any{"queue": "up_next", "ids": []any{ids[0], ids[0]}}), 400)
		status(t, e.do("PUT", "/v1/queue/order", map[string]any{"queue": "up_next", "ids": []any{1}}), 400)
		status(t, e.do("PUT", "/v1/queue/order", map[string]any{"queue": "nope", "ids": []any{}}), 400)
	})

	t.Run("another user sees an empty queue and cannot touch these items", func(t *testing.T) {
		rec := e.doAs(otherToken, "GET", "/v1/queue?queue=up_next", nil)
		status(t, rec, 200)
		if n := len(decode(t, rec)["items"].([]any)); n != 0 {
			t.Fatalf("%d items", n)
		}
		mine := items(t, e, "up_next")
		status(t, e.doAs(otherToken, "DELETE", "/v1/queue/"+mine[0]["id"].(string), nil), 404)
		status(t, e.doAs(otherToken, "PUT", "/v1/queue/order", map[string]any{"queue": "up_next", "ids": []any{mine[0]["id"]}}), 400)
		if n := len(items(t, e, "up_next")); n != 4 {
			t.Fatalf("%d items left", n)
		}
	})

	t.Run("deleting an item returns a queued entry to the library, unless it is in another queue", func(t *testing.T) {
		up := items(t, e, "up_next")
		find := func(entry string) string {
			for _, i := range up {
				if i["entry_id"] == entry {
					return i["id"].(string)
				}
			}
			t.Fatalf("no item for %s", entry)
			return ""
		}
		status(t, e.do("DELETE", "/v1/queue/"+find(eps[3]), nil), 204)
		if e.state(eps[3]) != "library" {
			t.Fatal(e.state(eps[3]))
		}
		// eps[0] is in both queues: removing it from up_next keeps it queued.
		ep0 := find(eps[0])
		status(t, e.do("DELETE", "/v1/queue/"+ep0, nil), 204)
		if e.state(eps[0]) != "queued" {
			t.Fatal(e.state(eps[0]))
		}
		status(t, e.do("DELETE", "/v1/queue/"+ep0, nil), 404)
	})

	t.Run("playing an entry takes it out of both queues and marks it read", func(t *testing.T) {
		rec := e.do("PUT", "/v1/entries/"+eps[1]+"/media-state", map[string]any{"state": "played"})
		status(t, rec, 200)
		for _, q := range []string{"up_next", "watch_later"} {
			for _, i := range items(t, e, q) {
				if i["entry_id"] == eps[1] {
					t.Fatalf("still in %s", q)
				}
			}
		}
		if st := e.str(`SELECT status FROM entries WHERE id = {:id}`, dbx.Params{"id": eps[1]}); st != "read" {
			t.Fatal(st)
		}
	})

	t.Run("clearing a queue empties only that one, only for this user, and frees what is in no other queue", func(t *testing.T) {
		status(t, e.do("DELETE", "/v1/queue?queue=nope", nil), 400)
		up, wl := items(t, e, "up_next"), items(t, e, "watch_later")
		if len(up) == 0 {
			t.Fatal("nothing in up_next to clear")
		}
		status(t, e.doAs(otherToken, "DELETE", "/v1/queue?queue=up_next", nil), 204)
		if len(items(t, e, "up_next")) != len(up) {
			t.Fatal("another user cleared my queue")
		}
		inWL := map[any]bool{}
		for _, i := range wl {
			inWL[i["entry_id"]] = true
		}
		status(t, e.do("DELETE", "/v1/queue?queue=up_next", nil), 204)
		if n := len(items(t, e, "up_next")); n != 0 {
			t.Fatalf("%d left", n)
		}
		if n := len(items(t, e, "watch_later")); n != len(wl) {
			t.Fatalf("watch later went from %d to %d", len(wl), n)
		}
		for _, i := range up {
			id, _ := i["entry_id"].(string)
			if id == "" {
				continue
			}
			want := "library"
			if inWL[id] {
				want = "queued"
			}
			if got := e.state(id); got != want {
				t.Fatalf("%s is %s, want %s", id, got, want)
			}
		}
	})
}

func strs(v any) []string {
	var out []string
	for _, x := range v.([]any) {
		out = append(out, x.(string))
	}
	sort.Strings(out)
	return out
}

func sorted(ids ...string) []string { sort.Strings(ids); return ids }

func TestMediaSummaryAndSweepUndo(t *testing.T) {
	e := newEnv(t)
	show := e.addFeed("https://m.example/show", "show")
	chanFeed := e.addFeed("https://m.example/chan", "channel")
	art := e.addFeed("https://m.example/art", "articles")
	now := time.Now().UnixMilli()
	e.addEntry(show, "s-new1", field("media_state", "new"), field("arrived_at", now))
	e.addEntry(show, "s-new2", field("media_state", "new"), field("arrived_at", now))
	sLib := e.addEntry(show, "s-lib", field("media_state", "library"), field("arrived_at", now))
	cNew := e.addEntry(chanFeed, "c-new", field("media_state", "new"), field("arrived_at", now))
	short := types.JSONRaw(`{"short":true,"left_out":"short"}`)
	e.addEntry(chanFeed, "c-short", field("status", "removed"), field("media_meta", short), field("arrived_at", now))
	e.addEntry(chanFeed, "c-short-old", field("status", "removed"), field("media_meta", types.JSONRaw(`{"left_out":"short"}`)), field("arrived_at", now-30*86400000))
	e.addEntry(chanFeed, "c-live", field("media_state", "held"), field("media_meta", types.JSONRaw(`{"live":"upcoming","left_out":"live"}`)), field("arrived_at", now))
	e.addEntry(art, "a-1", field("media_state", "new"))
	other, otherToken := e.newUser()
	of := e.addFeedFor(other, "https://m.example/o", "show")
	e.addEntryFor(other, of, "o-new", field("media_state", "new"), field("arrived_at", now))
	e.addQueueItem(other, "up_next", "episode", e.addEntryFor(other, of, "o-q"), 1)

	status(t, e.doAs("", "GET", "/v1/media/summary", nil), 401)
	status(t, e.doAs("", "POST", "/v1/media/sweep/undo", nil), 401)

	t.Run("counts new episodes and videos, queues and the last 14 days left out", func(t *testing.T) {
		e.addQueueItem(e.user, "up_next", "episode", sLib, 1)
		rec := e.do("GET", "/v1/media/summary", nil)
		status(t, rec, 200)
		want := `{"last_sweep":null,"listen":{"new":2,"up_next":1},"watch":{"left_out":{"live":1,"shorts":1},"new":1,"watch_later":0}}`
		if got := rec.Body.String(); !jsonEqual(got, want) {
			t.Fatalf("got %s\nwant %s", got, want)
		}
	})

	t.Run("another user's summary counts only their own rows", func(t *testing.T) {
		rec := e.doAs(otherToken, "GET", "/v1/media/summary", nil)
		want := `{"last_sweep":null,"listen":{"new":1,"up_next":1},"watch":{"left_out":{"live":0,"shorts":0},"new":0,"watch_later":0}}`
		if got := rec.Body.String(); !jsonEqual(got, want) {
			t.Fatalf("got %s", got)
		}
	})

	t.Run("reports the last sweep and undoes it only for entries still in the library", func(t *testing.T) {
		sweepID := e.addSweep(e.user, 1234, []string{sLib, cNew})
		sum := decode(t, e.do("GET", "/v1/media/summary", nil))
		ls := sum["last_sweep"].(map[string]any)
		if ls["id"] != sweepID || ls["at"].(float64) != 1234 || ls["count"].(float64) != 2 {
			t.Fatalf("last_sweep %v", ls)
		}
		// Another user cannot see or undo it.
		status(t, e.doAs(otherToken, "POST", "/v1/media/sweep/undo", map[string]any{"id": sweepID}), 404)
		if e.state(sLib) != "library" {
			t.Fatal("changed by another user")
		}

		rec := e.do("POST", "/v1/media/sweep/undo", map[string]any{"id": sweepID})
		status(t, rec, 200)
		if got := strs(decode(t, rec)["restored"]); !reflect.DeepEqual(got, []string{sLib}) { // cNew is still new
			t.Fatalf("restored %v", got)
		}
		if e.state(sLib) != "new" {
			t.Fatal(e.state(sLib))
		}
		if decode(t, e.do("GET", "/v1/media/summary", nil))["last_sweep"] != nil {
			t.Fatal("an undone sweep is still reported")
		}
		// Undoing twice restores nothing.
		again := decode(t, e.do("POST", "/v1/media/sweep/undo", map[string]any{"id": sweepID}))
		if r := again["restored"].([]any); len(r) != 0 {
			t.Fatalf("restored %v", r)
		}
		status(t, e.do("POST", "/v1/media/sweep/undo", map[string]any{"id": "zzzzzzzzzzzzzzz"}), 404)
		status(t, e.do("POST", "/v1/media/sweep/undo", map[string]any{}), 400)
		status(t, e.do("POST", "/v1/media/sweep/undo", map[string]any{"id": 12}), 400)
	})
}

func jsonEqual(a, b string) bool {
	var x, y any
	return json.Unmarshal([]byte(a), &x) == nil && json.Unmarshal([]byte(b), &y) == nil && reflect.DeepEqual(x, y)
}

func (e *env) addSweep(user *core.Record, at int64, ids []string) string {
	e.t.Helper()
	col, _ := e.srv.App.FindCollectionByNameOrId("media_sweeps")
	r := core.NewRecord(col)
	r.Set("user_id", user.Id)
	r.Set("at", at)
	raw, _ := json.Marshal(ids)
	r.Set("entry_ids", types.JSONRaw(raw))
	if err := e.srv.App.Save(r); err != nil {
		e.t.Fatal(err)
	}
	return r.Id
}

func TestFeedMediaRules(t *testing.T) {
	e := newEnv(t)
	show := e.addFeed("https://m.example/show", "show")
	chanFeed := e.addFeed("https://m.example/chan", "channel")
	other, otherToken := e.newUser()
	otherFeed := e.addFeedFor(other, "https://m.example/o", "show")

	status(t, e.doAs("", "GET", "/v1/feeds/"+show+"/media", nil), 401)
	status(t, e.doAs("", "PUT", "/v1/feeds/"+show+"/media", map[string]any{}), 401)

	t.Run("GET falls back to the defaults", func(t *testing.T) {
		rec := e.do("GET", "/v1/feeds/"+show+"/media", nil)
		status(t, rec, 200)
		want := `{"arrival":"new","play_order":"newest","speed":1,"skip_intro":0,"skip_outro":0,"keep_downloads":"latest2","skip_sponsors":true,"allow_shorts":false,"position":0,"trim_silence":"","voice_boost":""}`
		if !jsonEqual(rec.Body.String(), want) {
			t.Fatal(rec.Body.String())
		}
	})

	t.Run("PUT takes a partial update and keeps the rest", func(t *testing.T) {
		res := decode(t, e.do("PUT", "/v1/feeds/"+show+"/media", map[string]any{"arrival": "up_next", "speed": 1.5, "allow_shorts": true}))
		if res["arrival"] != "up_next" || res["speed"].(float64) != 1.5 {
			t.Fatalf("%v", res)
		}
		again := decode(t, e.do("PUT", "/v1/feeds/"+show+"/media", map[string]any{"skip_intro": 30}))
		if again["arrival"] != "up_next" || again["speed"].(float64) != 1.5 || again["allow_shorts"] != true || again["skip_intro"].(float64) != 30 || again["keep_downloads"] != "latest2" {
			t.Fatalf("%v", again)
		}
		if got := decode(t, e.do("GET", "/v1/feeds/"+show+"/media", nil)); got["arrival"] != "up_next" || got["skip_intro"].(float64) != 30 {
			t.Fatalf("%v", got)
		}
		// Unknown keys are ignored.
		status(t, e.do("PUT", "/v1/feeds/"+show+"/media", map[string]any{"colour": "red"}), 200)
	})

	t.Run("PUT keeps a show's sound options", func(t *testing.T) {
		res := decode(t, e.do("PUT", "/v1/feeds/"+show+"/media", map[string]any{"trim_silence": "on", "voice_boost": "off"}))
		if res["trim_silence"] != "on" || res["voice_boost"] != "off" {
			t.Fatalf("%v", res)
		}
		if again := decode(t, e.do("PUT", "/v1/feeds/"+show+"/media", map[string]any{"trim_silence": ""})); again["trim_silence"] != "" || again["voice_boost"] != "off" {
			t.Fatalf("%v", again)
		}
		status(t, e.do("PUT", "/v1/feeds/"+show+"/media", map[string]any{"voice_boost": "maybe"}), 400)
	})

	t.Run("PUT validates enums, ranges and types", func(t *testing.T) {
		for _, bad := range []map[string]any{
			{"arrival": "sometimes"}, {"play_order": "random"}, {"keep_downloads": "all"},
			{"speed": 0.4}, {"speed": 3.5}, {"speed": "2"},
			{"skip_intro": -1}, {"skip_outro": 601}, {"skip_intro": 1.5},
			{"skip_sponsors": 1}, {"allow_shorts": "yes"}, {"position": 1.5},
		} {
			status(t, e.do("PUT", "/v1/feeds/"+show+"/media", bad), 400)
		}
		status(t, e.do("PUT", "/v1/feeds/"+show+"/media", "not json"), 400)
		status(t, e.do("PUT", "/v1/feeds/"+show+"/media", "[]"), 400)
		status(t, e.do("PUT", "/v1/feeds/"+show+"/media", map[string]any{"speed": 3, "skip_outro": 600, "position": 4}), 200)
	})

	t.Run("another user feed is not found, and its rules stay as they were", func(t *testing.T) {
		status(t, e.do("GET", "/v1/feeds/"+otherFeed+"/media", nil), 404)
		status(t, e.do("PUT", "/v1/feeds/"+otherFeed+"/media", map[string]any{"speed": 2}), 404)
		status(t, e.do("GET", "/v1/feeds/zzzzzzzzzzzzzzz/media", nil), 404)
		status(t, e.doAs(otherToken, "GET", "/v1/feeds/"+show+"/media", nil), 404)
		status(t, e.doAs(otherToken, "PUT", "/v1/feeds/"+show+"/media", map[string]any{"speed": 2}), 404)
		if n := e.count(`SELECT COUNT(*) FROM feed_media WHERE feed_id = {:f}`, dbx.Params{"f": otherFeed}); n != 0 {
			t.Fatalf("a rules row was written for another user's feed")
		}
		if sp := decode(t, e.do("GET", "/v1/feeds/"+show+"/media", nil))["speed"].(float64); sp != 3 {
			t.Fatalf("speed %v", sp)
		}
	})

	t.Run("the first-fetch start is stored beside the rules and survives a rules update", func(t *testing.T) {
		e.setRulesStart(chanFeed, "library", "latest")
		status(t, e.do("PUT", "/v1/feeds/"+chanFeed+"/media", map[string]any{"speed": 2}), 200)
		var r []dbx.NullStringMap
		e.srv.App.DB().NewQuery(`SELECT start, arrival, speed FROM feed_media WHERE feed_id = {:f}`).Bind(dbx.Params{"f": chanFeed}).All(&r)
		if r[0]["start"].String != "latest" || r[0]["arrival"].String != "library" || r[0]["speed"].String != "2" {
			t.Fatalf("%v", r[0])
		}
	})
}

func TestMediaState(t *testing.T) {
	e := newEnv(t)
	show := e.addFeed("https://m.example/show", "show")
	chanFeed := e.addFeed("https://m.example/chan", "channel")
	n1 := e.addEntry(show, "s-new1", field("media_state", "new"))
	n2 := e.addEntry(show, "s-new2", field("media_state", "new"))
	cNew := e.addEntry(chanFeed, "c-new", field("media_state", "new"))
	other, otherToken := e.newUser()
	foreign := e.addEntryFor(other, e.addFeedFor(other, "https://m.example/o", "show"), "o-new", field("media_state", "new"))
	e.addQueueItem(e.user, "up_next", "episode", n1, 1)

	status(t, e.doAs("", "PUT", "/v1/entries/"+n1+"/media-state", map[string]any{"state": "library"}), 401)
	status(t, e.doAs("", "PUT", "/v1/entries/media-state", map[string]any{"entry_ids": []any{n1}, "state": "library"}), 401)

	t.Run("single: validated, own entries only", func(t *testing.T) {
		status(t, e.do("PUT", "/v1/entries/"+cNew+"/media-state", map[string]any{"state": "nope"}), 400)
		status(t, e.do("PUT", "/v1/entries/"+cNew+"/media-state", "not json"), 400)
		status(t, e.do("PUT", "/v1/entries/zzzzzzzzzzzzzzz/media-state", map[string]any{"state": "library"}), 404)
		status(t, e.do("PUT", "/v1/entries/"+foreign+"/media-state", map[string]any{"state": "library"}), 404)
		if e.state(foreign) != "new" {
			t.Fatal("another user's entry was changed")
		}
		rec := e.do("PUT", "/v1/entries/"+cNew+"/media-state", map[string]any{"state": "skipped"})
		status(t, rec, 200)
		if got := decode(t, rec); got["id"] != cNew || got["media_state"] != "skipped" {
			t.Fatalf("%v", got)
		}
	})

	t.Run("bulk: own entries only, played marks read and leaves the queues", func(t *testing.T) {
		rec := e.do("PUT", "/v1/entries/media-state", map[string]any{"entry_ids": []any{n1, n2, "zzzzzzzzzzzzzzz", foreign}, "state": "played"})
		status(t, rec, 200)
		if got := strs(decode(t, rec)["updated"]); !reflect.DeepEqual(got, sorted(n1, n2)) {
			t.Fatalf("updated %v", got)
		}
		var r []dbx.NullStringMap
		e.srv.App.DB().NewQuery(`SELECT media_state, status FROM entries WHERE id = {:id}`).Bind(dbx.Params{"id": n1}).All(&r)
		if r[0]["media_state"].String != "played" || r[0]["status"].String != "read" {
			t.Fatalf("%v", r[0])
		}
		if k := e.count(`SELECT COUNT(*) FROM queue_items WHERE entry_id = {:id}`, dbx.Params{"id": n1}); k != 0 {
			t.Fatal("still queued")
		}
		if e.state(foreign) != "new" {
			t.Fatal("another user's entry was changed")
		}
		// Not played: the status stays as it was.
		status(t, e.do("PUT", "/v1/entries/media-state", map[string]any{"entry_ids": []any{cNew}, "state": "library"}), 200)
		if st := e.str(`SELECT status FROM entries WHERE id = {:id}`, dbx.Params{"id": cNew}); st != "unread" {
			t.Fatal(st)
		}
	})

	t.Run("bulk validates its input", func(t *testing.T) {
		status(t, e.do("PUT", "/v1/entries/media-state", map[string]any{"entry_ids": []any{}, "state": "played"}), 400)
		status(t, e.do("PUT", "/v1/entries/media-state", map[string]any{"state": "played"}), 400)
		status(t, e.do("PUT", "/v1/entries/media-state", map[string]any{"entry_ids": []any{1, 2}, "state": "played"}), 400)
		status(t, e.do("PUT", "/v1/entries/media-state", map[string]any{"entry_ids": []any{n1}, "state": "gone"}), 400)
		too := make([]any, 501)
		for i := range too {
			too[i] = "xxxxxxxxxxxxxxx"
		}
		status(t, e.do("PUT", "/v1/entries/media-state", map[string]any{"entry_ids": too, "state": "played"}), 400)
		status(t, e.doAs(otherToken, "PUT", "/v1/entries/media-state", map[string]any{"entry_ids": []any{n1}, "state": "held"}), 200)
		if e.state(n1) != "played" {
			t.Fatal("another user changed this entry")
		}
	})

	t.Run("the held and queued states are accepted", func(t *testing.T) {
		for _, s := range []string{"new", "queued", "skipped", "library", "played", "held"} {
			status(t, e.do("PUT", "/v1/entries/"+cNew+"/media-state", map[string]any{"state": s}), 200)
		}
	})
}

func TestEnclosureProgress(t *testing.T) {
	e := newEnv(t)
	feed := e.addFeed("https://m.example/show", "show")
	entry := e.addEntry(feed, "ep")
	e.addEnclosure(entry, "https://m.example/ep.mp3", "audio/mpeg")
	enclosure := e.str(`SELECT id FROM enclosures WHERE entry_id = {:e}`, dbx.Params{"e": entry})
	_, otherToken := e.newUser()

	status(t, e.doAs("", "PUT", "/v1/enclosures/"+enclosure, map[string]any{"media_progression": 0.5}), 401)
	status(t, e.do("PUT", "/v1/enclosures/"+enclosure, map[string]any{"media_progression": 0.5}), 204)
	if p := e.str(`SELECT media_progression FROM enclosures WHERE id = {:id}`, dbx.Params{"id": enclosure}); p != "0.5" {
		t.Fatalf("progression %s", p)
	}
	status(t, e.do("PUT", "/v1/enclosures/"+enclosure, map[string]any{}), 400)
	status(t, e.do("PUT", "/v1/enclosures/"+enclosure, map[string]any{"media_progression": "half"}), 400)
	status(t, e.do("PUT", "/v1/enclosures/"+enclosure, "not json"), 400)
	status(t, e.do("PUT", "/v1/enclosures/zzzzzzzzzzzzzzz", map[string]any{"media_progression": 0.5}), 404)
	// Another user's enclosure is a 404 and stays as it was.
	status(t, e.doAs(otherToken, "PUT", "/v1/enclosures/"+enclosure, map[string]any{"media_progression": 1}), 404)
	if p := e.str(`SELECT media_progression FROM enclosures WHERE id = {:id}`, dbx.Params{"id": enclosure}); p != "0.5" {
		t.Fatalf("progression changed by another user: %s", p)
	}
}
