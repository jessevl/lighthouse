# Architecture

How Lighthouse is built and why. What it does is in [product.md](product.md), the endpoints are in [api/](api/README.md), the visual rules in [design/README.md](design/README.md).

## Overview

One Go process (PocketBase with Lighthouse's own packages) serves the JSON API under `/v1`, PocketBase's sign-in under `/api`, and the built single-page app. Data lives in one directory, `DATA_DIR`. The app is a React PWA.

```mermaid
flowchart LR
  subgraph Device
    PWA["React PWA"]
    SW["Service worker"]
    Local["localStorage, Cache Storage<br/>(settings, Today's edition,<br/>offline copies, downloads)"]
    PWA --- SW --- Local
  end
  subgraph Server["Go process"]
    API["Router: /v1, /api,<br/>/health, the app"]
    Sched["Scheduler: polling,<br/>ingest, cleanup"]
    DB[("SQLite + FTS5<br/>DATA_DIR/pb_data")]
    Files[("DATA_DIR<br/>books, covers, caches")]
    API --- DB
    Sched --- DB
    API --- Files
  end
  PWA -- "HTTPS, JSON" --> API
  Sched -- "RSS, Atom, JSON Feed, pages" --> Web["Feeds and sites"]
  API -- "lookups" --> Ext["iTunes, YouTube,<br/>SponsorBlock and others"]
  API -- "optional" --> Compass["Compass<br/>(local AI)"]
  PWA -- "IFrame API, nocookie" --> YT["YouTube player"]
```

| Part | Technology |
| --- | --- |
| Server | Go, PocketBase (SQLite with FTS5, users, tokens), `gofeed`, `go-readability`, `goquery`, `bluemonday`, `x/image` |
| App | React, TypeScript, Vite, TanStack Router, Zustand, Tailwind CSS, `vite-plugin-pwa`, epub.js |
| Shared | Frameer, a git submodule at `frontend/src/frameer`: the UI kit, and a Go kit that `backend/go.mod` replaces with the submodule's `go/` folder |

## Server packages

`cmd/lighthouse` only starts things; `server.Setup` wires the packages in `backend/internal/` onto a PocketBase app.

| Package | Holds |
| --- | --- |
| `server` | The router, middleware, `/health`, `/v1/me` and people, the static app |
| `feeds` | Scheduler, RSS source, ingest, retention, icons, discovery, filters, mute rules and the feed and entry routes |
| `entrystore` | The one way to delete entries |
| `fulltext` | Article extraction, site rules, the NRC sign-in, archive.today |
| `media` | Listen and Watch: arrival rules, YouTube probes, queues, comments, storyboards, captions, search |
| `podcasts`, `sponsorblock`, `tv` | The podcast directory and artwork, SponsorBlock, live TV |
| `outside`, `netguard` | Calls to fixed outside services; the guarded HTTP client under every outgoing request |
| `edition` | Today: when an edition is due, what it takes, binding and answering it |
| `compass` | The client and background worker for Compass |
| `books`, `artwork` | The EPUB library and OPDS; resized pictures |
| `settings`, `accounts`, `suite`, `setup` | Settings store; roles and people; Yard's routes and sign-in; Yard's first setup |
| `htmlx`, `feedkit`, `httperr` | HTML sanitising, small feed helpers, errors that become `{error_message}` |

Shared behaviour comes from Frameer's Go kit: sealed secrets, the settings store, the owner's superuser mirror, the Yard gate and token check, the setup claim, rate limits, security headers, static files and the test app. Change it in Frameer, then bump the submodule.

## Data model

PocketBase collections, created by `backend/migrations`. Every API rule is empty, so only superusers reach the collections directly; the app uses `/v1`, whose handlers scope each query by the signed-in user and answer `404` for another user's row.

| Table | Holds |
| --- | --- |
| `users` | The auth record: e-mail, name, `admin`, hidden `owner`, `disabled`, `sub` (the person's id in Yard) |
| `settings` | `key`, JSON `value`, `scope`: `system` for the server, `user:<id>` for a person |
| `categories` | Folders |
| `feeds` | Subscriptions: address, fetch state, rules, `kind` (`articles`, `show`, `channel`), artwork, where full text comes from |
| `feed_media` | The Listen and Watch rules of a show or channel |
| `entries`, `entries_fts` | Stories, episodes and videos; a full-text index kept in step by triggers |
| `enclosures` | Audio and video files of an entry |
| `icons`, `feed_icons` | Favicons, shared by content hash |
| `entry_progress` | Where you stopped in a story, episode or video, and on which device |
| `queue_items` | Up next and Watch later |
| `media_sweeps` | What the 14-day sweep of New moved, so it can be undone |
| `entry_highlights`, `book_highlights`, `book_bookmarks` | Highlights, notes and bookmarks |
| `books`, `book_progress` | EPUB metadata and file paths; place and percentage |
| `book_collections`, `book_collection_items`, `book_opds_tokens` | Collections; one OPDS address per person |
| `mute_rules`, `saved_views` | Mute rules; saved searches |
| `editions`, `edition_prefs` | Today's editions; time zone, evening and weekend choice, feed weights, held stories |
| `ai_texts`, `entry_ai` | Machine text by key; per entry its summary state, embedding and group |
| `sponsor_cache`, `podcast_artwork` | Cached lookups |
| `setup_claims` | Yard's one-time setup link, as a hash |

Rules:

- **A feed's `kind` decides where it lives.** Feeds, Today, Read later and folder counts see only `articles`. Folders are for articles; a show or channel has a `category_id` only because the column requires one.
- **`media_state` is separate from `status`.** `status` keeps Miniflux's meaning (`unread`, `read`, `removed`). `media_state` adds what episodes and videos need: `new`, `queued`, `skipped`, `library`, `played`, `held`.
- **Entries are unique per feed** by a SHA-256 of the item's link, or of its title and description when it has none.
- **Read later and highlighted stories survive the cleanup** (Read later while `retention.keep_starred` is on).
- **Entries are deleted only through `entrystore.Delete`**, which also removes their dependents. PocketBase's cascade runs only for single records deleted through the app, and the cleanup removes thousands of rows. A test fails when a new table refers to entries and the helper does not know it.
- **No SQL defaults and no NULLs.** PocketBase cannot express them: handlers set timestamps, and "nothing" is `''` or `0`. Timestamps are text (`YYYY-MM-DD HH:MM:SS`, UTC) compared as strings; `published_at` is ISO text.
- **File paths are stored relative to `DATA_DIR`,** and the API returns URLs, never paths, so a moved data directory keeps working.
- **Migrations are append-only and idempotent.** Add the next number; never edit one that shipped.
- **Names that hold user data** (the database, the Docker volume, storage keys and cache names) must not change: renaming one orphans the data.

## Fetching and ingest

**Scheduler.** Every `scheduler.interval_minutes` (60) it refreshes the feeds that are due, four at a time. A feed is due 15 minutes after it had news, 60 normally, 360 after a quiet week; errors back off up to a day. A daily cleanup deletes stories older than 180 days or beyond 500 per feed, sweeps New and vacuums.

**Ingest.** A refresh uses a conditional GET and then:

1. drops what the filters reject (puzzles and games, the feed's rules, mute rules);
2. skips known entries, sanitises the HTML and computes the reading time;
3. reads duration, chapters, transcript link and video id for shows and channels, and applies the arrival rule (New, the queue or the library);
4. probes new YouTube videos: a Short is stored as removed, so it is not probed again and can be counted; a live stream or premiere is held until it is an ordinary video;
5. turns a feed into a show when at least 60 % of at least three items carry audio, and hides podcast episodes in article feeds;
6. fetches full articles for feeds set to Always.

A Hacker News story takes the article address from its feed text, so no request goes to Hacker News for it.

**Feed addresses from users** go through `netguard.Client.SafeFetch`. It checks the name and every address it resolves to, on each redirect, and the dialer refuses a blocked address again when it connects, so DNS rebinding does not help. Requests to one domain are spaced 500 ms apart, with a timeout and a size limit.

## Outside services

| Service | Used for |
| --- | --- |
| Apple iTunes | Finding shows, top charts, Apple Podcasts links, missing artwork |
| YouTube (public pages and endpoints) | Resolving links, video probes, comments, captions, storyboards, search |
| SponsorBlock | Segments, asked by hash prefix so it never learns the video; cached |
| Hacker News (Algolia), Reddit | Comment threads, subreddit search |
| Piped, Invidious | Channel search |
| Wiktionary | Look up |
| Google's favicon service | The last resort for a feed icon |
| iptv-org, i.mjh.nz | Live TV channels and their guide, only when Live broadcasts is used |
| NRC, archive.today | Full text, only when set up |

Their hosts are fixed in code and called through `internal/outside` or `ThrottledFetch`, paced per host and cached. The browser itself talks to YouTube's player, and loads pictures, audio and TV streams from their own hosts.

YouTube is read without an API key, so a self-hoster needs no Google project. These lookups fail softly. Live TV offers only free channels on their broadcasters' or free TV services' own hosts; the list in the index also holds re-streams of pay channels, so each channel is checked against allowed hosts.

## Full text and media

The feed engine calls two interfaces (`feeds/interfaces.go`), so it can be tested without them.

**`Extractor`** is `internal/fulltext`. For a page it tries, in order: the feed's own selector rules, or the site's predefined ones (`rules.go`); go-readability; a few broad containers. The result is sanitised, pictures become figures with captions, and the standfirst and lead image are added. Sites with a consent wall get their cookie or the bot user agent; a bot challenge is an error, not an article. With archive.today allowed and chosen for a feed, the newest existing snapshot is read first. Lighthouse never submits a page there. Golden files in `testdata` fix the output: `go test ./internal/fulltext -run Golden -update` rewrites them; review the diff.

**`MediaIngester`** is `media.Ingester`. For one refresh the order is `PrepareFetch` (detects the kind, probes; before storing), `PlanArrivals` (the state of each new entry), `AfterInsert` (inside the transaction: adds to the queues), `FillStored` (fills in missing facts of an entry that exists) and `Reprobe` (held videos). `Sweep` runs from the cleanup.

Queue positions are real numbers: first is the head minus 1, next is between the first two, and a reorder renumbers.

## Today

`internal/edition` binds one edition per person and period: the stories, sections, order and a seed. A tick binds ahead at 06:00 in the person's time zone, or the first request after that does. The server decides because the edition must be the same on every device; nothing is chosen again later, since a page that changes under you is not an edition.

The device only lays it out. `stores/edition` asks `GET /v1/today` with an ETag and keeps the answer for offline. `lib/edition` is pure: it derives a grid from the stage, fits text to slots and puts stories on page templates. The seed makes a layout repeatable. A resize flows the pages again but never picks other stories. The phone has no templates: `lib/edition/phone` counts how many stories fit in one column, with the same heights as `phonePages.css`.

## Compass

`internal/compass` is the only code that talks to Compass; the browser never does. A worker makes one background request at a time, in this order: the edition's note, speech for Up next, embeddings and groups, summaries. It waits when Compass is busy and gives up on an item that keeps failing. Translation and digests run on demand and stream to the app.

- Everything is optional. A feature shows only when Compass offers what it needs, and nothing waits for it.
- Machine text lives in plain tables without foreign keys, because it is a cache that the cleanup prunes. A summary is keyed by a hash of the story's text, so people who follow the same feed share it.
- Two stories from different feeds are one story when their similarity stands out from each one's usual similarity to its neighbours. A plain threshold does not work: the embedding model scores unrelated stories almost as high.
- Today's editor's note is offered only when Compass runs on a graphics card: Compass writes it, checks each sentence against its story and writes it again, which takes a processor many minutes. A story goes along with the openings of other feeds' reports of the same news, because one report can be about a detail.
- Speech is cut into passages on the server, cached as MP3 and fetched a couple of passages ahead.

## Frontend

```text
frontend/src/
  routes/       the sign-in gate, the shell as a layout route, settings; routeTree.gen.ts is generated
  components/   one folder per area (map: components/COMPONENTS.md)
  stores/       Zustand stores, one concern each
  lib/          pure rules and engines: edition, player, youtube, tv, offline, pictures and helpers
  api/          the API client and the session
  hooks/ icons/ styles/
  frameer/      the design kit (submodule, never edited here)
```

**Shell.** The window's width picks the desktop or the phone shell at 768 px, so an unfolded foldable gets the desktop one. The stage is measured, not the window, to decide whether the side panel docks.

**Routes and Back.** Views are state in the entries store, not URLs; Settings has routes. Open layers (a story, a sheet, a dialog) get history entries from `lib/back-stack`, so Back closes them in order.

**Signing in.** `api/session.ts` holds the PocketBase token, renews it and is the only place that sends it. The password is never stored. Losing the network keeps the session; a refused renewal ends it. When another person signs in on a device, what the last one left there is cleared first (`lib/person-switch`).

**Styling** uses tokens only. Coral is the one accent, because a second would dilute what it marks. E-ink is a theme over the same tokens, not a separate app.

**Pictures.** Clay drawings and the e-book reader are lazy chunks. Listen, Watch and Books load when the browser is idle after the first paint. Do not import them statically from the shell, routes or stores.

## Player and video

Everything that plays goes through `lib/player/api.ts`. `controller.ts` starts an item on the engine of its kind (`audioEngine`, `storyEngine`, `lib/youtube/engine`), applies the show's rules, runs the sleep timer, saves positions and advances the queue. Starting one kind stops the others. Positions are saved every 15 seconds and on pause; on start the newer of the device's and the server's wins.

YouTube's IFrame player is loaded at runtime from `youtube-nocookie.com` with its controls off.

- **Never move the iframe in the DOM:** that reloads it. `VideoHost` is one fixed layer that places itself over the visible `[data-video-slot]`.
- For the same reason the floating window replaces the browser's picture-in-picture, which would need the iframe in another document.
- The IFrame API cannot set quality, so the menu offers YouTube's own controls for one video instead of a control that does nothing.
- Captions are drawn by Lighthouse, because YouTube's own line prints under our controls. When the server cannot read a track, YouTube's captions are used and the bar moves under the picture.

Live TV (`lib/tv`) has its own `<video>` in `TvHost`. A channel has no queue, position or chapters, so it is not a player kind, but it takes turns with the player. Its code is loaded only when the setting is on.

## Offline and sync

- **Service worker** (`vite.config.ts`): precaches the app and caches icons, covers and recent API answers. When a new version takes over, a running page reloads at a quiet moment (`lib/app-update`): within 15 s of its start, or when it is hidden and nothing plays.
- **Saved content** (`lib/offline`): books, episodes, spoken stories and Read later copies in Cache Storage, with a registry in localStorage.
- **The queue** (`lib/offline/sync-queue`): changes made offline wait in localStorage and are sent when the app is online. It sends nothing and drops nothing while nobody is signed in.
- **Storage keys** are all declared in `lib/storage-keys.ts`.

| What | Where it lives | How it moves |
| --- | --- | --- |
| Read, Read later | `entries` | Shown at once, then the API or the offline queue |
| Place in a story | `entry_progress` | Every few seconds while reading; pulled on focus and every 5 minutes |
| Playback position | `entry_progress` | Every 15 s, on pause, seek and end |
| Queues and states | `queue_items`, `entries.media_state` | Shown at once, with rollback |
| Highlights, bookmarks, book progress | their tables | Shown at once, then the API or the offline queue |
| Today | `editions` | Server only; the device keeps the last answer |
| Hues, views, reading week, reading pace | the device | Not synced |

## Performance rules

A press is answered within 100 ms and finished within 300 ms when the data is on the device. No task takes longer than 50 ms, and nothing shifts.

- A view change draws the new content in the same frame and fades it in. Do not add an exit phase.
- The header of a story is drawn first, its text one frame later.
- Pictures are requested at the size they are drawn, through `ui/ArtImg` and `GET /art/...`, with width and height set.
- Clay pictures reserve their box and draw after the first paint, one per frame.
- Long lists are windowed; cards use `content-visibility`. The next page is requested well before the end.
- Requests that do not depend on each other run together.
- An `IntersectionObserver` inside a scrolling element needs that element as `root`.

## Security

Bearer tokens on every `/v1` route, sealed secrets, guarded outgoing requests, an HTML allowlist on the way in and DOMPurify before rendering, a strict Content-Security-Policy, and EPUB pages that run no scripts. Details: [operations/SECURITY.md](operations/SECURITY.md).

## Dependencies with a reason

- `@xmldom/xmldom` is overridden to 0.8.15: epub.js asks for 0.7, which has open advisories. epub.js uses only its serializer, and only where the browser has none.
- `lucide-react` is there for Frameer; the app draws its own icons.
- The YouTube IFrame API has no npm package here: it must be loaded from YouTube.
- HLS for live TV uses the browser's own support; there is no streaming library.
