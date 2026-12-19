# Setup claim (Yard)

The first-run handshake of Yard's suite contract (`docs/api/suite.md` in the Yard repository). Yard deploys `deploy/yard.yml`, calls `POST /api/setup/claim` once, and hands the answer's link to the person. Without `LIGHTHOUSE_SETUP_TOKEN` none of this exists: the claim answers `404`, and the first account (the owner) comes from `LIGHTHOUSE_ADMIN_EMAIL` and `LIGHTHOUSE_ADMIN_PASSWORD`.

Code: `backend/internal/setup`, the page `frontend/src/components/auth/ClaimForm.tsx`.

## Variables

| Variable | Meaning |
| --- | --- |
| `LIGHTHOUSE_SETUP_TOKEN` | 64 hex characters, set by Yard; anything else stops the start (the value is never echoed). Never logged, never returned. With it set, the first start creates no owner from `LIGHTHOUSE_ADMIN_*` (which are then not needed). |
| `LIGHTHOUSE_PUBLIC_URL` | The address people use; the claim's `publicUrl` carries the same value. Lighthouse reads it from the claim, not from the variable. |
| `LIGHTHOUSE_TRUSTED_PROXY_HEADERS` | Yard sets `X-Forwarded-For`. Any non-empty value turns on one trusted proxy, as `TRUST_PROXY=true` does, unless `TRUST_PROXY` is set. Empty keeps the default. |

Lighthouse has no first-run or sign-up route, so nothing else needs closing while the claim is open: with no user there is nobody to sign in as.

## `POST /api/setup/claim`

Header `X-Setup-Token`. Body (at most 4 KiB): `{"household":{"name","timeZone"},"admin":{"name","email"},"publicUrl"}`. Lighthouse has no household and no per-user time zone: the two household fields are kept for the claim page and nothing else. The first admin is created with the lowercased email as the sign-in name (an e-mail address with a colon is `400`), a default `Feeds` folder as on a first start, and a random password nobody knows.

Answer `200 {"url","expiresAt"}`: `url` is `publicUrl` (trailing slash removed) + `/claim/<secret>`, `expiresAt` is RFC 3339 in UTC, one hour ahead. Errors are PocketBase's shape, `{"status","message","data"}`.

| Status | When |
| --- | --- |
| `400` | Not JSON, over 4 KiB, or a field breaks its rules (`data` names it). Nothing is created and the claim is not spent. |
| `401` | `X-Setup-Token` is missing or wrong (compared in constant time: both sides are hashed first). |
| `404` | No `LIGHTHOUSE_SETUP_TOKEN`. |
| `409` | Spent: the admin has set a password through the link, or users exist and no claim was made. Holds for every later call, with the right token too. Also a repeated call whose household or admin differs from the first. |
| `429` | After five wrong tokens from one client, for a minute (the right token too), with `Retry-After`. The client is the socket's, or with a trusted proxy the address it reports. |
| `503` | Not ready yet: the database is still being set up. |

A claim stays open until the admin has set a password through the link (`used_at` on the one `setup_claims` row). While it is open, another call with the right token and the same household and admin answers `200 {"url","expiresAt"}` with a fresh link, and the earlier link stops working (the row's hash and expiry are replaced). Spent is "the row's `used_at` is set, or users exist and there is no row", decided in the transaction.

## The link

The secret is 32 random bytes (base64url), stored only as its SHA-256 in `setup_claims`, valid for one hour and one use. The request log masks it (`/claim/[token]`, `/api/claim/[token]`), and `/claim/*` and `/api/claim/*` are served with `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex` and `Cache-Control: no-store`.

- `GET /api/claim/{secret}` answers `{person:{name,email}, household:{name,timeZone}, managed}` (`managed` is true under Yard, where the page asks for no password), or `404` for a link that is unknown, used or expired.
- `POST /api/claim/{secret}/accept` with `{password}` (8 to 72 characters, else `400`) sets the password, marks the link used and answers `{username, token}`: the token is a PocketBase sign-in token for the new account, so the page lands in the app without typing the password again. **Under Yard** (`LIGHTHOUSE_YARD_URL` and `LIGHTHOUSE_SUITE_SECRET` set) the claim sets no password: the body may be empty, a `password` in it is ignored (not refused), the owner keeps the random unusable password from the claim, and the answer is the same `{username, token}`. A second use is `404`. These routes are limited to 30 requests a minute per client, and a dead link counts as a failed sign-in.

## Recovery: resetting the admin password

An unused or expired link is replaced by calling the claim again (see above), and a lost password has no reset by e-mail (the reset routes answer `404`). The recovery path is the environment: `LIGHTHOUSE_RESET_ADMIN_PASSWORD` (8 characters to 72 bytes; not trimmed) at start sets the password of the account `LIGHTHOUSE_RESET_ADMIN_EMAIL` names, or of the owner when that is unset (the value is never logged; one warning line says it happened), and ends that account's sessions (under Yard it sets the database admin superuser's password instead, creating it, and nobody's app password). Yard's "Reset the admin password" does exactly this: it writes the two variables into the app's environment and restarts it. It is a recovery path, not a setting: remove them afterwards, because while the password is set every start resets it. A claim that was never completed is not a reset: the owner then has no usable password until the link is used or the claim is made again.

The page `/claim/<secret>` is public: it shows the person's name and address, takes a password and signs them in. Under Yard it shows the welcome and one "Open Lighthouse" button, with no password field.
