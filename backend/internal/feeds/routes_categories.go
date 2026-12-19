// @file routes_categories.go
// @description Folder routes: list, create, reorder, rename and hide, delete (409 while it holds feeds), mark all read, and a folder's entries. Every folder is ordinary; a feed always has a parent folder.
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

func queryParams(e *core.RequestEvent) map[string]string {
	out := map[string]string{}
	for k, v := range e.Request.URL.Query() {
		if len(v) > 0 {
			out[k] = v[0]
		}
	}
	return out
}

func (s *Service) categoryRows(uid string) ([]dbx.NullStringMap, error) {
	var rows []dbx.NullStringMap
	err := s.App.DB().NewQuery(`SELECT * FROM categories WHERE user_id = {:u} ORDER BY position ASC, title ASC`).Bind(dbx.Params{"u": uid}).All(&rows)
	return rows, err
}

func formatCategories(rows []dbx.NullStringMap) []map[string]any {
	out := make([]map[string]any, len(rows))
	for i, r := range rows {
		out[i] = formatCategory(r)
	}
	return out
}

// ownCategory loads a folder of the user, or a 404.
func (s *Service) ownCategory(uid, id string) (dbx.NullStringMap, error) {
	var rows []dbx.NullStringMap
	if err := s.App.DB().NewQuery(`SELECT * FROM categories WHERE id = {:id} AND user_id = {:u}`).Bind(dbx.Params{"id": id, "u": uid}).All(&rows); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, httperr.NotFound("Category not found")
	}
	return rows[0], nil
}

func (s *Service) listCategories(e *core.RequestEvent) error {
	rows, err := s.categoryRows(userID(e))
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, formatCategories(rows))
}

// createFolder inserts a folder at the end of the user's order.
func createFolder(app core.App, uid, title string) (dbx.NullStringMap, error) {
	var maxPos float64
	if err := app.DB().NewQuery(`SELECT COALESCE(MAX(position), -1) FROM categories WHERE user_id = {:u}`).Bind(dbx.Params{"u": uid}).Row(&maxPos); err != nil {
		return nil, err
	}
	col, err := app.FindCollectionByNameOrId("categories")
	if err != nil {
		return nil, err
	}
	rec := core.NewRecord(col)
	rec.Set("user_id", uid)
	rec.Set("title", title)
	rec.Set("position", int(maxPos)+1)
	if err := app.Save(rec); err != nil {
		return nil, err
	}
	var rows []dbx.NullStringMap
	if err := app.DB().NewQuery(`SELECT * FROM categories WHERE id = {:id}`).Bind(dbx.Params{"id": rec.Id}).All(&rows); err != nil || len(rows) == 0 {
		return nil, err
	}
	return rows[0], nil
}

func (s *Service) createCategory(e *core.RequestEvent) error {
	var body struct {
		Title string `json:"title"`
	}
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	if body.Title == "" {
		return httperr.BadRequest("title is required")
	}
	row, err := createFolder(s.App, userID(e), body.Title)
	if err != nil {
		if isUnique(err) {
			return httperr.Conflict("Category \"" + body.Title + "\" already exists")
		}
		return err
	}
	return e.JSON(http.StatusCreated, formatCategory(row))
}

func (s *Service) orderCategories(e *core.RequestEvent) error {
	uid := userID(e)
	var body struct {
		IDs any `json:"ids"`
	}
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	list, ok := body.IDs.([]any)
	bad := httperr.BadRequest("ids must be an array of folder ids")
	if !ok {
		return bad
	}
	ids := make([]string, len(list))
	for i, v := range list {
		str, ok := v.(string)
		if !ok {
			return bad
		}
		ids[i] = str
	}
	rows, err := s.categoryRows(uid)
	if err != nil {
		return err
	}
	owned := map[string]bool{}
	for _, r := range rows {
		owned[str(r, "id")] = true
	}
	given := map[string]bool{}
	for _, id := range ids {
		given[id] = true
	}
	if len(given) != len(ids) || len(given) != len(owned) {
		return httperr.BadRequest("ids must list every one of your folders exactly once")
	}
	for id := range given {
		if !owned[id] {
			return httperr.BadRequest("ids must list every one of your folders exactly once")
		}
	}
	err = s.App.RunInTransaction(func(tx core.App) error {
		for i, id := range ids {
			if _, err := exec(tx, `UPDATE categories SET position = {:p} WHERE id = {:id} AND user_id = {:u}`, dbx.Params{"p": i, "id": id, "u": uid}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	rows, err = s.categoryRows(uid)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, formatCategories(rows))
}

func (s *Service) updateCategory(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	var body struct {
		Title        *string `json:"title"`
		HideGlobally *bool   `json:"hide_globally"`
	}
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	if _, err := s.ownCategory(uid, id); err != nil {
		return err
	}
	if body.Title != nil && *body.Title == "" {
		return httperr.BadRequest("title is required")
	}
	var sets []string
	args := dbx.Params{"id": id, "u": uid}
	if body.Title != nil {
		sets = append(sets, "title = {:title}")
		args["title"] = *body.Title
	}
	if body.HideGlobally != nil {
		sets = append(sets, "hide_globally = {:hide}")
		args["hide"] = *body.HideGlobally
	}
	if len(sets) > 0 {
		if _, err := exec(s.App, `UPDATE categories SET `+strings.Join(sets, ", ")+` WHERE id = {:id} AND user_id = {:u}`, args); err != nil {
			if isUnique(err) {
				return httperr.Conflict("Category \"" + *body.Title + "\" already exists")
			}
			return err
		}
	}
	row, err := s.ownCategory(uid, id)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, formatCategory(row))
}

func (s *Service) deleteCategory(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	if _, err := s.ownCategory(uid, id); err != nil {
		return err
	}
	var n int
	if err := s.App.DB().NewQuery(`SELECT COUNT(*) FROM feeds WHERE category_id = {:id} AND source_type != 'saved'`).Bind(dbx.Params{"id": id}).Row(&n); err != nil {
		return err
	}
	if n > 0 {
		return httperr.Conflict("This folder still has feeds. Move its feeds to another folder first.")
	}
	if err := s.rehomeSavedFeed(uid, id); err != nil {
		return err
	}
	if _, err := exec(s.App, `DELETE FROM categories WHERE id = {:id} AND user_id = {:u}`, dbx.Params{"id": id, "u": uid}); err != nil {
		return err
	}
	return e.NoContent(http.StatusNoContent)
}

func (s *Service) markCategoryRead(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	if _, err := s.ownCategory(uid, id); err != nil {
		return err
	}
	_, err := exec(s.App, `UPDATE entries SET status = 'read', changed_at = {:now} WHERE user_id = {:u} AND status = 'unread'
		AND feed_id IN (SELECT id FROM feeds WHERE category_id = {:c} AND source_type != 'saved')`, dbx.Params{"now": feedkit.SQLNow(), "u": uid, "c": id})
	if err != nil {
		return err
	}
	return e.NoContent(http.StatusNoContent)
}

func (s *Service) categoryEntries(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	if _, err := s.ownCategory(uid, id); err != nil {
		return err
	}
	params := queryParams(e)
	params["category_id"] = id
	out, err := QueryEntries(s.App, uid, params)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, out)
}

// folderIDByTitle finds or creates an ordinary folder by title.
func folderIDByTitle(app core.App, uid, title string) (string, error) {
	var id string
	if app.DB().NewQuery(`SELECT id FROM categories WHERE user_id = {:u} AND title = {:t}`).Bind(dbx.Params{"u": uid, "t": title}).Row(&id) == nil {
		return id, nil
	}
	row, err := createFolder(app, uid, title)
	if err != nil {
		return "", err
	}
	return str(row, "id"), nil
}

// DefaultFolderID is the folder a feed lands in when none is named: the first by title (case-insensitive), or a new
// folder called "Feeds" when the user has none.
func DefaultFolderID(app core.App, uid string) (string, error) {
	var id string
	err := app.DB().NewQuery(`SELECT id FROM categories WHERE user_id = {:u} ORDER BY title COLLATE NOCASE ASC, id ASC LIMIT 1`).Bind(dbx.Params{"u": uid}).Row(&id)
	if err == nil {
		return id, nil
	}
	return folderIDByTitle(app, uid, "Feeds")
}
