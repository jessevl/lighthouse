// @file golden_test.go
// @description Golden-file tests of extraction output on the fixtures in testdata/: each page is extracted and compared with its stored .golden file (image URL, then the article HTML). Differences from Mozilla's Readability are expected; a changed golden file is a reviewed change, regenerate with go test ./internal/fulltext -run Golden -update.
// Used by: go test.
package fulltext

import (
	"flag"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"testing"
)

var update = flag.Bool("update", false, "rewrite the golden files")

func TestGolden(t *testing.T) {
	cases := []struct{ name, url, rules string }{
		{"generic-news", "https://news.example.org/2026/11/depot", ""},
		{"wordpress-images", "https://blog.example.org/2026/10/slow-bicycle", ""},
		{"natgeo-rule", "https://www.nationalgeographic.com/animals/bees", ""},
		{"wired-dek", "https://www.wired.com/story/fax-comeback", ""},
		{"custom-rule", "https://comic.example.org/412", "div.strip, div.notes"},
		{"archive-snapshot", "https://archive.ph/20261105052941/https://www.example-times.com/2026/11/05/world/harbour-lights.html", ""},
	}
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			src := ""
			if c.name == "archive-snapshot" {
				src = unwrapSnapshot(fixture(t, "archive-today-snapshot.html"), c.url)
			} else {
				src = fixture(t, c.name+".html")
			}
			r := extractFromHTML(src, c.url, c.rules, log)
			if r == nil {
				t.Fatal("no article")
			}
			got := "image: " + r.ImageURL + "\n---\n" + r.Content + "\n"
			path := filepath.Join("testdata", c.name+".golden.html")
			if *update {
				if err := os.WriteFile(path, []byte(got), 0o644); err != nil {
					t.Fatal(err)
				}
				return
			}
			want, err := os.ReadFile(path)
			if err != nil {
				t.Fatalf("no golden file (run with -update): %v", err)
			}
			if string(want) != got {
				t.Errorf("output differs from %s\n--- got ---\n%s\n--- want ---\n%s", path, got, want)
			}
		})
	}
}
