# Feeds, folders and OPML

Go: `backend/internal/feeds` (`routes_feeds.go`, `routes_categories.go`, `routes_misc.go` for icons, OPML and search, `routes_resolve.go`). Tables: `feeds`, `feed_media`, `categories`, `icons`, `feed_icons`.

## The feed shape

`GET /v1/feeds` and `GET /v1/feeds/:id` return feeds with Miniflux's fields: `id`, `user_id`, `feed_url`, `site_url`, `title`, `description`, `checked_at`, `next_check_at`, `etag_header`, `last_modified_header`, `parsing_error_message`, `parsing_error_count`, `failing_since`, `scraper_rules`, `blocklist_rules`, `keeplist_rules`, `crawler`, `content_fetch_policy`, `user_agent`, `cookie`, `username`, `password`, `disabled`, `no_media_player`, `ignore_http_cache`, `hide_globally`, `source_type` (`rss`), `source_config`, `category` (`{id, title, user_id, hide_globally}`) and `icon` (`{feed_id, icon_id}` or null), plus Lighthouse's `kind`, `artwork_url`, `content_source`, `has_password` and `has_cookie`.

- `password` and `cookie` are always empty strings: the server keeps them and never sends them back. `has_password` and `has_cookie` say whether the feed has one. Miniflux returns them in clear; a client that shows or round-trips them sees empty fields, and saving the feed back as it came keeps the stored values (below).
- `kind` is `articles`, `show` or `channel` and decides where the feed lives: Feeds and Today for articles, Listen for shows, Watch for channels. Folders are for articles; shows and channels keep a `category_id` (the column is NOT NULL) that the app ignores.
- `content_fetch_policy` is `rss_only` (the feed's own text; the reader fetches the page when you open a story whose text is short), `on_demand` or `always` (every new story is fetched and extracted at ingest; `crawler` is set with it).
- `content_source` is where full text comes from: `site` (the story's own page, the default) or `archive_today` (archive.today's newest snapshot of the page, then the page itself when there is none or it holds only a teaser). `archive_today` only applies while the server setting `modules.archive_today.enabled` is on. `PUT` refuses any other value with `400`; a change, like the other full-text fields, marks the feed's stories to be fetched again.
- `blocklist_rules` and `keeplist_rules` are one case-insensitive regular expression per line, matched against title, URL, author and content at ingest (`backend/internal/feeds/entryfilter.go`).

## Feeds

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/feeds` | Every feed of the user, by title. |
| `GET` | `/v1/feeds/counters` | `{reads: {feedId: n}, unreads: {feedId: n}}`. |
| `PUT` | `/v1/feeds/refresh` | Refreshes every feed in the background. `204`. |
| `PUT` | `/v1/feeds/content-fetch-policy` | `{policy}` (`rss_only`, `on_demand`, `always`) for every RSS feed of the user (Settings, Reading, "Apply to all feeds"). Returns `{updated}`. |
| `POST` | `/v1/discover` | `{url}` → the feeds found at a page: `[{url, title, type}]`. The URL passes the SSRF check (by name and by every address it resolves to, [SECURITY.md](../operations/SECURITY.md#outbound-requests)). `400` when nothing can be read. |
| `GET` | `/v1/feeds/:id` | One feed. `404` if it is not yours. |
| `POST` | `/v1/feeds` | Follow a feed (below). `201` with `{feed_id, …feed}`; `409` if you already follow that `feed_url`. |
| `PUT` | `/v1/feeds/:id` | Partial update of `feed_url`, `site_url`, `title`, `description`, `crawler`, `content_fetch_policy`, `content_source`, `scraper_rules`, `blocklist_rules`, `keeplist_rules`, `user_agent`, `cookie`, `username`, `password`, `disabled`, `no_media_player`, `ignore_http_cache`, `hide_globally`, `category_id`, `source_config`, `kind`. Changing a field that affects fetching (`feed_url`, `crawler`, `content_fetch_policy`, `content_source`, `scraper_rules`, `user_agent`, `cookie`) refreshes the feed. A new `feed_url` or `site_url` passes the SSRF check (`400` otherwise). `password` and `cookie`: a non-empty string replaces the stored value, `null` clears it, an empty string or a missing field keeps it (unlike Miniflux, where an empty string clears). Returns the feed. |
| `DELETE` | `/v1/feeds/:id` | Unfollow; its entries, enclosures, media rules and queue items go with it (foreign keys cascade). `204`. |
| `PUT` | `/v1/feeds/:id/refresh` | Refresh one feed now. `204`. |
| `PUT` | `/v1/feeds/:id/mark-all-as-read` | Marks its unread entries read. `204`. |
| `GET` | `/v1/feeds/:id/icon` | `{id, data, mime_type}` (`data` is a `data:` URI); `404` without an icon. |
| `GET` | `/v1/feeds/:id/stats` | For the feed's front page: `{entries_30d, per_week, last_entry_at, unread, newest_40: [{id, status}], best_30d: [{id, title, reading_time, published_at, image_url, starred}]}`. The finish rate is computed on the device. |
| `GET` | `/v1/feeds/:id/entries` | The feed's entries; the query of [`GET /v1/entries`](entries.md#listing). |

### Following a feed

`POST /v1/feeds` takes Miniflux's fields (`feed_url` required, `category_id`, `title`, `crawler`, `content_fetch_policy`, `user_agent`, `username`, `password`, `scraper_rules`, `blocklist_rules`, `keeplist_rules`) plus:

- `kind`: `articles`, `show` or `channel`. Without it a `youtube.com/feeds/…` address is a channel and anything else is articles; a later refresh makes an articles feed a show when at least 60 % of its items (and at least 3) carry audio. A feed never changes kind back by itself.
- `media`: a partial set of media rules ([listen-watch.md](listen-watch.md#media-rules)) stored with the feed.
- `start`: `none`, `latest` or `oldest`. On the first fetch the whole backlog goes to the library; `latest` puts the newest item in Up next (Watch later for a video), `oldest` the oldest.

Without `category_id` the feed goes to the first folder by title (a "Feeds" folder is made when there is none). Without `content_fetch_policy` it takes the server default from Settings, Reading. The feed URL passes the SSRF check, the title is read from the feed when none is given (shortened to the part that names the site when the feed's title has one, "World news | The Guardian" → "The Guardian", unless a feed of that name is followed already; `feedtitle.go`), and the icon lookup and first fetch run in the background.

## Folders (categories)

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/categories` | `[{id, title, user_id, hide_globally, position}]` in `position` order. |
| `POST` | `/v1/categories` | `{title}` → the folder, `201`; `409` if the name exists. New folders go last. |
| `PUT` | `/v1/categories/order` | `{ids}`: every one of your folder ids exactly once, in the new order. Returns the folders. |
| `PUT` | `/v1/categories/:id` | `{title?, hide_globally?}` → the folder. |
| `DELETE` | `/v1/categories/:id` | `204`; `409` while the folder still holds feeds ("Move its feeds to another folder first"). |
| `PUT` | `/v1/categories/:id/mark-all-as-read` | `204`. |
| `GET` | `/v1/categories/:id/entries` | The folder's entries; the query of [`GET /v1/entries`](entries.md#listing). |

## Icons

`GET /v1/icons/:id` returns `{id, data, mime_type}`. Icons are found when a feed is added (the site page's icon links, `/favicon.ico`, `/apple-touch-icon.png`, then Google's favicon service) and stored in `icons`, linked to the feed through `feed_icons`.

## OPML

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/export` | OPML 2.0 of every feed, grouped by folder (`text/xml`). |
| `POST` | `/v1/import` | The OPML as the raw body, or JSON `{opml}`. Optional query: `kind` (`articles`, the default, `show` or `channel`) and, for a show or channel, `arrival` (`up_next`, `new` or `library`). Articles keep the file's folders (missing ones are created); a show or channel goes to the default folder and no folder is created, so only Listen or Watch list it. Skips feeds you already follow, gives new feeds the default full-text policy, then finds icons and fetches in the background. Returns `{message}` ("Imported N feeds", "N shows", "N channels"; singular for one); `400` for invalid OPML, no feeds, an unknown kind or arrival, or an arrival with articles. |

OPML carries folders and URLs only: kinds are detected again, and media rules are not exported.

## Mute rules

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/mute-rules` | The user's rules: `{id, pattern, scope, scope_id, match, action}`. |
| `POST` | `/v1/mute-rules` | `{pattern, scope, scope_id, match, action}`. `pattern` is a word or phrase (matched whole, case-insensitive) or `/regex/` (RE2). `scope` is `all`, `folder`, `feed` (`scope_id` the folder or feed, `404` if it is not the user's) or `channels` (video rules, title only); `match` is `title` or `text`; `action` is `hide` or `read`. It also applies the rule to the unread, not-Read-later stories of article feeds in scope and answers `201 {rule, count, entry_ids}`, so a client can offer Undo with `DELETE` and `PUT /v1/entries {status: unread}`. |
| `DELETE` | `/v1/mute-rules/:id` | `204`, or `404` for another user's rule. |

At ingest a new story that a rule matches is stored as `removed` (hide) or `read`. Shows are never muted. A rule of `scope: channels`, or of `scope: feed` on a channel, matches video titles: at ingest a matching new or library video is stored as `skipped`, and saving the rule leaves out the matching videos in New (`entry_ids` are those, to put back with `PUT /v1/entries/media-state {state: new}`). Article rules (`all`, `folder`) never touch videos.

## Saved views

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/views` | The user's saved views in order: `{id, name, query, position}`. |
| `POST` | `/v1/views` | `{name, query}` (both required); added at the end. `201`. |
| `PUT` | `/v1/views/:id` | Partial `{name, query}`. `404` for another user's view. |
| `PUT` | `/v1/views/order` | `{ids}` lists every view once, in the new order. |
| `DELETE` | `/v1/views/:id` | `204`. |

`query` is the search as typed in the palette, tokens included (`rust feed:verge is:unread after:7d`). The server only stores it: the client turns it into `GET /v1/entries` parameters (`search`, `feed_id`, `category_id`, `status`, `starred`, `after`).
