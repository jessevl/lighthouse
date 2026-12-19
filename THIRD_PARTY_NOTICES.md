# Third-party notices

Lighthouse is licensed under the AGPL-3.0 ([LICENSE](LICENSE)). This repository also contains the following material that comes from others. Go modules and npm packages are not listed here: each carries its own licence, and their names and versions are in `backend/go.mod`, `frontend/package.json` and the lockfiles.

## Miniflux scraper rules

- File: `backend/internal/fulltext/rules.go`, changed: the rules per site are adapted from Miniflux and extended.
- Source: https://github.com/miniflux/v2
- Copyright The Miniflux Authors
- Licence: Apache License 2.0. The full text is in [backend/internal/fulltext/miniflux-LICENSE.txt](backend/internal/fulltext/miniflux-LICENSE.txt).

## Frameer

`frontend/src/frameer` is a git submodule with the UI kit and Go kit that Lighthouse shares with other apps. Its licence and notices are in its own repository, https://github.com/jessevl/frameer.
