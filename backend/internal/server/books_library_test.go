// @file books_library_test.go
// @description Tests the library's extras through the real router: series on upload and edit, collections (create, rename, add, remove, delete, user scoping), cover upload, the OPDS feed and its token, and the dictionary route against a stubbed Wiktionary (no network).
package server_test

import (
	"archive/zip"
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"lighthouse/internal/netguard"
	"lighthouse/internal/outside"
	"lighthouse/internal/server"
	"lighthouse/internal/testutil"
)

// seriesEpub is an EPUB with calibre series metadata.
func seriesEpub(t *testing.T, title, series, index string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	add := func(name string, data string) {
		w, _ := zw.Create(name)
		w.Write([]byte(data))
	}
	add("mimetype", "application/epub+zip")
	add("META-INF/container.xml", `<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`)
	add("OEBPS/content.opf", `<package><metadata xmlns:dc="x"><dc:title>`+title+`</dc:title><dc:creator>Ada</dc:creator><dc:language>en</dc:language>
<meta name="calibre:series" content="`+series+`"/><meta name="calibre:series_index" content="`+index+`"/></metadata><manifest/></package>`)
	zw.Close()
	return buf.Bytes()
}

func TestSeriesIsReadAtUploadAndEditable(t *testing.T) {
	a := newActors(t)
	rec := a.upload(a.user, "two.epub", seriesEpub(t, "Two", "Saga", "2"))
	if rec.Code != 201 {
		t.Fatalf("upload: %d %s", rec.Code, rec.Body)
	}
	b := decode(t, rec)
	if b["series"] != "Saga" || b["series_index"] != float64(2) {
		t.Fatalf("series: %v", b)
	}
	id := b["id"].(string)
	up := decode(t, a.do("PUT", "/v1/books/"+id, a.user, `{"series":"Saga II","series_index":3,"language":"nl"}`))
	if up["series"] != "Saga II" || up["series_index"] != float64(3) || up["language"] != "nl" {
		t.Fatalf("edit: %v", up)
	}
	if rec := a.do("PUT", "/v1/books/"+id, a.user, `{"series_index":-1}`); rec.Code != 400 {
		t.Fatalf("negative index: %d", rec.Code)
	}
	cleared := decode(t, a.do("PUT", "/v1/books/"+id, a.user, `{"series":""}`))
	if cleared["series"] != "" || cleared["series_index"] != float64(0) {
		t.Fatalf("cleared: %v", cleared)
	}
	if !strings.Contains(a.do("GET", "/v1/books", a.user, "").Body.String(), `"series"`) {
		t.Fatal("list lacks series")
	}
}

func TestCollections(t *testing.T) {
	a := newActors(t)
	book := a.addBook(t, a.user, "Shelved")["id"].(string)
	other := a.addBook(t, a.admin, "Theirs")["id"].(string)

	if rec := a.do("POST", "/v1/book-collections", a.user, `{"name":"  "}`); rec.Code != 400 {
		t.Fatalf("empty name: %d", rec.Code)
	}
	c := decode(t, a.do("POST", "/v1/book-collections", a.user, `{"name":"Summer  reads"}`))
	cid := c["id"].(string)
	if c["name"] != "Summer reads" {
		t.Fatalf("name: %v", c)
	}
	if rec := a.do("POST", "/v1/book-collections", a.user, `{"name":"summer reads"}`); rec.Code != 409 {
		t.Fatalf("duplicate: %d", rec.Code)
	}
	if rec := a.do("PUT", "/v1/book-collections/"+cid+"/books/"+book, a.user, ""); rec.Code != 200 {
		t.Fatalf("add: %d", rec.Code)
	}
	a.do("PUT", "/v1/book-collections/"+cid+"/books/"+book, a.user, "") // twice is fine
	if rec := a.do("PUT", "/v1/book-collections/"+cid+"/books/"+other, a.user, ""); rec.Code != 404 {
		t.Fatalf("another user's book: %d", rec.Code)
	}
	if rec := a.do("PUT", "/v1/book-collections/"+cid, a.admin, `{"name":"Mine"}`); rec.Code != 404 {
		t.Fatalf("another user's collection: %d", rec.Code)
	}
	list := a.do("GET", "/v1/book-collections", a.user, "").Body.String()
	if strings.Count(list, book) != 1 {
		t.Fatalf("list: %s", list)
	}
	if rec := a.do("PUT", "/v1/book-collections/"+cid, a.user, `{"name":"Winter"}`); rec.Code != 200 {
		t.Fatalf("rename: %d", rec.Code)
	}
	a.do("DELETE", "/v1/book-collections/"+cid+"/books/"+book, a.user, "")
	if list := a.do("GET", "/v1/book-collections", a.user, "").Body.String(); strings.Contains(list, book) {
		t.Fatalf("after remove: %s", list)
	}
	a.do("PUT", "/v1/book-collections/"+cid+"/books/"+book, a.user, "")
	if rec := a.do("DELETE", "/v1/book-collections/"+cid, a.user, ""); rec.Code != 200 {
		t.Fatalf("delete: %d", rec.Code)
	}
	if rec := a.do("GET", "/v1/books/"+book, a.user, ""); rec.Code != 200 {
		t.Fatalf("the book stays: %d", rec.Code)
	}
}

func (a *actors) putCover(id, token string, data []byte) *httptest.ResponseRecorder {
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	fw, _ := mw.CreateFormFile("file", "c.png")
	fw.Write(data)
	mw.Close()
	return a.s.Do(testutil.Request{Method: "PUT", URL: "/v1/books/" + id + "/cover", Token: token, Body: body.String(),
		Headers: map[string]string{"Content-Type": mw.FormDataContentType()}})
}

func TestCoverUploadReplacesTheCover(t *testing.T) {
	a := newActors(t)
	id := a.addBook(t, a.user, "Covered")["id"].(string)
	if rec := a.putCover(id, a.user, []byte("not a picture")); rec.Code != 400 {
		t.Fatalf("junk: %d", rec.Code)
	}
	if rec := a.putCover(id, a.admin, pngBytes(30, 40)); rec.Code != 404 {
		t.Fatalf("another user: %d", rec.Code)
	}
	if rec := a.putCover(id, a.user, pngBytes(30, 40)); rec.Code != 200 {
		t.Fatalf("upload: %d %s", rec.Code, rec.Body)
	}
	rec := a.do("GET", "/v1/books/"+id+"/cover", a.user, "")
	if rec.Code != 200 || rec.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("cover: %d %s", rec.Code, rec.Header().Get("Content-Type"))
	}
}

func TestOPDSFeedByToken(t *testing.T) {
	a := newActors(t)
	one := decode(t, a.upload(a.user, "one.epub", seriesEpub(t, "One", "Saga", "1")))["id"].(string)
	a.upload(a.user, "two.epub", seriesEpub(t, "Two", "Saga", "2"))
	a.addBook(t, a.admin, "Secret")

	tok := decode(t, a.do("GET", "/v1/book-opds", a.user, ""))["token"].(string)
	if len(tok) != 64 || decode(t, a.do("GET", "/v1/book-opds", a.user, ""))["token"] != tok {
		t.Fatalf("token: %q", tok)
	}
	if tok2 := decode(t, a.do("GET", "/v1/book-opds", a.admin, ""))["token"]; tok2 == tok {
		t.Fatal("two users share a token")
	}
	get := func(p string) *httptest.ResponseRecorder { return a.do("GET", "/opds/"+tok+p, "", "") }

	root := get("/")
	if root.Code != 200 || !strings.Contains(root.Header().Get("Content-Type"), "opds-catalog") || !strings.Contains(root.Body.String(), "Series") {
		t.Fatalf("root: %d %s", root.Code, root.Body)
	}
	all := get("/all").Body.String()
	if !strings.Contains(all, "One (Saga 1)") || strings.Contains(all, "Secret") || !strings.Contains(all, "application/epub+zip") {
		t.Fatalf("all: %s", all)
	}
	view := get("/series/view?name=Saga").Body.String()
	if strings.Index(view, "One (Saga 1)") > strings.Index(view, "Two (Saga 2)") || strings.Index(view, "One") < 0 {
		t.Fatalf("series view: %s", view)
	}
	if !strings.Contains(get("/series").Body.String(), "Saga") {
		t.Fatal("series list")
	}
	if rec := get("/books/" + one + "/file"); rec.Code != 200 || rec.Header().Get("Content-Type") != "application/epub+zip" {
		t.Fatalf("file: %d", rec.Code)
	}
	if rec := a.do("GET", "/opds/"+strings.Repeat("a", 64)+"/", "", ""); rec.Code != 404 {
		t.Fatalf("unknown token: %d", rec.Code)
	}
	rotated := decode(t, a.do("POST", "/v1/book-opds/rotate", a.user, ""))["token"].(string)
	if rotated == tok || get("/").Code != 404 {
		t.Fatal("the old address still works")
	}
	// Another user's book through my token is not there.
	secret := decode(t, a.do("GET", "/v1/books", a.admin, ""))["books"].([]any)[0].(map[string]any)["id"].(string)
	if rec := a.do("GET", "/opds/"+rotated+"/books/"+secret+"/file", "", ""); rec.Code != 404 {
		t.Fatalf("another user's file: %d", rec.Code)
	}
}

func TestDictionaryRoute(t *testing.T) {
	hits := 0
	wikt := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		switch r.URL.Path {
		case "/api/rest_v1/page/definition/huis":
			w.Write([]byte(`{"nl":[{"partOfSpeech":"Noun","language":"Dutch","definitions":[{"definition":"<a href=\"/x\">gebouw</a> om in te <b>wonen</b>","parsedExamples":[{"example":"Het <i>huis</i> is groot."}]}]}],"en":[{"partOfSpeech":"Noun","language":"English","definitions":[{"definition":"x"}]}]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(wikt.Close)
	g := netguard.New()
	g.AllowPrivate = func() bool { return true }
	c := outside.NewClient(g)
	c.Gap = func(string) time.Duration { return 0 }
	a := newActors(t, server.WithOutside(server.Outside{Client: c, Hosts: outside.Hosts{Wiktionary: wikt.URL}}))

	got := decode(t, a.do("GET", "/v1/dictionary/nl-NL/Huis", a.user, ""))
	part := got["parts"].([]any)[0].(map[string]any)
	sense := part["senses"].([]any)[0].(map[string]any)
	if part["part_of_speech"] != "noun" || sense["definition"] != "gebouw om in te wonen" || sense["example"] != "Het huis is groot." {
		t.Fatalf("entry: %v", got)
	}
	if rec := a.do("GET", "/v1/dictionary/nl/zzzz", a.user, ""); rec.Code != 404 {
		t.Fatalf("no entry: %d", rec.Code)
	}
	if rec := a.do("GET", "/v1/dictionary/nl/a%2Fb", a.user, ""); rec.Code != 400 {
		t.Fatalf("bad word: %d", rec.Code)
	}
	before := hits
	a.do("GET", "/v1/dictionary/nl/huis", a.user, "")
	if hits != before {
		t.Fatal("a second look-up was not served from the cache")
	}
	if rec := a.do("GET", "/v1/dictionary/nl/huis", "", ""); rec.Code != 401 && rec.Code != 403 {
		t.Fatalf("signed out: %d", rec.Code)
	}
}
