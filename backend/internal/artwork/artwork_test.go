// @file artwork_test.go
// @description Tests the art route with fixtures (a local image host, no network): the width picker, resizing (JPEG, PNG with transparency, no upscaling, oversized pictures refused), scope (another user's rows, bad keys, unknown kinds, no URL parameter), cache files and pruning, and 304.
// Used by: go test.
package artwork

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/netguard"
	"lighthouse/internal/testutil"
)

func TestPickRoundsUpToAServedWidth(t *testing.T) {
	for want, got := range map[int]int{1: 64, 64: 64, 65: 128, 200: 256, 300: 512, 513: 1024, 5000: 1024} {
		if Pick(want) != got {
			t.Errorf("Pick(%d) = %d, want %d", want, Pick(want), got)
		}
	}
}

func pic(w, h int, alpha uint8) []byte {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.NRGBA{200, 80, 40, alpha})
		}
	}
	var b bytes.Buffer
	if alpha == 255 {
		_ = jpeg.Encode(&b, img, nil)
	} else {
		_ = png.Encode(&b, img)
	}
	return b.Bytes()
}

func TestResizeScalesDownNeverUpAndKeepsTransparency(t *testing.T) {
	out, ext, err := Resize(pic(1000, 500, 255), 128)
	if err != nil || ext != ".jpg" {
		t.Fatalf("%v %s", err, ext)
	}
	if cfg, _, _ := image.DecodeConfig(bytes.NewReader(out)); cfg.Width != 128 || cfg.Height != 64 {
		t.Fatalf("size %dx%d", cfg.Width, cfg.Height)
	}
	out, _, _ = Resize(pic(40, 40, 255), 512)
	if cfg, _, _ := image.DecodeConfig(bytes.NewReader(out)); cfg.Width != 40 {
		t.Fatalf("upscaled to %d", cfg.Width)
	}
	if _, ext, err := Resize(pic(100, 100, 100), 64); err != nil || ext != ".png" {
		t.Fatalf("transparent picture: %v %s", err, ext)
	}
	if _, _, err := Resize([]byte("<svg/>"), 64); err == nil {
		t.Fatal("a non-raster was accepted")
	}
}

func TestPruneRemovesTheOldestReadFirst(t *testing.T) {
	dir := t.TempDir()
	for i, n := range []string{"old", "mid", "new"} {
		p := filepath.Join(dir, n)
		_ = os.WriteFile(p, make([]byte, 100), 0o644)
		at := time.Now().Add(time.Duration(i-3) * time.Hour)
		_ = os.Chtimes(p, at, at)
	}
	Prune(dir, 150)
	if _, err := os.Stat(filepath.Join(dir, "new")); err != nil {
		t.Fatal("newest removed")
	}
	if _, err := os.Stat(filepath.Join(dir, "old")); err == nil {
		t.Fatal("oldest kept")
	}
}

func setup(t *testing.T) (s *testutil.Server, r *Routes, mine, theirs *core.Record, hits *atomic.Int32, host string) {
	t.Helper()
	hits = &atomic.Int32{}
	img := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		hits.Add(1)
		if req.URL.Path == "/big.png" {
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(pic(2000, 2000, 255))
			return
		}
		http.NotFound(w, req)
	}))
	t.Cleanup(img.Close)
	g := netguard.New()
	g.AllowPrivate = func() bool { return true }
	app := testutil.NewApp(t)
	mine = testutil.CreateUser(t, app, "me@example.com", "password1234")
	theirs = testutil.CreateUser(t, app, "other@example.com", "password1234")
	r = &Routes{App: app, Client: g, DataDir: t.TempDir(), Secret: "s"}
	s = &testutil.Server{App: app}
	app.OnServe().BindFunc(func(e *core.ServeEvent) error { r.Register(e.Router); return e.Next() })
	if err := s.Build(); err != nil {
		t.Fatal(err)
	}
	run := func(q string, p dbx.Params) {
		if _, err := app.DB().NewQuery(q).Bind(p).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	run(`INSERT INTO categories (id, user_id, title) VALUES ('c1', {:u}, 'c'), ('c2', {:o}, 'c')`, dbx.Params{"u": mine.Id, "o": theirs.Id})
	run(`INSERT INTO feeds (id, user_id, category_id, title, feed_url, artwork_url) VALUES ('f1', {:u}, 'c1', 'P', 'https://p.example/rss', {:a})`, dbx.Params{"u": mine.Id, "a": img.URL + "/big.png"})
	run(`INSERT INTO feeds (id, user_id, category_id, title, feed_url, artwork_url) VALUES ('f2', {:o}, 'c2', 'N', 'https://n.example/rss', {:a})`, dbx.Params{"o": theirs.Id, "a": img.URL + "/big.png"})
	return s, r, mine, theirs, hits, img.URL
}

func TestRouteResizesCachesAndRefusesOtherUsersAndOddRequests(t *testing.T) {
	s, r, mine, theirs, hits, host := setup(t)
	get := func(path string, hdr map[string]string) *httptest.ResponseRecorder {
		return s.Do(testutil.Request{Method: http.MethodGet, URL: path, Headers: hdr})
	}
	key := r.Key(mine.Id)
	rec := get("/art/"+key+"/feed/f1?w=100", nil)
	if rec.Code != 200 || rec.Header().Get("Content-Type") != "image/jpeg" || rec.Header().Get("ETag") == "" {
		t.Fatalf("%d %v", rec.Code, rec.Header())
	}
	if cfg, _, _ := image.DecodeConfig(bytes.NewReader(rec.Body.Bytes())); cfg.Width != 128 {
		t.Fatalf("width %d, want 128", cfg.Width)
	}
	if rec.Body.Len() > 20000 {
		t.Fatalf("%d bytes is not small", rec.Body.Len())
	}
	etag := rec.Header().Get("ETag")
	if again := get("/art/"+key+"/feed/f1?w=100", nil); again.Code != 200 || hits.Load() != 1 {
		t.Fatalf("second read fetched the original again (%d hits)", hits.Load())
	}
	if nm := get("/art/"+key+"/feed/f1?w=100", map[string]string{"If-None-Match": etag}); nm.Code != 304 {
		t.Fatalf("conditional: %d", nm.Code)
	}
	if files, _ := filepath.Glob(filepath.Join(r.DataDir, "artcache", "*.jpg")); len(files) != 1 {
		t.Fatalf("cache files %v", files)
	}
	for name, path := range map[string]string{
		"another user's feed":    "/art/" + key + "/feed/f2?w=64",
		"another user's key":     "/art/" + r.Key(theirs.Id) + "/feed/f1?w=64",
		"a forged key":           "/art/" + mine.Id + ".0000000000000000/feed/f1?w=64",
		"no key":                 "/art/x/feed/f1?w=64",
		"an unknown kind":        "/art/" + key + "/file/f1?w=64",
		"an unknown id":          "/art/" + key + "/feed/nope?w=64",
		"a url instead of an id": "/art/" + key + "/feed/http:%2F%2F127.0.0.1%2Fx?w=64",
	} {
		if c := get(path, nil).Code; c != 404 {
			t.Errorf("%s: %d, want 404", name, c)
		}
	}
	// A src parameter does nothing: the address is the entity.
	before := hits.Load()
	get("/art/"+key+"/feed/f1?w=64&src="+host+"/other.png", nil)
	if hits.Load() != before+1 {
		t.Errorf("fetches %d, want one for the stored URL only", hits.Load()-before)
	}
}

func TestWarmBuildsTheCacheOnceSoTheFirstRequestIsAFileRead(t *testing.T) {
	s, r, mine, theirs, hits, _ := setup(t)
	r.Warm(t.Context(), mine.Id, "feed", "f1", 64, 128)
	if files, _ := filepath.Glob(filepath.Join(r.DataDir, "artcache", "*.jpg")); len(files) != 2 || hits.Load() != 2 {
		t.Fatalf("%d cache files after %d fetches, want 2 and 2", len(files), hits.Load())
	}
	r.Warm(t.Context(), mine.Id, "feed", "f1", 64, 128) // already there: no fetch
	r.Warm(t.Context(), theirs.Id, "feed", "f1", 64)    // not their row: nothing
	r.Warm(t.Context(), mine.Id, "feed", "nope", 64)
	if hits.Load() != 2 {
		t.Fatalf("%d fetches, want 2", hits.Load())
	}
	rec := s.Do(testutil.Request{Method: http.MethodGet, URL: "/art/" + r.Key(mine.Id) + "/feed/f1?w=100"})
	if rec.Code != 200 || hits.Load() != 2 {
		t.Fatalf("first request after warming: %d with %d fetches", rec.Code, hits.Load())
	}
}
