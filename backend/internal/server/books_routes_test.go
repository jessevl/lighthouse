// @file books_routes_test.go
// @description Tests /v1/books through the real router (the contract is docs/api/books.md): upload and its limits, the shapes (URLs, never server paths), user scoping on every route, files and covers behind sign-in, progress, highlights, the module switch and the cover backfill.
package server_test

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"mime/multipart"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"lighthouse/internal/books"
	"lighthouse/internal/settings"
	"lighthouse/internal/testutil"
)

func epubZip(t *testing.T, title string, cover []byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	add := func(name string, data []byte) {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		w.Write(data)
	}
	add("mimetype", []byte("application/epub+zip"))
	add("META-INF/container.xml", []byte(`<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`))
	add("OEBPS/content.opf", []byte(`<package><metadata xmlns:dc="x"><dc:title>`+title+`</dc:title><dc:creator>Ada</dc:creator><dc:subject>Fiction</dc:subject></metadata>
<manifest><item id="cover-img" href="cover.png" media-type="image/png" properties="cover-image"/></manifest></package>`))
	if cover != nil {
		add("OEBPS/cover.png", cover)
	}
	zw.Close()
	return buf.Bytes()
}

func pngBytes(w, h int) []byte {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.NRGBA{30, 90, 200, 255})
		}
	}
	var b bytes.Buffer
	png.Encode(&b, img)
	return b.Bytes()
}

func (a *actors) upload(token, filename string, data []byte) *httptest.ResponseRecorder {
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	if filename != "" {
		fw, _ := mw.CreateFormFile("file", filename)
		fw.Write(data)
	}
	mw.Close()
	return a.s.Do(testutil.Request{Method: "POST", URL: "/v1/books", Token: token, Body: body.String(),
		Headers: map[string]string{"Content-Type": mw.FormDataContentType()}})
}

func (a *actors) addBook(t *testing.T, token, title string) map[string]any {
	t.Helper()
	rec := a.upload(token, title+".epub", epubZip(t, title, pngBytes(40, 60)))
	if rec.Code != 201 {
		t.Fatalf("upload: %d %s", rec.Code, rec.Body)
	}
	return decode(t, rec)
}

func TestUploadStoresTheBookAndReturnsURLsNotPaths(t *testing.T) {
	a := newActors(t)
	rec := a.upload(a.user, "my book.epub", epubZip(t, "A Test Book", pngBytes(40, 60)))
	if rec.Code != 201 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	b := decode(t, rec)
	id := b["id"].(string)
	if len(id) != 15 || b["user_id"] != a.userRec.Id || b["title"] != "A Test Book" || b["author"] != "Ada" {
		t.Fatalf("book = %v", b)
	}
	if b["cover_path"] != "/v1/books/"+id+"/cover" || b["epub_path"] != "/v1/books/"+id+"/file" {
		t.Fatalf("paths are not URLs: %v %v", b["cover_path"], b["epub_path"])
	}
	if strings.Contains(rec.Body.String(), a.dataDir) {
		t.Fatalf("a server path leaked: %s", rec.Body)
	}
	if b["reading_progress"] != nil || b["tags"].([]any)[0] != "Fiction" || len(b["metadata"].(map[string]any)) != 0 {
		t.Fatalf("book = %v", b)
	}
	if b["file_size"].(float64) <= 0 || b["created_at"] == "" || b["updated_at"] == "" {
		t.Fatalf("book = %v", b)
	}

	// The collection stores paths relative to DATA_DIR; the files are under books/<user>.
	rec2, err := a.s.App.FindRecordById("books", id)
	if err != nil {
		t.Fatal(err)
	}
	if rec2.GetString("epub_path") != "books/"+a.userRec.Id+"/"+id+".epub" || rec2.GetString("cover_path") != "books/"+a.userRec.Id+"/covers/"+id+".jpg" {
		t.Fatalf("stored %q %q", rec2.GetString("epub_path"), rec2.GetString("cover_path"))
	}
	for _, rel := range []string{rec2.GetString("epub_path"), rec2.GetString("cover_path")} {
		if _, err := os.Stat(filepath.Join(a.dataDir, filepath.FromSlash(rel))); err != nil {
			t.Errorf("missing file %s: %v", rel, err)
		}
	}
	if entries, _ := os.ReadDir(filepath.Join(a.dataDir, "books", a.userRec.Id)); len(entries) != 2 { // the epub and covers/
		t.Errorf("leftovers in the books directory: %v", entries)
	}
}

func TestUploadRules(t *testing.T) {
	a := newActors(t)
	check := func(name string, rec *httptest.ResponseRecorder, code int, msg string) {
		t.Helper()
		if rec.Code != code || decode(t, rec)["error_message"] != msg {
			t.Errorf("%s: %d %s", name, rec.Code, rec.Body)
		}
	}
	check("json body", a.do("POST", "/v1/books", a.user, `{}`), 400, "Expected multipart/form-data with an EPUB file")
	check("no file", a.upload(a.user, "", nil), 400, "Missing file in form data")
	check("not epub", a.upload(a.user, "book.pdf", []byte("x")), 400, "Only EPUB files are supported")
	check("anonymous", a.upload("", "b.epub", []byte("x")), 401, "Access Unauthorized")

	// 100 MB limit.
	big := make([]byte, books.MaxUploadBytes+1)
	check("too large", a.upload(a.user, "big.epub", big), 400, "File too large (max 100MB)")
	if n, _ := a.s.App.CountRecords("books"); n != 0 {
		t.Errorf("%d books after refused uploads", n)
	}
	// The folder holds only the files marker (the kit's filesguard), written at serve time.
	if entries, _ := os.ReadDir(filepath.Join(a.dataDir, "books")); len(entries) != 1 || entries[0].Name() != ".lighthouse-files" {
		t.Errorf("files after refused uploads: %v", entries)
	}
}

func TestUploadOfAMalformedEPUBStillLandsTitledAfterTheFile(t *testing.T) {
	a := newActors(t)
	rec := a.upload(a.user, "Not Really.EPUB", []byte("this is not a zip"))
	if rec.Code != 201 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	b := decode(t, rec)
	if b["title"] != "Not Really" || b["author"] != "" || b["cover_path"] != "" || len(b["tags"].([]any)) != 0 {
		t.Fatalf("book = %v", b)
	}
	if rec := a.do("GET", "/v1/books/"+b["id"].(string)+"/cover", a.user, ""); rec.Code != 404 || decode(t, rec)["error_message"] != "Cover not found" {
		t.Fatalf("cover: %d %s", rec.Code, rec.Body)
	}
}

func TestEveryRouteIsRefusedWhileTheModuleIsOff(t *testing.T) {
	a := newActors(t)
	b := a.addBook(t, a.user, "On")
	id := b["id"].(string)
	a.do("PUT", "/v1/settings/modules.books.enabled", a.admin, `{"value": false}`)
	for _, c := range [][2]string{
		{"GET", "/v1/books"}, {"POST", "/v1/books"}, {"GET", "/v1/books/" + id}, {"PUT", "/v1/books/" + id}, {"DELETE", "/v1/books/" + id},
		{"GET", "/v1/books/" + id + "/file"}, {"GET", "/v1/books/" + id + "/cover"},
		{"GET", "/v1/books/" + id + "/progress"}, {"PUT", "/v1/books/" + id + "/progress"},
		{"GET", "/v1/books/" + id + "/highlights"}, {"POST", "/v1/books/" + id + "/highlights"},
		{"PUT", "/v1/books/" + id + "/highlights/x"}, {"DELETE", "/v1/books/" + id + "/highlights/x"},
		{"GET", "/v1/books/" + id + "/bookmarks"}, {"POST", "/v1/books/" + id + "/bookmarks"}, {"DELETE", "/v1/books/" + id + "/bookmarks/x"},
	} {
		rec := a.do(c[0], c[1], a.user, `{}`)
		if rec.Code != 403 || decode(t, rec)["error_message"] != "Books module is not enabled" {
			t.Errorf("%s %s: %d %s", c[0], c[1], rec.Code, rec.Body)
		}
	}
	a.do("PUT", "/v1/settings/modules.books.enabled", a.admin, `{"value": true}`)
	if rec := a.do("GET", "/v1/books/"+id, a.user, ""); rec.Code != 200 {
		t.Fatalf("after turning it on: %d", rec.Code)
	}
}

func TestListPaginationSearchAndProgress(t *testing.T) {
	a := newActors(t)
	ids := map[string]string{}
	for _, title := range []string{"Alpha", "Beta", "100% Pure_Gold", "Gamma"} {
		ids[title] = a.addBook(t, a.user, title)["id"].(string)
	}
	a.addBook(t, a.admin, "Alpha of the admin")

	// Order is the newest change first; make it explicit.
	for i, title := range []string{"Alpha", "Beta", "100% Pure_Gold", "Gamma"} {
		a.s.App.DB().NewQuery(`UPDATE books SET updated_at = {:t} WHERE id = {:id}`).Bind(map[string]any{"t": "2026-01-0" + string(rune('1'+i)) + " 00:00:00", "id": ids[title]}).Execute()
	}
	list := decode(t, a.do("GET", "/v1/books", a.user, ""))
	got := list["books"].([]any)
	if list["total"] != float64(4) || list["matched"] != float64(4) || len(got) != 4 || got[0].(map[string]any)["title"] != "Gamma" || got[3].(map[string]any)["title"] != "Alpha" {
		t.Fatalf("list = %v", list)
	}
	if page := decode(t, a.do("GET", "/v1/books?limit=2&offset=1", a.user, "")); page["total"] != float64(4) || len(page["books"].([]any)) != 2 || page["books"].([]any)[0].(map[string]any)["title"] != "100% Pure_Gold" {
		t.Fatalf("page = %v", page)
	}
	if page := decode(t, a.do("GET", "/v1/books?limit=banana&offset=-4", a.user, "")); len(page["books"].([]any)) != 4 {
		t.Fatalf("bad numbers: %v", page)
	}
	// `total` counts the whole library even for a search and `matched` what it found; % and _ are literal.
	s := decode(t, a.do("GET", "/v1/books?search=alp", a.user, ""))
	if len(s["books"].([]any)) != 1 || s["total"] != float64(4) || s["matched"] != float64(1) {
		t.Fatalf("search = %v", s)
	}
	if s := decode(t, a.do("GET", "/v1/books?search="+"100%25+Pure_", a.user, "")); len(s["books"].([]any)) != 1 {
		t.Fatalf("literal wildcard search = %v", s)
	}
	if s := decode(t, a.do("GET", "/v1/books?search=%25", a.user, "")); len(s["books"].([]any)) != 1 {
		t.Fatalf("a bare %% matched everything: %v", s)
	}
	if s := decode(t, a.do("GET", "/v1/books?search=Ada", a.user, "")); len(s["books"].([]any)) != 4 {
		t.Fatalf("author search = %v", s) // every fixture book is by Ada
	}

	// Progress rides on the list, not on the single book.
	a.do("PUT", "/v1/books/"+ids["Beta"]+"/progress", a.user, `{"cfi":"epubcfi(/6/4)","percentage":0.5,"chapter":"Two"}`)
	for _, bk := range decode(t, a.do("GET", "/v1/books", a.user, ""))["books"].([]any) {
		b := bk.(map[string]any)
		if b["title"] == "Beta" {
			p := b["reading_progress"].(map[string]any)
			if p["cfi"] != "epubcfi(/6/4)" || p["percentage"] != 0.5 || p["chapter"] != "Two" || p["updated_at"] == "" {
				t.Fatalf("progress = %v", p)
			}
		} else if b["reading_progress"] != nil {
			t.Fatalf("%v has progress", b["title"])
		}
	}
	if one := decode(t, a.do("GET", "/v1/books/"+ids["Beta"], a.user, "")); one["reading_progress"] != nil {
		t.Fatalf("single book carries progress: %v", one)
	}
}

func TestEveryRouteIsScopedToTheSignedInUser(t *testing.T) {
	a := newActors(t)
	b := a.addBook(t, a.user, "Mine")
	id := b["id"].(string)
	hl := decode(t, a.do("POST", "/v1/books/"+id+"/highlights", a.user, `{"cfi_range":"c","text":"t"}`))["id"].(string)
	bm := decode(t, a.do("POST", "/v1/books/"+id+"/bookmarks", a.user, `{"cfi":"c"}`))["id"].(string)

	for _, c := range [][3]string{
		{"GET", "/v1/books/" + id, ""}, {"PUT", "/v1/books/" + id, `{"title":"x"}`}, {"DELETE", "/v1/books/" + id, ""},
		{"GET", "/v1/books/" + id + "/file", ""}, {"GET", "/v1/books/" + id + "/cover", ""},
		{"GET", "/v1/books/" + id + "/progress", ""}, {"PUT", "/v1/books/" + id + "/progress", `{"percentage":1}`},
		{"GET", "/v1/books/" + id + "/highlights", ""}, {"POST", "/v1/books/" + id + "/highlights", `{"cfi_range":"c","text":"t"}`},
		{"PUT", "/v1/books/" + id + "/highlights/" + hl, `{"note":"x"}`}, {"DELETE", "/v1/books/" + id + "/highlights/" + hl, ""},
		{"GET", "/v1/books/" + id + "/bookmarks", ""}, {"POST", "/v1/books/" + id + "/bookmarks", `{"cfi":"c"}`},
		{"DELETE", "/v1/books/" + id + "/bookmarks/" + bm, ""},
	} {
		rec := a.do(c[0], c[1], a.admin, c[2])
		if rec.Code != 404 {
			t.Errorf("%s %s as another user: %d %s", c[0], c[1], rec.Code, rec.Body)
		}
	}
	if list := decode(t, a.do("GET", "/v1/books", a.admin, "")); list["total"] != float64(0) {
		t.Fatalf("another user's list: %v", list)
	}
	// Nothing was changed by the refused calls.
	if one := decode(t, a.do("GET", "/v1/books/"+id, a.user, "")); one["title"] != "Mine" {
		t.Fatalf("book = %v", one)
	}
	if hls := a.do("GET", "/v1/books/"+id+"/highlights", a.user, ""); !strings.Contains(hls.Body.String(), hl) {
		t.Fatal("highlight gone")
	}
	// A highlight is reached through its own book only.
	other := a.addBook(t, a.user, "Other")["id"].(string)
	if rec := a.do("PUT", "/v1/books/"+other+"/highlights/"+hl, a.user, `{"note":"x"}`); rec.Code != 404 {
		t.Fatalf("highlight through another book: %d", rec.Code)
	}
	if rec := a.do("GET", "/v1/books/nonexistent1234", a.user, ""); rec.Code != 404 || decode(t, rec)["error_message"] != "Book not found" {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
}

func TestFileAndCoverAreServedWithTheirHeadersBehindSignIn(t *testing.T) {
	a := newActors(t)
	epub := epubZip(t, "Héllo: \"World\"/ 日本", pngBytes(2048, 1024))
	rec := a.upload(a.user, "x.epub", epub)
	id := decode(t, rec)["id"].(string)

	if rec := a.do("GET", "/v1/books/"+id+"/file", "", ""); rec.Code != 401 {
		t.Fatalf("anonymous file: %d", rec.Code)
	}
	f := a.do("GET", "/v1/books/"+id+"/file", a.user, "")
	if f.Code != 200 || !bytes.Equal(f.Body.Bytes(), epub) {
		t.Fatalf("file: %d, %d bytes", f.Code, f.Body.Len())
	}
	h := f.Header()
	if h.Get("Content-Type") != "application/epub+zip" || h.Get("Cache-Control") != "private, max-age=86400" ||
		h.Get("Content-Disposition") != `inline; filename="H-llo- -World-- --.epub"` {
		t.Fatalf("headers = %v", h)
	}
	// Range requests work (the reader streams large books).
	r := a.s.Do(testutil.Request{Method: "GET", URL: "/v1/books/" + id + "/file", Token: a.user, Headers: map[string]string{"Range": "bytes=0-3"}})
	if r.Code != 206 || !bytes.Equal(r.Body.Bytes(), epub[:4]) {
		t.Fatalf("range: %d %q", r.Code, r.Body.Bytes())
	}

	c := a.do("GET", "/v1/books/"+id+"/cover", a.user, "")
	if c.Code != 200 || c.Header().Get("Content-Type") != "image/jpeg" || c.Header().Get("Cache-Control") != "no-cache" {
		t.Fatalf("cover: %d %v", c.Code, c.Header())
	}
	img, _, err := image.DecodeConfig(bytes.NewReader(c.Body.Bytes()))
	if err != nil || img.Width != 1024 || img.Height != 512 {
		t.Fatalf("cover image %+v %v", img, err)
	}
}

func TestStoredPathsAreConfinedToTheUsersBooksDirectory(t *testing.T) {
	a := newActors(t)
	id := a.addBook(t, a.user, "Confined")["id"].(string)
	secret := filepath.Join(a.dataDir, "secret.txt")
	os.WriteFile(secret, []byte("do not serve"), 0o644)
	for _, evil := range []string{"../secret.txt", "books/../secret.txt", secret, "books/" + a.adminRec.Id + "/x.epub", "/etc/passwd"} {
		a.s.App.DB().NewQuery(`UPDATE books SET epub_path = {:p}, cover_path = {:p} WHERE id = {:id}`).Bind(map[string]any{"p": evil, "id": id}).Execute()
		for _, kind := range []string{"file", "cover"} {
			if rec := a.do("GET", "/v1/books/"+id+"/"+kind, a.user, ""); rec.Code != 404 || strings.Contains(rec.Body.String(), "do not serve") {
				t.Errorf("%s with path %q: %d", kind, evil, rec.Code)
			}
		}
	}
	// Deleting such a row removes only the row.
	a.s.App.DB().NewQuery(`UPDATE books SET epub_path = '../secret.txt' WHERE id = {:id}`).Bind(map[string]any{"id": id}).Execute()
	if rec := a.do("DELETE", "/v1/books/"+id, a.user, ""); rec.Code != 200 {
		t.Fatal(rec.Code)
	}
	if _, err := os.Stat(secret); err != nil {
		t.Fatal("a delete removed a file outside the books directory")
	}
}

func TestUpdateRules(t *testing.T) {
	a := newActors(t)
	id := a.addBook(t, a.user, "Old title")["id"].(string)
	a.s.App.DB().NewQuery(`UPDATE books SET updated_at = '2000-01-01 00:00:00' WHERE id = {:id}`).Bind(map[string]any{"id": id}).Execute()

	for _, body := range []string{`{}`, `{"title":"   "}`, `{"title": 5}`, `{"author": null}`} {
		if rec := a.do("PUT", "/v1/books/"+id, a.user, body); rec.Code != 400 || decode(t, rec)["error_message"] != "No fields to update" {
			t.Errorf("%s: %d %s", body, rec.Code, rec.Body)
		}
	}
	if rec := a.do("PUT", "/v1/books/"+id, a.user, `nope`); rec.Code != 400 {
		t.Errorf("bad json: %d", rec.Code)
	}
	rec := a.do("PUT", "/v1/books/"+id, a.user, `{"title":"  New title ","author":" Grace "}`)
	b := decode(t, rec)
	if rec.Code != 200 || b["title"] != "New title" || b["author"] != "Grace" || b["updated_at"] == "2000-01-01 00:00:00" {
		t.Fatalf("%d %v", rec.Code, b)
	}
	// An empty author is allowed and clears it; a blank title is ignored beside it.
	b = decode(t, a.do("PUT", "/v1/books/"+id, a.user, `{"title":"","author":""}`))
	if b["title"] != "New title" || b["author"] != "" {
		t.Fatalf("%v", b)
	}
}

func TestDeleteRemovesRecordFilesAndEverythingAttached(t *testing.T) {
	a := newActors(t)
	id := a.addBook(t, a.user, "Doomed")["id"].(string)
	a.do("PUT", "/v1/books/"+id+"/progress", a.user, `{"percentage":0.2}`)
	a.do("POST", "/v1/books/"+id+"/highlights", a.user, `{"cfi_range":"c","text":"t"}`)
	rec, _ := a.s.App.FindRecordById("books", id)
	epub := filepath.Join(a.dataDir, filepath.FromSlash(rec.GetString("epub_path")))
	cover := filepath.Join(a.dataDir, filepath.FromSlash(rec.GetString("cover_path")))

	r := a.do("DELETE", "/v1/books/"+id, a.user, "")
	if r.Code != 200 || decode(t, r)["ok"] != true {
		t.Fatalf("%d %s", r.Code, r.Body)
	}
	for _, p := range []string{epub, cover} {
		if _, err := os.Stat(p); !os.IsNotExist(err) {
			t.Errorf("%s still there", p)
		}
	}
	for _, col := range []string{"books", "book_progress", "book_highlights"} {
		if n, _ := a.s.App.CountRecords(col); n != 0 {
			t.Errorf("%s has %d rows left", col, n)
		}
	}
	if rec := a.do("GET", "/v1/books/"+id, a.user, ""); rec.Code != 404 {
		t.Fatalf("after delete: %d", rec.Code)
	}
}

func TestProgress(t *testing.T) {
	a := newActors(t)
	id := a.addBook(t, a.user, "P")["id"].(string)
	url := "/v1/books/" + id + "/progress"

	first := decode(t, a.do("GET", url, a.user, ""))
	if first["cfi"] != "" || first["percentage"] != float64(0) || first["chapter"] != "" || first["updated_at"] != nil {
		t.Fatalf("before the first save: %v", first)
	}
	if rec := a.do("PUT", url, a.user, `{"cfi":"epubcfi(/6/2)","percentage":0.3,"chapter":"One"}`); rec.Code != 200 || decode(t, rec)["ok"] != true {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	// Fields left out keep their value; wrong types count as left out.
	a.do("PUT", url, a.user, `{"percentage":0.4,"cfi":7,"chapter":null}`)
	p := decode(t, a.do("GET", url, a.user, ""))
	if p["cfi"] != "epubcfi(/6/2)" || p["percentage"] != 0.4 || p["chapter"] != "One" || p["updated_at"] == nil {
		t.Fatalf("after second save: %v", p)
	}
	for in, want := range map[string]float64{"0.995": 1, "0.994": 0.994, "1.7": 1, "-3": 0, "1": 1} {
		a.do("PUT", url, a.user, `{"percentage":`+in+`}`)
		if got := decode(t, a.do("GET", url, a.user, ""))["percentage"]; got != want {
			t.Errorf("percentage %s stored as %v, want %v", in, got, want)
		}
	}
	if n, _ := a.s.App.CountRecords("book_progress"); n != 1 {
		t.Errorf("%d progress rows for one (user, book)", n)
	}
	if rec := a.do("PUT", url, a.user, `nope`); rec.Code != 400 {
		t.Errorf("bad json: %d", rec.Code)
	}
}

func TestHighlights(t *testing.T) {
	a := newActors(t)
	id := a.addBook(t, a.user, "H")["id"].(string)
	url := "/v1/books/" + id + "/highlights"

	if rec := a.do("POST", url, a.user, `{"cfi_range":"c"}`); rec.Code != 400 || decode(t, rec)["error_message"] != "cfi_range and text are required" {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	rec := a.do("POST", url, a.user, `{"cfi_range":"epubcfi(/6/2,/1:0,/1:5)","text":"first"}`)
	h1 := decode(t, rec)
	if rec.Code != 201 || h1["color"] != "yellow" || h1["note"] != "" || h1["book_id"] != id || h1["text"] != "first" || h1["created_at"] == "" || len(h1["id"].(string)) != 15 {
		t.Fatalf("%d %v", rec.Code, h1)
	}
	h2 := decode(t, a.do("POST", url, a.user, `{"cfi_range":"c2","text":"second","note":"n","color":"green"}`))
	if h2["color"] != "green" || h2["note"] != "n" {
		t.Fatalf("%v", h2)
	}
	list := decode2(t, a.do("GET", url, a.user, ""))
	if len(list) != 2 || list[0].(map[string]any)["text"] != "second" {
		t.Fatalf("newest first: %v", list)
	}

	hid := h1["id"].(string)
	up := decode(t, a.do("PUT", url+"/"+hid, a.user, `{"note":"changed","color":"pink"}`))
	if up["note"] != "changed" || up["color"] != "pink" || up["text"] != "first" {
		t.Fatalf("%v", up)
	}
	if up := decode(t, a.do("PUT", url+"/"+hid, a.user, `{"note":"only note"}`)); up["note"] != "only note" || up["color"] != "pink" {
		t.Fatalf("%v", up)
	}
	if rec := a.do("DELETE", url+"/"+hid, a.user, ""); rec.Code != 200 || decode(t, rec)["ok"] != true {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if rec := a.do("DELETE", url+"/"+hid, a.user, ""); rec.Code != 404 || decode(t, rec)["error_message"] != "Highlight not found" {
		t.Fatalf("second delete: %d %s", rec.Code, rec.Body)
	}
	if list := decode2(t, a.do("GET", url, a.user, "")); len(list) != 1 {
		t.Fatalf("%v", list)
	}
	empty := a.addBook(t, a.user, "Empty")["id"].(string)
	if rec := a.do("GET", "/v1/books/"+empty+"/highlights", a.user, ""); rec.Body.String() != "[]\n" && rec.Body.String() != "[]" {
		t.Fatalf("empty list is %q, want []", rec.Body)
	}
}

func decode2(t *testing.T, rec *httptest.ResponseRecorder) []any {
	t.Helper()
	var out []any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("not a JSON array (%d): %q", rec.Code, rec.Body.String())
	}
	return out
}

func TestBackfillUpgradesSmallerCoversOnceAndNeverDowngrades(t *testing.T) {
	a := newActors(t)
	svc := settings.New(a.s.App, "test-secret")
	// The server's own start-up run already set the flag on the empty library; reset it for this test.
	a.s.App.DB().NewQuery(`DELETE FROM settings WHERE key = 'books.covers_backfilled_v1'`).Execute()

	small := a.addBook(t, a.user, "Small")["id"].(string)
	a.s.App.DB().NewQuery(`UPDATE books SET cover_path = '' WHERE id = {:id}`).Bind(map[string]any{"id": small}).Execute()
	rec, _ := a.s.App.FindRecordById("books", small)
	os.Remove(filepath.Join(a.dataDir, "books", a.userRec.Id, "covers", small+".jpg"))

	// A book whose stored cover is already larger than the embedded one.
	big := a.addBook(t, a.user, "Big")["id"].(string)
	bigRec, _ := a.s.App.FindRecordById("books", big)
	bigPath := filepath.Join(a.dataDir, filepath.FromSlash(bigRec.GetString("cover_path")))
	os.WriteFile(bigPath, pngBytes(500, 500), 0o644)

	n, err := books.BackfillCovers(a.s.App, a.dataDir, svc)
	if err != nil || n != 1 {
		t.Fatalf("upgraded %d, %v", n, err)
	}
	rec, _ = a.s.App.FindRecordById("books", small)
	if rec.GetString("cover_path") != "books/"+a.userRec.Id+"/covers/"+small+".jpg" {
		t.Fatalf("cover_path = %q", rec.GetString("cover_path"))
	}
	if c := a.do("GET", "/v1/books/"+small+"/cover", a.user, ""); c.Code != 200 {
		t.Fatalf("cover after backfill: %d", c.Code)
	}
	if data, _ := os.ReadFile(bigPath); !bytes.Equal(data, pngBytes(500, 500)) {
		t.Fatal("a larger cover was replaced by a smaller one")
	}
	if !svc.Bool("books.covers_backfilled_v1", false) {
		t.Fatal("flag not set")
	}
	if n, _ := books.BackfillCovers(a.s.App, a.dataDir, svc); n != 0 {
		t.Fatalf("second run upgraded %d", n)
	}
}
