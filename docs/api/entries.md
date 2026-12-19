# Entries

Go: `backend/internal/feeds` (`routes_entries.go`, `queries.go` with `queryEntries` and the entry shape, `routes_resolve.go` for chapters) and `backend/internal/media` (enclosures, media state). Tables: `entries`, `entries_fts`, `enclosures`, `entry_progress`, `queue_items`.

An entry is a story, an episode or a video: what it is follows from its feed's `kind`.

## The entry shape

`id`, `user_id`, `feed_id`, `status` (`unread`, `read`, `removed`), `hash`, `title`, `url`, `comments_url`, `published_at`, `created_at`, `changed_at`, `content` (sanitised HTML), `author`, `share_code`, `starred` (Read later), `reading_time` (minutes), `image_url`, `download_failed`, `tags`, `enclosures` (`[{id, user_id, entry_id, url, mime_type, size, media_progression}]` or null), and `feed` (`{id, user_id, feed_url, site_url, title, source_type, hide_globally, no_media_player, content_fetch_policy, kind, artwork_url, category, icon}`). Lighthouse adds:

- `media_state`: `new`, `queued`, `skipped`, `library`, `played` or `held` (a live stream or premiere that is not an ordinary video yet); `null` for articles.
- `arrived_at` (ms), `duration` (seconds; 0 when unknown).
- `media_meta`: an object with what is present of `video_id`, `chapters_url`, `chapters` (`[{t, title}]`), `transcript_url`, `transcript_type`, `short`, `live`, `left_out`.
- `progress`: `{seconds, fraction, duration, updated_at}` of the requesting user, or `null`.

## Listing

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/entries` | `{total, entries}`. |
| `GET` | `/v1/feeds/:id/entries`, `/v1/categories/:id/entries` | The same, limited to a feed or folder (`404` when it is not yours). |
| `GET` | `/v1/entries/:id` | One entry with its enclosures. |

Query parameters (all optional):

| Parameter | Meaning |
| --- | --- |
| `status` | `unread`, `read` or `removed`. |
| `starred` | `true` or `1`: only Read later. |
| `entry_ids` | A comma list of up to 500 entry ids; anything that is not an id is `400`. |
| `feed_id`, `category_id` | One feed or folder. |
| `before`, `after` | Unix seconds against `published_at` (an integer, else `400`). |
| `before_entry_id`, `after_entry_id` | Bounds for paging by an entry id: entries stored before or after that entry (ids are random, so the order is insertion order). |
| `kind` | A comma list of `articles`, `show`, `channel`. Every article view of the app passes `kind=articles`. |
| `media_state` | A comma list of media states. |
| `search` | An SQLite FTS5 `MATCH` expression over title, content, URL and author (`entries_fts`, kept current by triggers). A malformed expression is searched for as plain terms (`C++`, `foo-bar`); `400` only if that fails too. |
| `order` | `published_at` (default), `id` (insertion order), `status`, `created_at`, `category_title`. |
| `direction` | `desc` (default) or `asc`. |
| `limit`, `offset` | Default 100; `limit` is capped at 1,000. |

## Status and Read later

| Method | Path | What it does |
| --- | --- | --- |
| `PUT` | `/v1/entries` | `{entry_ids, status}` with `read`, `unread` or `removed`. `204`. |
| `PUT` | `/v1/entries/:id/bookmark` | `{starred: true|false}` sets Read later; an empty body toggles it. `204`. |

A list without `status` leaves out removed stories of article feeds (a hidden story, see Mute rules in `feeds.md`); `status=removed` asks for them.

`POST /v1/save` `{url}` saves any web address as a story in Read later: the address is checked by name (`400` for a blocked or non-web address), the page is fetched to full text through the extractor (netguard `SafeFetch`), and the story is stored starred under the user's "Saved" source (a feed row with `source_type` `saved`, never fetched, left out of `GET /v1/feeds`, OPML and every entries list except `starred=true`, a `feed_id` or a search). `201` with the entry (its `feed.title` is the page's site name, else the host); `200` when the address was saved already. A page that cannot be read still saves, titled with its address; `GET /v1/entries/:id/fetch-content` tries again.

Read later is the `starred` flag, so it is the same on every device. Starred entries survive the retention cleanup while `retention.keep_starred` is on (the default); entries with a highlight always do.

## Full text

`GET /v1/entries/:id/fetch-content[?force=true]` returns `{content, url, comments_url, image_url}`. When the stored text is already a full article it is returned as is; otherwise (or with `force=true`) the page is fetched, extracted with Readability (per-site rules from `backend/internal/fulltext/rules.go`, the feed's `scraper_rules`, `user_agent` and `cookie`, and the NRC session for NRC articles; for a feed whose `content_source` is `archive_today`, archive.today's newest snapshot first), sanitised, stored with `content_fetched = 1` and a new `reading_time`. A story that links to a Hacker News item takes the article the feed text names (the HN page becomes `comments_url`); an Ask HN post keeps its text.

## Progress

Story progress (for "Continue from paragraph N" on another device) and playback positions share one table, `entry_progress`, one row per user and entry.

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/entries/progress?since=<ms>&limit=50` | Rows newer than `since`, newest first: `[{entry_id, fraction, paragraph, seconds, duration, device_id, device_name, updated_at}]`. `limit` is 1 to 200. |
| `PUT` | `/v1/entries/:id/progress` | Upsert `{fraction?, paragraph?, seconds?, duration?, device_id?, device_name?}`. `fraction` (clamped to 0..1) may be left out when `seconds` and `duration` are given. Returns the stored row. |

## Media state

| Method | Path | What it does |
| --- | --- | --- |
| `PUT` | `/v1/entries/:id/media-state` | `{state}` → `{id, media_state}`. |
| `PUT` | `/v1/entries/media-state` | `{entry_ids, state}` for 1 to 500 entries → `{updated: number[]}` (the ids that changed). |

`played` also marks the entry read. `skipped`, `library` and `played` take the entry out of Up next and Watch later. An unknown state is a `400`.

## Chapters

`GET /v1/entries/:id/chapters` returns `[{t, title}]` (seconds): the chapters stored with the entry (from `podcast:chapters` or timestamps in the notes at ingest), else the chapters file the feed names, fetched once (SSRF-checked, capped at 2 MB, 8 s timeout) and stored. No chapters is `[]`.

## Enclosures

`PUT /v1/enclosures/:id` with `{media_progression}` (the fraction played, 0 to 1) stores the Miniflux-style position on an enclosure. `204`. The app saves positions through `PUT /v1/entries/:id/progress`.

## Highlights

A highlight is a passage kept in a story: its colour (a hue name; `yellow` by default), an optional note, the quoted `text` and its anchor: `start` and `end` are offsets into the story's text (the text content of its HTML) and `paragraph` is the index of the block it starts in. A client that finds the quote elsewhere after the HTML changed sends the new place with `PUT`. Collection `entry_highlights`. Scoped to the signed-in user; another user's entry or highlight answers `404`.

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/entries/:id/highlights` | `[{id, entry_id, paragraph, start, end, text, note, color, created_at}]` in reading order. |
| `POST` | `/v1/entries/:id/highlights` | `{text, start, end, paragraph?, color?, note?, id?, created_at?}` → the highlight, `201`; `400` without `text` or with `end < start`. `id` (15 lowercase letters or digits) and `created_at` may be chosen by a client that made it offline; the same `id` again returns the stored one (`200`). `text` is kept to 5000 characters, `note` to 2000. |
| `PUT` | `/v1/entries/:id/highlights/:hid` | `{note?, color?, start?, end?, paragraph?}` → the highlight; a field left out stays. |
| `DELETE` | `/v1/entries/:id/highlights/:hid` | Deletes it. `{ok: true}`. |
| `GET` | `/v1/highlights` | Every highlight of the user, newest first, each with `entry_title`, `entry_url`, `entry_author`, `feed_id` and `feed_title` (the Commonplace). |

The retention cleanup and the entry-filter cleanup never delete an entry that has a highlight. Deleting an entry (unfollowing its feed) deletes its highlights.
