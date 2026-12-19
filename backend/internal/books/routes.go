// @file routes.go
// @description The /v1/books routes: library list and detail, EPUB upload, metadata edit, delete, file and cover serving, reading progress and highlights.
// Used by: internal/server (registers them on the /v1 group).
//
// Rules held here: every query is scoped by the signed-in user's id and answers 404 for another user's row; every
// route answers 403 while the books module is off (setting modules.books.enabled); files live under
// DATA_DIR/books/<userId>/ and the collection stores their paths RELATIVE to DATA_DIR; the API never returns a server
// path, `cover_path` and `epub_path` are the URLs of the cover and file routes (or "" when there is none). The files
// stay behind sign-in: the app fetches them with its token.
package books

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	validation "ganigeorgiev.com/pocketbase/ozzo-validation/v4"
	"ganigeorgiev.com/pocketbase/pocketbase/apis"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
	"github.com/jessevl/frameer/go/apierr"

	"lighthouse/internal/settings"
)

const (
	// MaxUploadBytes is the largest EPUB accepted (100 MB).
	MaxUploadBytes = 100 * 1024 * 1024
	timeFormat     = "2006-01-02 15:04:05"
	maxJSONBody    = 1 << 20
)

// Routes holds what the handlers need.
type Routes struct {
	App      core.App
	DataDir  string
	Settings *settings.Service
}

func now() string { return time.Now().UTC().Format(timeFormat) }

// Register adds the routes to the /v1 group.
func (r *Routes) Register(g *router.RouterGroup[*core.RequestEvent]) {
	g.GET("/books", r.guard(r.list))
	// PocketBase caps request bodies at 4 MB unless a route says otherwise; an EPUB may be 100 MB.
	g.POST("/books", r.guard(r.upload)).Bind(apis.BodyLimit(MaxUploadBytes + (2 << 20)))
	g.GET("/books/{id}", r.guard(r.get))
	g.PUT("/books/{id}", r.guard(r.update))
	g.DELETE("/books/{id}", r.guard(r.remove))
	g.GET("/books/{id}/file", r.guard(r.file))
	g.GET("/books/{id}/cover", r.guard(r.cover))
	g.PUT("/books/{id}/cover", r.guard(r.putCover)).Bind(apis.BodyLimit(maxCoverUpload + (1 << 20)))
	r.registerCollections(g)
	r.registerOPDS(g)
	g.GET("/books/{id}/progress", r.guard(r.getProgress))
	g.PUT("/books/{id}/progress", r.guard(r.putProgress))
	g.GET("/books/{id}/highlights", r.guard(r.listHighlights))
	g.POST("/books/{id}/highlights", r.guard(r.addHighlight))
	g.PUT("/books/{id}/highlights/{hid}", r.guard(r.updateHighlight))
	g.DELETE("/books/{id}/highlights/{hid}", r.guard(r.deleteHighlight))
	g.GET("/books/{id}/bookmarks", r.guard(r.listBookmarks))
	g.POST("/books/{id}/bookmarks", r.guard(r.addBookmark))
	g.DELETE("/books/{id}/bookmarks/{bid}", r.guard(r.deleteBookmark))
}

// guard refuses every route while the module is off.
func (r *Routes) guard(h func(*core.RequestEvent) error) func(*core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		if !r.Settings.ModuleEnabled("books") {
			return apierr.Forbidden(e, "Books module is not enabled")
		}
		return h(e)
	}
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

func relEpub(userID, bookID string) string { return path.Join("books", userID, bookID+".epub") }
func relCover(userID, name string) string  { return path.Join("books", userID, "covers", name) }

// resolve turns a stored relative path into an absolute one, refusing anything that is not inside the user's own
// books directory (a damaged or edited row must not reach other files).
func (r *Routes) resolve(userID, rel string) (string, bool) {
	return ResolveBookPath(r.DataDir, userID, rel)
}

// ResolveBookPath is resolve without a Routes, for the backfill.
func ResolveBookPath(dataDir, userID, rel string) (string, bool) {
	if rel == "" || !filepath.IsLocal(filepath.FromSlash(rel)) || !strings.HasPrefix(rel, path.Join("books", userID)+"/") {
		return "", false
	}
	return filepath.Join(dataDir, filepath.FromSlash(rel)), true
}

func (r *Routes) writeFile(rel string, src io.Reader) error {
	dst := filepath.Join(r.DataDir, filepath.FromSlash(rel))
	return WriteFileAtomic(dst, src)
}

// WriteFileAtomic writes through a temporary file and renames it, so a reader never sees half a file.
func WriteFileAtomic(dst string, src io.Reader) error {
	if err := os.MkdirAll(filepath.Dir(dst), 0o750); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(dst), ".upload-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := io.Copy(tmp, src); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), dst)
}

func (r *Routes) removeFile(userID, rel string) {
	if p, ok := r.resolve(userID, rel); ok {
		if err := os.Remove(p); err != nil && !errors.Is(err, os.ErrNotExist) {
			r.App.Logger().Warn("books: cannot remove file", "error", err)
		}
	}
}

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

type readingProgress struct {
	CFI        string  `json:"cfi"`
	Percentage float64 `json:"percentage"`
	Chapter    string  `json:"chapter"`
	UpdatedAt  string  `json:"updated_at"`
}

func jsonOr(raw, def string) json.RawMessage {
	raw = strings.TrimSpace(raw)
	if raw == "" || raw == "null" || !json.Valid([]byte(raw)) {
		return json.RawMessage(def)
	}
	return json.RawMessage(raw)
}

type bookJSON struct {
	ID              string           `json:"id"`
	UserID          string           `json:"user_id"`
	Title           string           `json:"title"`
	Author          string           `json:"author"`
	Publisher       string           `json:"publisher"`
	Language        string           `json:"language"`
	Description     string           `json:"description"`
	CoverPath       string           `json:"cover_path"`
	EpubPath        string           `json:"epub_path"`
	FileSize        int64            `json:"file_size"`
	ISBN            string           `json:"isbn"`
	Series          string           `json:"series"`
	SeriesIndex     float64          `json:"series_index"`
	Tags            json.RawMessage  `json:"tags"`
	Metadata        json.RawMessage  `json:"metadata"`
	CreatedAt       string           `json:"created_at"`
	UpdatedAt       string           `json:"updated_at"`
	ReadingProgress *readingProgress `json:"reading_progress"`
}

func urlOrEmpty(has bool, id, kind string) string {
	if !has {
		return ""
	}
	return "/v1/books/" + id + "/" + kind
}

func formatBook(rec *core.Record, p *readingProgress) bookJSON {
	return bookJSON{
		ID: rec.Id, UserID: rec.GetString("user_id"),
		Title: rec.GetString("title"), Author: rec.GetString("author"), Publisher: rec.GetString("publisher"),
		Language: rec.GetString("language"), Description: rec.GetString("description"),
		// URLs, never server paths.
		CoverPath: urlOrEmpty(rec.GetString("cover_path") != "", rec.Id, "cover"),
		EpubPath:  urlOrEmpty(rec.GetString("epub_path") != "", rec.Id, "file"),
		FileSize:  int64(rec.GetInt("file_size")), ISBN: rec.GetString("isbn"),
		Series: rec.GetString("series"), SeriesIndex: rec.GetFloat("series_index"),
		Tags: jsonOr(rec.GetString("tags"), "[]"), Metadata: jsonOr(rec.GetString("metadata"), "{}"),
		CreatedAt: rec.GetString("created_at"), UpdatedAt: rec.GetString("updated_at"),
		ReadingProgress: p,
	}
}

func (r *Routes) findBook(e *core.RequestEvent) (*core.Record, error) {
	rec, err := e.App.FindFirstRecordByFilter("books", "id = {:id} && user_id = {:uid}",
		map[string]any{"id": e.Request.PathValue("id"), "uid": e.Auth.Id})
	if err != nil {
		return nil, apierr.NotFound(e, "Book not found")
	}
	return rec, nil
}

// decodeBody reads a JSON object; fields with unexpected types are simply absent from the typed accessors below.
func decodeBody(e *core.RequestEvent) (map[string]any, error) {
	var body map[string]any
	if err := json.NewDecoder(http.MaxBytesReader(e.Response, e.Request.Body, maxJSONBody)).Decode(&body); err != nil || body == nil {
		return nil, apierr.BadRequest(e, "Invalid JSON body")
	}
	return body, nil
}

func strField(m map[string]any, k string) (string, bool) {
	s, ok := m[k].(string)
	return s, ok
}

func saveError(e *core.RequestEvent, err error) error {
	var verr validation.Errors
	if errors.As(err, &verr) {
		return apierr.BadRequest(e, "Invalid value: "+verr.Error())
	}
	return apierr.Internal(e, err)
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

func intParam(e *core.RequestEvent, name string, def, min, max int) int {
	var n int
	if _, err := fmt.Sscanf(e.Request.URL.Query().Get(name), "%d", &n); err != nil || n < min {
		return def
	}
	if n > max {
		return max
	}
	return n
}

func likeEscape(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}

type listRow struct {
	ID          string   `db:"id"`
	UserID      string   `db:"user_id"`
	Title       string   `db:"title"`
	Author      string   `db:"author"`
	Publisher   string   `db:"publisher"`
	Language    string   `db:"language"`
	Description string   `db:"description"`
	CoverPath   string   `db:"cover_path"`
	EpubPath    string   `db:"epub_path"`
	FileSize    int64    `db:"file_size"`
	ISBN        string   `db:"isbn"`
	Series      string   `db:"series"`
	SeriesIndex float64  `db:"series_index"`
	Tags        string   `db:"tags"`
	Metadata    string   `db:"metadata"`
	CreatedAt   string   `db:"created_at"`
	UpdatedAt   string   `db:"updated_at"`
	PCFI        *string  `db:"progress_cfi"`
	PPercentage *float64 `db:"progress_percentage"`
	PChapter    *string  `db:"progress_chapter"`
	PUpdatedAt  *string  `db:"progress_updated_at"`
}

func (r *Routes) list(e *core.RequestEvent) error {
	limit := intParam(e, "limit", 50, 1, 200)
	offset := intParam(e, "offset", 0, 0, 1<<30)
	search := e.Request.URL.Query().Get("search")

	where := "books.user_id = {:uid}"
	params := map[string]any{"uid": e.Auth.Id, "limit": limit, "offset": offset}
	if search != "" {
		where += ` AND (books.title LIKE {:like} ESCAPE '\' OR books.author LIKE {:like} ESCAPE '\')`
		params["like"] = "%" + likeEscape(search) + "%"
	}
	var rows []listRow
	err := e.App.DB().NewQuery(`SELECT books.id, books.user_id, books.title, books.author, books.publisher, books.language,
		books.description, books.cover_path, books.epub_path, books.file_size, books.isbn, books.series, books.series_index, books.tags, books.metadata,
		books.created_at, books.updated_at,
		book_progress.cfi AS progress_cfi, book_progress.percentage AS progress_percentage,
		book_progress.chapter AS progress_chapter, book_progress.updated_at AS progress_updated_at
		FROM books
		LEFT JOIN book_progress ON book_progress.book_id = books.id AND book_progress.user_id = books.user_id
		WHERE ` + where + `
		ORDER BY books.updated_at DESC, books.rowid DESC
		LIMIT {:limit} OFFSET {:offset}`).Bind(params).All(&rows)
	if err != nil {
		return apierr.Internal(e, err)
	}
	var total int
	if err := e.App.DB().NewQuery(`SELECT COUNT(*) FROM books WHERE user_id = {:uid}`).Bind(map[string]any{"uid": e.Auth.Id}).Row(&total); err != nil {
		return apierr.Internal(e, err)
	}
	// `matched` is what the search found (the whole library without one); `total` stays the library's size.
	matched := total
	if search != "" {
		if err := e.App.DB().NewQuery(`SELECT COUNT(*) FROM books WHERE ` + where).Bind(params).Row(&matched); err != nil {
			return apierr.Internal(e, err)
		}
	}
	out := make([]bookJSON, 0, len(rows))
	for _, row := range rows {
		b := bookJSON{
			ID: row.ID, UserID: row.UserID, Title: row.Title, Author: row.Author, Publisher: row.Publisher,
			Language: row.Language, Description: row.Description,
			CoverPath: urlOrEmpty(row.CoverPath != "", row.ID, "cover"), EpubPath: urlOrEmpty(row.EpubPath != "", row.ID, "file"),
			FileSize: row.FileSize, ISBN: row.ISBN, Series: row.Series, SeriesIndex: row.SeriesIndex, Tags: jsonOr(row.Tags, "[]"), Metadata: jsonOr(row.Metadata, "{}"),
			CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt,
		}
		// The list carries the progress so a fresh device knows what is finished without opening each book.
		if row.PUpdatedAt != nil {
			p := &readingProgress{UpdatedAt: *row.PUpdatedAt}
			if row.PCFI != nil {
				p.CFI = *row.PCFI
			}
			if row.PPercentage != nil {
				p.Percentage = *row.PPercentage
			}
			if row.PChapter != nil {
				p.Chapter = *row.PChapter
			}
			b.ReadingProgress = p
		}
		out = append(out, b)
	}
	return e.JSON(http.StatusOK, map[string]any{"total": total, "matched": matched, "books": out})
}

func (r *Routes) get(e *core.RequestEvent) error {
	rec, err := r.findBook(e)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, formatBook(rec, nil))
}

// ---------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------

// clip bounds text taken from a file we do not control, on a rune boundary.
func clip(s string, max int) string {
	if len(s) <= max {
		return s
	}
	s = s[:max]
	for !utf8.ValidString(s) && len(s) > 0 {
		s = s[:len(s)-1]
	}
	return s
}

func (r *Routes) upload(e *core.RequestEvent) error {
	if !strings.HasPrefix(e.Request.Header.Get("Content-Type"), "multipart/form-data") {
		return apierr.BadRequest(e, "Expected multipart/form-data with an EPUB file")
	}
	// A little over the limit for the form's own framing; the file's size is checked exactly below.
	e.Request.Body = http.MaxBytesReader(e.Response, e.Request.Body, MaxUploadBytes+(1<<20))
	if err := e.Request.ParseMultipartForm(8 << 20); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			return apierr.BadRequest(e, "File too large (max 100MB)")
		}
		return apierr.BadRequest(e, "Invalid multipart form")
	}
	defer e.Request.MultipartForm.RemoveAll()
	file, hdr, err := e.Request.FormFile("file")
	if err != nil {
		return apierr.BadRequest(e, "Missing file in form data")
	}
	defer file.Close()
	if !strings.HasSuffix(strings.ToLower(hdr.Filename), ".epub") {
		return apierr.BadRequest(e, "Only EPUB files are supported")
	}
	if hdr.Size > MaxUploadBytes {
		return apierr.BadRequest(e, "File too large (max 100MB)")
	}
	return r.store(e, file, hdr)
}

func (r *Routes) store(e *core.RequestEvent, file multipart.File, hdr *multipart.FileHeader) error {
	log := e.App.Logger()
	uid := e.Auth.Id

	meta := EpubMetadata{Tags: []string{}, Extra: map[string]string{}}
	var coverData []byte
	var coverMime string
	if parsed, err := ParseEpub(file, hdr.Size); err != nil {
		log.Warn("books: failed to parse EPUB metadata", "error", err)
		// A malformed EPUB still lands in the library, titled after the file.
		name := filepath.Base(strings.ReplaceAll(hdr.Filename, `\`, "/"))
		meta.Title = name[:len(name)-len(".epub")]
	} else {
		meta, coverData, coverMime = parsed.Metadata, parsed.Cover, parsed.CoverMime
	}
	if strings.TrimSpace(meta.Title) == "" {
		meta.Title = "Untitled"
	}
	if len(meta.Tags) > 100 {
		meta.Tags = meta.Tags[:100]
	}

	id := core.GenerateDefaultRandomId()
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return apierr.Internal(e, err)
	}
	epubRel := relEpub(uid, id)
	if err := r.writeFile(epubRel, file); err != nil {
		return apierr.Internal(e, fmt.Errorf("store epub: %w", err))
	}
	coverRelPath := ""
	if len(coverData) > 0 {
		name, content := CoverFile(coverData, coverMime, id)
		coverRelPath = relCover(uid, name)
		if err := r.writeFile(coverRelPath, bytes.NewReader(content)); err != nil {
			// A book without a cover is better than no book.
			log.Warn("books: cannot store cover", "error", err)
			coverRelPath = ""
		}
	}

	col, err := e.App.FindCollectionByNameOrId("books")
	if err != nil {
		return apierr.Internal(e, err)
	}
	rec := core.NewRecord(col)
	rec.Id = id
	ts := now()
	// Text from the file is bounded: PocketBase's own text limit would otherwise reject a long description.
	rec.Set("user_id", uid)
	rec.Set("title", clip(meta.Title, 2000))
	rec.Set("author", clip(meta.Author, 2000))
	rec.Set("publisher", clip(meta.Publisher, 2000))
	rec.Set("language", clip(meta.Language, 200))
	rec.Set("description", clip(meta.Description, 50_000))
	rec.Set("isbn", clip(meta.ISBN, 200))
	rec.Set("series", clip(meta.Series, 500))
	rec.Set("series_index", meta.SeriesIndex)
	rec.Set("epub_path", epubRel)
	rec.Set("cover_path", coverRelPath)
	rec.Set("file_size", hdr.Size)
	tags, _ := json.Marshal(meta.Tags)
	extra, _ := json.Marshal(meta.Extra)
	rec.Set("tags", types.JSONRaw(tags))
	rec.Set("metadata", types.JSONRaw(extra))
	rec.Set("created_at", ts)
	rec.Set("updated_at", ts)
	if err := e.App.Save(rec); err != nil {
		r.removeFile(uid, epubRel)
		r.removeFile(uid, coverRelPath)
		return saveError(e, err)
	}
	return e.JSON(http.StatusCreated, formatBook(rec, nil))
}

// ---------------------------------------------------------------------------
// Edit, delete, files
// ---------------------------------------------------------------------------

func (r *Routes) update(e *core.RequestEvent) error {
	rec, err := r.findBook(e)
	if err != nil {
		return err
	}
	body, err := decodeBody(e)
	if err != nil {
		return err
	}
	changed := false
	if t, ok := strField(body, "title"); ok && strings.TrimSpace(t) != "" {
		rec.Set("title", strings.TrimSpace(t))
		changed = true
	}
	if a, ok := strField(body, "author"); ok {
		rec.Set("author", strings.TrimSpace(a))
		changed = true
	}
	if l, ok := strField(body, "language"); ok {
		rec.Set("language", clip(strings.TrimSpace(l), 35))
		changed = true
	}
	if sr, ok := strField(body, "series"); ok {
		rec.Set("series", clip(strings.TrimSpace(sr), 500))
		if strings.TrimSpace(sr) == "" {
			rec.Set("series_index", 0)
		}
		changed = true
	}
	if n, ok := body["series_index"].(float64); ok {
		if n < 0 || n > 100000 {
			return apierr.BadRequest(e, "Series number out of range")
		}
		rec.Set("series_index", n)
		changed = true
	}
	if !changed {
		return apierr.BadRequest(e, "No fields to update")
	}
	rec.Set("updated_at", now())
	if err := e.App.Save(rec); err != nil {
		return saveError(e, err)
	}
	return e.JSON(http.StatusOK, formatBook(rec, nil))
}

func (r *Routes) remove(e *core.RequestEvent) error {
	rec, err := r.findBook(e)
	if err != nil {
		return err
	}
	uid := e.Auth.Id
	epub := rec.GetString("epub_path")
	if epub == "" {
		epub = relEpub(uid, rec.Id)
	}
	cover := rec.GetString("cover_path")
	// The record first: its relations cascade to progress and highlights. Files that cannot go are only logged.
	if err := e.App.Delete(rec); err != nil {
		return apierr.Internal(e, err)
	}
	r.removeFile(uid, epub)
	r.removeFile(uid, cover)
	return e.JSON(http.StatusOK, map[string]any{"ok": true})
}

// asciiName keeps a title usable inside a Content-Disposition filename.
func asciiName(title string) string {
	var sb strings.Builder
	for _, c := range title {
		switch {
		case c < 0x20 || c > 0x7e, strings.ContainsRune(`"/\:*?<>|`, c):
			sb.WriteByte('-')
		default:
			sb.WriteRune(c)
		}
	}
	return sb.String()
}

func (r *Routes) file(e *core.RequestEvent) error {
	rec, err := r.findBook(e)
	if err != nil {
		return err
	}
	rel := rec.GetString("epub_path")
	if rel == "" {
		rel = relEpub(e.Auth.Id, rec.Id)
	}
	p, ok := r.resolve(e.Auth.Id, rel)
	if !ok {
		return apierr.NotFound(e, "EPUB file not found")
	}
	f, err := os.Open(p)
	if err != nil {
		return apierr.NotFound(e, "EPUB file not found")
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() {
		return apierr.NotFound(e, "EPUB file not found")
	}
	h := e.Response.Header()
	h.Set("Content-Type", "application/epub+zip")
	h.Set("Content-Disposition", `inline; filename="`+asciiName(rec.GetString("title"))+`.epub"`)
	h.Set("Cache-Control", "private, max-age=86400")
	http.ServeContent(e.Response, e.Request, "", st.ModTime(), f)
	return nil
}

func (r *Routes) cover(e *core.RequestEvent) error {
	rec, err := r.findBook(e)
	if err != nil {
		return err
	}
	rel := rec.GetString("cover_path")
	p, ok := r.resolve(e.Auth.Id, rel)
	if !ok {
		return apierr.NotFound(e, "Cover not found")
	}
	f, err := os.Open(p)
	if err != nil {
		return apierr.NotFound(e, "Cover not found")
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() {
		return apierr.NotFound(e, "Cover not found")
	}
	// Covers are normally JPEG after the re-encode; the fallback keeps the original type.
	mime := "image/jpeg"
	switch strings.ToLower(strings.TrimPrefix(path.Ext(rel), ".")) {
	case "png":
		mime = "image/png"
	case "gif":
		mime = "image/gif"
	case "webp":
		mime = "image/webp"
	}
	h := e.Response.Header()
	h.Set("Content-Type", mime)
	h.Set("Cache-Control", "no-cache")
	http.ServeContent(e.Response, e.Request, "", st.ModTime(), f)
	return nil
}
