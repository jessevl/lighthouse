# Rules for contributors and coding agents

These rules apply to everyone who changes this repository, people and coding agents alike. [CONTRIBUTING.md](CONTRIBUTING.md) has the longer how-to.

## Project

Lighthouse is a self-hosted reader for article feeds, podcasts, YouTube channels and EPUB books. The backend is Go with PocketBase, the frontend a React 19 PWA on [Frameer](https://github.com/jessevl/frameer), a UI kit and Go kit that is included as a git submodule. Everything ships as one container. License: AGPL-3.0. Lighthouse is part of a suite with Yard, Drift, Harbour, Reel and Compass, and works without them.

## Layout

| Path | Holds |
| --- | --- |
| `backend/` | `cmd/lighthouse`, `internal/<area>`, `migrations/` |
| `frontend/src/` | `routes`, `components/<area>`, `stores`, `lib`, `api`, `hooks`, `icons`, `styles` |
| `frontend/e2e/` | Playwright specs with a mocked API |
| `frontend/src/frameer/` | The Frameer submodule; change it in its own repository |
| `scripts/`, `deploy/` | Development scripts; Yard's compose file and the deployment guide |
| `docs/` | [architecture](docs/architecture.md), [product](docs/product.md), [API contracts](docs/api/README.md), [UI rules](docs/design/README.md), [known issues](docs/known-issues.md), [limitations](docs/limitations.md), [roadmap](docs/roadmap.md) |

[COMPONENTS.md](frontend/src/components/COMPONENTS.md) says where each component lives. Read the parts of the architecture and API docs that concern your change first. When a document and the code disagree, the code says what exists; fix the document or ask.

## Commands

| Command | What it runs |
| --- | --- |
| `make dev` | The Go server on :3011 and Vite on :3000 |
| `make check` | All that must pass before a commit: `gofmt`, `go vet`, `staticcheck` U1000, Go tests, typecheck, ESLint, `knip`, Vitest, build |
| `make check-backend`, `make check-frontend` | The two halves |
| `scripts/smoke.sh` | A curl walk of the real server, or of a container when given its address |
| `cd frontend && npx playwright test e2e/<spec>.spec.ts` | One e2e spec |
| `make e2e-visual` | The screenshot tests in the pinned Playwright container |

The full e2e suite takes minutes; for most changes the specs you touched are enough. Run `scripts/smoke.sh` when a route or the image changes. Update screenshot baselines only when the change in look is intended.

## Data rules (never break these)

- **A feed's `kind` decides where it lives.** Article views pass `kind: 'articles'` to every entries request. Folders are for articles.
- **Every route is scoped to the signed-in user** and answers `404` for another user's row.
- **Entries are deleted only through `entrystore.Delete`.**
- **Migrations** are append-only and idempotent. Never edit one that has been merged; backfill in the same migration.
- **Never rename what holds user data:** storage keys, cache names, the database, the Docker volume.
- **Secrets** are sealed through the settings store and never logged.

## Go

- `cmd/lighthouse` only wires packages. `/v1` handlers take `core.App`.
- SQL uses bound parameters. Never build SQL from user input.
- An address that a user supplied is fetched only through `netguard.Client.SafeFetch`. Fixed outside services go through `internal/outside` or `ThrottledFetch`. Reads are capped.
- Errors are `httperr` values and reach the client as `{error_message}`. Wrap other errors with context.
- New routes and rules have tests next to the code, against a temporary app (`internal/testutil`), without network.
- What the suite's apps share comes from `github.com/jessevl/frameer/go`. Do not copy it into Lighthouse.

## TypeScript and React

- Strict TypeScript: no `any` in new code and no `@ts-ignore`. Data from the network has a type in `types/api.ts`.
- Components live in `components/<area>/`, pure rules in `lib/` with tests beside them, state in `stores/`. The API is called only through `api/client.ts`.
- Anything that plays goes through `lib/player/api.ts`. Never create another `<audio>`, `<video>` or YouTube player, and never move the YouTube iframe in the DOM.
- Every storage key and cache name is declared in `lib/storage-keys.ts`.
- Use tokens only: no new hex colours, shadows or radii. Follow [docs/design/README.md](docs/design/README.md). Every new surface works in light, dark and e-ink, on desktop and phone.
- Icons come from the line kit through `LineIcon`, never from Lucide.
- Real buttons and links, an `aria-label` on icon-only buttons, everything reachable by keyboard.
- Books, Listen, Watch and pictures are lazy chunks. Do not import them from the shell, routes or stores.

## Comments and docs

- Every file starts with a header: `@file`, `@description`, and `Used by` for shared modules.
- Comments say why, in the present tense. Leave out what the code already says.
- No decision numbers, dates or history in code or docs. Git holds the history.
- Examples and fixtures use neutral names and domains such as `example.com`, never a real person's data or a real article.
- Docs change in the same commit as the behaviour they describe. A fixed known issue is deleted from the list.

## Dependencies

Ask before adding one, with the reason, its size and its license. Licenses must be compatible with the AGPL. Commit the lockfiles.

## Git

- Branch from `main`: `feat/...`, `fix/...`, `docs/...`, `test/...`, `chore/...`.
- Conventional Commits, scoped by area: `feat(listen): sleep at the end of a chapter`. Each commit passes `make check`.
- Never commit secrets, `.env`, `backend/data/`, `node_modules`, build output, or a changed `frontend/src/frameer` pointer by accident.
- `[release]`, `[minor]` and `[major]` in a commit subject start a release. Use them only for that.

## When to stop and ask

Ask in the issue or pull request when the task is ambiguous, when documents contradict each other, when you need a new dependency or a schema change nobody asked for, or when the change needs work in Frameer. Never invent product behaviour, weaken a test, or call something done while a check fails.
