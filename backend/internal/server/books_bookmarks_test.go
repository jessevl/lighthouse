// @file books_bookmarks_test.go
// @description Tests the bookmark routes of /v1/books: add, list newest first, the same page marked twice stays one bookmark, the snippet is capped, delete, and a note on a highlight survives an update. User scoping and the module switch are covered with the other books routes.
package server_test

import (
	"strings"
	"testing"
)

func TestBookmarksAddListAndDelete(t *testing.T) {
	a := newActors(t)
	id := a.addBook(t, a.user, "Marked")["id"].(string)
	url := "/v1/books/" + id + "/bookmarks"

	if rec := a.do("POST", url, a.user, `{"chapter":"One"}`); rec.Code != 400 {
		t.Fatalf("no cfi: %d", rec.Code)
	}
	first := a.do("POST", url, a.user, `{"cfi":"epubcfi(/6/4!/4/2)","chapter":"One","snippet":"`+strings.Repeat("é", 500)+`"}`)
	if first.Code != 201 {
		t.Fatalf("add: %d %s", first.Code, first.Body)
	}
	got := decode(t, first)
	if n := len([]rune(got["snippet"].(string))); n != 300 {
		t.Fatalf("snippet cap: %d runes", n)
	}
	again := a.do("POST", url, a.user, `{"cfi":"epubcfi(/6/4!/4/2)","chapter":"One"}`)
	if again.Code != 200 || decode(t, again)["id"] != got["id"] {
		t.Fatalf("same page twice: %d %s", again.Code, again.Body)
	}
	a.do("POST", url, a.user, `{"cfi":"epubcfi(/6/6!/4/2)","chapter":"Two"}`)
	list := a.do("GET", url, a.user, "").Body.String()
	if strings.Count(list, `"cfi"`) != 2 || strings.Index(list, "Two") > strings.Index(list, "One") {
		t.Fatalf("list: %s", list)
	}
	if rec := a.do("DELETE", url+"/"+got["id"].(string), a.user, ""); rec.Code != 200 {
		t.Fatalf("delete: %d", rec.Code)
	}
	if list := a.do("GET", url, a.user, "").Body.String(); strings.Count(list, `"cfi"`) != 1 {
		t.Fatalf("after delete: %s", list)
	}
}

func TestHighlightNoteIsStoredAndEdited(t *testing.T) {
	a := newActors(t)
	id := a.addBook(t, a.user, "Noted")["id"].(string)
	hl := decode(t, a.do("POST", "/v1/books/"+id+"/highlights", a.user, `{"cfi_range":"c","text":"t","note":"first","chapter":"Loomings"}`))
	if hl["note"] != "first" {
		t.Fatalf("note on create: %v", hl)
	}
	if hl["chapter"] != "Loomings" {
		t.Fatalf("chapter on create: %v", hl)
	}
	up := decode(t, a.do("PUT", "/v1/books/"+id+"/highlights/"+hl["id"].(string), a.user, `{"note":"second"}`))
	if up["note"] != "second" || up["color"] != "yellow" || up["chapter"] != "Loomings" {
		t.Fatalf("note update: %v", up)
	}
}

// A highlight or bookmark made offline carries its own id and time, so sending it twice stores it once.
func TestOfflineMadeBooksRowsKeepTheirIDs(t *testing.T) {
	a := newActors(t)
	id := a.addBook(t, a.user, "Offline")["id"].(string)
	body := `{"cfi_range":"c","text":"t","id":"offlinehl000001","created_at":"2026-01-02T03:04:05Z"}`
	first := a.do("POST", "/v1/books/"+id+"/highlights", a.user, body)
	if first.Code != 201 || decode(t, first)["id"] != "offlinehl000001" || decode(t, first)["created_at"] != "2026-01-02 03:04:05.000Z" && !strings.HasPrefix(decode(t, first)["created_at"].(string), "2026-01-02") {
		t.Fatalf("create: %d %s", first.Code, first.Body.String())
	}
	if again := a.do("POST", "/v1/books/"+id+"/highlights", a.user, body); again.Code != 200 {
		t.Fatalf("repeat: %d", again.Code)
	}
	if list := a.do("GET", "/v1/books/"+id+"/highlights", a.user, "").Body.String(); strings.Count(list, `"cfi_range"`) != 1 {
		t.Fatalf("stored twice: %s", list)
	}
	if rec := a.do("POST", "/v1/books/"+id+"/bookmarks", a.user, `{"cfi":"x","id":"1bad"}`); rec.Code != 400 {
		t.Fatalf("bad id: %d", rec.Code)
	}
	bm := a.do("POST", "/v1/books/"+id+"/bookmarks", a.user, `{"cfi":"x","id":"offlinebm000001"}`)
	if bm.Code != 201 || decode(t, bm)["id"] != "offlinebm000001" {
		t.Fatalf("bookmark: %d %s", bm.Code, bm.Body.String())
	}
}
