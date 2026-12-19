#!/bin/sh
# container-entrypoint.sh — Fixes data-directory ownership, then drops root and starts Lighthouse.
set -eu

DATA_DIR="${DATA_DIR:-/data}"
WRITE_TEST="$DATA_DIR/.lighthouse-write-test"
LIGHTHOUSE_UID="10001"
LIGHTHOUSE_GID="10001"

mkdir -p "$DATA_DIR"

if [ "$(id -u)" = "0" ]; then
  # A named volume or a bind mount made by root: hand it to the app user before dropping root.
  # Only what is not already the app user's: on a large files disk a chown -R at every start touches every file.
  # Same end result as chown -R (symlinks are changed, not followed).
  find "$DATA_DIR" \( ! -user "$LIGHTHOUSE_UID" -o ! -group "$LIGHTHOUSE_GID" \) -exec chown -h "$LIGHTHOUSE_UID:$LIGHTHOUSE_GID" {} +
  exec su-exec "$LIGHTHOUSE_UID:$LIGHTHOUSE_GID" /app/entrypoint.sh "$@"
fi

if ! touch "$WRITE_TEST" 2>/dev/null; then
  cat >&2 <<MSG
Lighthouse cannot write to $DATA_DIR.

If you are using a bind mount, make sure the host directory exists and is writable by UID/GID 10001:10001.

Example:
  mkdir -p /srv/lighthouse/data
  chown -R 10001:10001 /srv/lighthouse/data

Then restart the container.
MSG
  exit 1
fi

rm -f "$WRITE_TEST"

exec /app/lighthouse "$@"
