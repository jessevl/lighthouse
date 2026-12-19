// @file opds.go
// @description An OPDS 1.2 catalog (Atom) of the user's library, so KOReader and other reading apps can browse and download it: GET /opds/:token/ (start), /all (newest first, paged), /series and /series/view?name=, /collections and /collections/:id, /books/:id/file and /books/:id/cover. GET /v1/book-opds shows the signed-in user's token and POST /v1/book-opds/rotate replaces it (the old address stops working at once).
// Used by: routes.go (Register for the token routes), internal/server (RegisterPublic for the feed).
//
// The feed carries no sign-in header (reading apps cannot all send one): the secret is the token in the address, 32 random bytes in hex, one per user, kept in book_opds_tokens. An unknown token is a plain 404, the same as an unknown path, so the feed does not tell a guess from a missing page. Everything is scoped to the token's user; the books module switch applies. Downloads are the stored EPUB files only. The address is a bearer secret: it appears in access logs and is shown only to its owner (Settings, Books).
package books

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/xml"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"github.com/jessevl/frameer/go/apierr"
)

const (
	opdsPageSize = 50
	opdsNav      = "application/atom+xml;profile=opds-catalog;kind=navigation"
	opdsAcq      = "application/atom+xml;profile=opds-catalog;kind=acquisition"
)

func (r *Routes) registerOPDS(g *router.RouterGroup[*core.RequestEvent]) {
	g.GET("/book-opds", r.guard(r.opdsToken))
	g.POST("/book-opds/rotate", r.guard(r.opdsRotate))
}

// RegisterPublic adds the token-addressed feed to the root router.
func (r *Routes) RegisterPublic(rt *router.Router[*core.RequestEvent]) {
	rt.GET("/opds/{token}", r.opdsRoot)
	rt.GET("/opds/{token}/", r.opdsRoot)
	rt.GET("/opds/{token}/all", r.opdsAll)
	rt.GET("/opds/{token}/series", r.opdsSeriesList)
	rt.GET("/opds/{token}/series/view", r.opdsSeriesBooks)
	rt.GET("/opds/{token}/collections", r.opdsCollections)
	rt.GET("/opds/{token}/collections/{id}", r.opdsCollectionBooks)
	rt.GET("/opds/{token}/books/{id}/file", r.opdsFile)
	rt.GET("/opds/{token}/books/{id}/cover", r.opdsCover)
}

func newToken() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

func (r *Routes) tokenOf(app core.App, uid string) (string, error) {
	if rec, err := app.FindFirstRecordByFilter("book_opds_tokens", "user_id = {:u}", map[string]any{"u": uid}); err == nil {
		return rec.GetString("token"), nil
	}
	tok, err := newToken()
	if err != nil {
		return "", err
	}
	col, err := app.FindCollectionByNameOrId("book_opds_tokens")
	if err != nil {
		return "", err
	}
	rec := core.NewRecord(col)
	rec.Set("user_id", uid)
	rec.Set("token", tok)
	rec.Set("created_at", now())
	if err := app.Save(rec); err != nil {
		return "", err
	}
	return tok, nil
}

func (r *Routes) opdsToken(e *core.RequestEvent) error {
	tok, err := r.tokenOf(e.App, e.Auth.Id)
	if err != nil {
		return apierr.Internal(e, err)
	}
	return e.JSON(http.StatusOK, map[string]any{"token": tok, "path": "/opds/" + tok + "/"})
}

func (r *Routes) opdsRotate(e *core.RequestEvent) error {
	rec, err := e.App.FindFirstRecordByFilter("book_opds_tokens", "user_id = {:u}", map[string]any{"u": e.Auth.Id})
	if err != nil {
		if _, err := r.tokenOf(e.App, e.Auth.Id); err != nil {
			return apierr.Internal(e, err)
		}
		return r.opdsToken(e)
	}
	tok, err := newToken()
	if err != nil {
		return apierr.Internal(e, err)
	}
	rec.Set("token", tok)
	rec.Set("created_at", now())
	if err := e.App.Save(rec); err != nil {
		return apierr.Internal(e, err)
	}
	return e.JSON(http.StatusOK, map[string]any{"token": tok, "path": "/opds/" + tok + "/"})
}

// opdsUser resolves the token to a user id, or writes a 404.
func (r *Routes) opdsUser(e *core.RequestEvent) (string, bool) {
	tok := e.Request.PathValue("token")
	if len(tok) == 64 && r.Settings.ModuleEnabled("books") {
		if rec, err := e.App.FindFirstRecordByFilter("book_opds_tokens", "token = {:t}", map[string]any{"t": tok}); err == nil {
			return rec.GetString("user_id"), true
		}
	}
	http.NotFound(e.Response, e.Request)
	return "", false
}

type atomLink struct {
	Rel, Href, Type, Title string
}

type atomEntry struct {
	ID, Title, Content, Author, Language, Updated string
	Links                                         []atomLink
}

func esc(s string) string {
	var b strings.Builder
	_ = xml.EscapeText(&b, []byte(s))
	return b.String()
}

func writeLink(b *strings.Builder, l atomLink) {
	b.WriteString(`<link rel="` + esc(l.Rel) + `" href="` + esc(l.Href) + `"`)
	if l.Type != "" {
		b.WriteString(` type="` + esc(l.Type) + `"`)
	}
	if l.Title != "" {
		b.WriteString(` title="` + esc(l.Title) + `"`)
	}
	b.WriteString("/>")
}

// opdsFeed renders a feed document; self is the feed's own path.
func opdsFeed(id, title, self, kind string, links []atomLink, entries []atomEntry) string {
	var b strings.Builder
	b.WriteString(`<?xml version="1.0" encoding="UTF-8"?>` + "\n")
	b.WriteString(`<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog">`)
	b.WriteString("<id>" + esc(id) + "</id><title>" + esc(title) + "</title><updated>" + time.Now().UTC().Format(time.RFC3339) + "</updated>")
	b.WriteString(`<author><name>Lighthouse</name></author>`)
	writeLink(&b, atomLink{Rel: "self", Href: self, Type: kind})
	for _, l := range links {
		writeLink(&b, l)
	}
	for _, en := range entries {
		b.WriteString("<entry><id>" + esc(en.ID) + "</id><title>" + esc(en.Title) + "</title>")
		upd := en.Updated
		if upd == "" {
			upd = time.Now().UTC().Format(time.RFC3339)
		}
		b.WriteString("<updated>" + esc(upd) + "</updated>")
		if en.Author != "" {
			b.WriteString("<author><name>" + esc(en.Author) + "</name></author>")
		}
		if en.Language != "" {
			b.WriteString("<dc:language>" + esc(en.Language) + "</dc:language>")
		}
		if en.Content != "" {
			b.WriteString(`<content type="text">` + esc(en.Content) + "</content>")
		}
		for _, l := range en.Links {
			writeLink(&b, l)
		}
		b.WriteString("</entry>")
	}
	b.WriteString("</feed>")
	return b.String()
}

func sendFeed(e *core.RequestEvent, kind, body string) error {
	e.Response.Header().Set("Content-Type", kind+"; charset=utf-8")
	e.Response.Header().Set("Cache-Control", "no-store")
	e.Response.WriteHeader(http.StatusOK)
	_, err := e.Response.Write([]byte(body))
	return err
}

func opdsBase(e *core.RequestEvent) string { return "/opds/" + e.Request.PathValue("token") }

func navEntry(base, id, title, href, content string) atomEntry {
	return atomEntry{ID: "urn:lighthouse:" + id, Title: title, Content: content, Links: []atomLink{{Rel: "subsection", Href: href, Type: opdsAcq}}}
}

func (r *Routes) opdsRoot(e *core.RequestEvent) error {
	if _, ok := r.opdsUser(e); !ok {
		return nil
	}
	base := opdsBase(e)
	entries := []atomEntry{
		navEntry(base, "all", "All books", base+"/all", "Newest first"),
		navEntry(base, "series", "Series", base+"/series", "Books in reading order"),
		navEntry(base, "collections", "Collections", base+"/collections", "Your shelves"),
	}
	entries[1].Links[0].Type, entries[2].Links[0].Type = opdsNav, opdsNav
	return sendFeed(e, opdsNav, opdsFeed("urn:lighthouse:opds:"+e.Request.PathValue("token")[:8], "Lighthouse library", base+"/", opdsNav,
		[]atomLink{{Rel: "start", Href: base + "/", Type: opdsNav}}, entries))
}

type opdsBook struct {
	ID, Title, Author, Language, Description, Cover, UpdatedAt string
	Series                                                     string
	SeriesIndex                                                float64
}

func (r *Routes) opdsBookEntries(base string, rows []opdsBook) []atomEntry {
	out := make([]atomEntry, 0, len(rows))
	for _, b := range rows {
		title := b.Title
		if b.Series != "" && b.SeriesIndex > 0 {
			title = b.Title + " (" + b.Series + " " + strconv.FormatFloat(b.SeriesIndex, 'f', -1, 64) + ")"
		}
		upd := time.Now().UTC().Format(time.RFC3339)
		if t, err := time.Parse(timeFormat, b.UpdatedAt); err == nil {
			upd = t.UTC().Format(time.RFC3339)
		}
		links := []atomLink{{Rel: "http://opds-spec.org/acquisition", Href: base + "/books/" + b.ID + "/file", Type: "application/epub+zip"}}
		if b.Cover != "" {
			c := base + "/books/" + b.ID + "/cover"
			links = append(links, atomLink{Rel: "http://opds-spec.org/image", Href: c, Type: "image/jpeg"}, atomLink{Rel: "http://opds-spec.org/image/thumbnail", Href: c, Type: "image/jpeg"})
		}
		out = append(out, atomEntry{ID: "urn:lighthouse:book:" + b.ID, Title: title, Author: b.Author, Language: b.Language, Content: clip(b.Description, 600), Updated: upd, Links: links})
	}
	return out
}

func (r *Routes) opdsQuery(e *core.RequestEvent, where string, params dbx.Params, order string, limit, offset int) ([]opdsBook, error) {
	var rows []struct {
		ID          string  `db:"id"`
		Title       string  `db:"title"`
		Author      string  `db:"author"`
		Language    string  `db:"language"`
		Description string  `db:"description"`
		Cover       string  `db:"cover_path"`
		UpdatedAt   string  `db:"updated_at"`
		Series      string  `db:"series"`
		SeriesIndex float64 `db:"series_index"`
	}
	params["limit"], params["offset"] = limit, offset
	if err := e.App.DB().NewQuery(`SELECT books.id, books.title, books.author, books.language, books.description, books.cover_path,
		books.updated_at, books.series, books.series_index FROM books WHERE ` + where + ` ORDER BY ` + order + ` LIMIT {:limit} OFFSET {:offset}`).
		Bind(params).All(&rows); err != nil {
		return nil, err
	}
	out := make([]opdsBook, len(rows))
	for i, x := range rows {
		out[i] = opdsBook{x.ID, x.Title, x.Author, x.Language, x.Description, x.Cover, x.UpdatedAt, x.Series, x.SeriesIndex}
	}
	return out, nil
}

// acquisition answers one page of books; paging is `?page=` from 1, with a next link while more remain.
func (r *Routes) acquisition(e *core.RequestEvent, uid, id, title, selfPath, where string, params dbx.Params, order string) error {
	page := intParam(e, "page", 1, 1, 100000)
	params["uid"] = uid
	rows, err := r.opdsQuery(e, where, params, order, opdsPageSize+1, (page-1)*opdsPageSize)
	if err != nil {
		return apierr.Internal(e, err)
	}
	base := opdsBase(e)
	links := []atomLink{{Rel: "start", Href: base + "/", Type: opdsNav}, {Rel: "up", Href: base + "/", Type: opdsNav}}
	sep := "?"
	if strings.Contains(selfPath, "?") {
		sep = "&"
	}
	if len(rows) > opdsPageSize {
		rows = rows[:opdsPageSize]
		links = append(links, atomLink{Rel: "next", Href: selfPath + sep + "page=" + strconv.Itoa(page+1), Type: opdsAcq})
	}
	if page > 1 {
		links = append(links, atomLink{Rel: "previous", Href: selfPath + sep + "page=" + strconv.Itoa(page-1), Type: opdsAcq})
	}
	return sendFeed(e, opdsAcq, opdsFeed("urn:lighthouse:"+id, title, selfPath, opdsAcq, links, r.opdsBookEntries(base, rows)))
}

func (r *Routes) opdsAll(e *core.RequestEvent) error {
	uid, ok := r.opdsUser(e)
	if !ok {
		return nil
	}
	return r.acquisition(e, uid, "all", "All books", opdsBase(e)+"/all", "books.user_id = {:uid}", dbx.Params{}, "books.updated_at DESC, books.rowid DESC")
}

func (r *Routes) opdsSeriesList(e *core.RequestEvent) error {
	uid, ok := r.opdsUser(e)
	if !ok {
		return nil
	}
	var rows []struct {
		Series string `db:"series"`
		N      int    `db:"n"`
	}
	if err := e.App.DB().NewQuery(`SELECT series, COUNT(*) AS n FROM books WHERE user_id = {:uid} AND series != '' GROUP BY series ORDER BY series COLLATE NOCASE`).
		Bind(dbx.Params{"uid": uid}).All(&rows); err != nil {
		return apierr.Internal(e, err)
	}
	base := opdsBase(e)
	entries := make([]atomEntry, 0, len(rows))
	for _, s := range rows {
		entries = append(entries, navEntry(base, "series:"+s.Series, s.Series, base+"/series/view?name="+url.QueryEscape(s.Series), fmt.Sprintf("%d books", s.N)))
	}
	return sendFeed(e, opdsNav, opdsFeed("urn:lighthouse:series", "Series", base+"/series", opdsNav,
		[]atomLink{{Rel: "start", Href: base + "/", Type: opdsNav}, {Rel: "up", Href: base + "/", Type: opdsNav}}, entries))
}

func (r *Routes) opdsSeriesBooks(e *core.RequestEvent) error {
	uid, ok := r.opdsUser(e)
	if !ok {
		return nil
	}
	name := e.Request.URL.Query().Get("name")
	if name == "" {
		http.NotFound(e.Response, e.Request)
		return nil
	}
	return r.acquisition(e, uid, "series:"+name, name, opdsBase(e)+"/series/view?name="+url.QueryEscape(name),
		"books.user_id = {:uid} AND books.series = {:name}", dbx.Params{"name": name}, "books.series_index, books.title COLLATE NOCASE")
}

func (r *Routes) opdsCollections(e *core.RequestEvent) error {
	uid, ok := r.opdsUser(e)
	if !ok {
		return nil
	}
	var rows []struct {
		ID   string `db:"id"`
		Name string `db:"name"`
		N    int    `db:"n"`
	}
	if err := e.App.DB().NewQuery(`SELECT c.id, c.name, (SELECT COUNT(*) FROM book_collection_items i WHERE i.collection_id = c.id) AS n
		FROM book_collections c WHERE c.user_id = {:uid} ORDER BY c.name COLLATE NOCASE`).Bind(dbx.Params{"uid": uid}).All(&rows); err != nil {
		return apierr.Internal(e, err)
	}
	base := opdsBase(e)
	entries := make([]atomEntry, 0, len(rows))
	for _, c := range rows {
		entries = append(entries, navEntry(base, "collection:"+c.ID, c.Name, base+"/collections/"+c.ID, fmt.Sprintf("%d books", c.N)))
	}
	return sendFeed(e, opdsNav, opdsFeed("urn:lighthouse:collections", "Collections", base+"/collections", opdsNav,
		[]atomLink{{Rel: "start", Href: base + "/", Type: opdsNav}, {Rel: "up", Href: base + "/", Type: opdsNav}}, entries))
}

func (r *Routes) opdsCollectionBooks(e *core.RequestEvent) error {
	uid, ok := r.opdsUser(e)
	if !ok {
		return nil
	}
	coll, err := e.App.FindFirstRecordByFilter("book_collections", "id = {:id} && user_id = {:uid}", map[string]any{"id": e.Request.PathValue("id"), "uid": uid})
	if err != nil {
		http.NotFound(e.Response, e.Request)
		return nil
	}
	return r.acquisition(e, uid, "collection:"+coll.Id, coll.GetString("name"), opdsBase(e)+"/collections/"+coll.Id,
		"books.user_id = {:uid} AND books.id IN (SELECT book_id FROM book_collection_items WHERE collection_id = {:cid})", dbx.Params{"cid": coll.Id},
		"books.title COLLATE NOCASE")
}

// opdsBookOf finds one of the token user's books.
func (r *Routes) opdsBookOf(e *core.RequestEvent) (*core.Record, string, bool) {
	uid, ok := r.opdsUser(e)
	if !ok {
		return nil, "", false
	}
	rec, err := e.App.FindFirstRecordByFilter("books", "id = {:id} && user_id = {:uid}", map[string]any{"id": e.Request.PathValue("id"), "uid": uid})
	if err != nil {
		http.NotFound(e.Response, e.Request)
		return nil, "", false
	}
	return rec, uid, true
}

func (r *Routes) opdsFile(e *core.RequestEvent) error {
	rec, uid, ok := r.opdsBookOf(e)
	if !ok {
		return nil
	}
	rel := rec.GetString("epub_path")
	if rel == "" {
		rel = relEpub(uid, rec.Id)
	}
	p, ok := r.resolve(uid, rel)
	if !ok {
		http.NotFound(e.Response, e.Request)
		return nil
	}
	f, err := os.Open(p)
	if err != nil {
		http.NotFound(e.Response, e.Request)
		return nil
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() {
		http.NotFound(e.Response, e.Request)
		return nil
	}
	h := e.Response.Header()
	h.Set("Content-Type", "application/epub+zip")
	h.Set("Content-Disposition", `attachment; filename="`+asciiName(rec.GetString("title"))+`.epub"`)
	http.ServeContent(e.Response, e.Request, "", st.ModTime(), f)
	return nil
}

func (r *Routes) opdsCover(e *core.RequestEvent) error {
	rec, uid, ok := r.opdsBookOf(e)
	if !ok {
		return nil
	}
	p, ok := r.resolve(uid, rec.GetString("cover_path"))
	if !ok {
		http.NotFound(e.Response, e.Request)
		return nil
	}
	f, err := os.Open(p)
	if err != nil {
		http.NotFound(e.Response, e.Request)
		return nil
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() {
		http.NotFound(e.Response, e.Request)
		return nil
	}
	e.Response.Header().Set("Content-Type", "image/jpeg")
	http.ServeContent(e.Response, e.Request, "", st.ModTime(), f)
	return nil
}
