// @file health.go
// @description GET /health, public, as JSON: status, version, modules, scheduler, database, cache.
// Used by: server.Setup.
//
// Filled from what exists: the module switches from the seeded settings, feed and entry counts, the size of
// PocketBase's database file, the cover cache numbers (DATA_DIR/cache/covers) and whether the feed scheduler runs.
package server

import (
	"net/http"
	"os"
	"path/filepath"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/settings"
)

func round1(v float64) float64 { return float64(int(v*10+0.5)) / 10 }

func health(app core.App, version string, svc *settings.Service, dataDir string, schedulerRunning func() bool) func(*core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		count := func(q string) int {
			var n int
			_ = app.DB().NewQuery(q).Row(&n)
			return n
		}
		var sizeMB float64
		if st, err := os.Stat(filepath.Join(app.DataDir(), "data.db")); err == nil {
			sizeMB = round1(float64(st.Size()) / 1024 / 1024)
		}
		coverBytes, coverCount := settings.CoverStats(dataDir)
		return e.JSON(http.StatusOK, map[string]any{
			"status":  "ok",
			"version": version,
			"modules": map[string]any{
				"nrc":           map[string]bool{"enabled": svc.ModuleEnabled("nrc")},
				"books":         map[string]bool{"enabled": svc.ModuleEnabled("books")},
				"archive_today": map[string]bool{"enabled": svc.ModuleEnabled("archive_today")},
			},
			"scheduler": map[string]any{
				"running":  schedulerRunning(),
				"feeds":    count(`SELECT COUNT(*) FROM feeds WHERE disabled = 0`),
				"erroring": count(`SELECT COUNT(*) FROM feeds WHERE parsing_error_count > 0 AND disabled = 0`),
			},
			"database": map[string]any{
				"entries": count(`SELECT COUNT(*) FROM entries`),
				"size_mb": sizeMB,
			},
			"cache": map[string]any{
				"covers":  coverCount,
				"size_mb": round1(float64(coverBytes) / 1024 / 1024),
			},
		})
	}
}
