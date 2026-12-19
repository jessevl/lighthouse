<p align="center"><img src="frontend/public/icons/app-icon.svg" alt="" width="96" height="96"></p>

<h1 align="center">Lighthouse</h1>

<p align="center"><b>Your feeds, books, podcasts and videos, read in one calm place.</b></p>

<p align="center">
  <a href="https://github.com/jessevl/lighthouse/actions/workflows/check.yml"><img src="https://github.com/jessevl/lighthouse/actions/workflows/check.yml/badge.svg" alt="Checks"></a>
  <a href="https://github.com/jessevl/lighthouse/releases/latest"><img src="https://img.shields.io/github/v/release/jessevl/lighthouse?color=C24F3B" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-6F6A64" alt="License: AGPL-3.0"></a>
  <a href="https://github.com/jessevl/yard"><img src="https://img.shields.io/badge/part%20of-Yard%20suite-E8705F" alt="Part of the Yard suite"></a>
</p>

Lighthouse gathers what you read, listen to and watch, and gives it back to you as one calm, paged edition each morning. Feeds read like a good magazine, podcasts and videos keep their place across devices, and books sit on the same shelf.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/today-dark.webp"><img src="docs/screenshots/today.webp" alt="Today's cover: the top story, and what is in the edition"></picture>

<a href="https://github.com/jessevl/yard"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/yard-dark.webp"><img src="docs/images/yard.webp" alt="Part of the Yard suite. Lighthouse runs on its own, and is at its best inside Yard: one install, one sign-in for the household, backups, your own domain and updates. Get Yard."></picture></a>

## Highlights

### Today, a morning edition

Every morning your unread stories are bound into a paged edition, with sections by folder, top stories, long reads and a briefing, fitted to your screen. It ends, so you can be done.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/section-dark.webp"><img src="docs/screenshots/section.webp" alt="A section of the edition with three stories"></picture>

### Feeds that read beautifully

RSS, Atom and JSON Feed with the full text fetched for you, in paged, multi-column type. Start on the laptop and continue from the same paragraph on the phone.

| | |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/feeds-dark.webp"><img src="docs/screenshots/feeds.webp" alt="All feeds: stories grouped by time"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/reader-dark.webp"><img src="docs/screenshots/reader.webp" alt="A story beside the list"></picture> |
| **Feeds.** A front page for every folder. | **Reader.** The story beside the list, or full screen. |

### Listen and watch

One podcast queue shared by every device, with chapters, and speed and skips per show. YouTube channels without the related videos, with sponsor segments skipped and Shorts left out.

### Books, and e-ink

An EPUB library with progress and highlights synced, and a theme for e-paper tablets: two inks, no motion, and pages instead of scrolling.

| | |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/books-dark.webp"><img src="docs/screenshots/books.webp" alt="The book you are reading, and the library"></picture> | <img src="docs/screenshots/e-ink.webp" alt="A story in two columns in the e-ink theme"> |
| **Books.** Pick up where you stopped. | **E-ink.** A story in pages, in two inks. |

## Everything else

| | |
| --- | --- |
| **Search** | One palette over stories, feeds, episodes, videos and books, with full-text search. |
| **Read later** | Synced between devices, with an offline copy on each. |
| **Phone** | A phone layout with five tabs and swipe rows. Install it from the browser. |
| **Offline** | Saved stories, downloaded episodes and books work without a connection. |
| **With Compass** | Summaries, translation and stories read aloud, all on your own server with [Compass](https://github.com/jessevl/compass). |

## Install

### With Yard (recommended)

In [Yard](https://github.com/jessevl/yard), open Apps › Pre-built apps and install Lighthouse.

### On its own, with Docker Compose

```yaml
services:
  lighthouse:
    image: ghcr.io/jessevl/lighthouse:latest
    restart: unless-stopped
    ports: ["3011:3011"]
    environment:
      SECRET_KEY: ${SECRET_KEY}              # openssl rand -hex 32
      LIGHTHOUSE_ADMIN_EMAIL: you@example.com
      LIGHTHOUSE_ADMIN_PASSWORD: ${ADMIN_PASSWORD}
    volumes: ["lighthouse-data:/data"]
volumes:
  lighthouse-data:
```

Open `http://your-server:3011`, sign in and add your first feeds, or import an OPML file. [deploy/README.md](deploy/README.md) lists every setting and explains the reverse proxy, recovery and backups.

## Not supported

- **Phone apps from a store.** Add Lighthouse to the home screen from the browser.

More in [docs/limitations.md](docs/limitations.md).

## Documentation

- [Product](docs/product.md): what each section does, and the keyboard shortcuts
- [Deployment](deploy/README.md): settings, the proxy, recovery and backups
- [Architecture](docs/architecture.md): the scheduler, the data model, the player and offline
- [API](docs/api/README.md): the endpoints, with their Miniflux compatibility

## Contributing

Go and [PocketBase](https://pocketbase.io) on the server, React and TypeScript on [Frameer](https://github.com/jessevl/frameer) in the browser. `make check` runs every check. Read [CONTRIBUTING.md](CONTRIBUTING.md) to get started, or [AGENTS.md](AGENTS.md) if you work with a coding agent.

## License

[AGPL-3.0](LICENSE). Other people's work is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Report security issues privately through GitHub's *Report a vulnerability* ([SECURITY.md](SECURITY.md)).
