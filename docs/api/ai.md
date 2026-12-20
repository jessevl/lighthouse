# AI (Compass)

Lighthouse's AI features come from **Compass**, the suite's local AI companion (`LIGHTHOUSE_COMPASS_URL` and `LIGHTHOUSE_COMPASS_TOKEN`, or Settings, Compass standalone). Only the Go server talks to Compass; the app calls the routes below. Without Compass every route here answers as if there were no machine text (`can` all false, `status: "off"`, `503 unavailable` for on-demand work), and Lighthouse works without it, except that nothing reads stories aloud.

Machine text is stored with Lighthouse's own records (`ai_texts`, `entry_ai`) and shown whether Compass is up or not; a person who hides a kind of AI text (`user.ai.hidden`) does not get it. Background work asks Compass at `later` priority, one request at a time; on-demand work asks `now` and streams.

## Status

`GET /v1/ai` →

```json
{
  "configured": true,
  "can": {"summary": true, "today": true, "voice": true, "related": true, "translate": true, "digest": true},
  "show": {"summary": true, "today": true, "voice": true, "related": true, "translate": true, "digest": true},
  "hidden": [],
  "languages": ["en"],
  "voice_by_lang": {"en": "en-charles", "nl": "nl-alba"},
  "voices": [{"id": "en-charles", "name": "Charles", "lang": "en-GB", "gender": "male"}, {"id": "nl-alba", "name": "Alba", "lang": "nl-NL", "gender": "female"}],
  "models": {"text": "Qwen3.5-4B", "embed": "multilingual-e5-small", "voice": "Pocket TTS"},
  "device": "cpu",
  "admin": {"managed": true, "url": "http://compass:8040", "token_set": true, "switches": {"summary": true}}
}
```

- `can`: the admin's switch (`compass.<feature>`) is on and Compass offers what the feature needs now (capabilities, cached 10 minutes). The app draws a feature's controls only when `can` says so.
- `show`: the admin's switch is on and the person has not hidden it: stored machine text shows, Compass up or not.
- `admin` only for admins. `managed` is true when the environment sets Compass (the fields are then locked in Settings).

`POST /v1/ai/test` (admin) `{url?, token?}` → `{ok, message?, status?, version?, device?, models?}`: checks health and capabilities with the address and token given (the stored ones when empty, the environment's when managed).

### AI use

`GET /v1/ai/usage` (admin) passes on Compass's own count of what Lighthouse asked of it, as Compass sends it (`GET /v1/usage` with Lighthouse's token, at `now` priority, so only Lighthouse's use): for the last `24h` and `7d`, the totals and each function's (`text/summary`, `text/digest`, `text/translate`, `text/cover`, `text/section`, `embed/text`, `speak`, …) `requests`, `ok`, `errors`, `cancelled`, `rejected`, `cached`, `preempted`, `items`, `tokens_in`, `tokens_out`, `compute_s`, `gen_s`, `tokens_per_s` and `latency` (`count`, `sum_ms`, `mean_ms`, `p50_ms`, `p95_ms`, `p99_ms`). Counts and timings only, never any input. Settings › Compass shows it as AI use.

```jsonc
{ "app": "lighthouse", "windows": { "24h": { "total": { "requests": 310, "errors": 2, "compute_s": 940.2, "latency": { "p50_ms": 3100, "p95_ms": 8800, … }, … },
                                             "functions": { "text/summary": { … }, … } },
                                    "7d": { … } } }
```

`404` when no Compass is set up or Compass does not count its use, `403` for a member, `502` when Compass fails otherwise. `Cache-Control: no-store`.

## Stories

`GET /v1/entries` and `GET /v1/entries/{id}` add:

- `ai` (a long read's summary, once written): `{dek, points: [3 strings], lang, topics, model}`. The app shows the dek (one sentence on what the story is about) and the points at the top of the story. Stories of 400 words or more are summarised in the background, newest unread first (preview feeds are fetched whole first); one summary serves everyone who follows the feed (keyed by a hash of the title and text).
- `also`: the other stories of the same group, `[{id, feed_id, feed_title, title}]`, oldest first. Stories are grouped when two from different feeds within 48 hours stand out from their neighbourhoods (title and lead embedded by Compass; `compass.related_threshold`, default 0.06; [why](../architecture.md#compass)).

`POST /v1/entries/{id}/translate` `{to?}` (default: the person's first language) → `text/event-stream`: `delta {text}` as the translation is written, then `done {title, paragraphs, from, to, model}`; a translation already made answers that body as JSON. `404` for another user's story, `503` without Compass.

## Today

Today's editor's note is off by default, a switch in the code (`compass.EditorNote`). While it is off the `today` feature is not offered (it is missing from `can`, `show` and the admin's switches, and `today` in `user.ai.hidden` is ignored), the worker never asks Compass's `cover` task, and `edition.ai` stays `null`. With the switch on, the note is written with the edition: when the server binds an edition ([today.md](today.md)), the worker asks the `cover` task for it from at most 16 stories (up to ten top stories, then two of each other section, one report per news, each with its title, source, summary dek and points or its first words, and how many feeds told it). Compass picks the three that matter most, writes about them and answers `paragraphs: [[{text, stories: [n]}]]` and `picked`; the server maps the numbers to ids, drops sentences that cite nothing valid, and stores the sentences with their paragraph (`note: [{text, ids, para}]`). A person who hides Today's AI text gets no note composed. Sections get no AI text.

`POST /v1/ai/digest` `{since}` (epoch ms) → "While you were away": `text/event-stream` (`delta`, then `done {lines: [{text, ids}], model, stories: [{id, title, feed}]}`), or that body as JSON once made. At most five lines over the person's stories since then (up to 14 days, one per group, ranked by how many feeds told it). Fewer than three stories: `{lines: []}`.

## Speech

The computer voice is Compass's. A story is read in its own language by the person's voice for that language, or Compass's first one. A story whose language cannot be told counts as English.

- `GET /v1/entries/{id}/speech` → `{passages: [string], lang, voice, model}` (`voice` is empty when none speaks the language): the story (its full text, fetched when the feed gives a preview) cut into passages that grow from short to long, so the first plays soon.
- `GET /v1/entries/{id}/speech/{n}?voice=&ahead=1` → `audio/mpeg`, passage `n`, from the server's disk cache (`DATA_DIR/cache/speech`, 512 MB, oldest first) or streamed from Compass while it is cached. `ahead=1` (a copy saved for offline) asks at `later` priority. A `voice` of another language than the story is ignored. `422` when no voice speaks the language.
- `GET /v1/speech/preview?voice=` → `audio/mpeg`, one sentence.

Stories in someone's Up next are spoken ahead in the background.

## Settings

| Key | Scope | Value |
| --- | --- | --- |
| `compass.url`, `compass.token` | system | Where Compass is and its token (secret; write-only). Ignored when the environment sets them. |
| `compass.summary`, `compass.today`, `compass.voice`, `compass.related`, `compass.translate`, `compass.digest` | system | The admin's switch per feature (default on). |
| `compass.related_threshold` | system | How far a pair must stand out to fold together (0 to 0.5, default 0.06). |
| `user.ai.hidden` | user | Kinds of AI text this person hides: `summary`, `today`, `digest`. |
| `user.ai.languages` | user | The languages this person reads (default `["en"]`); the first is where translations go. |
| `user.speech.voice` | user | The computer voice for English (a Compass voice id). |
| `user.speech.voice.<lang>` | user | The same for another language, such as `user.speech.voice.nl`. |
