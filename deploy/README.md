# Deploying Lighthouse

Lighthouse runs as one container: one Go binary (PocketBase underneath) serves the API and the built app on port 3011, and everything it stores lives in one volume at `/data`. The image is built from the repository's `Dockerfile`; `docker-compose.yml` at the root runs it.

| File | What it does |
| --- | --- |
| `Dockerfile` | Three stages: Node 22 builds the app (`npm ci`, `npm run build`), Go 1.27 builds `/app/lighthouse` (`CGO_ENABLED=0`, `-X main.Version`), and an Alpine runtime image holds both. `scripts/container-entrypoint.sh` fixes the ownership of `/data`, then drops to UID/GID 10001 with `su-exec`. The app is in `/app/public`. Exposes 3011, declares `/data` a volume, and checks `GET /health` every 30 s. |
| `docker-compose.yml` | The `lighthouse` service built from the `Dockerfile`, port 3011, the volume `lighthouse-data` on `/data`. `SECRET_KEY`, `LIGHTHOUSE_ADMIN_EMAIL` and `LIGHTHOUSE_ADMIN_PASSWORD` are required: Compose refuses to start without them. |
| `.env.example` | The variables to copy into `.env`. |
| `yard.yml` | The compose file Yard deploys: the published image pinned to a release, a written healthcheck, port 3011 on `127.0.0.1` only, `./data` mounted on `/data`, and the `yard.*` labels (web port 3011, health `/health`, backup mode `stop`). Yard fills `SECRET_KEY`, `LIGHTHOUSE_PUBLIC_URL`, `LIGHTHOUSE_SETUP_TOKEN` and `LIGHTHOUSE_TRUSTED_PROXY_HEADERS`. The release workflow keeps its image tag equal to `VERSION`. See [Yard](#yard). |

## Run it

```sh
git clone --recurse-submodules https://github.com/jessevl/lighthouse.git
cd lighthouse
cp .env.example .env          # set SECRET_KEY (openssl rand -hex 32), LIGHTHOUSE_ADMIN_EMAIL and LIGHTHOUSE_ADMIN_PASSWORD
docker compose up -d --build  # Lighthouse on http://localhost:3011
```

The Frameer submodule must be checked out before the build (`git submodule update --init` if you cloned without `--recurse-submodules`); the frontend stage cannot build without it. Sign in with `LIGHTHOUSE_ADMIN_EMAIL` and `LIGHTHOUSE_ADMIN_PASSWORD`.

Or use a published image instead of building: every release from `main` pushes `ghcr.io/jessevl/lighthouse` (tags `latest`, the version, `main` and the short commit):

```sh
docker run -d --name lighthouse -p 3011:3011 \
  -v lighthouse-data:/data \
  -e SECRET_KEY=$(openssl rand -hex 32) \
  -e LIGHTHOUSE_ADMIN_EMAIL=you@example.com \
  -e LIGHTHOUSE_ADMIN_PASSWORD=change-this-password \
  ghcr.io/jessevl/lighthouse:latest
```

Keep `SECRET_KEY` somewhere safe: it seals stored secrets, and a new key leaves them unreadable.

**The first account owns the server.** There is no sign-up; the owner adds the other people. The owner comes from `LIGHTHOUSE_ADMIN_EMAIL` and `LIGHTHOUSE_ADMIN_PASSWORD` (set them before the first start; they are used once, on an empty database) or from Yard's setup link. With neither there is no account at all. The owner is also the PocketBase superuser with the same e-mail and password, which can read and change every user's data; when Yard manages the accounts, the superuser is a separate database admin. Anyone who knows `LIGHTHOUSE_SETUP_TOKEN` before the first start could claim the server, so Yard keeps it to itself.

## Environment

| Variable | Default in the image | Meaning |
| --- | --- | --- |
| `SECRET_KEY` | none | Required: the server does not start without it. Seals stored secrets (the password of a newspaper sign-in, the Compass token) with AES-256-GCM. |
| `LIGHTHOUSE_ADMIN_EMAIL`, `LIGHTHOUSE_ADMIN_PASSWORD` | none | The owner, created when the database is empty and no setup token is set. Password: 8 characters to 72 bytes. Used only then; change the password later in Settings. |
| `LIGHTHOUSE_RESET_ADMIN_PASSWORD`, `LIGHTHOUSE_RESET_ADMIN_EMAIL` | none | Recovery, see [Owner and recovery](#owner-and-recovery). |
| `LIGHTHOUSE_SETUP_TOKEN` | unset | Set by Yard, never by hand: 64 hex characters. With it, the owner comes from `POST /api/setup/claim` and a one-hour link, not from `LIGHTHOUSE_ADMIN_*`. Unset, there is no claim (the route answers `404`). [docs/api/setup.md](../docs/api/setup.md) |
| `LIGHTHOUSE_PUBLIC_URL` | unset | Set by Yard: the address people use. The claim's link is built from it. |
| `LIGHTHOUSE_TRUSTED_PROXY_HEADERS` | unset | Set by Yard (`X-Forwarded-For`): the headers the client address is read from, for the rate limits. Set it only behind a proxy that overwrites them. `TRUST_PROXY=true` (or a number) is short for `X-Forwarded-For`. |
| `LIGHTHOUSE_ALLOW_ADMIN_UI` | unset | `true` opens PocketBase's dashboard at `/_/`, a database browser and editor for superusers; without it `/_/` answers `403`. It works only from your home network or tailnet: from a public address the dashboard and every superuser sign-in or token get `403`. Behind your own proxy, set `LIGHTHOUSE_TRUSTED_PROXY_HEADERS`, or every client looks local. From outside, use an SSH tunnel. Leave it off unless you need it. |
| `LIGHTHOUSE_YARD_URL`, `LIGHTHOUSE_SUITE_SECRET` | unset | Set by Yard. With both, Yard manages the accounts ([docs/api/accounts.md](../docs/api/accounts.md)). Leave them empty on a standalone server. |
| `LIGHTHOUSE_SUITE_APPS` | unset | The other suite apps for the app switcher: `Name=https://address` pairs, separated by commas. |
| `LIGHTHOUSE_COMPASS_URL`, `LIGHTHOUSE_COMPASS_TOKEN` | unset | The address and token of Compass, for AI summaries and speech ([docs/api/ai.md](../docs/api/ai.md)). |
| `ALLOW_PRIVATE_NETWORK_FEEDS` | unset | `true` lets the server fetch feeds on loopback and private addresses (10/8, 172.16/12, 192.168/16, 127/8, CGNAT, IPv6 unique-local), for feeds on your own network such as an RSS bridge or a NAS. Link-local and cloud metadata addresses stay blocked. Off by default: with it on, anyone signed in can make the server request addresses on its network. |
| `LIGHTHOUSE_DEV` | unset | Development only (the development key and owner, the dashboard open). Never set it on a server. |
| `PORT`, `HOST` | `3011`, `0.0.0.0` | Where the server listens. |
| `DATA_DIR` | `/data` | Everything stored: `pb_data/` (PocketBase), `books/` and `cache/covers/`. |
| `FRONTEND_DIR` | `/app/public` | The built app inside the image. |

Everything else (polling intervals, retention, the sign-in for NRC, a Dutch newspaper, Books on or off) is a setting in the app, stored in the database.

## Yard

[Yard](https://github.com/jessevl/yard) installs Lighthouse from `yard.yml`, calls the setup claim once and hands the person a link (valid for one hour, used once) where they choose a password; their email is their username. Until the password is set Yard can ask again and gets a fresh link (the old one stops working).

## Owner and recovery

- **Lost password.** There is no reset by e-mail (the routes answer `404`). Under Yard, "Reset the admin password" sets `LIGHTHOUSE_RESET_ADMIN_PASSWORD` (and `LIGHTHOUSE_RESET_ADMIN_EMAIL`) and restarts the app. By hand, add `LIGHTHOUSE_RESET_ADMIN_PASSWORD=<new password>` (and `LIGHTHOUSE_RESET_ADMIN_EMAIL=<account>` for an account other than the owner) to the environment and restart: at start the account's password is set and its sessions end. Then **remove the variables**, because while the password is set every start resets it. Details: [docs/api/setup.md](../docs/api/setup.md#recovery-resetting-the-admin-password).
- **Passwords** are 8 characters to 72 bytes (bcrypt reads no more). Lighthouse checks this itself and hashes the password before PocketBase's own check, which stops at 71 characters. PocketBase's own tools (the dashboard and the `superuser` command below) keep their 71-character limit, so give a superuser a password under 72.
- **Superuser access** to the database, besides the owner's own account:

```sh
docker exec -u 10001:10001 lighthouse /app/lighthouse superuser upsert you@example.com 'a long password'
```

  Run it as UID 10001 so the files it touches stay owned by the app. The owner's superuser mirror is kept in step with the owner automatically; a superuser made this way can sign in to the dashboard (`LIGHTHOUSE_ALLOW_ADMIN_UI=true`) and to PocketBase's API, but is not a Lighthouse user (`/v1` refuses superuser tokens).

## Reverse proxy

Put Lighthouse behind a reverse proxy with HTTPS for anything beyond your own machine: sign-in sends the password and then a token with every request. Allow request bodies of at least 100 MB (EPUB uploads), pass `X-Forwarded-For`, and set `LIGHTHOUSE_TRUSTED_PROXY_HEADERS=X-Forwarded-For` so the rate limits see each client rather than the proxy (Caddy, nginx with `proxy_add_x_forwarded_for` and Traefik all append the address they saw). For Caddy:

```text
lighthouse.example.com {
  request_body {
    max_size 110MB
  }
  reverse_proxy localhost:3011
}
```

Installing the PWA, its service worker and its offline caches need HTTPS (or `localhost`).

## Data and backups

Everything is in the volume at `/data`: `pb_data/` (PocketBase's SQLite databases, `data.db` and `auxiliary.db` with their `-wal` and `-shm` files while the server runs, plus its own `storage/`), `books/` (EPUBs and their covers per user) and `cache/covers/`. To back up, **stop the container and copy the volume** (Yard does the same); a plain copy of a live WAL database can miss recent writes. Restoring is putting the files back into an empty volume before the first start, with `SECRET_KEY` unchanged. Migrations run on start and only move forward; keep a backup before upgrading.

## Releases and images

`.github/workflows/release.yml` makes a release when a pushed commit's subject says `[release]`, `[minor]` or `[major]`, when someone starts it by hand, or nightly when `main` has more than docs changes since the last release. It runs CI, picks the next version, builds the image with that number (`GET /health` shows it), pushes the tags `latest`, `X.Y.Z`, `vX.Y.Z`, `main` and the short commit, commits the new `VERSION` to `main`, tags it and creates a GitHub release. The bump is a patch unless a commit since the last release says `[minor]` or `[major]`.

## Phones and tablets

The app is a PWA: open your server's address in the browser and install it from there (on Android, Chrome's "Install app" or "Add to Home screen"). The server must be reachable from the device, and over HTTPS: browsers allow the service worker, and with it installing, offline copies and the share target, only there (or on `localhost` while developing).

## Files folder and its marker

`yard.files` names the bulk-files folder, `/data/books` (uploaded EPUBs and their covers). Yard may mount it from another disk. On the first start Lighthouse writes `.lighthouse-files` into it, holding the instance id kept in `pb_data/.instance-id`. On every later start, if the folder has no marker and is empty while the database lists books, or the marker names another instance, Lighthouse logs one line saying why and exits non-zero. A folder that already holds files but has no marker is adopted.
