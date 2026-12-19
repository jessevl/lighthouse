// @file 043_highlight_chapter.go
// @description Migration 043: `book_highlights.chapter`, the chapter a highlight was made in, so the Highlights view can export it without opening the book. A new text field; existing highlights get "" and the reader fills it in the next time the book is open.
// Used by: the migration runner, internal/books. Idempotent; there is no down migration.
package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(RunHighlightChapter, nil)
}

// RunHighlightChapter applies migration 043; it is idempotent (the test runs it twice).
func RunHighlightChapter(app core.App) error {
	c, err := app.FindCollectionByNameOrId("book_highlights")
	if err != nil {
		return fmt.Errorf("find book_highlights: %w", err)
	}
	if c.Fields.GetByName("chapter") != nil {
		return nil
	}
	c.Fields.Add(text("chapter"))
	if err := app.Save(c); err != nil {
		return fmt.Errorf("add chapter: %w", err)
	}
	return nil
}
