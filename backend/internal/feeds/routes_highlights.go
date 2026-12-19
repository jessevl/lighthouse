// @file routes_highlights.go
// @description Highlights in stories: GET/POST /v1/entries/:id/highlights, PUT/DELETE /v1/entries/:id/highlights/:hid, and GET /v1/highlights (every one of the user's, with the story's title, feed, author and link, for the Commonplace). A highlight is a colour, an optional note, the quoted text and its anchor (paragraph, start, end). The client may choose the id of a new one (15 lowercase letters or digits) so a highlight made offline keeps its id when it is sent; sending it again returns the stored one. Every route is scoped to the signed-in user: another user's entry or highlight is a 404.
// Used by: routes.go (Register).
package feeds

import (
	"net/http"
	"regexp"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/httperr"
)

const (
	maxHighlightText = 5000
	maxHighlightNote = 2000
)

var clientIDPattern = regexp.MustCompile(`^[a-z0-9]{15}$`)

type entryHighlightJSON struct {
	ID        string `json:"id"`
	EntryID   string `json:"entry_id"`
	Paragraph int    `json:"paragraph"`
	Start     int    `json:"start"`
	End       int    `json:"end"`
	Text      string `json:"text"`
	Note      string `json:"note"`
	Color     string `json:"color"`
	CreatedAt string `json:"created_at"`
}

func formatEntryHighlight(rec *core.Record) entryHighlightJSON {
	return entryHighlightJSON{
		ID: rec.Id, EntryID: rec.GetString("entry_id"), Paragraph: rec.GetInt("paragraph"), Start: rec.GetInt("start"), End: rec.GetInt("end"),
		Text: rec.GetString("text"), Note: rec.GetString("note"), Color: rec.GetString("color"), CreatedAt: rec.GetString("created_at"),
	}
}

func (s *Service) requireOwnEntry(uid, id string) error {
	var exists string
	if err := s.App.DB().NewQuery(`SELECT id FROM entries WHERE id = {:id} AND user_id = {:u}`).Bind(dbx.Params{"id": id, "u": uid}).Row(&exists); err != nil {
		return httperr.NotFound("Entry not found")
	}
	return nil
}

func (s *Service) listEntryHighlights(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	if err := s.requireOwnEntry(uid, id); err != nil {
		return err
	}
	recs, err := s.App.FindRecordsByFilter("entry_highlights", "user_id = {:u} && entry_id = {:e}", "start,id", 0, 0, dbx.Params{"u": uid, "e": id})
	if err != nil {
		return err
	}
	out := make([]entryHighlightJSON, 0, len(recs))
	for _, rec := range recs {
		out = append(out, formatEntryHighlight(rec))
	}
	return e.JSON(http.StatusOK, out)
}

func clip(v string, max int) string {
	if rs := []rune(v); len(rs) > max {
		return string(rs[:max])
	}
	return v
}

func intField(body map[string]any, k string) (int, bool) {
	f, ok := finite(body[k])
	if !ok || f < 0 || f > 10_000_000 {
		return 0, false
	}
	return int(f), true
}

func (s *Service) addEntryHighlight(e *core.RequestEvent) error {
	uid, entryID := userID(e), e.Request.PathValue("id")
	if err := s.requireOwnEntry(uid, entryID); err != nil {
		return err
	}
	var body map[string]any
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	text, _ := body["text"].(string)
	if strings.TrimSpace(text) == "" {
		return httperr.BadRequest("text is required")
	}
	start, okStart := intField(body, "start")
	end, okEnd := intField(body, "end")
	if !okStart || !okEnd || end < start {
		return httperr.BadRequest("start and end are required")
	}
	paragraph, _ := intField(body, "paragraph")
	color, _ := body["color"].(string)
	if color == "" {
		color = "yellow"
	}
	note, _ := body["note"].(string)

	col, err := s.App.FindCollectionByNameOrId("entry_highlights")
	if err != nil {
		return err
	}
	rec := core.NewRecord(col)
	if cid, _ := body["id"].(string); cid != "" {
		if !clientIDPattern.MatchString(cid) {
			return httperr.BadRequest("id must be 15 lowercase letters or digits")
		}
		if old, err := s.App.FindRecordById("entry_highlights", cid); err == nil {
			if old.GetString("user_id") != uid {
				return httperr.Conflict("That id is taken")
			}
			return e.JSON(http.StatusOK, formatEntryHighlight(old))
		}
		rec.Id = cid
	}
	rec.Set("user_id", uid)
	rec.Set("entry_id", entryID)
	rec.Set("paragraph", paragraph)
	rec.Set("start", start)
	rec.Set("end", end)
	rec.Set("text", clip(text, maxHighlightText))
	rec.Set("note", clip(note, maxHighlightNote))
	rec.Set("color", clip(color, 40))
	rec.Set("created_at", time.Now().UTC().Format("2006-01-02T15:04:05.000000Z"))
	if at, _ := body["created_at"].(string); at != "" {
		// A highlight made offline keeps the time it was made.
		if t, err := time.Parse(time.RFC3339Nano, at); err == nil && !t.After(time.Now().Add(time.Minute)) {
			rec.Set("created_at", t.UTC().Format("2006-01-02T15:04:05.000000Z"))
		}
	}
	if err := s.App.Save(rec); err != nil {
		return httperr.BadRequest("Invalid value: " + err.Error())
	}
	return e.JSON(http.StatusCreated, formatEntryHighlight(rec))
}

func (s *Service) ownHighlight(e *core.RequestEvent) (*core.Record, error) {
	rec, err := s.App.FindFirstRecordByFilter("entry_highlights", "id = {:id} && user_id = {:u} && entry_id = {:e}",
		dbx.Params{"id": e.Request.PathValue("hid"), "u": userID(e), "e": e.Request.PathValue("id")})
	if err != nil {
		return nil, httperr.NotFound("Highlight not found")
	}
	return rec, nil
}

func (s *Service) updateEntryHighlight(e *core.RequestEvent) error {
	rec, err := s.ownHighlight(e)
	if err != nil {
		return err
	}
	var body map[string]any
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	if v, ok := body["note"].(string); ok {
		rec.Set("note", clip(v, maxHighlightNote))
	}
	if v, ok := body["color"].(string); ok && v != "" {
		rec.Set("color", clip(v, 40))
	}
	// A re-anchored highlight (the story's HTML changed) sends where it was found.
	if st, ok := intField(body, "start"); ok {
		if en, ok := intField(body, "end"); ok && en >= st {
			rec.Set("start", st)
			rec.Set("end", en)
			if p, ok := intField(body, "paragraph"); ok {
				rec.Set("paragraph", p)
			}
		}
	}
	if err := s.App.Save(rec); err != nil {
		return httperr.BadRequest("Invalid value: " + err.Error())
	}
	return e.JSON(http.StatusOK, formatEntryHighlight(rec))
}

func (s *Service) deleteEntryHighlight(e *core.RequestEvent) error {
	rec, err := s.ownHighlight(e)
	if err != nil {
		return err
	}
	if err := s.App.Delete(rec); err != nil {
		return err
	}
	return e.JSON(http.StatusOK, map[string]any{"ok": true})
}

// listAllHighlights is the Commonplace's article half: every highlight of the user with its story, newest first.
func (s *Service) listAllHighlights(e *core.RequestEvent) error {
	var rows []dbx.NullStringMap
	err := s.App.DB().NewQuery(`SELECT h.id, h.entry_id, h.paragraph, h.start, h."end", h.text, h.note, h.color, h.created_at,
			en.title AS entry_title, en.url AS entry_url, en.author AS entry_author, en.feed_id AS feed_id, COALESCE(f.title, '') AS feed_title
		FROM entry_highlights h
		JOIN entries en ON en.id = h.entry_id AND en.user_id = h.user_id
		LEFT JOIN feeds f ON f.id = en.feed_id
		WHERE h.user_id = {:u}
		ORDER BY h.created_at DESC, h.id DESC`).Bind(dbx.Params{"u": userID(e)}).All(&rows)
	if err != nil {
		return err
	}
	out := make([]map[string]any, 0, len(rows))
	for _, r := range rows {
		out = append(out, map[string]any{
			"id": str(r, "id"), "entry_id": str(r, "entry_id"), "paragraph": integer(r, "paragraph"), "start": integer(r, "start"), "end": integer(r, "end"),
			"text": str(r, "text"), "note": str(r, "note"), "color": str(r, "color"), "created_at": str(r, "created_at"),
			"entry_title": str(r, "entry_title"), "entry_url": str(r, "entry_url"), "entry_author": str(r, "entry_author"),
			"feed_id": str(r, "feed_id"), "feed_title": str(r, "feed_title"),
		})
	}
	return e.JSON(http.StatusOK, out)
}
