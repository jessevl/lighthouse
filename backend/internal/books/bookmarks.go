// @file bookmarks.go
// @description Bookmarks of a book: GET/POST /v1/books/:id/bookmarks and DELETE /v1/books/:id/bookmarks/:bid. A bookmark is a page the reader marked: its CFI, the chapter title and a snippet. Scoped to the signed-in user and the book; newest first. Marking a page that is already marked returns the existing bookmark (200), so two devices do not stack copies.
// Used by: routes.go (Register).
package books

import (
	"time"

	"net/http"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/jessevl/frameer/go/apierr"
)

const maxSnippet = 300

type bookmarkJSON struct {
	ID        string `json:"id"`
	BookID    string `json:"book_id"`
	CFI       string `json:"cfi"`
	Chapter   string `json:"chapter"`
	Snippet   string `json:"snippet"`
	CreatedAt string `json:"created_at"`
}

func formatBookmark(rec *core.Record) bookmarkJSON {
	return bookmarkJSON{
		ID: rec.Id, BookID: rec.GetString("book_id"), CFI: rec.GetString("cfi"), Chapter: rec.GetString("chapter"),
		Snippet: rec.GetString("snippet"), CreatedAt: rec.GetString("created_at"),
	}
}

func (r *Routes) listBookmarks(e *core.RequestEvent) error {
	book, err := r.findBook(e)
	if err != nil {
		return err
	}
	recs, err := e.App.FindRecordsByFilter("book_bookmarks", "user_id = {:uid} && book_id = {:bid}", "-created_at,-id", 0, 0,
		dbx.Params{"uid": e.Auth.Id, "bid": book.Id})
	if err != nil {
		return apierr.Internal(e, err)
	}
	out := make([]bookmarkJSON, 0, len(recs))
	for _, rec := range recs {
		out = append(out, formatBookmark(rec))
	}
	return e.JSON(http.StatusOK, out)
}

func (r *Routes) addBookmark(e *core.RequestEvent) error {
	book, err := r.findBook(e)
	if err != nil {
		return err
	}
	body, err := decodeBody(e)
	if err != nil {
		return err
	}
	cfi, _ := strField(body, "cfi")
	if cfi == "" {
		return apierr.BadRequest(e, "cfi is required")
	}
	if old, err := e.App.FindFirstRecordByFilter("book_bookmarks", "user_id = {:uid} && book_id = {:bid} && cfi = {:cfi}",
		dbx.Params{"uid": e.Auth.Id, "bid": book.Id, "cfi": cfi}); err == nil {
		return e.JSON(http.StatusOK, formatBookmark(old))
	}
	chapter, _ := strField(body, "chapter")
	snippet, _ := strField(body, "snippet")
	if rs := []rune(snippet); len(rs) > maxSnippet {
		snippet = string(rs[:maxSnippet])
	}
	col, err := e.App.FindCollectionByNameOrId("book_bookmarks")
	if err != nil {
		return apierr.Internal(e, err)
	}
	rec := core.NewRecord(col)
	if old, done, err := clientID(e, body, "book_bookmarks", rec); done {
		return err
	} else if old != nil {
		return e.JSON(http.StatusOK, formatBookmark(old))
	}
	rec.Set("user_id", e.Auth.Id)
	rec.Set("book_id", book.Id)
	rec.Set("cfi", cfi)
	rec.Set("chapter", chapter)
	rec.Set("snippet", snippet)
	// Microseconds, so two bookmarks made in the same second still list newest first
	// (the id tiebreak is random).
	rec.Set("created_at", madeAt(body, time.Now().UTC().Format(timeFormat+".000000")))
	if err := e.App.Save(rec); err != nil {
		return saveError(e, err)
	}
	return e.JSON(http.StatusCreated, formatBookmark(rec))
}

func (r *Routes) deleteBookmark(e *core.RequestEvent) error {
	rec, err := e.App.FindFirstRecordByFilter("book_bookmarks", "id = {:id} && user_id = {:uid} && book_id = {:bid}",
		dbx.Params{"id": e.Request.PathValue("bid"), "uid": e.Auth.Id, "bid": e.Request.PathValue("id")})
	if err != nil {
		return apierr.NotFound(e, "Bookmark not found")
	}
	if err := e.App.Delete(rec); err != nil {
		return apierr.Internal(e, err)
	}
	return e.JSON(http.StatusOK, map[string]any{"ok": true})
}
