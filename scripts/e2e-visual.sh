#!/usr/bin/env bash
# @file scripts/e2e-visual.sh
# @description Runs Lighthouse's screenshot (@visual) Playwright tests in the official Playwright Docker image, the one platform
# that makes and compares baselines. `scripts/e2e-visual.sh` compares; `scripts/e2e-visual.sh --update` regenerates the baselines.
# Used by: `make e2e-visual`, `make e2e-visual-update`, the visual job in .github/workflows/ci.yml, CONTRIBUTING.md.
#
# Extra arguments go to `playwright test` (for example a spec file: `scripts/e2e-visual.sh e2e/signin.spec.ts`).
set -euo pipefail

# The one place the image is pinned. It must carry the browsers of @playwright/test in frontend/package.json (1.64.x: the
# chromium revision, 1248, is the same in v1.64.0 and v1.64.1).
IMAGE="mcr.microsoft.com/playwright:v1.64.0-noble"

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
update=()
if [ "${1:-}" = "--update" ]; then update=(--update-snapshots=changed); shift; fi

# Everything runs in the container, the vite server included (the browser reaches it on localhost with no networking set up, on
# Linux, macOS and Windows alike). Node modules live in a named volume laid over frontend/node_modules, installed by `npm ci`
# inside the container: the host's modules may be for another OS or Node version (esbuild, rollup and friends ship native binaries).
# The install is repeated only when package-lock.json changed.
volume="lighthouse-e2e-node-modules"
uid="$(id -u)"; gid="$(id -g)"

docker run --rm --ipc=host \
  -v "$root":/work \
  -v "$volume":/work/frontend/node_modules \
  -w /work/frontend \
  -e PW_VISUAL=1 -e PLAYWRIGHT_HTML_OPEN=never -e UID_GID="$uid:$gid" \
  "$IMAGE" bash -c '
    set -euo pipefail
    want=$(sha256sum package-lock.json | cut -d" " -f1)
    if [ "$(cat node_modules/.e2e-lock-hash 2>/dev/null || true)" != "$want" ]; then
      npm ci --legacy-peer-deps --no-audit --no-fund
      echo "$want" > node_modules/.e2e-lock-hash
    fi
    status=0
    npx playwright test --grep @visual --reporter=list,html "$@" || status=$?
    # The container runs as root: hand what it wrote back to the person who ran it.
    chown -R "$UID_GID" e2e playwright-report test-results dist 2>/dev/null || true
    exit $status
  ' bash "${update[@]}" "$@"
