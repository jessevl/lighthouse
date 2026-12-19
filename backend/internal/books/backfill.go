// @file backfill.go
// @description One-time backfill of embedded EPUB covers: re-extracts the cover from each stored EPUB and replaces the stored one only when the new picture has more pixels.
// Used by: internal/server (started in the background on serve).
//
// Guarded by the system setting books.covers_backfilled_v1 so it runs once. On a new install there is
// nothing to repair and the first run only sets the flag; a library restored from files gets its covers.
package books

import (
	"os"
	"path/filepath"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/settings"
)

const backfillFlag = "books.covers_backfilled_v1"

// BackfillCovers runs the backfill and returns how many covers it replaced.
func BackfillCovers(app core.App, dataDir string, svc *settings.Service) (int, error) {
	if svc.Bool(backfillFlag, false) {
		return 0, nil
	}
	log := app.Logger()
	recs, err := app.FindAllRecords("books")
	if err != nil {
		return 0, err
	}
	if len(recs) > 0 {
		log.Info("book-covers: backfilling embedded covers", "books", len(recs))
	}
	r := &Routes{App: app, DataDir: dataDir, Settings: svc}
	upgraded := 0
	for _, rec := range recs {
		uid := rec.GetString("user_id")
		rel := rec.GetString("epub_path")
		if rel == "" {
			rel = relEpub(uid, rec.Id)
		}
		epub, ok := r.resolve(uid, rel)
		if !ok {
			continue
		}
		if _, err := os.Stat(epub); err != nil {
			log.Debug("book-covers: EPUB missing", "book", rec.Id)
			continue
		}
		parsed, err := ParseEpubFile(epub)
		if err != nil || len(parsed.Cover) == 0 {
			continue
		}
		// Never downgrade: keep what is on disk when it is already the larger image.
		existing := 0
		if cp, ok := r.resolve(uid, rec.GetString("cover_path")); ok {
			if data, err := os.ReadFile(cp); err == nil {
				existing = pixelArea(data)
			}
		}
		if pixelArea(parsed.Cover) <= existing {
			continue
		}
		name, content := CoverFile(parsed.Cover, parsed.CoverMime, rec.Id)
		newRel := relCover(uid, name)
		if err := WriteFileAtomic(filepath.Join(dataDir, filepath.FromSlash(newRel)), bytesReader(content)); err != nil {
			log.Debug("book-covers: cannot store cover", "book", rec.Id, "error", err)
			continue
		}
		old := rec.GetString("cover_path")
		rec.Set("cover_path", newRel)
		if err := app.Save(rec); err != nil {
			log.Debug("book-covers: cannot save book", "book", rec.Id, "error", err)
			continue
		}
		if old != "" && old != newRel {
			r.removeFile(uid, old)
		}
		upgraded++
	}
	if err := svc.Update(map[string]any{backfillFlag: true}, settings.SystemScope); err != nil {
		return upgraded, err
	}
	if len(recs) > 0 {
		log.Info("book-covers: backfill complete", "upgraded", upgraded)
	}
	return upgraded, nil
}

const seriesFlag = "books.series_backfilled_v1"

// BackfillSeries reads the series of books that have none stored yet from their EPUB files, once (the flag),
// and returns how many books got one. A book that already has a series (set by hand) is left alone.
func BackfillSeries(app core.App, dataDir string, svc *settings.Service) (int, error) {
	if svc.Bool(seriesFlag, false) {
		return 0, nil
	}
	recs, err := app.FindAllRecords("books")
	if err != nil {
		return 0, err
	}
	r := &Routes{App: app, DataDir: dataDir, Settings: svc}
	found := 0
	for _, rec := range recs {
		if rec.GetString("series") != "" {
			continue
		}
		uid := rec.GetString("user_id")
		rel := rec.GetString("epub_path")
		if rel == "" {
			rel = relEpub(uid, rec.Id)
		}
		epub, ok := r.resolve(uid, rel)
		if !ok {
			continue
		}
		parsed, err := ParseEpubFile(epub)
		if err != nil || parsed.Metadata.Series == "" {
			continue
		}
		rec.Set("series", clip(parsed.Metadata.Series, 500))
		rec.Set("series_index", parsed.Metadata.SeriesIndex)
		if err := app.Save(rec); err != nil {
			app.Logger().Debug("book-series: cannot save book", "book", rec.Id, "error", err)
			continue
		}
		found++
	}
	if err := svc.Update(map[string]any{seriesFlag: true}, settings.SystemScope); err != nil {
		return found, err
	}
	return found, nil
}
