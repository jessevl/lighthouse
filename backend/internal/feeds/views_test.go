// @file views_test.go
// @description Saved views: create, list in order, rename, reorder (every id once), delete, and another user's view is a 404.
package feeds_test

import "testing"

func TestSavedViews(t *testing.T) {
	e := newEnv(t)
	a := decode(t, e.do("POST", "/v1/views", map[string]any{"name": "Rust this week", "query": "rust after:7d is:unread"}))
	b := decode(t, e.do("POST", "/v1/views", map[string]any{"name": "Verge", "query": "feed:verge"}))
	if a["position"] != float64(0) || b["position"] != float64(1) {
		t.Fatalf("positions %v %v", a, b)
	}
	if rec := e.do("POST", "/v1/views", map[string]any{"name": " ", "query": "x"}); rec.Code != 400 {
		t.Errorf("empty name %d", rec.Code)
	}
	aid, bid := a["id"].(string), b["id"].(string)
	if rec := e.do("PUT", "/v1/views/"+aid, map[string]any{"name": "Rust"}); rec.Code != 200 {
		t.Errorf("rename %d", rec.Code)
	}
	if rec := e.do("PUT", "/v1/views/order", map[string]any{"ids": []string{aid}}); rec.Code != 400 {
		t.Errorf("partial order %d", rec.Code)
	}
	list := decodeList(t, e.do("PUT", "/v1/views/order", map[string]any{"ids": []string{bid, aid}}))
	if len(list) != 2 || list[0]["id"] != bid || list[1]["name"] != "Rust" {
		t.Errorf("order %v", list)
	}
	_, other := e.newUser()
	if rec := e.doAs(other, "DELETE", "/v1/views/"+aid, nil); rec.Code != 404 {
		t.Errorf("other user %d", rec.Code)
	}
	if rec := e.doAs(other, "PUT", "/v1/views/"+aid, map[string]any{"name": "x"}); rec.Code != 404 {
		t.Errorf("other user put %d", rec.Code)
	}
	if rec := e.do("DELETE", "/v1/views/"+aid, nil); rec.Code != 204 {
		t.Errorf("delete %d", rec.Code)
	}
	if got := decodeList(t, e.do("GET", "/v1/views", nil)); len(got) != 1 {
		t.Errorf("after delete %v", got)
	}
}
