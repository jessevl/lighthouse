// @file routes_highlights_test.go
// @description Tests the story highlight routes: create (with a client id, idempotent), list, update (colour, note, re-anchor), delete, the Commonplace listing with the story's details, the 404 for another user's entry, and that retention keeps a story that has a highlight.
// Used by: go test.
package feeds_test

import (
	"net/http"
	"testing"

	"ganigeorgiev.com/pocketbase/dbx"
)

func TestEntryHighlightsLifecycle(t *testing.T) {
	e := newEnv(t)
	_, ids := seedEntries(e)
	base := "/v1/entries/" + ids[0] + "/highlights"

	if r := e.do("POST", base, map[string]any{"text": "", "start": 1, "end": 2}); r.Code != http.StatusBadRequest {
		t.Fatalf("empty text: %d", r.Code)
	}
	r := e.do("POST", base, map[string]any{"text": "First entry", "start": 0, "end": 11, "paragraph": 0, "color": "green", "id": "abcdefghij12345"})
	if r.Code != http.StatusCreated {
		t.Fatalf("create: %d %s", r.Code, r.Body.String())
	}
	h := decode(t, r)
	if h["id"] != "abcdefghij12345" || h["color"] != "green" || h["entry_id"] != ids[0] {
		t.Fatalf("created %v", h)
	}
	// Sending the same id again (a retried offline queue) returns the stored one.
	if r := e.do("POST", base, map[string]any{"text": "First entry", "start": 0, "end": 11, "id": "abcdefghij12345"}); r.Code != http.StatusOK {
		t.Errorf("repeat: %d", r.Code)
	}
	if n := len(decodeList(t, e.do("GET", base, nil))); n != 1 {
		t.Errorf("list has %d", n)
	}

	put := e.do("PUT", base+"/abcdefghij12345", map[string]any{"note": "Check this", "color": "blue", "start": 3, "end": 14, "paragraph": 1})
	u := decode(t, put)
	if put.Code != 200 || u["note"] != "Check this" || u["color"] != "blue" || u["start"] != float64(3) || u["paragraph"] != float64(1) {
		t.Fatalf("update: %d %v", put.Code, u)
	}

	all := decodeList(t, e.do("GET", "/v1/highlights", nil))
	if len(all) != 1 || all[0]["entry_title"] != "Test Entry One" || all[0]["entry_author"] != "Alice" || all[0]["entry_url"] != "https://example.com/entry-1" || all[0]["feed_title"] == nil {
		t.Fatalf("commonplace %v", all)
	}

	if r := e.do("DELETE", base+"/abcdefghij12345", nil); r.Code != 200 {
		t.Errorf("delete: %d", r.Code)
	}
	if n := len(decodeList(t, e.do("GET", base, nil))); n != 0 {
		t.Errorf("after delete %d", n)
	}
}

func TestEntryHighlightsAreUserScoped(t *testing.T) {
	e := newEnv(t)
	_, ids := seedEntries(e)
	r := e.do("POST", "/v1/entries/"+ids[0]+"/highlights", map[string]any{"text": "Mine", "start": 0, "end": 4, "id": "mineminemine123"})
	if r.Code != http.StatusCreated {
		t.Fatal(r.Code)
	}
	_, other := e.newUser()
	if c := e.doAs(other, "GET", "/v1/entries/"+ids[0]+"/highlights", nil).Code; c != http.StatusNotFound {
		t.Errorf("list of another user's entry: %d", c)
	}
	if c := e.doAs(other, "POST", "/v1/entries/"+ids[0]+"/highlights", map[string]any{"text": "x", "start": 0, "end": 1}).Code; c != http.StatusNotFound {
		t.Errorf("create on another user's entry: %d", c)
	}
	if c := e.doAs(other, "DELETE", "/v1/entries/"+ids[0]+"/highlights/mineminemine123", nil).Code; c != http.StatusNotFound {
		t.Errorf("delete of another user's highlight: %d", c)
	}
	if n := len(decodeList(t, e.doAs(other, "GET", "/v1/highlights", nil))); n != 0 {
		t.Errorf("the other user sees %d", n)
	}
}

func TestRetentionKeepsStoriesWithHighlights(t *testing.T) {
	e := newEnv(t)
	id := e.addFeed("https://r.example/feed.xml")
	kept := e.addEntry(id, "old-highlighted", daysAgo(400))
	gone := e.addEntry(id, "old-plain", daysAgo(400))
	if r := e.do("POST", "/v1/entries/"+kept+"/highlights", map[string]any{"text": "keep me", "start": 0, "end": 7}); r.Code != http.StatusCreated {
		t.Fatal(r.Code)
	}
	e.svc.RunRetentionCleanup()
	if e.count(`SELECT COUNT(*) FROM entries WHERE id = {:i}`, dbx.Params{"i": kept}) != 1 {
		t.Error("a story with a highlight was pruned")
	}
	if e.count(`SELECT COUNT(*) FROM entries WHERE id = {:i}`, dbx.Params{"i": gone}) != 0 {
		t.Error("a plain old story was kept")
	}
}
