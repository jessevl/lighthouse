# Books

Go: `backend/internal/books` (routes, EPUB reader, covers, backfill). Collections: `books`, `book_progress`, `book_highlights`, `book_bookmarks`. Files: `DATA_DIR/books/<userId>/<bookId>.epub` and `DATA_DIR/books/<userId>/covers/<bookId>.jpg`. The collections store these paths **relative to `DATA_DIR`**, and the API never returns a server path: `cover_path` and `epub_path` are the URLs of the cover and file routes below (or `""` when the book has none). The files are served only to the signed-in owner; the app fetches them with its token.

Books is a module that is **on** on a new server (the seed sets `modules.books.enabled` to `true`): every route here answers `403` ("Books module is not enabled") while the server setting `modules.books.enabled` is `false` (Settings, Books, which needs an admin; see [settings.md](settings.md)).

Ids are strings (PocketBase's). A book or highlight of another user answers `404`, like a missing one.

## The book shape

`{id, user_id, title, author, publisher, language, description, cover_path, epub_path, file_size, isbn, tags, metadata, created_at, updated_at, reading_progress}`. `cover_path` is `/v1/books/<id>/cover` and `epub_path` is `/v1/books/<id>/file` (empty strings when there is no cover or file). `reading_progress` is `{cfi, percentage, chapter, updated_at}` or null; only the list fills it; the single-book routes (`GET`, `POST`, `PUT`) always send null. `percentage` is 0 to 1. Times are `YYYY-MM-DD HH:MM:SS` (UTC).

## Library

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/books?search=&limit=50&offset=0` | `{total, matched, books}`, newest change first. `search` matches title and author (`LIKE`, `%` and `_` are taken literally); `limit` is 1 to 200 (invalid values give 50); `offset` is 0 or more. `total` counts the whole library and `matched` what the search found (the library again without one). |
| `GET` | `/v1/books/:id` | One book. |
| `POST` | `/v1/books` | `multipart/form-data` with `file`: an `.epub` (any letter case) of at most 100 MB (`400` "File too large (max 100MB)"; `400` for a non-multipart body, a missing file or another extension). The EPUB is parsed for its metadata and cover; a file that cannot be parsed still lands, titled after the file name. Text taken from the file is bounded (title, author and publisher 2,000 characters, description 50,000, 100 tags). Returns the book, `201`. |
| `PUT` | `/v1/books/:id` | `{title?, author?}` → the book; a blank title is ignored; `400` when neither changes anything. |
| `DELETE` | `/v1/books/:id` | Deletes the record (progress and highlights go with it), the EPUB and the cover. `{ok: true}`. |
| `GET` | `/v1/books/:id/file` | The EPUB (`application/epub+zip`, inline, `Cache-Control: private, max-age=86400`, range requests work). `404` when the file is missing. |
| `GET` | `/v1/books/:id/cover` | The cover image, `Cache-Control: no-cache`; `404` without one. |

Covers are re-encoded to JPEG, at most 1024 px wide and never enlarged (`golang.org/x/image`; JPEG, PNG, GIF and WebP are read; transparency is flattened onto white). A cover that cannot be decoded, or is over 80 megapixels, is stored as it came and keeps its own type.

The EPUB reader (`epub.go`) is deliberately tolerant: the `<rootfile>` inside `<rootfiles>` is found, attribute order and quotes do not matter, hrefs are matched against ZIP names URL-encoded or not, relative to the OPF or the archive, then by file name; a cover the manifest names but the archive lacks falls through to the next candidate and finally to any cover-looking raster image; ZIP checksums are not enforced; a damaged OPF yields what was read before the damage.

On start the server re-extracts embedded covers for books whose stored cover is smaller than the embedded one, once, in the background (`books.covers_backfilled_v1`). On a new install there is nothing to repair; the first run sets the flag.

## Progress

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/books/:id/progress` | `{cfi, percentage, chapter, updated_at}`; zeros and `updated_at: null` before the first save. |
| `PUT` | `/v1/books/:id/progress` | `{cfi?, percentage?, chapter?}`; fields left out (or of the wrong type) keep their stored value. A percentage is clamped to 0 to 1, and 0.995 or more is stored as 1 (finished). `{ok: true}`. |

The position is an EPUB CFI; the percentage drives Reading now, Finished and the library's progress. A position with a percentage and no CFI (from another client) opens at that percentage once the reader has indexed the book.

## Highlights

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/books/:id/highlights` | `[{id, book_id, cfi_range, text, note, color, chapter, created_at}]`, newest first. |
| `POST` | `/v1/books/:id/highlights` | `{cfi_range, text, note?, color?, chapter?, id?, created_at?}` (`color` defaults to `yellow`; `chapter` is the chapter the reader names) → the highlight, `201`; `400` without `cfi_range` and `text`. A client may choose `id` (15 lowercase letters or digits) and `created_at` (RFC 3339, not in the future) for a highlight made offline; the same `id` sent again returns the stored highlight (`200`), another user's `id` is `400`. |
| `PUT` | `/v1/books/:id/highlights/:hid` | `{note?, color?, chapter?}` → the highlight; a field left out stays. |
| `DELETE` | `/v1/books/:id/highlights/:hid` | Deletes it. `{ok: true}`. |

## Series, collections, covers and OPDS

`GET /v1/books` and `GET /v1/books/:id` carry `series` ("" for none) and `series_index` (0 for none); `PUT /v1/books/:id` also takes `language`, `series` (empty clears it and the number) and `series_index` (0 or more).

| Method | Path | What it does |
| --- | --- | --- |
| `PUT` | `/v1/books/:id/cover` | Multipart field `file`, a JPEG, PNG, GIF or WebP up to 10 MB; stored like an embedded cover (at most 1024 px wide JPEG). The book. `400` for a file that is not a picture. |
| `GET` | `/v1/book-collections` | `{collections: [{id, name, book_ids, created_at}]}`. |
| `POST` | `/v1/book-collections` | `{name}` (1 to 80 characters, unique per user ignoring case) → the collection, `201`; `409` when the name is taken. |
| `PUT` / `DELETE` | `/v1/book-collections/:id` | Renames (`{name}`) / deletes the collection; its books stay. |
| `PUT` / `DELETE` | `/v1/book-collections/:id/books/:bookId` | Adds / removes a book; both are idempotent. `404` for another user's collection or book. |
| `GET` | `/v1/book-opds` | `{token, path}`: the signed-in user's OPDS token (made on first ask) and the catalog path `/opds/<token>/`. |
| `POST` | `/v1/book-opds/rotate` | A new token; the old address answers `404` at once. |
| `GET` | `/opds/:token/` | The OPDS 1.2 catalog (Atom). Not under `/v1` and with no sign-in header: the 64-hex token in the address is the secret, and an unknown token is a plain `404`. Feeds: `/all` (newest first), `/series`, `/series/view?name=`, `/collections`, `/collections/:id` (acquisition feeds, 50 a page with `?page=` and next/previous links), and `/books/:id/file` (the EPUB) and `/books/:id/cover`. Scoped to the token's user; off while the Books module is off. |

## Bookmarks

A bookmark is a page the reader marked. Scoped to the signed-in user and the book, like highlights; another user's book or bookmark answers `404`.

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/books/:id/bookmarks` | `[{id, book_id, cfi, chapter, snippet, created_at}]`, newest first. |
| `POST` | `/v1/books/:id/bookmarks` | `{cfi, chapter?, snippet?, id?, created_at?}` → the bookmark, `201`; `400` without `cfi`. The snippet is cut to 300 characters. A bookmark at a `cfi` that is already marked answers the existing one with `200`. |
| `DELETE` | `/v1/books/:id/bookmarks/:bid` | Deletes it. `{ok: true}`. |
