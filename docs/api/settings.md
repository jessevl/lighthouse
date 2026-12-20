# Settings, account and health

Go: `backend/internal/settings` (store, seed, routes), Frameer's Go kit `secretbox` (encryption; `github.com/jessevl/frameer/go`), `backend/internal/server/health.go`, `me.go`. Collection: `settings` (`key`, `value` as JSON, `scope`), unique on `(scope, key)`.

## Settings

Settings are dot-notation keys with JSON values in one of two scopes: `system` (the whole server) or `user:<id>`. In requests, a key that starts with `user.` is the user's own (the prefix is stripped when stored); any other key is a server setting, and changing one needs an admin (the owner or an admin; [accounts.md](accounts.md)). A member reads their own scope and the module switches (`modules.*` except the NRC sign-in) and nothing else of the server's. The reading preferences that are a person's own live in their scope: `user.feeds.default_content_fetch_policy` and `user.filters.hide_puzzles`. Most of the app's preferences (theme, reading options, Listen and Watch defaults) are kept on the device, not here. Keys are letters, digits, `_`, `.` and `-` (at most 128 characters) and a value is at most 64 KB, for admins and users alike (`400` otherwise); a bulk `PUT` stores all its keys or none. A `403` for a server key refuses the whole request before anything is stored.

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/settings` | The server settings as a nested object (a member: the module switches only), with the user's under `user`. |
| `PUT` | `/v1/settings` | A flat object of keys and values, server and `user.` keys mixed. Returns the same as `GET`. `403` for a server key without admin. |
| `GET` | `/v1/settings/:key` | `{key, value}`: the user's value first, then the server's (a prefix such as `modules` returns the nested object); `404` when neither exists. |
| `PUT` | `/v1/settings/:key` | `{value}` → `{key, value}` (a secret comes back masked). |
| `GET` | `/v1/settings/stats` | `{database: {size_bytes, entry_count, feed_count}, cache: {covers_bytes, total_bytes, speech_bytes}, library: {feeds, shows, channels, failing, stories, unread, read_later, episodes, videos, up_next, books, books_bytes, books_finished, arrived}}`. The counts are the signed-in person's own; `size_bytes` and `speech_bytes` (the server voice's cache, `DATA_DIR/cache/speech`) are 0 for a member. `library` is what Settings' statistics show: followed feeds by kind (`feeds` are article feeds; the Saved source and the quiet sources of videos opened from search are not counted) and how many are failing, stories (article entries, not removed) with `unread` and `read_later`, `episodes` and `videos`, the `up_next` queue, books with their total file size and how many are finished, and `arrived`: the stories the person's article feeds brought on each of the last 14 days (UTC, oldest first, today last; saved links and hidden stories not counted). |
| `POST` | `/v1/settings/cache/clear` | Admin. Deletes the cached cover files under `DATA_DIR/cache/covers`. `{deleted}`. |
| `POST` | `/v1/settings/cleanup` | Admin. Runs the retention cleanup now (the scheduler's). `{success: true}`. |
| `POST` | `/v1/settings/cleanup/older-than` | Anyone, for their own articles only. `{days}` (a positive integer): deletes entries (with their enclosures, progress and queue rows) published before that, Read later kept while `retention.keep_starred` is on. `{deleted}`. |

Server settings seeded on start (the Go `Seed`, only missing keys are inserted, so changed values survive restarts):

| Key | Default | Meaning |
| --- | --- | --- |
| `modules.books.enabled` | `true` | Books is on for a new install. Turning it off hides the rail button and makes every `/v1/books` route answer `403`. |
| `modules.archive_today.enabled` | `false` | Lets a feed whose `content_source` is `archive_today` take its full text from archive.today's newest snapshot (`backend/internal/fulltext/archive.go`). Off, every feed reads its own pages. |
| `modules.nrc.enabled`, `modules.nrc.email`, `modules.nrc.password` | `false`, `""`, `""` | The subscriber sign-in of NRC, a Dutch newspaper, used only to fetch the full text of its articles. The password is encrypted at rest (AES-256-GCM; the key is derived from `SECRET_KEY` with HKDF-SHA256 and a fixed info string) and every read (`GET`, the `PUT` replies) shows `••••••••` when one is set. If it cannot be decrypted (a changed `SECRET_KEY`), the server treats it as unset and logs a warning; it never uses or returns the stored ciphertext as the value. Changing the email or password drops the cached NRC session. |
| `scheduler.interval_minutes` | 60 | The normal polling interval. |
| `scheduler.active_feed_interval` | 15 | Minutes, for a feed that just had new entries. |
| `scheduler.slow_feed_interval` | 360 | Minutes, for a feed with nothing new for 7 days. |
| `scheduler.error_max_backoff` | 1440 | The cap of the error backoff, in minutes. |
| `scheduler.concurrency` | 4 | Feeds fetched at once. |
| `retention.max_age_days` | 180 | Entries older than this are deleted by the cleanup. |
| `retention.max_entries_per_feed` | 500 | The newest this many are kept per feed. |
| `retention.keep_starred` | `true` | Read later is never deleted by the cleanup. |
| `retention.cleanup_interval_hours` | 24 | How often the cleanup (and the 14-day sweep) runs. |
| `database.vacuum_on_cleanup` | `true` | `VACUUM` after a cleanup that deleted rows. |
| `content.reading_time_wpm` | 265 | Words per minute for `reading_time`. |
| `filters.hide_puzzles` | `true` | A person's own (`user.filters.hide_puzzles`; not seeded, on when unset): puzzle and game entries (crosswords and the like) are never stored for them. |
| `cache.max_age_days`, `cache.max_size_mb` | 90, 500 | Limits of the cover cache. |
| `crawler.max_concurrent`, `crawler.request_delay_ms`, `crawler.max_content_length_kb` | 3, 500, 512 | Limits of full-text fetching. |

Not seeded: the AI keys (`compass.*` for the server, `user.ai.*` and `user.speech.voice*` for a person) are listed in [ai.md](ai.md#settings); `compass.token` is a secret, masked like the NRC password.

## Account

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/me` | `{id, username, name, email, role, is_admin, yard_url, art_key, …}` with Miniflux's user fields (`theme`, `language`, `timezone`, `entry_sorting_direction`, …) filled with fixed values. |
| `PUT` | `/v1/me/password` | `{current_password, new_password}` (at least 8 characters) → `{ok: true}`. `401` when the current password is wrong. |

The password lives in PocketBase (`users`); the first user is made by the setup claim or `LIGHTHOUSE_ADMIN_EMAIL` and `LIGHTHOUSE_ADMIN_PASSWORD` ([setup.md](setup.md)).

## Suite apps

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/api/suite/apps` | The other suite apps for the rail's app switcher: `{apps: [{id, name, url}]}` from `LIGHTHOUSE_SUITE_APPS` (`Name=https://address` pairs, comma-separated; the id is the lowercased name; malformed pairs and non-http(s) addresses are skipped; `{apps: []}` when unset). Signed-in people only: `401` otherwise. |

## Health

`GET /health` (no auth) returns `{status: "ok", version, modules: {nrc: {enabled}, books: {enabled}, archive_today: {enabled}}, scheduler: {running, feeds, erroring}, database: {entries, size_mb}, cache: {covers, size_mb}}`; the module switches are the seeded settings, `cache` counts `DATA_DIR/cache/covers`. The Docker health check calls it. The app reads `modules.books.enabled` from it to show or hide Books, and `modules.archive_today.enabled` to offer Feed settings' archive.today switch. `version` is the repository's `VERSION` file (the image copies it beside the API), read once at start; `"unknown"` without it.
