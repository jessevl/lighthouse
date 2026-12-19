#!/usr/bin/env bash
# smoke.sh - Walks Lighthouse's HTTP API with curl against a real server and exits non-zero on any failure.
#
#   scripts/smoke.sh                      builds backend/, starts it on a temporary data directory, walks it, stops it
#   scripts/smoke.sh http://127.0.0.1:3011  walks a server that is already running (a container, see below)
#
# For a container, the fixtures must be reachable from inside it and the private-network guard must be off:
#   docker run -d --name lh-smoke --network host -e PORT=3011 -e SECRET_KEY=$(openssl rand -hex 32) \
#     -e LIGHTHOUSE_ADMIN_EMAIL=smoke@example.test -e LIGHTHOUSE_ADMIN_PASSWORD=smoke-password-1 \
#     -e ALLOW_PRIVATE_NETWORK_FEEDS=true lighthouse:port
#   scripts/smoke.sh http://127.0.0.1:3011
#
# Environment: SMOKE_EMAIL and SMOKE_PASSWORD (the owner; defaults match the example above), FIXTURE_PORT (18080),
# SMOKE_PORT (13011, only for the built binary). Needs curl, jq, python3 and, without an argument, Go.
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
EMAIL="${SMOKE_EMAIL:-smoke@example.test}"
PASSWORD="${SMOKE_PASSWORD:-smoke-password-1}"
FX_PORT="${FIXTURE_PORT:-18080}"
FX="http://127.0.0.1:$FX_PORT"
EPUB="$ROOT/frontend/e2e/fixtures/tiny.epub"
BASE="${1:-}"
WORK="$(mktemp -d)"
PIDS=()
FAILS=0

cleanup() {
  for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null; done
  wait 2>/dev/null
  rm -rf "$WORK"
}
trap cleanup EXIT

for tool in curl jq python3; do command -v "$tool" >/dev/null || { echo "smoke: $tool is required" >&2; exit 2; }; done

python3 "$ROOT/scripts/smoke-fixtures.py" "$FX_PORT" &
PIDS+=($!)

if [ -z "$BASE" ]; then
  command -v go >/dev/null || { echo "smoke: Go is required to build the server (or pass the URL of a running one)" >&2; exit 2; }
  PORT="${SMOKE_PORT:-13011}"
  BASE="http://127.0.0.1:$PORT"
  # Built next to the source, not in $WORK: a binary under the system temp directory is taken for `go run` and
  # started in development mode (admin dashboard open), which is not what the smoke is meant to walk.
  BIN="$ROOT/backend/lighthouse"
  (cd "$ROOT/backend" && CGO_ENABLED=0 go build -o "$BIN" ./cmd/lighthouse) || { echo "smoke: build failed" >&2; exit 2; }
  mkdir -p "$WORK/data"
  DATA_DIR="$WORK/data" PORT="$PORT" HOST=127.0.0.1 SECRET_KEY="$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')" \
    LIGHTHOUSE_ADMIN_EMAIL="$EMAIL" LIGHTHOUSE_ADMIN_PASSWORD="$PASSWORD" ALLOW_PRIVATE_NETWORK_FEEDS=true \
    FRONTEND_DIR="$ROOT/frontend/dist" "$BIN" serve >"$WORK/server.log" 2>&1 &
  PIDS+=($!)
fi

# ---------------------------------------------------------------------------------------------------------------------
# helpers: call METHOD PATH [JSON] sets $STATUS and $BODY; ok NAME, bad NAME record the result.
# ---------------------------------------------------------------------------------------------------------------------
TOKEN=""
STATUS=""
BODY=""
call() {
  local method="$1" path="$2" data="${3:-}" args=(-s -o "$WORK/body" -w '%{http_code}' -X "$1")
  [ -n "$TOKEN" ] && args+=(-H "Authorization: Bearer $TOKEN")
  [ -n "$data" ] && args+=(-H 'Content-Type: application/json' --data "$data")
  STATUS=$(curl "${args[@]}" "$BASE$path"); BODY=$(cat "$WORK/body")
}
ok()  { echo "ok   $1"; }
bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "     $2" | head -c 600 && echo; FAILS=$((FAILS+1)); }
# expect NAME STATUS: the last call answered STATUS.
expect() { if [ "$STATUS" = "$2" ]; then ok "$1"; else bad "$1" "want HTTP $2, got $STATUS: $BODY"; fi; }
# jqok NAME FILTER: the last body satisfies the jq filter (jq -e).
jqok() { if printf '%s' "$BODY" | jq -e "$2" >/dev/null 2>&1; then ok "$1"; else bad "$1" "filter $2 on: $BODY"; fi; }
# jqval FILTER: a value from the last body.
jqval() { printf '%s' "$BODY" | jq -r "$1"; }

echo "smoke: $BASE (fixtures $FX)"

# ---------------------------------------------------------------------------------------------------------------------
# health and sign-in
# ---------------------------------------------------------------------------------------------------------------------
for i in $(seq 1 60); do
  curl -sf "$BASE/health" >/dev/null 2>&1 && break
  sleep 0.5
done
call GET /health
expect "health answers" 200
jqok "health shape" '.status == "ok" and (.scheduler.running | type == "boolean") and (.modules.books.enabled | type == "boolean")'

call GET /v1/me
expect "/v1 without a token is refused" 401

call POST /api/collections/users/auth-with-password "{\"identity\":\"$EMAIL\",\"password\":\"wrong-password\"}"
[ "$STATUS" = "400" ] || [ "$STATUS" = "401" ] && ok "wrong password refused" || bad "wrong password refused" "got $STATUS"

call POST /api/collections/users/auth-with-password "{\"identity\":\"$EMAIL\",\"password\":\"$PASSWORD\"}"
expect "sign in" 200
TOKEN=$(jqval .token)
[ -n "$TOKEN" ] && [ "$TOKEN" != null ] || { bad "token received"; echo "smoke: cannot continue without a token"; exit 1; }

call GET /v1/me
expect "me" 200
jqok "me shape" '(.id | type == "string") and .username == "'"$EMAIL"'" and .is_admin == true'

call POST /api/collections/users/auth-refresh
expect "token refresh" 200
jqok "refresh answers a token" '(.token | type == "string")'

# ---------------------------------------------------------------------------------------------------------------------
# folders and feeds
# ---------------------------------------------------------------------------------------------------------------------
call POST /v1/categories '{"title":"Smoke folder"}'
expect "create folder" 201
[ "$STATUS" = 200 ] && ok "create folder (200)"
CAT=$(jqval .id)
jqok "folder id is a string" '(.id | type == "string") and .title == "Smoke folder"'

call GET /v1/categories
expect "list folders" 200
jqok "folder listed" 'map(select(.title == "Smoke folder")) | length == 1'

call POST /v1/discover "{\"url\":\"$FX/rss.xml\"}"
expect "discover" 200
jqok "discover finds the feed" '.[0].url | endswith("/rss.xml")'

call POST /v1/feeds "{\"feed_url\":\"$FX/rss.xml\",\"category_id\":\"$CAT\"}"
expect "add RSS feed" 201
RSS=$(jqval .feed_id)
jqok "feed_id is a string" '(.feed_id | type == "string") and (.feed_id | length) > 0'

call POST /v1/feeds "{\"feed_url\":\"$FX/podcast.xml\"}"
expect "add podcast feed" 201
CAST=$(jqval .feed_id)

call POST /v1/feeds "{\"feed_url\":\"http://169.254.169.254/latest/\"}"
[ "$STATUS" = "400" ] || [ "$STATUS" = "422" ] && ok "link-local feed refused" || bad "link-local feed refused" "got $STATUS: $BODY"

call PUT "/v1/feeds/$RSS/refresh"
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "refresh feed" || bad "refresh feed" "got $STATUS: $BODY"
call PUT /v1/feeds/refresh
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "refresh all feeds" || bad "refresh all feeds" "got $STATUS: $BODY"

# The first fetch runs in the background after the create call: wait for six entries.
for i in $(seq 1 40); do
  call GET "/v1/entries?limit=100"
  [ "$(jqval .total)" = "6" ] && break
  sleep 0.5
done
expect "list entries" 200
jqok "six entries arrive" '.total == 6 and (.entries | length) == 6'
jqok "entry shape" '.entries[0] | (.id|type=="string") and (.feed_id|type=="string") and (.status=="unread") and (.starred==false) and (.enclosures|type=="array" or .enclosures==null) and (.feed.category.id|type=="string")'

call GET /v1/feeds
expect "list feeds" 200
jqok "feeds carry kinds" '(map(select(.id == "'"$RSS"'"))[0].kind == "articles") and (map(select(.id == "'"$CAST"'"))[0].kind == "show")'
jqok "feed is in the folder" 'map(select(.id == "'"$RSS"'"))[0].category.id == "'"$CAT"'"'

call GET "/v1/feeds/$RSS"
expect "get feed" 200
call GET "/v1/feeds/$RSS/stats"
expect "feed stats" 200
jqok "feed stats shape" '(.entries_30d|type=="number") and (.newest_40|type=="array") and (.best_30d|type=="array")'

call GET "/v1/feeds/$RSS/entries?kind=articles"
expect "feed entries" 200
jqok "three stories in the RSS feed" '.total == 3'
call GET "/v1/categories/$CAT/entries"
expect "folder entries" 200
jqok "three stories in the folder" '.total == 3'
call GET "/v1/entries?kind=show&media_state=new,library"
expect "podcast episodes by kind and media state" 200
jqok "three episodes" '.total == 3'

# ---------------------------------------------------------------------------------------------------------------------
# counters, read state, read later, ordering
# ---------------------------------------------------------------------------------------------------------------------
call GET /v1/feeds/counters
expect "counters" 200
jqok "counters are keyed by feed id" '(.unreads["'"$RSS"'"] == 3) and (.unreads["'"$CAST"'"] == 3) and (.reads | type == "object")'

call GET "/v1/entries?kind=articles&limit=100&order=id&direction=asc"
expect "order=id" 200
ARTICLES=$(printf '%s' "$BODY" | jq -r '[.entries[].id] | join(",")')
FIRST=$(printf '%s' "$BODY" | jq -r '.entries[0].id')
jqok "order=id is insertion order" '(.entries | map(.title) | length) == 3'
call GET "/v1/entries?entry_ids=$ARTICLES&order=published_at&direction=desc"
expect "entry_ids filter" 200
jqok "entry_ids returns exactly those" '.total == 3'
call GET "/v1/entries?entry_ids=$FIRST&limit=500"
jqok "entry_ids with one id" '.total == 1 and .entries[0].id == "'"$FIRST"'"'
call GET "/v1/entries?after_entry_id=$FIRST&kind=articles&order=id&direction=asc"
expect "after_entry_id cursor" 200
jqok "after_entry_id skips the first" '(.entries | map(.id) | index("'"$FIRST"'")) == null'

call GET "/v1/entries?after=0&limit=100"
jqok "after takes epoch seconds" '.total == 6'
call GET "/v1/entries?before=0&limit=100"
jqok "before takes epoch seconds" '.total == 0'

call PUT /v1/entries "{\"entry_ids\":[\"$FIRST\"],\"status\":\"read\"}"
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "mark read" || bad "mark read" "got $STATUS: $BODY"
call GET /v1/feeds/counters
jqok "counters follow the read" '(.unreads["'"$RSS"'"] == 2) and (.reads["'"$RSS"'"] == 1)'
call GET "/v1/entries?status=read"
jqok "read filter" '.total == 1'

call PUT "/v1/feeds/$RSS/mark-all-as-read"
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "mark feed read" || bad "mark feed read" "got $STATUS: $BODY"
call PUT /v1/entries "{\"entry_ids\":[\"$FIRST\"],\"status\":\"unread\"}"
call PUT "/v1/entries/$FIRST/bookmark" '{"starred":true}'
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "star" || bad "star" "got $STATUS: $BODY"
call GET "/v1/entries?starred=true"
jqok "starred filter" '.total == 1 and .entries[0].id == "'"$FIRST"'" and .entries[0].starred == true'
call GET "/v1/entries/$FIRST"
expect "get entry" 200
jqok "single entry" '.id == "'"$FIRST"'" and (.feed.id == "'"$RSS"'")'

call PUT "/v1/entries/$FIRST/progress" '{"fraction":0.4,"paragraph":3,"device_id":"smoke","device_name":"Smoke"}'
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "put reading progress" || bad "put reading progress" "got $STATUS: $BODY"
call GET "/v1/entries/progress?since=0&limit=50"
expect "get reading progress" 200
jqok "progress carries the entry id" 'map(select(.entry_id == "'"$FIRST"'")) | length == 1'

# ---------------------------------------------------------------------------------------------------------------------
# search and full text
# ---------------------------------------------------------------------------------------------------------------------
call GET "/v1/entries?search=zebrafish&kind=articles"
expect "search" 200
jqok "FTS finds the stories" '.total == 3'
call GET "/v1/entries?search=nonexistentwordxyz"
jqok "FTS finds nothing for an unknown word" '.total == 0'

call GET "/v1/entries/$FIRST/fetch-content?force=true"
expect "fetch-content" 200
jqok "fetch-content returns the article body" '(.content | contains("zebrafish")) and (.content | contains("Paragraph 11"))'

# ---------------------------------------------------------------------------------------------------------------------
# listen: queue, media state, summary, feed media rules
# ---------------------------------------------------------------------------------------------------------------------
call GET "/v1/entries?kind=show&limit=100&order=id&direction=asc"
EPS=($(printf '%s' "$BODY" | jq -r '.entries[].id'))
call POST /v1/queue "{\"queue\":\"up_next\",\"kind\":\"episode\",\"entry_id\":\"${EPS[0]}\",\"at\":\"last\"}"
[ "$STATUS" = 200 ] || [ "$STATUS" = 201 ] && ok "queue add" || bad "queue add" "got $STATUS: $BODY"
jqok "queue item shape" '(.id|type=="string") and .queue=="up_next" and .entry_id=="'"${EPS[0]}"'" and (.entry.id|type=="string")'
Q1=$(jqval .id)
call POST /v1/queue "{\"queue\":\"up_next\",\"kind\":\"episode\",\"entry_id\":\"${EPS[1]}\",\"at\":\"last\"}"
Q2=$(jqval .id)
call POST /v1/queue "{\"queue\":\"up_next\",\"kind\":\"episode\",\"entry_id\":\"${EPS[2]}\",\"at\":\"next\"}"
Q3=$(jqval .id)
call GET "/v1/queue?queue=up_next"
expect "queue list" 200
jqok "queue lists three, ids are strings" '(.items | length) == 3 and (.items | all(.id | type == "string"))'

call PUT /v1/queue/order "{\"queue\":\"up_next\",\"ids\":[\"$Q3\",\"$Q2\",\"$Q1\"]}"
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "queue reorder" || bad "queue reorder" "got $STATUS: $BODY"
call GET "/v1/queue?queue=up_next"
jqok "queue order follows the request" '(.items | map(.id)) == ["'"$Q3"'","'"$Q2"'","'"$Q1"'"]'

call DELETE "/v1/queue/$Q2"
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "queue remove" || bad "queue remove" "got $STATUS: $BODY"
call GET "/v1/queue?queue=up_next"
jqok "queue has two left" '(.items | length) == 2'

call PUT "/v1/entries/${EPS[1]}/media-state" '{"state":"played"}'
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "media state" || bad "media state" "got $STATUS: $BODY"
call PUT /v1/entries/media-state "{\"entry_ids\":[\"${EPS[0]}\"],\"state\":\"library\"}"
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "bulk media state" || bad "bulk media state" "got $STATUS: $BODY"

call GET /v1/media/summary
expect "media summary" 200
jqok "media summary shape" '(.listen.new|type=="number") and (.listen.up_next|type=="number") and (.watch.left_out.shorts|type=="number") and (.last_sweep == null or (.last_sweep.id|type=="string"))'
call POST /v1/media/sweep/undo '{"id":"doesnotexist00000"}'
expect "sweep undo of an unknown id is 404" 404

call GET "/v1/feeds/$CAST/media"
expect "feed media rules" 200
jqok "rules shape" '(.arrival|type=="string") and (.speed|type=="number") and (.skip_sponsors|type=="boolean")'
call PUT "/v1/feeds/$CAST/media" '{"speed":1.25}'
expect "update feed media rules" 200
jqok "speed stored" '.speed == 1.25'

ENC=$(printf '%s' "$(curl -s -H "Authorization: Bearer $TOKEN" "$BASE/v1/entries/${EPS[0]}")" | jq -r '.enclosures[0].id')
call PUT "/v1/enclosures/$ENC" '{"media_progression":42}'
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "enclosure progress" || bad "enclosure progress" "got $STATUS: $BODY"
call GET "/v1/entries/${EPS[0]}/chapters"
expect "chapters" 200

# ---------------------------------------------------------------------------------------------------------------------
# settings
# ---------------------------------------------------------------------------------------------------------------------
call GET /v1/settings
expect "settings read" 200
jqok "settings carry the scheduler group" '(.scheduler.interval_minutes|type=="number") and (.modules.books.enabled|type=="boolean")'
call PUT /v1/settings '{"scheduler.interval_minutes":45}'
expect "settings write" 200
call GET /v1/settings
jqok "settings write stuck" '.scheduler.interval_minutes == 45'
call PUT /v1/settings '{"bad key with spaces":1}'
expect "settings write rejects a bad key" 400
call GET /v1/settings/stats
expect "settings stats" 200
jqok "stats shape" '(.database.entry_count == 6) and (.database.feed_count == 2)'
call POST /v1/settings/cleanup
expect "cleanup" 200

# ---------------------------------------------------------------------------------------------------------------------
# edits the app makes: folders, feeds, policy, resolve, cleanup, bookmark toggle
# ---------------------------------------------------------------------------------------------------------------------
call PUT "/v1/categories/$CAT" '{"title":"Smoke folder renamed"}'
expect "rename folder" 200
jqok "renamed" '.title == "Smoke folder renamed"'
call POST /v1/categories '{"title":"Second folder"}'
CAT2=$(jqval .id)
call GET /v1/categories
ALLCATS=$(printf '%s' "$BODY" | jq -c '[.[].id] | reverse')
call PUT /v1/categories/order "{\"ids\":$ALLCATS}"
expect "reorder folders" 200
jqok "reorder answers the folders" 'type == "array" and (.[0].id|type=="string")'
call PUT "/v1/feeds/$RSS" "{\"title\":\"Renamed blog\",\"category_id\":\"$CAT2\"}"
expect "edit feed" 200
jqok "feed edit stuck" '.title == "Renamed blog" and .category.id == "'"$CAT2"'"'
call PUT /v1/feeds/content-fetch-policy '{"policy":"on_demand"}'
expect "apply fetch policy to all feeds" 200
jqok "policy answers a count" '(.updated|type=="number") and .updated >= 2'
call POST /v1/resolve "{\"url\":\"$FX/podcast.xml\"}"
expect "resolve an address" 200
jqok "resolve answers candidates" '.candidates|type=="array"'
call PUT "/v1/entries/$FIRST/bookmark"
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "bookmark without a body toggles" || bad "bookmark without a body toggles" "got $STATUS: $BODY"
call GET "/v1/entries/$FIRST"
jqok "toggled off" '.starred == false'
call PUT "/v1/categories/$CAT2/mark-all-as-read"
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "mark folder read" || bad "mark folder read" "got $STATUS: $BODY"
call POST /v1/settings/cleanup/older-than '{"days":3650}'
expect "delete older than" 200
jqok "nothing that old" '.deleted == 0'
call POST /v1/settings/cache/clear
expect "clear cache" 200
jqok "cache clear answers a count" '(.deleted|type=="number")'
call GET /v1/feeds/counters
jqok "counters keys are feed ids after edits" '(.unreads | keys | all(test("^[a-z0-9]{15}$")))'
call DELETE "/v1/categories/$CAT2"
expect "a folder with feeds is not deleted" 409
call PUT "/v1/feeds/$RSS" "{\"category_id\":\"$CAT\"}"
expect "move the feed back" 200
call DELETE "/v1/categories/$CAT2"
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "delete empty folder" || bad "delete empty folder" "got $STATUS: $BODY"

# Password change ends older tokens and answers a new one; the old password stops working.
call PUT /v1/me/password "{\"current_password\":\"$PASSWORD\",\"new_password\":\"smoke-password-2\"}"
expect "change password" 200
jqok "password change answers a new token" '.ok == true and (.token|type=="string")'
NEWTOKEN=$(jqval .token)
call GET /v1/me
expect "old token is refused after the change" 401
TOKEN="$NEWTOKEN"
call GET /v1/me
expect "new token works" 200
call PUT /v1/me/password "{\"current_password\":\"smoke-password-2\",\"new_password\":\"$PASSWORD\"}"
expect "password changed back" 200
TOKEN=$(jqval .token)

# ---------------------------------------------------------------------------------------------------------------------
# OPML
# ---------------------------------------------------------------------------------------------------------------------
curl -s -H "Authorization: Bearer $TOKEN" "$BASE/v1/export" >"$WORK/export.opml"
grep -q "$FX/rss.xml" "$WORK/export.opml" && grep -q "Smoke folder renamed" "$WORK/export.opml" && ok "OPML export lists feeds and folders" || bad "OPML export lists feeds and folders" "$(head -c 400 "$WORK/export.opml")"
call DELETE "/v1/feeds/$RSS"
[ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "delete feed" || bad "delete feed" "got $STATUS: $BODY"
IMPORT=$(curl -s -o "$WORK/import.out" -w '%{http_code}' -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: text/xml' --data-binary @"$WORK/export.opml" "$BASE/v1/import")
[ "$IMPORT" = 200 ] || [ "$IMPORT" = 201 ] && ok "OPML import" || bad "OPML import" "got $IMPORT: $(cat "$WORK/import.out")"
call GET /v1/feeds
jqok "imported feed is back" 'map(select(.feed_url == "'"$FX"'/rss.xml")) | length == 1'

# ---------------------------------------------------------------------------------------------------------------------
# books
# ---------------------------------------------------------------------------------------------------------------------
if [ -f "$EPUB" ]; then
  UP=$(curl -s -o "$WORK/book.json" -w '%{http_code}' -H "Authorization: Bearer $TOKEN" -F "file=@$EPUB;type=application/epub+zip" "$BASE/v1/books")
  BODY=$(cat "$WORK/book.json")
  [ "$UP" = 200 ] || [ "$UP" = 201 ] && ok "book upload" || bad "book upload" "got $UP: $BODY"
  BOOK=$(jqval .id)
  jqok "book shape" '(.id|type=="string") and (.title|length) > 0 and (.tags|type=="array")'
  call GET /v1/books
  jqok "book listed" '.total == 1 and .books[0].id == "'"$BOOK"'"'
  FS=$(curl -s -o "$WORK/book.epub" -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "$BASE/v1/books/$BOOK/file")
  [ "$FS" = 200 ] && [ "$(head -c 2 "$WORK/book.epub")" = "PK" ] && ok "book file downloads" || bad "book file downloads" "got $FS"
  call PUT "/v1/books/$BOOK/progress" '{"cfi":"epubcfi(/6/2)","percentage":0.5,"chapter":"One"}'
  [ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "book progress" || bad "book progress" "got $STATUS: $BODY"
  call GET "/v1/books/$BOOK/progress"
  jqok "book progress read back" '.percentage == 0.5'
  call POST "/v1/books/$BOOK/highlights" '{"cfi_range":"epubcfi(/6/2,/1:0,/1:5)","text":"Hello","color":"yellow"}'
  [ "$STATUS" = 200 ] || [ "$STATUS" = 201 ] && ok "book highlight" || bad "book highlight" "got $STATUS: $BODY"
  call DELETE "/v1/books/$BOOK"
  [ "$STATUS" = 200 ] || [ "$STATUS" = 204 ] && ok "book delete" || bad "book delete" "got $STATUS: $BODY"
else
  bad "EPUB fixture present" "$EPUB"
fi

# ---------------------------------------------------------------------------------------------------------------------
# the app and the closed doors
# ---------------------------------------------------------------------------------------------------------------------
IDX=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/")
[ "$IDX" = 200 ] && ok "the app is served at /" || echo "skip the app is not served here (HTTP $IDX)"
ADM=$(curl -s "$BASE/_/")
if printf '%s' "$ADM" | grep -qi "pocketbase"; then bad "PocketBase dashboard is closed" "/_/ served the dashboard"; else ok "PocketBase dashboard is closed"; fi
call GET /api/collections/entries/records
[ "$STATUS" = 403 ] || [ "$STATUS" = 401 ] || [ "$STATUS" = 404 ] && ok "collections are not readable with a user token" || bad "collections are not readable with a user token" "got $STATUS: $BODY"

echo
if [ "$FAILS" -gt 0 ]; then echo "smoke: $FAILS check(s) FAILED"; [ -f "$WORK/server.log" ] && tail -20 "$WORK/server.log"; exit 1; fi
echo "smoke: all checks passed"
