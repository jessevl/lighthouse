// @file 050_hide_podcast_items.go
// @description Migration 050: stores the podcast episodes already in article feeds as removed, once, as ingest does
// for new ones (feedkit.IsPodcastItem: audio with only show notes, a Podcast tag, a podcast link or a podcast title).
// Read later (starred) stories, stories with highlights and the Saved source are left alone. Only rows that change are written, with
// changed_at so devices pick the change up.
// Used by: the migration runner. Idempotent (a removed row is not read again); there is no down migration.
package migrations

import (
	"encoding/json"
	"fmt"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"

	"lighthouse/internal/feedkit"
)

func init() {
	m.Register(RunHidePodcastItems, nil)
}

// RunHidePodcastItems applies migration 050.
func RunHidePodcastItems(app core.App) error {
	type row struct {
		ID    string `db:"id"`
		Title string `db:"title"`
		Body  string `db:"content"`
		URL   string `db:"url"`
		Tags  string `db:"tags"`
		Audio int    `db:"audio"`
	}
	type enclosure struct {
		URL  string `db:"url"`
		Mime string `db:"mime_type"`
	}
	const batch = 200 // bodies are read too
	last := ""
	now := feedkit.SQLNow()
	for {
		var rows []row
		err := app.DB().NewQuery(`SELECT e.id, e.title, e.content, e.url, COALESCE(e.tags, '') AS tags,
			  EXISTS (SELECT 1 FROM enclosures n WHERE n.entry_id = e.id) AS audio
			FROM entries e JOIN feeds f ON f.id = e.feed_id
			WHERE e.id > {:last} AND (f.kind = '' OR f.kind = 'articles') AND f.source_type != 'saved'
			  AND e.status != 'removed' AND e.starred = 0
			  AND e.id NOT IN (SELECT entry_id FROM entry_highlights)
			ORDER BY e.id LIMIT {:n}`).
			Bind(dbx.Params{"last": last, "n": batch}).All(&rows)
		if err != nil {
			return fmt.Errorf("read entries: %w", err)
		}
		if len(rows) == 0 {
			return nil
		}
		for _, r := range rows {
			last = r.ID
			hasAudio := false
			if r.Audio != 0 {
				var encs []enclosure
				if err := app.DB().NewQuery(`SELECT url, mime_type FROM enclosures WHERE entry_id = {:id}`).
					Bind(dbx.Params{"id": r.ID}).All(&encs); err != nil {
					return fmt.Errorf("read enclosures of %s: %w", r.ID, err)
				}
				for _, n := range encs {
					if feedkit.IsAudio(n.URL, n.Mime) {
						hasAudio = true
						break
					}
				}
			}
			var tags []string
			_ = json.Unmarshal([]byte(r.Tags), &tags) // tags that do not parse are none
			if !feedkit.IsPodcastItem(r.Title, r.URL, r.Body, tags, hasAudio) {
				continue
			}
			if _, err := app.DB().NewQuery(`UPDATE entries SET status = 'removed', changed_at = {:now} WHERE id = {:id}`).
				Bind(dbx.Params{"now": now, "id": r.ID}).Execute(); err != nil {
				return fmt.Errorf("hide entry %s: %w", r.ID, err)
			}
		}
	}
}
