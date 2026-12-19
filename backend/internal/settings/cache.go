// @file cache.go
// @description Size and count of the cover cache (DATA_DIR/cache/covers) and of any flat cache folder (the speech cache), shared by /health and the settings routes, and the cache clear.
// Used by: internal/server (health), routes.go.
package settings

import (
	"os"
	"path/filepath"
)

// CoverDir is where the cover cache lives under the data directory.
func CoverDir(dataDir string) string { return filepath.Join(dataDir, "cache", "covers") }

// CoverStats totals the regular files of the cover cache. A missing directory is an empty cache.
func CoverStats(dataDir string) (bytes int64, count int) { return DirStats(CoverDir(dataDir)) }

// DirStats totals the regular files directly in dir (the cover and speech caches are flat). A missing directory is empty.
func DirStats(dir string) (bytes int64, count int) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return 0, 0
	}
	for _, e := range entries {
		info, err := e.Info()
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		bytes += info.Size()
		count++
	}
	return bytes, count
}

// ClearCovers deletes the cached covers and returns how many files went. Files that cannot be removed are skipped.
func ClearCovers(dataDir string) int {
	dir := CoverDir(dataDir)
	entries, err := os.ReadDir(dir)
	if err != nil {
		return 0
	}
	deleted := 0
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		if os.Remove(filepath.Join(dir, e.Name())) == nil {
			deleted++
		}
	}
	return deleted
}
