// @file entrystore_test.go
// @description Tests the entry delete helper against a real PocketBase schema: dependents go with their entries, other entries stay, the FTS index follows, and no collection can reference entries without being listed.
package entrystore_test

import (
	"slices"
	"testing"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"

	"lighthouse/internal/entrystore"
	"lighthouse/internal/testutil"
)

func seed(t *testing.T, app *tests.TestApp) {
	t.Helper()
	u := testutil.CreateUser(t, app, "a@example.test", "password123")
	stmts := []string{
		`INSERT INTO feeds (id, user_id, title) VALUES ('f1', '` + u.Id + `', 'F')`,
		`INSERT INTO entries (id, user_id, feed_id, hash, title, content, status, published_at) VALUES
			('e1', '` + u.Id + `', 'f1', 'h1', 'old needle', 'x', 'unread', '2020-01-01'),
			('e2', '` + u.Id + `', 'f1', 'h2', 'keeper', 'x', 'unread', '2030-01-01'),
			('e3', '` + u.Id + `', 'f1', 'h3', 'old two', 'x', 'unread', '2020-02-01')`,
		`INSERT INTO enclosures (id, user_id, entry_id, url) VALUES ('c1', '` + u.Id + `', 'e1', 'u'), ('c2', '` + u.Id + `', 'e2', 'u')`,
		`INSERT INTO entry_progress (id, user_id, entry_id) VALUES ('p1', '` + u.Id + `', 'e1'), ('p2', '` + u.Id + `', 'e2')`,
		`INSERT INTO entry_highlights (id, user_id, entry_id, start, "end", text) VALUES ('h1', '` + u.Id + `', 'e1', 0, 3, 'old'), ('h2', '` + u.Id + `', 'e2', 0, 3, 'new')`,
		`INSERT INTO queue_items (id, user_id, queue, kind, entry_id) VALUES ('q1', '` + u.Id + `', 'a', 'entry', 'e1'), ('q2', '` + u.Id + `', 'a', 'entry', 'e2')`,
	}
	for _, s := range stmts {
		if _, err := app.NonconcurrentDB().NewQuery(s).Execute(); err != nil {
			t.Fatalf("%s: %v", s, err)
		}
	}
}

func count(t *testing.T, app core.App, q string) int {
	t.Helper()
	var n int
	if err := app.DB().NewQuery(q).Row(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestDeleteRemovesEntriesAndDependents(t *testing.T) {
	app := testutil.NewApp(t)
	seed(t, app)
	n, err := entrystore.Delete(app, `published_at < {:c}`, dbx.Params{"c": "2025-01-01"})
	if err != nil || n != 2 {
		t.Fatalf("deleted %d, %v", n, err)
	}
	for table, want := range map[string]int{"entries": 1, "enclosures": 1, "entry_progress": 1, "entry_highlights": 1, "queue_items": 1} {
		if got := count(t, app, `SELECT COUNT(*) FROM `+table); got != want {
			t.Errorf("%s: %d rows, want %d", table, got, want)
		}
	}
	if got := count(t, app, `SELECT COUNT(*) FROM entries_fts WHERE entries_fts MATCH 'needle'`); got != 0 {
		t.Errorf("the search index still finds the deleted entry (%d)", got)
	}
	if got := count(t, app, `SELECT COUNT(*) FROM entries_fts WHERE entries_fts MATCH 'keeper'`); got != 1 {
		t.Errorf("the search index lost the kept entry (%d)", got)
	}
}

func TestDeleteByIDChunks(t *testing.T) {
	app := testutil.NewApp(t)
	seed(t, app)
	n, err := entrystore.DeleteByID(app, []string{"e1", "e2", "nope"})
	if err != nil || n != 2 {
		t.Fatalf("deleted %d, %v", n, err)
	}
	if got := count(t, app, `SELECT COUNT(*) FROM enclosures`); got != 0 {
		t.Fatalf("enclosures left: %d", got)
	}
	if n, err := entrystore.DeleteByID(app, nil); err != nil || n != 0 {
		t.Fatalf("empty list: %d %v", n, err)
	}
}

func TestEveryCollectionPointingAtEntriesIsListed(t *testing.T) {
	app := testutil.NewApp(t)
	entries, err := app.FindCollectionByNameOrId("entries")
	if err != nil {
		t.Fatal(err)
	}
	cols, err := app.FindAllCollections()
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range cols {
		for _, f := range c.Fields {
			r, ok := f.(*core.RelationField)
			if ok && (r.CollectionId == entries.Id || r.CollectionId == "entries") && !slices.Contains(entrystore.Dependents, c.Name) {
				t.Errorf("%s.%s references entries but entrystore.Dependents does not list %s", c.Name, r.Name, c.Name)
			}
		}
	}
}
