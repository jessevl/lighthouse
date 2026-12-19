// @file artwork.go
// @description GET /art/{key}/{kind}/{id}?w=: a feed's artwork (kind "feed") or a story's lead picture (kind "entry") resized to one of a few widths (64, 128, 256, 512, 1024), as JPEG (PNG when the picture has transparency), so a picture drawn at 20 to 200 px does not arrive as a 3,000 px original. GET /v1/me carries the key.
// Used by: internal/server (Register on the root router; Key for /v1/me).
//
// Addressing is by entity id, never by URL, so the route is not an open proxy: the original is the URL stored on the
// user's own feed or entry row, fetched through netguard (SafeFetch). <img> cannot send the Bearer header, so the
// address carries a key: the user id and an HMAC of it under a key derived from SECRET_KEY. The key opens only
// pictures of rows whose user_id is that user. Results are kept as files under DATA_DIR/artcache (named by a hash of
// kind, id, source URL and width, so a changed picture is a new file) up to a size cap, oldest-read first out.
package artwork

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"image"
	"image/color"
	"image/draw"
	_ "image/gif" // registers the GIF decoder
	"image/jpeg"
	"image/png"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	xdraw "golang.org/x/image/draw"
	_ "golang.org/x/image/webp" // registers the WebP decoder

	"lighthouse/internal/netguard"
)

// Widths are the sizes served, ascending; Pick rounds a requested width up to one of them.
var Widths = []int{64, 128, 256, 512, 1024}

const (
	maxOriginal = 15 << 20
	maxPixels   = 80_000_000
	// CacheCap is the size the cache folder is pruned to.
	CacheCap     = 256 << 20
	pruneEvery   = 10 * time.Minute
	jpegQuality  = 82
	fetchTimeout = 10 * time.Second
)

var (
	idRe  = regexp.MustCompile(`^[A-Za-z0-9]{1,32}$`)
	keyRe = regexp.MustCompile(`^([A-Za-z0-9]{1,32})\.([0-9a-f]{16})$`)
)

// Pick returns the smallest served width that is at least want (the largest when want is beyond them all).
func Pick(want int) int {
	for _, w := range Widths {
		if w >= want {
			return w
		}
	}
	return Widths[len(Widths)-1]
}

// Routes serves the art route.
type Routes struct {
	App     core.App
	Client  *netguard.Client
	DataDir string
	// Secret is SECRET_KEY.
	Secret string

	mu        sync.Mutex
	lastPrune time.Time
	slots     chan struct{}
}

func (r *Routes) mac(userID string) string {
	h := hmac.New(sha256.New, []byte("lighthouse artwork key v1|"+r.Secret))
	h.Write([]byte(userID))
	return hex.EncodeToString(h.Sum(nil))[:16]
}

// Key is the address key of one user.
func (r *Routes) Key(userID string) string { return userID + "." + r.mac(userID) }

func (r *Routes) userOf(key string) (string, bool) {
	m := keyRe.FindStringSubmatch(key)
	if m == nil || !hmac.Equal([]byte(m[2]), []byte(r.mac(m[1]))) {
		return "", false
	}
	return m[1], true
}

// Register adds the route to the root router (the key stands for the sign-in).
func (r *Routes) Register(rt *router.Router[*core.RequestEvent]) {
	rt.GET("/art/{key}/{kind}/{id}", r.serve)
}

func notFound(e *core.RequestEvent) error {
	return e.String(http.StatusNotFound, "Not Found")
}

func (r *Routes) source(userID, kind, id string) (string, bool) {
	var table, field string
	switch kind {
	case "feed":
		table, field = "feeds", "artwork_url"
	case "entry":
		table, field = "entries", "image_url"
	default:
		return "", false
	}
	rec, err := r.App.FindFirstRecordByFilter(table, "id = {:id} && user_id = {:u}", dbx.Params{"id": id, "u": userID})
	if err != nil {
		return "", false
	}
	u := strings.TrimSpace(rec.GetString(field))
	if !strings.HasPrefix(u, "http://") && !strings.HasPrefix(u, "https://") {
		return "", false
	}
	return u, true
}

func (r *Routes) serve(e *core.RequestEvent) error {
	userID, ok := r.userOf(e.Request.PathValue("key"))
	id := e.Request.PathValue("id")
	if !ok || !idRe.MatchString(id) {
		return notFound(e)
	}
	kind := e.Request.PathValue("kind")
	want, _ := strconv.Atoi(e.Request.URL.Query().Get("w"))
	if want <= 0 || want > Widths[len(Widths)-1] {
		want = Widths[len(Widths)-1]
	}
	w := Pick(want)
	src, ok := r.source(userID, kind, id)
	if !ok {
		return notFound(e)
	}
	sum := sha256.Sum256([]byte(kind + "|" + id + "|" + src + "|" + strconv.Itoa(w)))
	name := hex.EncodeToString(sum[:])[:32]
	etag := `"` + name + `"`
	h := e.Response.Header()
	h.Set("Cache-Control", "private, max-age=31536000, immutable")
	h.Set("ETag", etag)
	h.Set("X-Content-Type-Options", "nosniff")
	if e.Request.Header.Get("If-None-Match") == etag {
		e.Response.WriteHeader(http.StatusNotModified)
		return nil
	}
	dir := filepath.Join(r.DataDir, "artcache")
	for _, ext := range []string{".jpg", ".png"} {
		if r.serveFile(e, filepath.Join(dir, name+ext), ext) {
			return nil
		}
	}
	data, ext, err := r.build(e.Request.Context(), src, w)
	if err != nil {
		h.Del("ETag")
		h.Set("Cache-Control", "no-store")
		return notFound(e)
	}
	r.store(dir, name, ext, data)
	h.Set("Content-Type", mimeOf(ext))
	h.Set("Content-Length", strconv.Itoa(len(data)))
	_, _ = e.Response.Write(data)
	return nil
}

// store writes one built picture into the cache folder (atomically) and prunes the folder.
func (r *Routes) store(dir, name, ext string, data []byte) {
	_ = os.MkdirAll(dir, 0o755)
	tmp, werr := os.CreateTemp(dir, "tmp-*")
	if werr == nil {
		_, werr = tmp.Write(data)
		_ = tmp.Close()
		if werr == nil {
			werr = os.Rename(tmp.Name(), filepath.Join(dir, name+ext))
		}
		if werr != nil {
			_ = os.Remove(tmp.Name())
		}
	}
	r.prune(dir)
}

// Warm builds the cached copies of one picture (kind "feed" or "entry") at the given widths when they are not there
// yet, so the first request for a new video's or show's picture is a file read instead of a fetch and a resize. It is
// best effort: a picture that cannot be fetched is left to the route. Builds share the route's three slots.
func (r *Routes) Warm(ctx context.Context, userID, kind, id string, widths ...int) {
	if !idRe.MatchString(id) {
		return
	}
	src, ok := r.source(userID, kind, id)
	if !ok {
		return
	}
	dir := filepath.Join(r.DataDir, "artcache")
	for _, want := range widths {
		w := Pick(want)
		sum := sha256.Sum256([]byte(kind + "|" + id + "|" + src + "|" + strconv.Itoa(w)))
		name := hex.EncodeToString(sum[:])[:32]
		if _, err := os.Stat(filepath.Join(dir, name+".jpg")); err == nil {
			continue
		}
		if _, err := os.Stat(filepath.Join(dir, name+".png")); err == nil {
			continue
		}
		data, ext, err := r.build(ctx, src, w)
		if err != nil {
			return
		}
		r.store(dir, name, ext, data)
	}
}

func mimeOf(ext string) string {
	if ext == ".png" {
		return "image/png"
	}
	return "image/jpeg"
}

func (r *Routes) serveFile(e *core.RequestEvent, path, ext string) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return false
	}
	now := time.Now()
	_ = os.Chtimes(path, now, now) // read time orders the pruning
	e.Response.Header().Set("Content-Type", mimeOf(ext))
	http.ServeContent(e.Response, e.Request, "", st.ModTime(), f)
	return true
}

// build fetches the original through netguard and resizes it.
func (r *Routes) build(ctx context.Context, src string, w int) ([]byte, string, error) {
	r.mu.Lock()
	if r.slots == nil {
		r.slots = make(chan struct{}, 3)
	}
	slots := r.slots
	r.mu.Unlock()
	select {
	case slots <- struct{}{}:
		defer func() { <-slots }()
	case <-ctx.Done():
		return nil, "", ctx.Err()
	}
	res, err := r.Client.SafeFetch(ctx, src, netguard.Request{
		Headers: map[string]string{"User-Agent": netguard.BrowserUserAgent, "Accept": "image/*, */*;q=0.5"},
		Timeout: fetchTimeout,
	})
	if err != nil {
		return nil, "", err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, "", image.ErrFormat
	}
	raw, err := netguard.ReadCapped(res, maxOriginal+1)
	if err != nil || len(raw) > maxOriginal {
		return nil, "", image.ErrFormat
	}
	return Resize(raw, w)
}

// Resize scales a picture down to at most w pixels wide (never up) and encodes it: PNG when it has transparency,
// JPEG otherwise. Pictures over 80 megapixels are refused before they are decoded.
func Resize(raw []byte, w int) ([]byte, string, error) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil {
		return nil, "", err
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width*cfg.Height > maxPixels {
		return nil, "", image.ErrFormat
	}
	src, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, "", err
	}
	b := src.Bounds()
	tw, th := b.Dx(), b.Dy()
	if tw > w {
		th = int(float64(th)*float64(w)/float64(tw) + 0.5)
		tw = w
		if th < 1 {
			th = 1
		}
	}
	var out bytes.Buffer
	if o, ok := src.(interface{ Opaque() bool }); ok && o.Opaque() {
		dst := image.NewRGBA(image.Rect(0, 0, tw, th))
		scale(dst, src, b)
		err := jpeg.Encode(&out, dst, &jpeg.Options{Quality: jpegQuality})
		return out.Bytes(), ".jpg", err
	}
	dst := image.NewNRGBA(image.Rect(0, 0, tw, th))
	scale(dst, src, b)
	if hasAlpha(dst) {
		enc := png.Encoder{CompressionLevel: png.BestSpeed}
		err := enc.Encode(&out, dst)
		return out.Bytes(), ".png", err
	}
	flat := image.NewRGBA(dst.Bounds())
	draw.Draw(flat, flat.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	draw.Draw(flat, flat.Bounds(), dst, image.Point{}, draw.Over)
	err = jpeg.Encode(&out, flat, &jpeg.Options{Quality: jpegQuality})
	return out.Bytes(), ".jpg", err
}

func scale(dst draw.Image, src image.Image, b image.Rectangle) {
	if dst.Bounds().Dx() == b.Dx() && dst.Bounds().Dy() == b.Dy() {
		draw.Draw(dst, dst.Bounds(), src, b.Min, draw.Src)
		return
	}
	xdraw.CatmullRom.Scale(dst, dst.Bounds(), src, b, xdraw.Src, nil)
}

func hasAlpha(img *image.NRGBA) bool {
	for i := 3; i < len(img.Pix); i += 4 {
		if img.Pix[i] != 0xff {
			return true
		}
	}
	return false
}

// prune keeps the cache folder under CacheCap, removing the files read longest ago; it runs at most every ten minutes.
func (r *Routes) prune(dir string) {
	r.mu.Lock()
	if time.Since(r.lastPrune) < pruneEvery {
		r.mu.Unlock()
		return
	}
	r.lastPrune = time.Now()
	r.mu.Unlock()
	Prune(dir, CacheCap)
}

// Prune removes files, oldest read first, until the folder holds at most max bytes.
func Prune(dir string, max int64) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	type file struct {
		path string
		size int64
		at   time.Time
	}
	var files []file
	var total int64
	for _, en := range entries {
		info, err := en.Info()
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		files = append(files, file{filepath.Join(dir, en.Name()), info.Size(), info.ModTime()})
		total += info.Size()
	}
	sort.Slice(files, func(i, j int) bool { return files[i].at.Before(files[j].at) })
	for _, f := range files {
		if total <= max {
			return
		}
		if os.Remove(f.path) == nil {
			total -= f.size
		}
	}
}
