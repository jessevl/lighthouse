// @file 048_book_series_collections.go
// @description Migration 048: a book's series and its place in it (`series`, `series_index` on books), the reader's own collections (`book_collections`, and `book_collection_items` joining a collection to its books) and the per-user token that opens the OPDS feed (`book_opds_tokens`). Rules stay closed (superusers only); the routes are in internal/books. Series of books already uploaded is read from their EPUB files by books.BackfillSeries on the next start (a migration has no data directory).
// Used by: the migration runner, internal/books. Idempotent; there is no down migration.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(RunBookSeriesCollections, nil)
}

// RunBookSeriesCollections applies migration 048; it is idempotent (the test runs it twice).
func RunBookSeriesCollections(app core.App) error {
	books, err := app.FindCollectionByNameOrId("books")
	if err != nil {
		return fmt.Errorf("find books: %w", err)
	}
	if books.Fields.GetByName("series") == nil {
		books.Fields.Add(text("series"), real("series_index"))
		books.AddIndex("idx_books_user_series", false, "user_id, series", "")
		if err := app.Save(books); err != nil {
			return fmt.Errorf("add series to books: %w", err)
		}
	}
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		return fmt.Errorf("find users: %w", err)
	}
	if _, err := app.FindCollectionByNameOrId("book_collections"); err != nil {
		c := newCollection(spec{name: "book_collections", fields: []core.Field{
			rel("user_id", users.Id, true, true), req("name"), text("created_at"),
		}, indexes: []index{{name: "idx_book_collections_user", columns: "user_id"}}})
		if err := app.Save(c); err != nil {
			return fmt.Errorf("create book_collections: %w", err)
		}
	}
	coll, err := app.FindCollectionByNameOrId("book_collections")
	if err != nil {
		return err
	}
	if _, err := app.FindCollectionByNameOrId("book_collection_items"); err != nil {
		c := newCollection(spec{name: "book_collection_items", fields: []core.Field{
			rel("user_id", users.Id, true, true), rel("collection_id", coll.Id, true, true), rel("book_id", books.Id, true, true),
			text("created_at"),
		}, indexes: []index{
			{name: "idx_book_collection_items_pair", columns: "collection_id, book_id", unique: true},
			{name: "idx_book_collection_items_book", columns: "book_id"},
		}})
		if err := app.Save(c); err != nil {
			return fmt.Errorf("create book_collection_items: %w", err)
		}
	}
	if _, err := app.FindCollectionByNameOrId("book_opds_tokens"); err != nil {
		c := newCollection(spec{name: "book_opds_tokens", fields: []core.Field{
			rel("user_id", users.Id, true, true), req("token"), text("created_at"),
		}, indexes: []index{
			{name: "idx_book_opds_tokens_user", columns: "user_id", unique: true},
			{name: "idx_book_opds_tokens_token", columns: "token", unique: true},
		}})
		if err := app.Save(c); err != nil {
			return fmt.Errorf("create book_opds_tokens: %w", err)
		}
	}
	return nil
}
