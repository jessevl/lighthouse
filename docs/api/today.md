# Today

The server binds each person's edition (`backend/internal/edition`): it picks the stories, groups them into sections, orders them, seeds the layout and, with Compass on a graphics card, has the cover's editor's note written. There is one edition per person per period, and it is the same on every device. The app only lays it out for the screen and keeps the last answer for offline use (`lighthouse-today`).

## When an edition binds

- **Morning:** 06:00 in the person's time zone. The device sends its zone as `tz` on `GET /v1/today`, and the server keeps the last valid one.
- **Evening:** 17:00, when the person has turned it on.
- **Weekend:** Saturday's morning edition is the weekend edition, when turned on.

An edition is bound at the first request after its time. A background tick (every 5 minutes) also binds it for anyone whose time zone is known, so the AI lines can be written before the person opens Today. An evening edition needs that day's morning edition and at least three new stories; otherwise the morning edition stays.

Stories that arrive after a bind never reshuffle it: a bind holds what was stored (fetched) before it, whenever it was published, so a story published at 05:40 but fetched at 06:30 is new. They are counted in `newCount`, and `POST /v1/today/add` appends them as a last section. Up to 14 earlier issues are kept, with the current edition 15.

## The answer

`GET /v1/today?tz=Europe/Amsterdam` →

```json
{
  "edition": {
    "id": "1773464400000", "boundAt": 1773464400000, "date": "2026-03-14", "period": "2026-03-14",
    "kind": "morning", "manual": false, "since": 0, "addedAt": 0, "seed": 2841203,
    "held": [], "lead": "",
    "sections": [{"id": "top", "kind": "top", "title": "Top stories", "folderId": null, "storyIds": ["…"]}],
    "cards": {"<entry id>": {"id": "…", "feedId": "…", "feedTitle": "…", "folderId": "…", "title": "…", "excerpt": "…", "picture": "https://…", "strongPicture": true, "minutes": 6, "publishedAt": "…", "url": "…", "quote": null, "points": 412, "comments": 96}},
    "ai": {"note": [{"text": "…", "ids": ["…"], "para": 0}], "model": "Qwen3.5-4B", "done": true}
  },
  "newCount": 4,
  "nextBindAt": 1773550800000,
  "evening": false,
  "weekend": true,
  "finishedFeeds": ["<feed id>"],
  "weightedFeeds": 1,
  "heldForTomorrow": [{"id": "<entry id>", "feedId": "<feed id>"}]
}
```

- `edition` is never `null`: the first request binds one, empty (`sections: []`) when there are no unread stories.
- `ai` is `null` when no editor's note is offered (without Compass, with the admin's switch off, or with Compass on a processor). Otherwise it is `null` until the Compass worker has taken the edition; then it holds the editor's note (its sentences in reading order, `para` the paragraph from 0, `ids` the stories each cites) and `done` is `true`. For a person who hides Today's AI text the worker writes none: `ai` is `{"note": [], "done": true}` (a note written before it was hidden stays, and the app does not show it). The app asks again while `ai` is `null` or not `done` and the note is offered.
- `cards` holds what the layout needs for each story in the sections. Read status and bodies come from the entries, as in every other view.
- `finishedFeeds` lists the feeds whose stories the person usually finishes (three or more started, 60 % finished). They feed the tile menu's "Why this story".

The answer carries an `ETag` and `Cache-Control: private, no-cache`. A request with a matching `If-None-Match` gets `304`. The answer is cached on the server for 2 minutes per edition version, and `newCount` is counted on every request.

## Changes

Each of these answers the new `GET /v1/today` body:

| Route | Body | What it does |
| --- | --- | --- |
| `POST /v1/today/add` | none | Appends the stories that arrived since the bind as the last section ("N new since 06:00 · Add them"). |
| `POST /v1/today/bind` | none | Binds a new edition now, on top of the current one (a manual issue). `409` "Nothing new to bind" when no story is unread. |
| `POST /v1/today/lead` | `{id}` | Makes a story the edition's lead. |
| `POST /v1/today/hold` | `{id}` | Takes a story out and holds it for the next edition (at most 50 held). |
| `POST /v1/today/unhold` | `{id}` | Puts a held story back where it was (Undo). |

`lead` and `hold` answer `404` for a story that is not in the current edition. `unhold` of a story that is not held changes nothing and answers `200` with the Today answer.

`PUT /v1/today/weights` `{feed_id, bump: true}` ("Fewer like this") or `{feed_id, weight}` (0 to 3, Undo) → `{before}`. The weight lowers how many of the feed's stories the next edition takes. `DELETE /v1/today/weights` → `204` resets every weight.

`PUT /v1/today/options` `{evening, weekend}` → the Today answer. These choices hold on every device.

## Earlier issues

- `GET /v1/today/issues` → `{issues: [{id, boundAt, date, kind, manual, stories}]}`, newest first. The current edition is not in the list.
- `GET /v1/today/issues/{id}` → `{edition}`, in the shape above, with the lines it was given. `404` for an id that is not one of the person's issues.
