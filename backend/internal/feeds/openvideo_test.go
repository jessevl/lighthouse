// @file openvideo_test.go
// @description Opening a video found by search: it is stored once under a quiet source (disabled, hidden), validated, user-scoped, and following its channel afterwards turns the quiet source into the followed feed with the video kept.
package feeds_test

import (
	"ganigeorgiev.com/pocketbase/dbx"
	"testing"
)

const openCh = "UCchalkandstring00000000"

func openBody() map[string]any {
	return map[string]any{"video_id": "knotsvideo1", "title": "Knots", "channel_id": openCh, "channel_title": "Chalk and String", "duration": 592, "thumbnail": "https://i.ytimg.com/vi/knotsvideo1/hq720.jpg"}
}

func TestOpenVideoStoresOnceUnderAQuietSource(t *testing.T) {
	e := newEnv(t)
	rec := e.do("POST", "/v1/youtube/open", openBody())
	status(t, rec, 200)
	first := decode(t, rec)
	again := decode(t, e.do("POST", "/v1/youtube/open", openBody()))
	if first["id"] == "" || first["id"] != again["id"] {
		t.Fatalf("one entry: %v %v", first["id"], again["id"])
	}
	if first["media_state"] != "library" || first["url"] != "https://www.youtube.com/watch?v=knotsvideo1" {
		t.Errorf("entry %v", first)
	}
	if n := e.count(`SELECT COUNT(*) FROM feeds WHERE source_type = 'opened' AND disabled = 1 AND kind = 'channel'`); n != 1 {
		t.Errorf("quiet sources: %d", n)
	}
	status(t, e.do("POST", "/v1/youtube/open", map[string]any{"video_id": "x", "title": "t", "channel_id": openCh}), 400)
	status(t, e.do("POST", "/v1/youtube/open", map[string]any{"video_id": "knotsvideo1", "title": "t", "channel_id": "nope"}), 400)

	// Another user cannot read it.
	_, other := e.newUser()
	status(t, e.doAs(other, "GET", "/v1/entries/"+first["id"].(string), nil), 404)
}

func TestFollowingTheChannelAdoptsTheQuietSource(t *testing.T) {
	e := newEnv(t)
	entry := decode(t, e.do("POST", "/v1/youtube/open", openBody()))
	rec := e.do("POST", "/v1/feeds", map[string]any{"feed_url": "https://www.youtube.com/feeds/videos.xml?channel_id=" + openCh, "kind": "channel"})
	status(t, rec, 201)
	e.svc.Wait()
	if n := e.count(`SELECT COUNT(*) FROM feeds`); n != 1 {
		t.Fatalf("feeds %d", n)
	}
	if e.count(`SELECT COUNT(*) FROM feeds WHERE source_type = 'rss' AND disabled = 0`) != 1 {
		t.Error("the feed is followed now")
	}
	if e.count(`SELECT COUNT(*) FROM entries WHERE id = {:i}`, dbx.Params{"i": entry["id"].(string)}) != 1 {
		t.Error("the opened video is kept")
	}
}
