# ============================================================
# Lighthouse — single container build (frontend + Go/PocketBase backend)
# ============================================================
#
# Stage 1: build the React app with Node
# Stage 2: build the Go binary (CGO off, static)
# Stage 3: alpine runtime; the Go binary serves the API and the built app, as UID 10001
#
# Build: docker build -t lighthouse .   (the Frameer submodule must be checked out first)
# Run:   docker run -p 3011:3011 -v lighthouse-data:/data \
#          -e SECRET_KEY=$(openssl rand -hex 32) \
#          -e LIGHTHOUSE_ADMIN_EMAIL=you@example.com -e LIGHTHOUSE_ADMIN_PASSWORD=... lighthouse
# ============================================================

# --- Stage 1: frontend ---
FROM node:22.23.4-alpine AS frontend-builder
WORKDIR /app

COPY frontend/package*.json .npmrc ./
# Retry on transient npm registry network errors
RUN for i in 1 2 3; do \
      npm ci --legacy-peer-deps && exit 0; \
      echo "npm ci failed (attempt $i/3)"; \
      [ "$i" = 3 ] && exit 1; \
      sleep 5; \
    done

COPY frontend/ .

# The release's version and notes (base64 of feat/fix commit subjects) are built into the app for What's new.
ARG VERSION=dev
ARG WHATS_NEW=""
ENV VITE_APP_VERSION=$VERSION VITE_WHATS_NEW=$WHATS_NEW
ENV NODE_OPTIONS="--max-old-space-size=4096"
RUN npm run build

# --- Stage 2: backend ---
FROM golang:1.27.5-alpine AS backend-builder
ARG TARGETARCH
WORKDIR /build
# The Go kit from the Frameer submodule, where backend/go.mod's replace points (../frontend/src/frameer/go); it must be
# there before go mod download.
COPY frontend/src/frameer/go /frontend/src/frameer/go
COPY backend/go.mod backend/go.sum ./
# Retry on transient proxy.golang.org network errors
RUN for i in 1 2 3; do \
      go mod download && exit 0; \
      echo "go mod download failed (attempt $i/3)"; \
      [ "$i" = 3 ] && exit 1; \
      sleep 5; \
    done

COPY backend/ .

# Declared here, not at the top of the stage: a new VERSION then rebuilds only the binary, not the module download.
# GET /health reports it.
ARG VERSION=dev
# Statically linked binary: no CGO anywhere in the dependency tree
RUN CGO_ENABLED=0 GOOS=linux GOARCH=${TARGETARCH} go build \
    -ldflags="-s -w -X main.Version=${VERSION}" \
    -o lighthouse ./cmd/lighthouse

# --- Stage 3: runtime ---
FROM alpine:3.24.3

ARG LIGHTHOUSE_UID=10001
ARG LIGHTHOUSE_GID=10001

# Feeds, podcasts and full-text fetches are HTTPS; tzdata is for the schedule's local times.
RUN apk add --no-cache ca-certificates tzdata su-exec

WORKDIR /app

COPY --from=backend-builder /build/lighthouse /app/lighthouse
COPY scripts/container-entrypoint.sh /app/entrypoint.sh
COPY --from=frontend-builder /app/dist /app/public

RUN addgroup -S -g ${LIGHTHOUSE_GID} lighthouse && \
    adduser -S -D -H -u ${LIGHTHOUSE_UID} -G lighthouse lighthouse

# /data holds PocketBase's database (pb_data/), books/ and cache/covers/.
RUN mkdir -p /data && \
    chown -R ${LIGHTHOUSE_UID}:${LIGHTHOUSE_GID} /data /app/entrypoint.sh && \
    chmod +x /app/entrypoint.sh && \
    chmod 700 /data

ENV PORT=3011 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    FRONTEND_DIR=/app/public

VOLUME /data
EXPOSE 3011

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -q --spider http://localhost:3011/health || exit 1

ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["serve"]
