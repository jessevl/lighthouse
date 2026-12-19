// @file filesguard.go
// @description Wires the files marker (Frameer's go/filesguard, marker .lighthouse-files) for the books folder, DATA_DIR/books, which Yard may mount from a separate Files disk. The state lists files when the books table has rows.
// Used by: Setup (first thing in the OnServe hook, before the books backfill reads covers).
package server

import (
	"path/filepath"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	kitfilesguard "github.com/jessevl/frameer/go/filesguard"
)

// checkFilesMarker stops the start (the error reaches app.Start and the process exits non-zero) when the books folder
// is not the one this instance wrote, or is empty while the database lists books. The instance id lives in PocketBase's
// own data dir (DATA_DIR/pb_data).
func checkFilesMarker(app core.App, dataDir string) error {
	return kitfilesguard.Guard{Marker: ".lighthouse-files"}.Check(app.DataDir(), filepath.Join(dataDir, "books"), func() (bool, error) {
		var n int
		err := app.DB().NewQuery("SELECT COUNT(*) FROM books").Row(&n)
		return n > 0, err
	})
}
