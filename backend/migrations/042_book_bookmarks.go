// @file 042_book_bookmarks.go
// @description Migration 042: the collection `book_bookmarks`, one row per page a reader marked in an EPUB: the CFI of the page, the chapter title and a snippet of the page's words so the list reads without opening the book. Per user and book, so a bookmark follows the reader to every device. Rules stay closed (superusers only); the routes are in internal/books.
// Used by: the migration runner, internal/books. Idempotent; there is no down migration. New collection, so nothing to backfill.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(RunBookBookmarks, nil)
}

// RunBookBookmarks applies migration 042; it is idempotent (the test runs it twice).
func RunBookBookmarks(app core.App) error {
	if _, err := app.FindCollectionByNameOrId("book_bookmarks"); err == nil {
		return nil
	}
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		return fmt.Errorf("find users: %w", err)
	}
	books, err := app.FindCollectionByNameOrId("books")
	if err != nil {
		return fmt.Errorf("find books: %w", err)
	}
	c := newCollection(spec{name: "book_bookmarks", fields: []core.Field{
		rel("user_id", users.Id, true, true), rel("book_id", books.Id, true, true),
		req("cfi"), text("chapter"), text("snippet"), text("created_at"),
	}, indexes: []index{{name: "idx_book_bookmarks_user_book", columns: "user_id, book_id"}}})
	if err := app.Save(c); err != nil {
		return fmt.Errorf("create collection book_bookmarks: %w", err)
	}
	return nil
}
