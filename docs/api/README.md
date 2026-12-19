# API reference

Endpoint contracts, one file per area. The API is served by the Go process in `backend/` (see [../architecture.md](../architecture.md#server-packages)); the routes live in `backend/internal/*/routes*.go`.

## Conventions

- **Base path.** Everything is under `/v1`, except `GET /health` and Yard's setup claim and claim link under `/api` ([setup.md](setup.md)), which are public.
- **Auth.** Sign in with PocketBase: `POST /api/collections/users/auth-with-password` with `{identity, password}` (the identity is the e-mail) answers `{token, record}`. Every `/v1/*` request sends `Authorization: Bearer <token>`; a missing, expired or wrong token is `401` with `{error_message}`. `POST /api/collections/users/auth-refresh` with the token exchanges it for a fresh one. A password change (`PUT /v1/me/password`) ends every older token and answers a new one. There are no API keys. The owner is created only on an empty database (`LIGHTHOUSE_ADMIN_EMAIL` and `LIGHTHOUSE_ADMIN_PASSWORD`, or under Yard the setup claim); there is no sign-up. Admins add people under `/v1/people`, or Yard pushes them ([accounts.md](accounts.md)). Admin-only routes say so.
- **Rate limit.** `/v1/*` is limited to 2,000 requests a minute per client address (in memory, the Go kit's `ratelimit`), and to 20 failed sign-ins a minute per address (after that every request from the address is refused until the minute ends, the right password too); over either the answer is `429` with `Retry-After`. The address is the connection's; the headers named in `LIGHTHOUSE_TRUSTED_PROXY_HEADERS` (or `X-Forwarded-For` with `TRUST_PROXY`) count only when set ([deploy/README.md](../../deploy/README.md)).
- **Errors.** `{ "error_message": "..." }` with the status: `400` bad input, `401`, `403` (admin only, or the Books module is off), `404`, `409` (duplicate feed or folder, a folder that still has feeds), `429`, `500`.
- **CORS** is open (`*`) for `GET, POST, PUT, DELETE, OPTIONS` with `Content-Type` and `Authorization`.
- **Ids** are strings (PocketBase's 15-character ids), in paths, bodies and responses. Entry and feed timestamps from the Miniflux-shaped tables are text (`2026-10-29 06:00:00`, UTC); the Listen and Watch fields (`arrived_at`, queue `added_at`, progress `updated_at`, sweep `at`) are milliseconds since the epoch.
- **Scope.** Every row belongs to a user; a route only sees the signed-in user's rows. Settings without the `user.` prefix are server-wide and admin-only (a member reads only the module switches).

## Miniflux compatibility

The core of the API has the shape of Miniflux's v1 API, so the routes and fields a Miniflux client uses most are there: `GET /v1/me` (with Miniflux's user fields, the preferences fixed), feeds (`GET/POST/PUT/DELETE /v1/feeds[/:id]`, `POST /v1/feeds` returns `{feed_id, …}`), `GET /v1/feeds/counters` (`{reads, unreads}`), `PUT /v1/feeds/refresh`, `PUT /v1/feeds/:id/refresh`, `PUT /v1/feeds/:id/mark-all-as-read`, `GET /v1/feeds/:id/icon`, categories (folders) with `mark-all-as-read` and `entries`, `GET /v1/entries` (`{total, entries}` with `status`, `starred`, `category_id`, `feed_id`, `before`, `after`, `before_entry_id`, `after_entry_id`, `search`, `order`, `direction`, `limit`, `offset`), `PUT /v1/entries` (`{entry_ids, status}`), `PUT /v1/entries/:id/bookmark`, `GET /v1/entries/:id/fetch-content`, `PUT /v1/enclosures/:id`, `POST /v1/discover`, `GET /v1/export` and `POST /v1/import`. Feed fields keep Miniflux's names (`scraper_rules`, `blocklist_rules`, `keeplist_rules`, `crawler`, `user_agent`, `hide_globally`, …).

What differs: Bearer tokens from PocketBase's sign-in (no `X-Auth-Token`), and ids are strings; no user, API-key, webhook, integration or `flush-history` routes; `limit` is capped at 1,000 (default 100); `GET /v1/categories/:id/feeds` and `GET /v1/feeds/:id/entries/:entryId` do not exist; `PUT /v1/entries/:id/bookmark` sets a value when given `{starred}` and toggles otherwise; a feed's `password` and `cookie` are never sent back (empty, with `has_password` and `has_cookie`), and on `PUT /v1/feeds/:id` an empty string keeps them and `null` clears them ([feeds.md](feeds.md#the-feed-shape)). Everything about kinds, media state, queues, progress, books, settings and lookup is Lighthouse's own.

## Files

| File | Covers |
| --- | --- |
| [feeds.md](feeds.md) | Feeds, folders (categories), discovery, icons, feed stats, the full-text policy, OPML import and export |
| [entries.md](entries.md) | The entry shape, listing and search, status and Read later, full text, reading and playback progress, media state, chapters, enclosure progress |
| [listen-watch.md](listen-watch.md) | Up next and Watch later, the Listen and Watch summary and the sweep, per-feed media rules, resolving a pasted link, the podcast directory, SponsorBlock, YouTube comments, podcast artwork, YouTube and Reddit search |
| [books.md](books.md) | The EPUB library, files and covers, reading progress, highlights |
| [outside.md](outside.md) | Routes that call outside services for the app: Hacker News and Reddit comment threads (caching, pacing, caps, errors) |
| [today.md](today.md) | Today's edition as the server binds it: when it binds, the answer with ETag and `304`, adding new stories, a new issue, lead and hold, Fewer like this, the evening and weekend choices, earlier issues |
| [ai.md](ai.md) | Compass, the suite's AI companion: status and test, summaries and groups on stories, translation, Today's editor's note, While you were away, the computer voice, the AI settings |
| [setup.md](setup.md) | The setup claim Yard makes (`POST /api/setup/claim`, `LIGHTHOUSE_SETUP_TOKEN`) and the claim link that sets the first password |
| [accounts.md](accounts.md) | Roles, the People routes (`/v1/people`), and the routes of Yard's suite accounts (`/api/suite/...`, sign-in with Yard) |
| [settings.md](settings.md) | Settings (server and user scope, the NRC sign-in), storage stats and cleanup, the current user and password, the suite apps list for the app switcher, `/health` |

Security notes (auth, the SSRF checks, capped reads) are in [../operations/SECURITY.md](../operations/SECURITY.md).
