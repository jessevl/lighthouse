# Contributing

How to work on Lighthouse. The code rules are in [AGENTS.md](AGENTS.md); read them first. They apply to people and to coding agents alike. For how the system fits together, read [docs/architecture.md](docs/architecture.md).

By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md). Report security problems as described in [SECURITY.md](SECURITY.md), not in a public issue.

## What to work on

Pick an entry from [docs/known-issues.md](docs/known-issues.md) (faults) or [docs/roadmap.md](docs/roadmap.md) (future work), or an open issue. If a change needs a new dependency or a schema change, or goes against a reason given in [docs/architecture.md](docs/architecture.md), say so before building it. When you fix a known issue, delete it from the list in the same change.

## Setup

Requirements: Go 1.27 (the version in `backend/go.mod`) for the API, Node 22 and npm for the app, and Git with submodules. Docker only for the image.

```sh
git clone --recurse-submodules https://github.com/jessevl/lighthouse.git   # or: git submodule update --init
cd lighthouse
npm install                          # root: concurrently
(cd frontend && npm install)         # .npmrc sets legacy-peer-deps
npm run hooks:install                # the pre-push guard for the frameer submodule
make dev                             # the Go server on :3011, Vite on :3000 with a proxy to it
```

Open <http://localhost:3000> and sign in as `admin@lighthouse.local` / `changeme`. **This account is for development only**: it exists only on a server started in development mode (`LIGHTHOUSE_DEV=true`, which `make dev` and `make backend-dev` set), the data goes to `backend/data/` (delete it to start over), and a production server never creates it. Add a few feeds through Add (+) or import an OPML file in Settings, Feeds. `scripts/seed-library.sh` fills a test library (see its header). Books is on for a new server; Settings, Books turns it off.

`make backend-dev` and `npm run dev:frontend` run one half. To point Vite at another API, set `API_URL` (`API_URL=http://localhost:3111 npx vite --port 3102` in `frontend/`). The Vite proxy forwards `/v1`, `/health` and the other server paths, so the app runs same-origin in development as in production.

`frontend/src/frameer` is the Frameer kit, a git submodule. Never edit it from this repository, and never commit a changed submodule pointer by accident (`git status` shows `modified: frontend/src/frameer (new commits)`); the pre-push hook refuses a pointer that is not on the remote. If something generic is missing, add it in Frameer and bump the pointer in a change of its own.

## Commands

| Command | What it does |
| --- | --- |
| `make dev` (or `npm run dev`) | The Go server (development mode, `go run`, restart it by hand after a Go change) on :3011 and Vite on :3000 |
| `make check` | Everything CI runs: gofmt, `go vet`, staticcheck U1000 (unused code), `go test`, then the app's typecheck, ESLint, knip (unused files, exports and dependencies, `frontend/knip.json`), Vitest and build (`make check-backend`, `make check-frontend` run one half) |
| `npm run typecheck` | `tsc --noEmit` for the app |
| `npm test` | The API tests (`go test ./...` in `backend/`) |
| `scripts/smoke.sh` | A curl walk of the real server against a fixture site; `scripts/smoke.sh <url>` walks a running container (see the script's header) |
| `npm run test:unit` | The app's unit tests (Vitest, jsdom) |
| `npm run test:e2e` | The Playwright suite on the host (see below), without the `@visual` screenshot tests |
| `make e2e-visual` / `make e2e-visual-update` | The screenshot tests in the Playwright Docker image: compare / regenerate the baselines |
| `npm run build` | The app (`tsc -b && vite build` to `frontend/dist`); `make backend-build` builds the server binary |
| `npm run docker:build`, `docker:up`, `docker:down` | The image and the compose stack |
| `cd frontend && npm run lint` | ESLint |
| `cd frontend && npm run icons` | Regenerate the PNG app icons from the SVGs |

While you work, run only what you touched: the tests of one package or file, and one Playwright spec. Run `make check` before you commit.

## Tests

- **Unit tests** sit next to the code (`*.test.ts`) and run in Vitest with jsdom. Pure rules get tests: `lib/edition/*`, `lib/player/*`, the stores.
- **API tests** sit next to the code in `backend/internal/<area>/` and run against a temporary PocketBase app (`internal/testutil`) and fixtures (`testdata/`), without network. Run `go test -race ./...` when you touch the scheduler or anything concurrent. `scripts/smoke.sh` checks the real binary, or a container when given its address.
- **End-to-end tests** are Playwright on Chromium, in `frontend/e2e/`. The API is mocked per test (`fixtures/mock-api.ts` serves `fixtures/data.ts`), so no server or live feed is needed; `fixtures/tiny.epub` is the test book. The specs run against `vite build` and `vite preview` on port 4317 (`E2E_FRONTEND_PORT` moves it; `E2E_DEV=1` uses the dev server, which starts faster). Viewports are a 1440 x 920 desktop and a 390 x 844 phone with a Pixel user agent and touch (`e2e/viewports.ts`), which Frameer needs to pick the phone shell. Type-check the specs with `npx tsc -p e2e/tsconfig.json`.
- **Screenshot tests run only in the container,** because every system draws text a little differently. They carry `{ tag: '@visual' }`, and a run on the host skips them. `make e2e-visual` compares, `make e2e-visual-update` writes new baselines; both run `scripts/e2e-visual.sh` in the official Playwright image. Baselines are in `e2e/__screenshots__/<spec>/`, one per meaningful screen or state: light and dark only where the theme matters, e-ink and phone only where they look different.
- **Reviewing baselines.** Every changed PNG should be one that your change explains: open it. When a comparison fails, the report in `frontend/playwright-report/` shows expected, actual and difference side by side. On a touch device `setViewportSize` resets `window.screen`, so specs that need the desktop shell at a narrow width pin `screen`.

Never skip, delete or weaken an existing test to get green.

## Writing code

The rules are in [AGENTS.md](AGENTS.md). What they mean in practice:

- Styling uses the tokens only (Frameer's and `styles/lighthouse.css`); every area's stylesheet sits next to its components and carries its own `html.theme-eink` rules. Coral marks actions, the current item and selection. See [docs/design/README.md](docs/design/README.md).
- Every new surface works under e-ink: two inks, 1.5 px outlines, no shadow, blur, gradient, tint or motion, pictures in grayscale.
- Two motions only, `--spring` and `--lh-fade` (status marks such as spinners and the mark's lamp are exempt); reduced motion and e-ink drop them.
- Line endings: the repository stores LF; Windows checkouts with `core.autocrlf=true` see CRLF. Keep whatever a file has (do not convert a file), and let git normalise.

### Adding a migration

Migrations are Go files in `backend/migrations`, applied in order by PocketBase and recorded by name in its `_migrations` table. Collections are created there (PocketBase has no SQL defaults, so handlers set `created_at` and the like).

1. Add the next number at the end; never edit or reorder one that has shipped, and never fill a gap.
2. Make it safe on existing data: backfill new fields in the same migration.
3. `migrations_test.go` runs every migration twice on a fresh app; add a test for any data rewrite.
4. Update the table list in [docs/architecture.md](docs/architecture.md#data-model) and the contract in [docs/api/](docs/api/README.md).

### Adding a setting

Device settings live in `stores/settings.ts` with a persist `version` and `migrateSettings`; bump the version, give the new key a default, and migrate older states. Server settings are seeded in `backend/internal/settings` (`Seed`, missing keys only) and listed in [docs/api/settings.md](docs/api/settings.md).

## Branches, commits and pull requests

- Branch from `main`: `feat/...`, `fix/...`, `docs/...`, `test/...`, `chore/...`.
- Commits follow Conventional Commits, scoped by area: `feat(watch): theater mode`, `fix(books): keep progress without a CFI`, `docs(api): queue contract`. Each commit type-checks and passes the unit tests.
- `[release]`, `[minor]` or `[major]` in a subject starts a release; see [deploy/README.md](deploy/README.md#releases-and-images). Use them only for that.
- Never commit secrets, `.env`, `backend/data/`, `node_modules`, `dist`, `test-results`, or an unintended `frontend/src/frameer` pointer.
- A pull request is small and about one concern. It says what changed and why, names the known-issues entry it closes, lists the checks you ran, carries the tests and docs of the change, and includes before and after screenshots for a UI change.

## Continuous integration

Pull requests run `ci.yml`: Go checks when the backend changed, typecheck, ESLint, Vitest and the build when the frontend changed, and an image build when the Dockerfile, `deploy/`, the dependencies or the entrypoint changed. Jobs that do not apply show as skipped, which counts as passed. The screenshot job (`e2e-visual`) runs only when started by hand, and CI does not run the other Playwright specs: run the ones your change touches and say so in the pull request. A push to `main` runs the quick `check.yml`; a release runs all of CI first. Changes to docs alone run nothing.

## Documentation

Docs describe the current state, in the present tense. Change them with the code: an endpoint change updates [docs/api/](docs/api/README.md), a model or data rule [docs/architecture.md](docs/architecture.md), a UI rule [docs/design/README.md](docs/design/README.md), behaviour [docs/product.md](docs/product.md). Do not write progress logs; the history is in git.

## Definition of done

- [ ] The change does what it set out to, and the known-issues entry it closes is deleted.
- [ ] Typecheck, the unit tests and the API tests pass, plus the e2e spec of the surface you changed.
- [ ] New behaviour has tests; no existing test was skipped, deleted or weakened.
- [ ] It works in light, dark and e-ink, on the desktop and the phone shell.
- [ ] No new dependency that was not approved.
- [ ] Docs are updated.
