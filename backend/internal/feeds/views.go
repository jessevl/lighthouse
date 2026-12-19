// @file views.go
// @description Saved views: a name and the search typed in the palette (text and tokens such as feed:verge, is:unread, after:7d) kept per user, shown under Views in the Feeds pane. The server stores and orders them; the client reads the query (frontend lib/search-filters.ts), so a new token needs no migration.
// Used by: RegisterRoutes.
package feeds

import (
	"net/http"
	"strings"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/httperr"
)

func (s *Service) viewRows(uid string) ([]dbx.NullStringMap, error) {
	var rows []dbx.NullStringMap
	err := s.App.DB().NewQuery(`SELECT * FROM saved_views WHERE user_id = {:u} ORDER BY position ASC, created_at ASC`).Bind(dbx.Params{"u": uid}).All(&rows)
	return rows, err
}

func formatView(r dbx.NullStringMap) map[string]any {
	return map[string]any{"id": str(r, "id"), "name": str(r, "name"), "query": str(r, "query"), "position": integer(r, "position")}
}

func formatViews(rows []dbx.NullStringMap) []map[string]any {
	out := make([]map[string]any, len(rows))
	for i, r := range rows {
		out[i] = formatView(r)
	}
	return out
}

func (s *Service) listViews(e *core.RequestEvent) error {
	rows, err := s.viewRows(userID(e))
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, formatViews(rows))
}

func cleanView(name, query string) (string, string, error) {
	name, query = strings.TrimSpace(name), strings.TrimSpace(query)
	if name == "" || len(name) > 120 {
		return "", "", httperr.BadRequest("name is required")
	}
	if query == "" || len(query) > 1000 {
		return "", "", httperr.BadRequest("query is required")
	}
	return name, query, nil
}

func (s *Service) createView(e *core.RequestEvent) error {
	uid := userID(e)
	var body struct {
		Name  string `json:"name"`
		Query string `json:"query"`
	}
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	name, query, err := cleanView(body.Name, body.Query)
	if err != nil {
		return err
	}
	var maxPos float64
	if err := s.App.DB().NewQuery(`SELECT COALESCE(MAX(position), -1) FROM saved_views WHERE user_id = {:u}`).Bind(dbx.Params{"u": uid}).Row(&maxPos); err != nil {
		return err
	}
	col, err := s.App.FindCollectionByNameOrId("saved_views")
	if err != nil {
		return err
	}
	rec := core.NewRecord(col)
	rec.Set("user_id", uid)
	rec.Set("name", name)
	rec.Set("query", query)
	rec.Set("position", int(maxPos)+1)
	rec.Set("created_at", feedkit.SQLNow())
	if err := s.App.Save(rec); err != nil {
		return err
	}
	return e.JSON(http.StatusCreated, map[string]any{"id": rec.Id, "name": name, "query": query, "position": int(maxPos) + 1})
}

func (s *Service) updateView(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	var body struct {
		Name  *string `json:"name"`
		Query *string `json:"query"`
	}
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	var cur dbx.NullStringMap
	rows, err := s.viewRows(uid)
	if err != nil {
		return err
	}
	for _, r := range rows {
		if str(r, "id") == id {
			cur = r
		}
	}
	if cur == nil {
		return httperr.NotFound("View not found")
	}
	name, query := str(cur, "name"), str(cur, "query")
	if body.Name != nil {
		name = *body.Name
	}
	if body.Query != nil {
		query = *body.Query
	}
	name, query, err = cleanView(name, query)
	if err != nil {
		return err
	}
	if _, err := exec(s.App, `UPDATE saved_views SET name = {:n}, query = {:q} WHERE id = {:id} AND user_id = {:u}`, dbx.Params{"n": name, "q": query, "id": id, "u": uid}); err != nil {
		return err
	}
	return e.JSON(http.StatusOK, map[string]any{"id": id, "name": name, "query": query, "position": integer(cur, "position")})
}

func (s *Service) deleteView(e *core.RequestEvent) error {
	n, err := exec(s.App, `DELETE FROM saved_views WHERE id = {:id} AND user_id = {:u}`, dbx.Params{"id": e.Request.PathValue("id"), "u": userID(e)})
	if err != nil {
		return err
	}
	if n == 0 {
		return httperr.NotFound("View not found")
	}
	return e.NoContent(http.StatusNoContent)
}

// orderViews takes every one of the user's view ids once, in the new order.
func (s *Service) orderViews(e *core.RequestEvent) error {
	uid := userID(e)
	var body struct {
		IDs []string `json:"ids"`
	}
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	rows, err := s.viewRows(uid)
	if err != nil {
		return err
	}
	owned := map[string]bool{}
	for _, r := range rows {
		owned[str(r, "id")] = true
	}
	seen := map[string]bool{}
	for _, id := range body.IDs {
		if !owned[id] || seen[id] {
			return httperr.BadRequest("ids must list every one of your views exactly once")
		}
		seen[id] = true
	}
	if len(seen) != len(owned) {
		return httperr.BadRequest("ids must list every one of your views exactly once")
	}
	err = s.App.RunInTransaction(func(tx core.App) error {
		for i, id := range body.IDs {
			if _, err := exec(tx, `UPDATE saved_views SET position = {:p} WHERE id = {:id} AND user_id = {:u}`, dbx.Params{"p": i, "id": id, "u": uid}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	rows, err = s.viewRows(uid)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, formatViews(rows))
}
