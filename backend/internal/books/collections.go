// @file collections.go
// @description The reader's own collections of books: GET/POST /v1/book-collections, PUT/DELETE /v1/book-collections/:id (rename, delete), PUT/DELETE /v1/book-collections/:id/books/:bookId (add, remove a book), plus PUT /v1/books/:id/cover (replace a cover with an uploaded picture). A collection is a name and the books in it; a book may be in several. The list carries each collection's book ids so the Library filters without a request per collection.
// Used by: routes.go (Register).
//
// Every row is scoped to the signed-in user; a collection or book of another user is 404. Names are trimmed, 1 to 80 characters, unique per user (ignoring case); adding a book twice is not an error.
package books

import (
	"bytes"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"github.com/jessevl/frameer/go/apierr"
)

const (
	maxCollectionName = 80
	maxCollections    = 200
	maxCoverUpload    = 10 << 20
)

type collectionJSON struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	BookIDs   []string `json:"book_ids"`
	CreatedAt string   `json:"created_at"`
}

func (r *Routes) registerCollections(g *router.RouterGroup[*core.RequestEvent]) {
	g.GET("/book-collections", r.guard(r.listCollections))
	g.POST("/book-collections", r.guard(r.createCollection))
	g.PUT("/book-collections/{id}", r.guard(r.renameCollection))
	g.DELETE("/book-collections/{id}", r.guard(r.deleteCollection))
	g.PUT("/book-collections/{id}/books/{bookId}", r.guard(r.addToCollection))
	g.DELETE("/book-collections/{id}/books/{bookId}", r.guard(r.removeFromCollection))
}

func (r *Routes) findCollection(e *core.RequestEvent) (*core.Record, error) {
	rec, err := e.App.FindFirstRecordByFilter("book_collections", "id = {:id} && user_id = {:uid}",
		map[string]any{"id": e.Request.PathValue("id"), "uid": e.Auth.Id})
	if err != nil {
		return nil, apierr.NotFound(e, "Collection not found")
	}
	return rec, nil
}

func (r *Routes) listCollections(e *core.RequestEvent) error {
	recs, err := e.App.FindRecordsByFilter("book_collections", "user_id = {:uid}", "created_at", 0, 0, dbx.Params{"uid": e.Auth.Id})
	if err != nil {
		return apierr.Internal(e, err)
	}
	var items []struct {
		CollectionID string `db:"collection_id"`
		BookID       string `db:"book_id"`
	}
	if err := e.App.DB().NewQuery(`SELECT collection_id, book_id FROM book_collection_items WHERE user_id = {:uid} ORDER BY created_at, rowid`).
		Bind(dbx.Params{"uid": e.Auth.Id}).All(&items); err != nil {
		return apierr.Internal(e, err)
	}
	byID := map[string][]string{}
	for _, it := range items {
		byID[it.CollectionID] = append(byID[it.CollectionID], it.BookID)
	}
	out := make([]collectionJSON, 0, len(recs))
	for _, rec := range recs {
		ids := byID[rec.Id]
		if ids == nil {
			ids = []string{}
		}
		out = append(out, collectionJSON{ID: rec.Id, Name: rec.GetString("name"), BookIDs: ids, CreatedAt: rec.GetString("created_at")})
	}
	return e.JSON(http.StatusOK, map[string]any{"collections": out})
}

// cleanName validates a collection name and checks it is free for the user (except the collection `self`).
func (r *Routes) cleanName(e *core.RequestEvent, body map[string]any, self string) (string, error) {
	name, _ := strField(body, "name")
	name = strings.Join(strings.Fields(name), " ")
	if name == "" || len([]rune(name)) > maxCollectionName {
		return "", apierr.BadRequest(e, "Name a collection in 1 to 80 characters")
	}
	var clash int
	if err := e.App.DB().NewQuery(`SELECT COUNT(*) FROM book_collections WHERE user_id = {:uid} AND id != {:self} AND LOWER(name) = LOWER({:name})`).
		Bind(dbx.Params{"uid": e.Auth.Id, "self": self, "name": name}).Row(&clash); err != nil {
		return "", apierr.Internal(e, err)
	}
	if clash > 0 {
		return "", apierr.Write(e, http.StatusConflict, "A collection with that name exists")
	}
	return name, nil
}

func (r *Routes) createCollection(e *core.RequestEvent) error {
	body, err := decodeBody(e)
	if err != nil {
		return err
	}
	name, err := r.cleanName(e, body, "")
	if err != nil {
		return err
	}
	var n int
	if err := e.App.DB().NewQuery(`SELECT COUNT(*) FROM book_collections WHERE user_id = {:uid}`).Bind(dbx.Params{"uid": e.Auth.Id}).Row(&n); err != nil {
		return apierr.Internal(e, err)
	}
	if n >= maxCollections {
		return apierr.BadRequest(e, "Too many collections")
	}
	col, err := e.App.FindCollectionByNameOrId("book_collections")
	if err != nil {
		return apierr.Internal(e, err)
	}
	rec := core.NewRecord(col)
	rec.Set("user_id", e.Auth.Id)
	rec.Set("name", name)
	rec.Set("created_at", now())
	if err := e.App.Save(rec); err != nil {
		return saveError(e, err)
	}
	return e.JSON(http.StatusCreated, collectionJSON{ID: rec.Id, Name: name, BookIDs: []string{}, CreatedAt: rec.GetString("created_at")})
}

func (r *Routes) renameCollection(e *core.RequestEvent) error {
	rec, err := r.findCollection(e)
	if err != nil {
		return err
	}
	body, err := decodeBody(e)
	if err != nil {
		return err
	}
	name, err := r.cleanName(e, body, rec.Id)
	if err != nil {
		return err
	}
	rec.Set("name", name)
	if err := e.App.Save(rec); err != nil {
		return saveError(e, err)
	}
	return e.JSON(http.StatusOK, map[string]any{"id": rec.Id, "name": name})
}

func (r *Routes) deleteCollection(e *core.RequestEvent) error {
	rec, err := r.findCollection(e)
	if err != nil {
		return err
	}
	// The books stay; only the shelf goes (its items cascade).
	if err := e.App.Delete(rec); err != nil {
		return apierr.Internal(e, err)
	}
	return e.JSON(http.StatusOK, map[string]any{"ok": true})
}

func (r *Routes) addToCollection(e *core.RequestEvent) error {
	coll, err := r.findCollection(e)
	if err != nil {
		return err
	}
	book, err := e.App.FindFirstRecordByFilter("books", "id = {:id} && user_id = {:uid}",
		map[string]any{"id": e.Request.PathValue("bookId"), "uid": e.Auth.Id})
	if err != nil {
		return apierr.NotFound(e, "Book not found")
	}
	if _, err := e.App.FindFirstRecordByFilter("book_collection_items", "collection_id = {:c} && book_id = {:b}",
		map[string]any{"c": coll.Id, "b": book.Id}); err == nil {
		return e.JSON(http.StatusOK, map[string]any{"ok": true})
	}
	col, err := e.App.FindCollectionByNameOrId("book_collection_items")
	if err != nil {
		return apierr.Internal(e, err)
	}
	rec := core.NewRecord(col)
	rec.Set("user_id", e.Auth.Id)
	rec.Set("collection_id", coll.Id)
	rec.Set("book_id", book.Id)
	rec.Set("created_at", now())
	if err := e.App.Save(rec); err != nil {
		return saveError(e, err)
	}
	return e.JSON(http.StatusOK, map[string]any{"ok": true})
}

func (r *Routes) removeFromCollection(e *core.RequestEvent) error {
	coll, err := r.findCollection(e)
	if err != nil {
		return err
	}
	rec, err := e.App.FindFirstRecordByFilter("book_collection_items", "collection_id = {:c} && book_id = {:b} && user_id = {:uid}",
		map[string]any{"c": coll.Id, "b": e.Request.PathValue("bookId"), "uid": e.Auth.Id})
	if err == nil {
		if err := e.App.Delete(rec); err != nil {
			return apierr.Internal(e, err)
		}
	}
	return e.JSON(http.StatusOK, map[string]any{"ok": true})
}

// putCover replaces a book's cover with an uploaded picture (multipart field "file"; JPEG, PNG, GIF or WebP, up to 10 MB), normalised like an embedded one.
func (r *Routes) putCover(e *core.RequestEvent) error {
	rec, err := r.findBook(e)
	if err != nil {
		return err
	}
	e.Request.Body = http.MaxBytesReader(e.Response, e.Request.Body, maxCoverUpload+(1<<20))
	if err := e.Request.ParseMultipartForm(4 << 20); err != nil {
		return apierr.BadRequest(e, "Invalid multipart form or picture too large (max 10MB)")
	}
	defer e.Request.MultipartForm.RemoveAll()
	file, _, err := e.Request.FormFile("file")
	if err != nil {
		return apierr.BadRequest(e, "Missing picture in form data")
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxCoverUpload+1))
	if err != nil || len(data) > maxCoverUpload {
		return apierr.BadRequest(e, "Picture too large (max 10MB)")
	}
	// Only a picture the server can decode is kept: a file that merely carries an image name is refused.
	jpg, err := EncodeCover(data)
	if err != nil {
		return apierr.BadRequest(e, "That file is not a usable picture (JPEG, PNG, GIF or WebP)")
	}
	uid := e.Auth.Id
	newRel := relCover(uid, rec.Id+"-"+strconv.FormatInt(time.Now().UnixNano(), 36)+".jpg")
	if err := r.writeFile(newRel, bytes.NewReader(jpg)); err != nil {
		return apierr.Internal(e, err)
	}
	old := rec.GetString("cover_path")
	rec.Set("cover_path", newRel)
	rec.Set("updated_at", now())
	if err := e.App.Save(rec); err != nil {
		r.removeFile(uid, newRel)
		return saveError(e, err)
	}
	if old != "" && old != newRel {
		r.removeFile(uid, old)
	}
	return e.JSON(http.StatusOK, formatBook(rec, nil))
}
