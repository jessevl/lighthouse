// @file filesguard_test.go
// @description The books marker as wired: first start writes it, a books row with an empty folder stops the start.
package server

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/testutil"
)

func TestCheckFilesMarker(t *testing.T) {
	app := testutil.NewApp(t)
	data := t.TempDir()
	if err := checkFilesMarker(app, data); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(data, "books", ".lighthouse-files")); err != nil {
		t.Fatal(err)
	}
	if err := checkFilesMarker(app, data); err != nil {
		t.Fatalf("second start: %v", err)
	}
	// The disk goes away: an empty folder, and a book is still listed.
	if err := os.RemoveAll(filepath.Join(data, "books")); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(data, "books"), 0o700); err != nil {
		t.Fatal(err)
	}
	user := testutil.CreateUser(t, app, "reader@example.com", "password-12345")
	coll, err := app.FindCollectionByNameOrId("books")
	if err != nil {
		t.Fatal(err)
	}
	rec := core.NewRecord(coll)
	rec.Set("user_id", user.Id)
	rec.Set("title", "A book")
	if err := app.Save(rec); err != nil {
		t.Fatal(err)
	}
	if err := checkFilesMarker(app, data); err == nil || !strings.Contains(err.Error(), "not mounted") {
		t.Fatalf("err = %v", err)
	}
}
