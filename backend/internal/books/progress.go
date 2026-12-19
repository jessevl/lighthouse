// @file progress.go
// @description Reading progress and highlights of a book: GET/PUT /v1/books/:id/progress and the highlight CRUD.
// Used by: routes.go (Register).
//
// Progress is one row per (user, book) (unique index); a PUT keeps the stored value of any field left out and stores a
// percentage of 0.995 or more as 1 (finished). Highlights list newest first.
package books

import (
	"net/http"
	"regexp"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/jessevl/frameer/go/apierr"
)

func (r *Routes) findProgress(app core.App, uid, bookID string) *core.Record {
	rec, err := app.FindFirstRecordByFilter("book_progress", "user_id = {:uid} && book_id = {:bid}", dbx.Params{"uid": uid, "bid": bookID})
	if err != nil {
		return nil
	}
	return rec
}

func (r *Routes) getProgress(e *core.RequestEvent) error {
	book, err := r.findBook(e)
	if err != nil {
		return err
	}
	p := r.findProgress(e.App, e.Auth.Id, book.Id)
	if p == nil {
		return e.JSON(http.StatusOK, map[string]any{"cfi": "", "percentage": 0, "chapter": "", "updated_at": nil})
	}
	return e.JSON(http.StatusOK, map[string]any{
		"cfi": p.GetString("cfi"), "percentage": p.GetFloat("percentage"),
		"chapter": p.GetString("chapter"), "updated_at": p.GetString("updated_at"),
	})
}

func normalizePercentage(p float64) float64 {
	if p < 0 {
		p = 0
	}
	if p > 1 {
		p = 1
	}
	if p >= 0.995 {
		return 1
	}
	return p
}

func (r *Routes) putProgress(e *core.RequestEvent) error {
	book, err := r.findBook(e)
	if err != nil {
		return err
	}
	body, err := decodeBody(e)
	if err != nil {
		return err
	}
	// Two writers (two devices) can race to create the row; the unique index lets one win and the other update.
	for attempt := 0; attempt < 2; attempt++ {
		rec := r.findProgress(e.App, e.Auth.Id, book.Id)
		if rec == nil {
			col, err := e.App.FindCollectionByNameOrId("book_progress")
			if err != nil {
				return apierr.Internal(e, err)
			}
			rec = core.NewRecord(col)
			rec.Set("user_id", e.Auth.Id)
			rec.Set("book_id", book.Id)
			rec.Set("cfi", "")
			rec.Set("percentage", 0)
			rec.Set("chapter", "")
		}
		if v, ok := strField(body, "cfi"); ok {
			rec.Set("cfi", v)
		}
		if v, ok := body["percentage"].(float64); ok {
			rec.Set("percentage", normalizePercentage(v))
		}
		if v, ok := strField(body, "chapter"); ok {
			rec.Set("chapter", v)
		}
		rec.Set("updated_at", now())
		if err = e.App.Save(rec); err == nil {
			return e.JSON(http.StatusOK, map[string]any{"ok": true})
		}
	}
	return saveError(e, err)
}

type highlightJSON struct {
	ID        string `json:"id"`
	BookID    string `json:"book_id"`
	CFIRange  string `json:"cfi_range"`
	Text      string `json:"text"`
	Note      string `json:"note"`
	Color     string `json:"color"`
	Chapter   string `json:"chapter"`
	CreatedAt string `json:"created_at"`
}

func formatHighlight(rec *core.Record) highlightJSON {
	return highlightJSON{
		ID: rec.Id, BookID: rec.GetString("book_id"), CFIRange: rec.GetString("cfi_range"), Text: rec.GetString("text"),
		Note: rec.GetString("note"), Color: rec.GetString("color"), Chapter: rec.GetString("chapter"), CreatedAt: rec.GetString("created_at"),
	}
}

func (r *Routes) listHighlights(e *core.RequestEvent) error {
	book, err := r.findBook(e)
	if err != nil {
		return err
	}
	var ids []string
	err = e.App.DB().NewQuery(`SELECT id FROM book_highlights WHERE user_id = {:uid} AND book_id = {:bid}
		ORDER BY created_at DESC, rowid DESC`).Bind(dbx.Params{"uid": e.Auth.Id, "bid": book.Id}).Column(&ids)
	if err != nil {
		return apierr.Internal(e, err)
	}
	out := make([]highlightJSON, 0, len(ids))
	if len(ids) > 0 {
		recs, err := e.App.FindRecordsByIds("book_highlights", ids)
		if err != nil {
			return apierr.Internal(e, err)
		}
		byID := make(map[string]*core.Record, len(recs))
		for _, rec := range recs {
			byID[rec.Id] = rec
		}
		for _, id := range ids {
			if rec := byID[id]; rec != nil {
				out = append(out, formatHighlight(rec))
			}
		}
	}
	return e.JSON(http.StatusOK, out)
}

func (r *Routes) addHighlight(e *core.RequestEvent) error {
	book, err := r.findBook(e)
	if err != nil {
		return err
	}
	body, err := decodeBody(e)
	if err != nil {
		return err
	}
	cfi, _ := strField(body, "cfi_range")
	text, _ := strField(body, "text")
	if cfi == "" || text == "" {
		return apierr.BadRequest(e, "cfi_range and text are required")
	}
	note, _ := strField(body, "note")
	chapter, _ := strField(body, "chapter")
	color, _ := strField(body, "color")
	if color == "" {
		color = "yellow"
	}
	col, err := e.App.FindCollectionByNameOrId("book_highlights")
	if err != nil {
		return apierr.Internal(e, err)
	}
	rec := core.NewRecord(col)
	if old, done, err := clientID(e, body, "book_highlights", rec); done {
		return err
	} else if old != nil {
		return e.JSON(http.StatusOK, formatHighlight(old))
	}
	rec.Set("user_id", e.Auth.Id)
	rec.Set("book_id", book.Id)
	rec.Set("cfi_range", cfi)
	rec.Set("text", text)
	rec.Set("note", note)
	rec.Set("color", color)
	rec.Set("chapter", chapter)
	rec.Set("created_at", madeAt(body, now()))
	if err := e.App.Save(rec); err != nil {
		return saveError(e, err)
	}
	return e.JSON(http.StatusCreated, formatHighlight(rec))
}

// findHighlight scopes by user and book.
func (r *Routes) findHighlight(e *core.RequestEvent) (*core.Record, error) {
	rec, err := e.App.FindFirstRecordByFilter("book_highlights", "id = {:id} && user_id = {:uid} && book_id = {:bid}",
		dbx.Params{"id": e.Request.PathValue("hid"), "uid": e.Auth.Id, "bid": e.Request.PathValue("id")})
	if err != nil {
		return nil, apierr.NotFound(e, "Highlight not found")
	}
	return rec, nil
}

func (r *Routes) updateHighlight(e *core.RequestEvent) error {
	rec, err := r.findHighlight(e)
	if err != nil {
		return err
	}
	body, err := decodeBody(e)
	if err != nil {
		return err
	}
	if v, ok := strField(body, "note"); ok {
		rec.Set("note", v)
	}
	if v, ok := strField(body, "color"); ok {
		rec.Set("color", v)
	}
	if v, ok := strField(body, "chapter"); ok {
		rec.Set("chapter", v)
	}
	if err := e.App.Save(rec); err != nil {
		return saveError(e, err)
	}
	return e.JSON(http.StatusOK, formatHighlight(rec))
}

func (r *Routes) deleteHighlight(e *core.RequestEvent) error {
	rec, err := r.findHighlight(e)
	if err != nil {
		return err
	}
	if err := e.App.Delete(rec); err != nil {
		return apierr.Internal(e, err)
	}
	return e.JSON(http.StatusOK, map[string]any{"ok": true})
}

var clientIDPattern = regexp.MustCompile(`^[a-z0-9]{15}$`)

// clientID lets a client choose the id of a new row (a highlight made offline keeps its id when it is sent). It sets
// the id on rec; when the signed-in user already has a row with that id (a retried queue) it returns that row instead.
// done is true when the error response was already written.
func clientID(e *core.RequestEvent, body map[string]any, collection string, rec *core.Record) (old *core.Record, done bool, err error) {
	id, _ := strField(body, "id")
	if id == "" {
		return nil, false, nil
	}
	if !clientIDPattern.MatchString(id) {
		return nil, true, apierr.BadRequest(e, "id must be 15 lowercase letters or digits")
	}
	if old, err := e.App.FindRecordById(collection, id); err == nil {
		if old.GetString("user_id") != e.Auth.Id {
			return nil, true, apierr.BadRequest(e, "That id is taken")
		}
		return old, false, nil
	}
	rec.Id = id
	return nil, false, nil
}

// madeAt is the time a row was made when the client says so (made offline, sent later), as long as it is not in the future.
func madeAt(body map[string]any, fallback string) string {
	at, _ := strField(body, "created_at")
	if t, err := time.Parse(time.RFC3339Nano, at); err == nil && !t.After(time.Now().Add(time.Minute)) {
		return t.UTC().Format(timeFormat)
	}
	return fallback
}
