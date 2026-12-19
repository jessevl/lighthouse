// @file 041_picture_refresh.go
// @description Migration 041: stored stories get the widest picture their feed offers. Every feed's
// HTTP cache marks are cleared, so the next fetch reads each feed in full and the refresh's picture rule
// (feeds.followPicture) gives its stories the feed's widest picture; BBC picture addresses already stored ask for
// BBC's article size (htmlx.LargerImage). Data only, no schema change.
// Used by: the migration runner. Idempotent; there is no down migration.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"

	"lighthouse/internal/htmlx"
)

func init() {
	m.Register(RunPictureRefresh, nil)
}

// RunPictureRefresh applies migration 041; it is idempotent (the test runs it twice).
func RunPictureRefresh(app core.App) error {
	if _, err := app.DB().NewQuery(`UPDATE feeds SET etag_header = '', last_modified_header = ''`).Execute(); err != nil {
		return fmt.Errorf("clear feed cache marks: %w", err)
	}
	var rows []struct {
		ID    string `db:"id"`
		Image string `db:"image_url"`
	}
	if err := app.DB().NewQuery(`SELECT id, image_url FROM entries WHERE image_url LIKE 'https://ichef.bbci.co.uk/%' OR image_url LIKE 'http://ichef.bbci.co.uk/%'`).All(&rows); err != nil {
		return fmt.Errorf("read BBC pictures: %w", err)
	}
	for _, r := range rows {
		if larger := htmlx.LargerImage(r.Image); larger != r.Image {
			if _, err := app.DB().NewQuery(`UPDATE entries SET image_url = {:u} WHERE id = {:id}`).Bind(dbx.Params{"u": larger, "id": r.ID}).Execute(); err != nil {
				return fmt.Errorf("update picture: %w", err)
			}
		}
	}
	return nil
}
