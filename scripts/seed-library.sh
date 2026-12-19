#!/usr/bin/env bash
# seed-library.sh - Fills a running Lighthouse with a realistic library, for trying the app and for screenshots.
#
#   scripts/seed-library.sh http://127.0.0.1:3191 reader@example.com reader-password-1
#
# Start the server first, on a throwaway data directory (never your own library):
#   cd backend && PORT=3191 DATA_DIR=./data-seed SECRET_KEY=$(openssl rand -hex 32) \
#     LIGHTHOUSE_ADMIN_EMAIL=reader@example.com LIGHTHOUSE_ADMIN_PASSWORD=reader-password-1 go run ./cmd/lighthouse serve
#
# It follows about 25 article feeds in 5 folders, 10 shows (one with transcripts), 8 channels and 4 Project Gutenberg EPUBs (downloaded once into
# $SEED_CACHE, default /tmp/lighthouse-seed-books), refreshes every feed, then leaves state behind: some stories read, two in
# Read later, a few episodes in Up next, videos in Watch later, one book at 30 %, one highlight. It uses the public internet, so
# a feed that is gone only prints a warning. Rerunning is safe: followed feeds (409) and books with the same title are skipped.
# Needs curl and jq.
set -u

BASE="${1:?usage: seed-library.sh URL EMAIL PASSWORD}"
EMAIL="${2:?}"
PASSWORD="${3:?}"
CACHE="${SEED_CACHE:-/tmp/lighthouse-seed-books}"
mkdir -p "$CACHE"
for tool in curl jq; do command -v "$tool" >/dev/null || { echo "seed-library: $tool is required" >&2; exit 2; }; done

TOKEN="$(curl -fsS -X POST "$BASE/api/collections/users/auth-with-password" -H 'content-type: application/json' \
  -d "$(jq -n --arg i "$EMAIL" --arg p "$PASSWORD" '{identity:$i,password:$p}')" | jq -r .token)"
[ -n "$TOKEN" ] && [ "$TOKEN" != null ] || { echo "seed-library: sign-in failed" >&2; exit 1; }

api() { # method path [json]
  local m="$1" p="$2" b="${3:-}"
  if [ -n "$b" ]; then
    curl -sS -m 60 -X "$m" "$BASE$p" -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' -d "$b"
  else
    curl -sS -m 60 -X "$m" "$BASE$p" -H "Authorization: Bearer $TOKEN"
  fi
}

folder() { # title -> id (creates when missing)
  local id
  id="$(api GET /v1/categories | jq -r --arg t "$1" '.[]|select(.title==$t)|.id' | head -1)"
  [ -n "$id" ] || id="$(api POST /v1/categories "$(jq -n --arg t "$1" '{title:$t}')" | jq -r .id)"
  echo "$id"
}

follow() { # kind folderId url [start]
  local body res
  body="$(jq -n --arg k "$1" --arg c "$2" --arg u "$3" --arg s "${4:-none}" \
    '{feed_url:$u,kind:$k,start:$s} + (if $k=="articles" then {category_id:$c,content_fetch_policy:"on_demand"} else {} end)')"
  res="$(api POST /v1/feeds "$body")"
  if echo "$res" | jq -e '.feed_id' >/dev/null 2>&1; then echo "  + $3"
  elif echo "$res" | jq -r '.error_message // ""' | grep -qi 'already\|exist'; then echo "  = $3 (already followed)"
  else echo "  ! $3: $(echo "$res" | jq -r '.error_message // "failed"' | head -c 100)"; fi
}

echo "Folders and article feeds"
declare -A FOLDERS
for f in "Tech news" "Developers" "News" "Blogs" "Science and culture"; do FOLDERS["$f"]="$(folder "$f")"; done
art() { follow articles "${FOLDERS[$1]}" "$2"; }
art "Tech news" https://www.theverge.com/rss/index.xml
art "Tech news" https://feeds.arstechnica.com/arstechnica/index
art "Tech news" https://www.wired.com/feed/rss
art "Tech news" https://techcrunch.com/feed/
art "Developers" https://hnrss.org/frontpage
art "Developers" https://lobste.rs/rss
art "Developers" https://www.reddit.com/r/programming/.rss
art "Developers" https://lwn.net/headlines/rss
art "Developers" https://github.blog/feed/
art "News" http://feeds.bbci.co.uk/news/rss.xml
art "News" https://www.theguardian.com/world/rss
art "News" https://feeds.npr.org/1001/rss.xml
art "News" https://www.france24.com/en/rss
art "Blogs" https://www.smashingmagazine.com/feed/
art "Blogs" https://feeds.kottke.org/main
art "Blogs" https://simonwillison.net/atom/everything/
art "Blogs" https://www.platformer.news/feed
art "Blogs" https://www.oneusefulthing.org/feed
art "Blogs" https://www.joelonsoftware.com/feed/
art "Science and culture" https://www.quantamagazine.org/feed/
art "Science and culture" https://xkcd.com/atom.xml
art "Science and culture" https://aeon.co/feed.rss

echo "Shows"
for u in https://feeds.simplecast.com/54nAGcIl https://feeds.simplecast.com/BqbsxVfO https://feeds.simplecast.com/l2i9YnTd \
  https://changelog.com/podcast/feed https://feed.syntax.fm/rss \
  https://feeds.npr.org/510289/podcast.xml https://feeds.podcastindex.org/pc20.xml; do follow show "" "$u" none; done
# shows found through the app's own directory search
for q in "BBC Global News" "Radiolab"; do
  u="$(api GET "/v1/podcasts/search?q=$(jq -rn --arg q "$q" '$q|@uri')" | jq -r '.[0].feed_url // empty')"
  [ -n "$u" ] && follow show "" "$u" none || echo "  ! no directory hit for $q"
done

echo "Channels"
for id in UCHnyfMqiRRG1u-2MsSQLbXA UCy0tKL1T7wFoYcxCe0xjN6Q UCj1VqrHhDte54oLgPG4xpuQ UCBa659QWEk1AI4Tg--mrJ2A \
  UC6x7GwJxuoABSosgVXDYtTw UCtHaxi4GTYDpJgMSGy7AeSw UCYO_jab_esuFRV4b17AJtAw UCsXVk37bltHxD1rDPwtNM8Q; do
  follow channel "" "https://www.youtube.com/feeds/videos.xml?channel_id=$id" none
done

echo "Books"
# Two of the books carry calibre series metadata, so "the books of one series" can be driven (Library, Series). Gutenberg files have
# none, so the OPF inside a copy of the EPUB is rewritten with python3's zipfile before the upload.
add_series() { # file series index -> $SERIES_OUT, a temporary copy
  SERIES_OUT="$(mktemp --suffix=.epub)" python3 - "$1" "$2" "$3" <<'PY'
import re, sys, zipfile, shutil, os
src, series, index = sys.argv[1:4]
out = src + ".series.tmp"
with zipfile.ZipFile(src) as zin, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        data = zin.read(item.filename)
        if item.filename.endswith(".opf"):
            text = data.decode("utf-8")
            meta = f'<meta name="calibre:series" content="{series}"/><meta name="calibre:series_index" content="{index}"/>'
            text = re.sub(r'<meta name="calibre:series[^>]*/>', "", text)
            text = re.sub(r"(</metadata>)", meta + r"\1", text, count=1)
            data = text.encode("utf-8")
        zout.writestr(item, data, compress_type=zipfile.ZIP_STORED if item.filename == "mimetype" else zipfile.ZIP_DEFLATED)
os.replace(out, os.environ["SERIES_OUT"])
print(os.environ["SERIES_OUT"])
PY
}
# id:title-for-the-file
# (www.gutenberg.org answers 503 to scripts; its mirror serves the same files)
for b in 1342:pride-and-prejudice:Pride 1661:adventures-of-sherlock-holmes:Adventures 2852:hound-of-the-baskervilles:Hound 11024:max-havelaar:Havelaar; do
  IFS=: read -r gid name needle <<<"$b"; f="$CACHE/$name.epub"
  # A half-downloaded file (an interrupted run) is not a zip: fetch it again.
  [ -s "$f" ] && ! python3 -c 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).testzip()' "$f" 2>/dev/null && rm -f "$f"
  [ -s "$f" ] || curl -fsSL -m 400 --retry 3 -C - -o "$f" "https://gutenberg.pglaf.org/cache/epub/$gid/pg$gid.epub" || { echo "  ! $name download failed"; rm -f "$f"; continue; }
  have="$(api GET /v1/books | jq -r --arg n "$needle" '[.books[]? | select(.title | test($n;"i"))] | length')"
  if [ "${have:-0}" -gt 0 ]; then echo "  = $name (already there)"; continue; fi
  case "$name" in
    adventures-of-sherlock-holmes) up="$(add_series "$f" "Sherlock Holmes" 1)" ;;
    hound-of-the-baskervilles) up="$(add_series "$f" "Sherlock Holmes" 5)" ;;
    *) up="$f" ;;
  esac
  r="$(curl -sS -m 120 -X POST "$BASE/v1/books" -H "Authorization: Bearer $TOKEN" -F "file=@$up;filename=$name.epub")"
  [ "$up" != "$f" ] && rm -f "$up"
  echo "  + $name $(echo "$r" | jq -r '.title // .error_message' | head -c 60)"
done

echo "Fetching every feed"
api PUT /v1/feeds/refresh >/dev/null
for _ in $(seq 1 24); do
  sleep 10
  n="$(api GET '/v1/entries?limit=1' | jq -r '.total // 0')"
  echo "  entries so far: $n"
  [ "${n:-0}" -ge 1500 ] && break
done

echo "Leaving state"
ids() { api GET "/v1/entries?kind=$1&status=unread&limit=${2:-10}&offset=${3:-0}" | jq -r '.entries[]?.id'; }
mapfile -t A < <(ids articles 12)
if [ "${#A[@]}" -ge 6 ]; then
  api PUT /v1/entries "$(jq -n --argjson i "$(printf '%s\n' "${A[@]:0:4}" | jq -R . | jq -s .)" '{entry_ids:$i,status:"read"}')" >/dev/null
  for i in "${A[@]:4:2}"; do api PUT "/v1/entries/$i/bookmark" '{"starred":true}' >/dev/null; done
fi
mapfile -t S < <(ids show 6)
n=0; for i in "${S[@]:0:4}"; do n=$((n+1)); api POST /v1/queue "$(jq -n --arg e "$i" --arg at last '{queue:"up_next",kind:"episode",entry_id:$e,at:$at}')" >/dev/null; done
# An episode with a podcast:transcript link (Podcasting 2.0's own show), in Up next, so the transcript can be driven (Now playing).
tr="$(api GET "/v1/entries?kind=show&limit=200" | jq -r '[.entries[]?|select((.media_meta.transcript_url // "") != "")][0].id // empty')"
if [ -n "$tr" ]; then
  segs="$(api GET "/v1/entries/$tr/transcript" | jq '.segments | length')"
  echo "  transcript episode $tr: ${segs:-0} segments"
  api POST /v1/queue "$(jq -n --arg e "$tr" --arg at next '{queue:"up_next",kind:"episode",entry_id:$e,at:$at}')" >/dev/null
else
  echo "  ! no episode with a transcript link (is the Podcasting 2.0 feed reachable?)"
fi
mapfile -t V < <(ids channel 6)
for i in "${V[@]:0:3}"; do n=$((n+1)); api POST /v1/queue "$(jq -n --arg e "$i" --arg at last '{queue:"watch_later",kind:"video",entry_id:$e,at:$at}')" >/dev/null; done
book="$(api GET /v1/books | jq -r '[.books[]|select(.title|test("Pride";"i"))][0].id // empty')"
if [ -n "$book" ]; then
  api PUT "/v1/books/$book/progress" '{"percentage":0.3}' >/dev/null
  api POST "/v1/books/$book/highlights" '{"cfi_range":"epubcfi(/6/8!/4/2,/1:0,/1:40)","text":"It is a truth universally acknowledged","note":"Seed highlight"}' >/dev/null
fi
echo "Done: $(api GET '/v1/entries?limit=1' | jq -r .total) entries, $(api GET /v1/feeds | jq length) feeds, $(api GET /v1/books | jq .total) books."
