# Security

How Lighthouse protects its data and what it trusts. To report a vulnerability, see [SECURITY.md](../../SECURITY.md).

## Model

Lighthouse serves the few people its owner gives an account. Nobody can sign up. It is not built for strangers, and it needs a reverse proxy with HTTPS for anything beyond your own machine. The owner can read and change every user's data through the database admin.

## Sign-in

- **Sign-in** goes through PocketBase (`POST /api/collections/users/auth-with-password`, bcrypt hashes). Every `/v1/*` request carries a Bearer token. The token expires and the app renews it (`auth-refresh`); a password change ends every older token.
- **Without a token** only these answer: `GET /health`, the app's own files, the setup claim, and the addresses that carry a key of their own (`/opds/<token>/…` for a user's books, `/art/<key>/…` for resized feed artwork and story pictures; that key is an HMAC of the user id, and the address never names a URL). `DATA_DIR` is never served as static files.
- **On the device** the app keeps the user, the e-mail and the server address (`lighthouse-auth`) and the token (`lighthouse-auth-token`) in localStorage. The password is sent once and never stored. Signing out clears the token.
- **The first owner** comes from `LIGHTHOUSE_ADMIN_EMAIL` and `LIGHTHOUSE_ADMIN_PASSWORD` on an empty database, or under Yard from the setup claim: a constant-time token check, open until the owner sets a password, five wrong tokens block a client for a minute, and the link is single-use, lives one hour, is stored only as a SHA-256 and is masked in logs ([setup.md](../api/setup.md)). When Yard manages the accounts, see [accounts.md](../api/accounts.md).
- **The PocketBase superuser works only from the home network.** Signing in, asking for a one-time code and every request with a superuser token get `403` from a public address. Home means loopback, 10/8, 172.16/12, 192.168/16, link-local, unique-local IPv6 and 100.64.0.0/10. The dashboard at `/_/` is off unless `LIGHTHOUSE_ALLOW_ADMIN_UI=true`.
- **Wrong passwords:** 20 a minute per client address. After that every attempt from that address gets `429` with `Retry-After` until the minute ends. A device that still holds an old password can block its own address this way.
- **Rate limit:** 2,000 requests a minute per client address on `/v1/*`.
- **The client address** is the socket's. Forwarded headers count only when `LIGHTHOUSE_TRUSTED_PROXY_HEADERS` names them, and the address is taken from the right of the header, so a client cannot choose its own. Behind a proxy without this setting, every client shares the proxy's address, and the home-network check sees a local address for everyone.

## Secrets

- Secrets in the settings table (the NRC password, the Compass token) are sealed with AES-256-GCM under a key derived from `SECRET_KEY` with HKDF-SHA256 (`internal/settings`, with `secretbox` from Frameer's Go kit). The label `lighthouse settings secret v1` must never change. The API masks them (`••••••••`).
- The server does not start without `SECRET_KEY` outside development. When the key is lost, these read as unset and have to be entered again; nothing else depends on it.
- A feed's `username`, `password` and `cookie` are stored in clear in the database. The API never sends `password` or `cookie` back, only `has_password` and `has_cookie` ([feeds.md](../api/feeds.md)).

## Outbound requests

The server fetches addresses that users supply, so it guards against server-side request forgery and oversized answers.

Every such fetch goes through `netguard.Client.SafeFetch` (`backend/internal/netguard`): feed polling, the check on subscribe, discover and resolve, full text, icons, YouTube pages found from a link, and chapter files. Before each request, and again for each of at most 5 redirects:

- `ValidateFeedURL` accepts only `http` and `https`, and refuses `localhost`, `*.localhost`, `*.local`, `metadata.google.internal`, `metadata.goog` and blocked address literals.
- `AssertPublicURL` requires every address the host resolves to, IPv4 and IPv6, to be public.
- The dialer refuses a blocked address again when it connects, so a DNS answer that changes after the check does not help.

Blocked ranges (`netguard/ssrf.go`): IPv4 0/8, 10/8, 100.64/10, 127/8, 169.254/16, 172.16/12, 192.0.0/24, 192.168/16, 198.18/15, 224/4 and 240/4; IPv6 `::`, `::1`, fc00::/7, fe80::/10, fec0::/10, ff00::/8, and IPv4 inside IPv6 (mapped, compatible, NAT64 64:ff9b::/96, 6to4 2002::/16) by the IPv4 rules.

`POST /v1/feeds`, `PUT /v1/feeds/:id` (a new `feed_url` or `site_url`), `POST /v1/discover` and `POST /v1/resolve` refuse such an address with `400`. A host that does not resolve at that moment is saved, and the scheduler reports it.

`ALLOW_PRIVATE_NETWORK_FEEDS=true` allows loopback, private, CGNAT and unique-local addresses, for feeds on your own network. Link-local, unspecified, multicast and the metadata names stay refused. Leave it off on a server others can reach.

Fetches have a timeout (15 s by default), pacing per domain and a size cap (15 MB by default, 5 MB for HTML, 2 MB for chapters).

- **Full text** (`internal/fulltext`) uses the same client, with 20 s per page. A page over the cap is an error, not a cut page. The NRC sign-in talks only to `login.nrc.nl` and `www.nrc.nl`; its password is never logged and its cookies go only to `nrc.nl`. archive.today is off unless Settings and the feed both turn it on, and Lighthouse only reads existing snapshots.
- **Fixed outside services** are called through `internal/outside` or `ThrottledFetch` on hosts fixed in the code, with validated ids, a timeout, pacing and capped reads.

## Content from outside

- Article HTML and show notes go through an allowlist sanitiser before they are stored (`internal/htmlx`): no scripts, forms, objects, embeds, SVG, styles or `srcdoc`, and video frames only from YouTube and Vimeo. Stored article text is capped at 512 KB. The browser cleans stored articles, show notes and comments again with DOMPurify.
- The Content-Security-Policy allows scripts only from this origin and YouTube's player hosts.
- EPUB uploads are limited to 100 MB. The server reads only the files it needs from the archive, each up to a cap, and does not decode a cover over 80 megapixels. Books are stored under `DATA_DIR/books/<user>/`; a stored path is followed only when it stays inside that folder, and only the book's owner can download it. A book's scripts never run.

## Privacy

- No analytics and no telemetry.
- The server calls the feeds and sites you follow and the services listed in [architecture.md](../architecture.md#outside-services). Those sites see the server's address, not yours.
- The browser talks to Lighthouse and, for video, to YouTube's player (`youtube-nocookie.com`). It loads pictures, podcast audio and TV streams from their own hosts, which therefore see your address. An episode download goes to the show's host first, and through the server when that host refuses the browser.
- AI and speech run on Compass, on a server you choose. Without Compass there is neither.

## What the tests cover

| Rule | Tests in `backend/internal/` |
| --- | --- |
| One user never reaches another user's rows | `server/crossuser_test.go` |
| Blocked addresses, redirects and caps | `netguard/ssrf_test.go`, `netguard/throttle_test.go` |
| Accounts and the Yard gate | `accounts/accounts_test.go`, `server/suite_accounts_test.go`, `server/suite_gate_test.go` |
| The setup claim and dead tokens | `server/claim_test.go`, `server/deadtoken_test.go` |
| The superuser only from home | `server/superuser_test.go` |
| Sealed secrets | `settings/secrets_test.go` |
| The sanitiser | `htmlx/htmlx_test.go` |

## Dependencies

Check for known vulnerabilities before a release:

```sh
(cd backend && go run golang.org/x/vuln/cmd/govulncheck@latest ./...)
(cd frontend && npm audit --omit=dev)
```
