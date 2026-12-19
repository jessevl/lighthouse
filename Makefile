# Lighthouse Makefile
#
# `make check` is what must pass before any commit that touches backend/ or frontend/ (see AGENTS.md).
# Unused code fails it: knip in the frontend (frontend/knip.json), staticcheck's U1000 in the backend.

STATICCHECK_VERSION := 2026.2.2

.PHONY: check check-frontend check-backend backend-build backend-dev dev smoke e2e-visual e2e-visual-update

check: check-frontend check-backend

check-frontend:
	cd frontend && npx tsc -b --noEmit
	cd frontend && npm run lint
	cd frontend && npm run knip
	cd frontend && npx vitest run
	cd frontend && npx vite build

check-backend:
	@out=$$(cd backend && gofmt -l .); if [ -n "$$out" ]; then echo "gofmt needed:"; echo "$$out"; exit 1; fi
	cd backend && go vet ./...
	cd backend && go run honnef.co/go/tools/cmd/staticcheck@$(STATICCHECK_VERSION) -checks U1000 ./...
	cd backend && go test ./...

backend-build:
	cd backend && CGO_ENABLED=0 go build -ldflags "-s -w -X main.Version=$(shell git describe --tags --always --dirty 2>/dev/null || echo dev)" -o lighthouse ./cmd/lighthouse

backend-dev:
	cd backend && LIGHTHOUSE_DEV=true DATA_DIR=./data go run ./cmd/lighthouse serve

# The Go server in development mode on :3011 and Vite on :3000 with a proxy to it (npm run dev runs both through concurrently).
dev:
	npm run dev

# A curl walk of the real server against a fixture site (scripts/smoke.sh); give it a URL to walk a running container.
smoke:
	scripts/smoke.sh

# Screenshot tests (@visual) run only in the Playwright Docker image (scripts/e2e-visual.sh): compare, or regenerate the baselines.
e2e-visual:
	scripts/e2e-visual.sh

e2e-visual-update:
	scripts/e2e-visual.sh --update
