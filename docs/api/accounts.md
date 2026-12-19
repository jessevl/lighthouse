# Accounts: people and Yard

Several people can use one Lighthouse server. Go: `backend/internal/accounts` (the rules), `backend/internal/server/people.go` (the People routes), `backend/internal/suite` (Yard's routes and the sign-in token). The pages: `frontend/src/components/settings/sections/PeopleSection.tsx`, `components/auth/SuiteCallback.tsx`.

## Roles

| Role | Is | Can |
| --- | --- | --- |
| `owner` | The first user. Exactly one. Fixed: never changed, turned off or removed. Standalone it is also the PocketBase superuser (same e-mail and password hash); under Yard the superuser is a separate account (below). | Everything an admin can. |
| `admin` | Added by the owner or an admin (or pushed by Yard). | The server's own settings (the NRC sign-in, schedules, crawler, storage limits and cleanup, module switches) and the people. |
| `member` | The rest. | Their own library and preferences only. |

Each person has their own feeds and folders, queues, progress, highlights, books and collections, mute rules and views, reading preferences and OPDS address. Nothing is shared and there is no shared library. A feed URL two people follow is fetched once for each (shared fetching is on the [roadmap](../roadmap.md)). Every `/v1` route is scoped to the signed-in person and answers `404` for another person's row (`backend/internal/server/crossuser_test.go` walks every route with a second person's ids).

An account is a `users` record: `email` (the sign-in name, unique, lowercased), `name` (what the person is called; 1 to 80 characters), `admin`, hidden `owner`, hidden `disabled` (no sign-in, sessions ended, data kept; the scheduler skips its feeds) and hidden `sub` (Yard's person id, unique when set).

## People routes (standalone and managed)

`/v1/people`, admin only (`403` otherwise).

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/people` | `{people: [{id, name, email, role, enabled, linked, last_login_at, created_at}], managed, yard_url}`, the owner first, then admins, then members by name. `linked` is a Yard person. |
| `POST` | `/v1/people` | `{name, email, role: "admin"\|"member", password}` (8 characters to 72 bytes) → `201` with the person. They start with an empty library and the default folder. `409` when the e-mail is used, `400` for a bad field. |
| `PUT` | `/v1/people/:id` | Any of `{name, email, role, enabled}` → the person. A role, e-mail or on/off change ends the person's sessions. `403` for the owner (only the owner may touch their own row, and not their role or access), `400` when you change your own role or turn yourself off, `404` unknown. |
| `DELETE` | `/v1/people/:id` | `204`. Removes the account, its feeds, entries, progress, highlights, queues, books (rows and files), collections, rules, views and settings. `403` the owner, `400` yourself. |

Under Yard (`managed: true`) every change answers `403 {error_message: "People are managed in Yard."}`; only the list works.

Sign-in is the PocketBase call of [README](README.md#conventions): the identity is the e-mail. A turned-off account is `403` "This account is turned off. Ask the person who runs this server." with the right password, and its tokens stop working. `GET /v1/me` also answers `name`, `email`, `role` and `yard_url` (empty unless managed).

## Managed by Yard

Both `LIGHTHOUSE_YARD_URL` (Yard's address, no trailing slash) and `LIGHTHOUSE_SUITE_SECRET` (64 hex characters) set means managed; with one set the server logs a line and stays standalone. The contract is Yard's `docs/api/suite-accounts.md`; Lighthouse's client id is `lighthouse`. The push key and the sign-in key are derived from the secret as the contract says.

| Route | Auth | Answer |
| --- | --- | --- |
| `GET /api/suite/info` | none | `{managed: true, yardUrl, clientId: "lighthouse", public}`, or `{managed: false}`. `public` is `true`, and `yardUrl` is Yard's public sign-in address, when the request's Host is one of the public origins Yard pushed with `PUT /api/suite/config`; otherwise `false` and the home Yard address. |
| `GET /api/suite/roles` | `Authorization: Suite <push key>` | `{roles: {admin, member}}` in Lighthouse's words. |
| `GET /api/suite/config` | same | `{publicOrigins, signinUrl, homeNets}` as stored (an empty list and `""` when none). |
| `PUT /api/suite/config` | same | `{publicOrigins: ["https://lighthouse.example.net"], signinUrl: "https://signin.example.net"}`: `https` origins without a path (at most 16), `signinUrl` an `https` origin or `""`; `[]` and `""` clear it. `204`; `400` for bad input. Kept in `_params` (key `suite_gate`). Optional `homeNets` (Yard detects the box's on-link global IPv6 prefixes): at most 16 masked IPv6 prefixes in `2000::/3`, `/48` to `/64` (`400` otherwise; omitted means none; `GET` returns it). Managed only, an address inside one of them counts as home for the superuser and `/_/` rule, held in memory (updated on `PUT`, loaded at start). A public Host stays `404`. |
| `GET /api/suite/people` | same | Every account; `sub` is `null` for one not linked to Yard. |
| `PUT /api/suite/people/{sub}` | same | Upsert `{name, email, locale?, role, enabled}`. Finds the account by `sub`; with none and `role: owner` it links the existing owner (setting only `sub`); otherwise it creates an account no password opens. `409` for a second owner, a demoted or turned-off owner, an e-mail another account has (`data.email`); `400` for a bad field. |
| `DELETE /api/suite/people/{sub}?data=keep\|delete` | same | `204`; unknown `sub` is `204`; the owner is `409`. Everything a person has in Lighthouse is theirs alone, so `keep` has nothing shared to keep: both values remove the account with its data. |
| `GET /api/suite/dbadmin` | same | `{enabled, email}`: whether the database admin (the PocketBase superuser) exists. |
| `PUT /api/suite/dbadmin` | same | `{password}` (8 characters to 71 bytes): creates the superuser `dbadmin@lighthouse.yard.local` or sets its password and ends its sessions; `200 {email}`, `400` for a bad password. |
| `DELETE /api/suite/dbadmin` | same | Removes the superuser; `204`, also when there is none. |
| `POST /api/suite/signin` | none | `{idToken, nonce}` (8 KiB at most): verifies the token with Frameer's `suitetoken` (at most 8192 characters of strict base64url, no padding; algorithm exactly `HS256`, signature in constant time before the claims are read, `iss`, `aud` = `lighthouse`, `iat` present, before `exp` and at most 5 minutes ahead, `exp` in the future and at most 10 minutes ahead, `sub` 1 to 64 of `[A-Za-z0-9_-]`, `nonce`, `jti` unseen in 10 minutes). A turned-off account is refused next with `403` "You don't have access to Lighthouse. Ask your Yard admin." and nothing is written; otherwise the person is upserted as a `PUT` would, keeping the stored on/off state, and the answer is PocketBase's own sign-in answer `{token, record}` (auth method `yard`). `400` "The sign-in token is malformed.", `401` "The sign-in token is not valid. Try again." for any failed check (a bad `sub` included), `500` when the account can't be read; rate-limited with the password sign-in. |

Under Yard nobody signs in with a password, the owner included: `auth-with-password` on `users` and `PUT /v1/me/password` answer `403` "Sign in with Yard.". The superuser does not mirror the owner and does not exist until Yard switches the database admin on; it, its tokens and `/_/` work from home and Tailscale addresses only. `LIGHTHOUSE_RESET_ADMIN_PASSWORD` sets its password. While Yard is down nobody can start a new session; recovery is from the host.

Standalone, every route but info answers `404`. The push routes carry no PocketBase token, so the dead-token middleware (`server/deadtoken.go`) keeps their `Authorization` header for the handler and takes it out of PocketBase's sight; info and sign-in are on its public list. The browser's half is `lib/suite-flow.ts` (state and nonce in `sessionStorage`, the fragment cleared at once, the state checked, a return path on this site only) and the `/suite/callback` page. Yard's conformance tool checks both modes (`make suite-check APP=lighthouse …` in the Yard repository).

### The gate

With Yard's gate on, Lighthouse may be public through Yard's proxy, which pushes the names with `PUT /api/suite/config`.

- **Host matching.** The request's `Host` (Yard's proxy keeps the original) is lowercased, a trailing dot and `:443` are dropped, and it is compared with the host of each public origin. `X-Forwarded-Host` counts only when the connecting peer is a loopback address.
- **Sign-in page.** On a public Host it goes straight to *Continue with Yard* once per tab (a `sessionStorage` flag, so a refusal does not loop); the button stays for a retry. `redirect_uri` is `window.location.origin` plus `/suite/callback`.
- **Superuser.** `/_/` and every superuser token or sign-in answer `404` on a public Host, from any client address (a second layer behind Yard's proxy); the home-address rule stays for other hosts. Under Yard, an address inside a `homeNets` prefix pushed with `PUT /api/suite/config` also counts as home (the owner's LAN has a global IPv6 prefix); the public-Host `404` is unchanged.
