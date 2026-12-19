# Listen and Watch

Go: `backend/internal/media` (queue, summary, sweep, rules, media state, enclosure progress, YouTube comments and storyboards, the ingester), `backend/internal/feeds` (resolve, search, chapters), `sponsorblock` and `podcasts`. Collections: `queue_items`, `feed_media`, `media_sweeps`, `sponsor_cache`, `podcast_artwork`.

Every id in this document is a PocketBase text id (15 letters and digits) and travels as a string, in paths, bodies and answers. Every route needs a signed-in user and only ever reads or changes that user's rows; another user's queue item, entry, sweep, feed or enclosure is a `404`.

## Queues

Up next (`up_next`) and Watch later (`watch_later`) are rows of `queue_items`, so every device shares one order.

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/queue?queue=up_next` (or `watch_later`) | `{items}` in position order: `{id, queue, kind, entry_id, ref, title, position, added_at, entry}`, where `entry` is the full entry (with feed and enclosures) or `null`. |
| `POST` | `/v1/queue` | `{queue, kind, entry_id?, ref?, title?, at}` → the item. `201` when new, `200` when an entry already in that queue moved. `entry_id` is an entry id (a string; a number is a `400`); an entry of another user is a `404`. |
| `PUT` | `/v1/queue/order` | `{queue, ids}` → `{items}`, where `ids` are distinct queue item ids. Positions are renumbered from 1 in the order given; items left out follow in their old order. Every id must be in that queue (`400` otherwise). |
| `DELETE` | `/v1/queue/:id` | `204`. An entry that is still `queued` and in no other queue goes back to `library`. |
| `DELETE` | `/v1/queue?queue=up_next\|watch_later` | `204`. Empties the queue in one transaction (`400` for another queue name); as with one item, an entry that is still `queued` and in no other queue goes back to `library`. The app's Undo adds the items back one by one, in order. |

- `kind` is `episode`, `story` (an article read aloud) or `video`; anything else is a `400`. Episodes and videos need an `entry_id`; a story needs an `entry_id` or a `ref` (up to 500 characters; `title` up to 300).
- `at` is `first`, `next` (right after the first item) or `last`.
- An entry is in a queue at most once (a unique index on `user_id, queue, entry_id`). Adding an episode or video sets it `queued`.
- `position` is a real number. `first` is the first item's position minus 1, `last` the last plus 1, and `next` the midpoint of the first two (or the first plus 1 when there is only one), so a move writes one row; `order` renumbers from 1.
- New episodes and videos that arrive with the rule `up_next` (or a first fetch with `start`) are appended in the feed's `play_order`: newest first, or oldest first.

## Summary and the sweep

`GET /v1/media/summary`:

```json
{
  "listen": { "new": 4, "up_next": 3 },
  "watch":  { "new": 7, "watch_later": 2, "left_out": { "shorts": 3, "live": 1 } },
  "last_sweep": { "id": "k3m9x2q7w1p5a8z", "at": 1761600000000, "count": 9 }
}
```

`left_out` counts the last 14 days: Shorts a channel does not allow (stored as removed with `media_meta.left_out = 'short'`) and live streams or premieres held back. `last_sweep` is the newest sweep that was not undone, or `null`.

The scheduler's retention cleanup (30 s after start, then every `retention.cleanup_interval_hours`, 24 by default) moves every episode and video still `new` 14 days after it arrived to `library` and writes one `media_sweeps` row per user. `POST /v1/media/sweep/undo` with `{id}` (the sweep's id, a string; missing is a `400`, unknown or another user's a `404`) sets the entries of that sweep that are still in the library back to `new` and returns `{restored: [entry ids]}`. A sweep can be undone once.

## Media state of entries

| Method | Path | What it does |
| --- | --- | --- |
| `PUT` | `/v1/entries/:id/media-state` | `{state}` → `{id, media_state}`. `404` when the entry is not yours. |
| `PUT` | `/v1/entries/media-state` | `{entry_ids, state}` (1 to 500 ids) → `{updated: [ids]}`: the ones that are yours, in the order given. |

`state` is `new`, `queued`, `skipped`, `library`, `played` or `held`. `played` also marks the entry read; `skipped`, `library` and `played` take it out of both queues.

## Ingestion rules

What the feed engine does for a show or channel (`feeds.MediaIngester`, implemented by `media.Ingester`; the order of the calls is in `docs/architecture.md`, "Full text and media"):

- **Kind.** A YouTube feed URL is a channel; a feed where at least 60 % of the fetched items (and at least 3) carry an audio enclosure is a show; a show or channel never turns back into articles. When a plain feed becomes a show or channel, its stored entries get a `media_state` (`played` when read or an enclosure is 95 % played, `new` when unread and published in the last 14 days, else `library`) and an arrival time.
- **Arrival.** A Short the channel does not allow is stored `removed` and `skipped`; a live stream or premiere is `held`; the rest follow the feed's `arrival` rule. On a feed's first fetch the backlog goes to the library, the newest also arrives as `new` under the rule `new`, and the first-fetch `start` (`latest` or `oldest`) queues that one whatever the rule; the choice is spent when the first entries are stored.
- **YouTube probe.** For new channel entries, newest first, at most 10 per refresh (the whole feed on the first fetch): `/shorts/{id}` answers 200 for a Short and redirects for everything else (429 and 5xx mean unknown and the entry stays an ordinary video), then the watch page gives the length and whether it is live or an upcoming premiere. Every probe fails soft.
- **Held entries** are probed again on each refresh (the least recently probed first, 10 at most). One that is now an ordinary video with a length gets the arrival rule; one the page calls unavailable, or still held 14 days after it arrived, becomes `removed` and `skipped` with `media_meta.left_out = 'live'`.

## Media rules

Each show or channel has one row of rules in `feed_media`, made on the first write; reads fall back to the defaults.

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/feeds/:id/media` | The rules (defaults when the feed has none). |
| `PUT` | `/v1/feeds/:id/media` | A partial update; returns the full rules. Unknown keys are ignored, a bad value is a `400`. |

| Field | Values | Default |
| --- | --- | --- |
| `arrival` | `up_next`, `new`, `library`: where a new episode or video goes | `new` |
| `play_order` | `newest`, `oldest` | `newest` |
| `speed` | 0.5 to 3 | 1 |
| `skip_intro`, `skip_outro` | whole seconds, 0 to 600 | 0 |
| `keep_downloads` | `none`, `latest2`, `queue` | `latest2` |
| `skip_sponsors` | boolean | `true` |
| `allow_shorts` | boolean | `false` |
| `position` | integer: the order in the pane | 0 |
| `trim_silence`, `voice_boost` | `on`, `off`, or `""` to follow the user's default (Settings, Listen and Watch) | `""` |

## Enclosure progress

`PUT /v1/enclosures/:id` with `{media_progression}` (a number, the fraction played) answers `204`. A missing or non-number value is a `400`; an enclosure of another user is a `404`.

`GET /v1/enclosures/:id/file` streams the enclosure's file through the server, for a download the browser cannot make itself (many podcast hosts send no CORS headers; the app tries the host first and falls back to this route). The address is fetched through `SafeFetch` (checked on every redirect hop), for at most 60 minutes and 2 GiB. The host's `Content-Type` is passed on (the stored `mime_type` when the host sends none or `application/octet-stream`), with `Cache-Control: private, no-store`. `404` for an unknown or another user's enclosure; `502` when the host cannot be reached or answers outside 2xx.

## Lookup

| Method | Path | What it does |
| --- | --- | --- |
| `POST` | `/v1/resolve` | `{url}` → `{candidates}`: the feeds behind a pasted link. |
| `GET` | `/v1/podcasts/search?q=` | Apple's podcast directory: up to 20 `{title, author, feed_url, artwork_url, genre, episodes, subscribed_feed_id?}`, cached in memory for a day. |
| `GET` | `/v1/podcasts/top?country=&category=` | Browse: Apple's top podcasts for a country (two letters, default `us`) and an optional category (an Apple genre id), up to 30 in rank order, shaped like a search result and marked with `subscribed_feed_id`. The chart and one lookup for the feed addresses go through the iTunes client; cached in memory for six hours. Bad input answers `[]`. |

`POST /v1/resolve` takes a URL (a bare host gets `https://`; addresses that fail the SSRF check are refused). A candidate is `{feed_url, title, kind, site_url, artwork_url, description, per_week?, avg_minutes?, episodes?, subscribed_feed_id?}`; `subscribed_feed_id` is set when you already follow it. Apple Podcasts links are looked up at iTunes for the real feed. YouTube `/channel/`, `/@handle`, `/c/`, `/user/`, watch, `youtu.be`, Shorts and playlist links resolve to the channel's or playlist's feed. Anything else goes through feed discovery, and each feed found is read for its kind, artwork, cadence and episode length. A link that finds nothing returns `{candidates: []}`.

## SponsorBlock

`GET /v1/sponsorblock/:videoId?categories=sponsor,selfpromo` returns `[{start, end, category}]` in seconds, filtered to `categories` (a comma list; `sponsor` when left out; an unknown name is a `400`). Segments are fetched from SponsorBlock by the first four hex characters of the video id's SHA-256 (so SponsorBlock does not learn which video) from `sponsor.ajay.app`, and cached in `sponsor_cache`: 6 hours for a video younger than 3 days, 7 days for an older one. An upstream error returns `[]`.

## YouTube comments

`GET /v1/youtube/:videoId/comments[?continuation=]` (`400` for a video id that is not 6 to 20 letters, digits, `_` or `-`, or a continuation that is not a token) returns `{comments, next, sort: "top", count?, unavailable?}`. A comment is `{id, author, avatar_url, text, likes, published, reply_count, is_creator, pinned}`. The first call reads the watch page for YouTube's client config and the continuation of the top comments; each page is then one `POST /youtubei/v1/next` (YouTube's own web endpoint, no API key). Pages are cached in memory for 30 minutes (up to 300 pages, shared by every user: comments are public) and the answer carries `Cache-Control: private, max-age=600`. Any failure answers `{comments: [], next: null, sort: "top", unavailable: true}` with status `200`.

## YouTube captions

`GET /v1/youtube/:videoId/captions` returns `{tracks: [{lang, name, auto}], unavailable?}` (`400` for a bad video id): the caption tracks named in the cached watch page's player response (`captionTracks`; only addresses on `/api/timedtext` are kept, the address itself never leaves the server); `auto` marks YouTube's automatic track. A video without tracks is an empty list; a page that could not be read is `unavailable`. `GET /v1/youtube/:videoId/captions/:lang?auto=1` returns `{cues: [{s, e, t}], unavailable?}` in milliseconds, parsed from the json3 timed text (segments joined, blank and line-break-only events dropped, 6,000 cues and 400 characters a cue at most), fetched through `ThrottledFetch` and cached 30 minutes; `unavailable` when the track is unknown or YouTube gave nothing. Code: `backend/internal/media/captions.go`.

## YouTube storyboards

`GET /v1/youtube/:videoId/storyboard` (`400` for a video id as above) returns `{levels, paid_promo_ms?, unavailable?}`: `paid_promo_ms` is how long YouTube's own "Includes paid promotion" notice shows over the start, from the player response's `paidContentOverlay.paidContentOverlayRenderer.durationMs` (capped at 60 s; 10 s when the overlay names no length; absent for a video without one), and it is present even when `unavailable` is true. The levels are the sheets of small frames YouTube shows over its own progress bar, smallest first. A level is `{width, height, count, cols, rows, interval_ms, sheets}`: `sheets` are image addresses, each a grid of `cols × rows` frames (the last one cropped to the frames left), one frame every `interval_ms`. They come from the player's storyboard spec on the watch page, read from the same cached page as the comments' config (30 minutes), so one page fetch serves both; YouTube's single "default" picture (no interval) is left out, and only sheets on `https://i.ytimg.com/sb/` are ever returned. The answer carries `Cache-Control: private, max-age=3600`. Any failure answers `{levels: [], unavailable: true}` with status `200`. The app uses them for the light round the video and the picture over the scrubber.

## Podcast artwork

`GET /art/{key}/{kind}/{id}?w=64|128|256|512|1024` is outside `/v1` because `<img>` cannot send the Bearer header. `key` is `art_key` from `GET /v1/me` (the user id and a 16-hex HMAC of it under a key derived from `SECRET_KEY`); `kind` is `feed` (the feed's `artwork_url`) or `entry` (the story's `image_url`); `id` is the row id. The row must belong to the key's user, and the address never carries a URL, so the route is not a proxy: anything else is a plain `404`. The original is fetched through netguard (15 MB, 80 megapixels at most), scaled down to the smallest served width at least `w` (never up) and sent as JPEG, or PNG when it has transparency, with `Cache-Control: private, max-age=31536000, immutable` and an `ETag` (`304` on `If-None-Match`). Results are files in `DATA_DIR/artcache`, named by a hash of kind, id, source URL and width (a changed picture is a new file), pruned to 256 MB every ten minutes, oldest read first.

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/podcast-artwork/:feedId?size=` | `{artwork_url}`: the feed's own `artwork_url` (from `itunes:image`), else a cached iTunes lookup by title, else a fresh one. |

Lookups are cached in `podcast_artwork` for 30 days, "not found" included; an iTunes outage is not cached. Ids are PocketBase's text ids (letters and digits; at most 50 in a batch, invalid ones are skipped), `size` is 16 to 4096 (600 otherwise), and the answer is `null` when there is no artwork.

## Channel and subreddit search

`GET /v1/search/youtube?q=` searches YouTube channels through public Piped instances, then Invidious ones; `GET /v1/search/reddit?q=` searches subreddits through Reddit's public JSON. Both run on the server to avoid CORS. The app's Add dialog uses `POST /v1/resolve` instead.

## Transcript

`GET /v1/entries/:id/transcript` answers `{segments: [{t, end?, speaker?, text}]}`: the entry's `podcast:transcript` file (`media_meta.transcript_url`), fetched through the outbound guard (8 s, 4 MB), read as WebVTT, SubRip, the namespace's JSON or HTML (the body decides, the stored type is only a hint) and kept in memory for six hours. `t` and `end` are seconds; a line without a time (plain HTML) has `t` -1. An entry without a link, an address that is refused, a failed fetch or an unreadable file answers `{segments: []}`; another user's entry is a `404`.

## YouTube search

`GET /v1/youtube/search?q=` (`400` without `q`) returns `{videos, channels, unavailable?}` from YouTube's own web search (`youtubei/v1/search`, no API key, through netguard's throttled fetch, as the comments). A video is `{video_id, title, channel_id, channel_title, duration (seconds, 0 for a live stream), published, views, thumbnail, live?}`; a channel is `{channel_id, title, handle, avatar, subscribers, description, feed_url}` (follow it with `POST /v1/feeds` and that `feed_url`). Shorts, playlists and ads are left out. Answers are cached for 15 minutes in memory and carry `Cache-Control: private, max-age=300`; any upstream failure answers `{videos: [], channels: [], unavailable: true}` with status `200`.

## Followed playlists

A playlist is followed with its feed address (`https://www.youtube.com/feeds/videos.xml?playlist_id=…`, what `POST /v1/resolve` answers for a playlist link) and is a `channel`-kind feed. Each video arriving from it carries `media_meta.pos`, its 1-based place in YouTube's feed (the playlist's order; the feed holds the first 15). Each video also carries `media_meta.channel_id`, the channel that published it (`yt:channelId`; stored at the next fetch for a video stored before), and the feed's `artwork_url` is the playlist page's own picture (read once per run when it is empty).

`GET /v1/youtube-avatar/{channelId}` (`400` for an id that is not a channel id) returns `{avatar}`: the channel page's picture at 240 px, or `""` when it could not be read; kept in memory for a day, `Cache-Control: private, max-age=3600`. The playlist's tiles use it for channels the user does not follow. The per-feed media rules apply as for a channel.
