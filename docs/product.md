# Product

What Lighthouse does, by section. [architecture.md](architecture.md) explains how it is built, [limitations.md](limitations.md) what it does not do, [design/README.md](design/README.md) how it looks.

Lighthouse is a calm, self-hosted reader for article feeds, podcasts, YouTube channels and EPUB books. One server keeps your subscriptions, what you have read, your queues and your books. The app is a PWA that you install from the browser. Nothing plays or reorders by itself.

## Getting around

- The **rail** on the left holds Search, the sections Today, Feeds, Listen, Watch and Books, and Settings and your account at the foot. Under Yard it also has a switcher to the other installed suite apps.
- Every section except Today has a **pane** with its lists. It docks on a wide window, and tucks away while a story is open or when you minimise it.
- The **side panel** on the right opens for reading settings, a story's details or discussion, feed settings and book details.
- The **sync dot** after the title shows the state: up to date, fetching, changes waiting, offline or failed. A click refreshes.
- On a window under 768 px wide you get the **phone layout**: five tabs at the bottom, a sheet for view actions, rows that swipe (right marks read, left keeps for later) and pull to refresh.

## Today

Today is a daily edition of your unread stories, made once and laid out in pages like a paper. It has an end.

- The server makes the edition at 06:00 in your time zone, and it is the same on every device. An optional evening edition comes at 17:00, and an optional weekend edition on Saturday collects the week's long reads.
- It opens with a cover and Top stories, then one section per folder, Long reads and a Briefing. It holds at most 60 stories.
- New stories never change an edition. "N new since 06:00 · Add them" appends them as a last section. "New edition now", in the date menu or in More on the phone, makes a fresh one from what is unread. The last 14 earlier issues stay readable.
- Turning a page does not mark anything read; opening a story does. The end page offers "Mark the other N read" or "Leave them".
- A story's menu says why it is there and offers Read later, Lead with this, Hold for tomorrow and Fewer like this. Top stories are ranked by how recent they are, how often you finish a feed, and your "Fewer like this" choices.
- With Compass on a graphics card, the edition has a short **editor's note, by AI**: what matters today and why, each sentence with the stories it is about. It opens the cover; on the phone it is in Contents. Everyone can hide it.
- On a wide window the cover shows the book, episode and video you are in the middle of, and a page can quote one of your own highlights.
- On the phone every page is one column: the front page has the date, the lead story and the next headlines, and the pages after it list one section each. Under the page are Contents (the sections and the past editions) and the page number. More holds the new stories, "New edition now", "While you were away" and "What's new".
- A feed or folder can be left out of Today.

## Feeds

- **Adding.** Paste a site, feed, subreddit, Apple Podcasts, YouTube channel or playlist address, and Lighthouse finds the feed and shows a preview. You can also search for shows, import OPML or add a book from the same dialog.
- **Lists.** All feeds, a folder and a feed open as a front page: a lead story, then stories grouped by time. Each view remembers its layout (Cards or List), how stories open (beside the list, or full screen in pages) and Unread only.
- **Many at once.** Pick stories with Shift-click, Ctrl/⌘-click or a long press, then mark them read, keep them or listen to them. "Mark read" has Undo.
- **The reader** scrolls beside the list, or shows pages in one or two columns. You choose typeface, size, line height, width, page colour, columns, hyphenation and margins.
- **Full text.** Each feed shows its own text, or has the full article fetched on open or always. For sites the server cannot read, an admin can allow archive.today; Lighthouse then reads existing snapshots and never requests one. Subscribers of the Dutch newspaper NRC can give their sign-in for its articles.
- **Discussion.** Hacker News and Reddit comments open beside the story.
- **Read later** keeps a story on the server and a copy on each device for offline reading. Any web page can be saved with the share sheet, the bookmarklet or Add.
- **Highlights and notes** in six colours, in stories and in books. The **Commonplace** collects them all, with filters, search and Markdown export. A story with a highlight is never removed by the cleanup.
- **Handoff.** A story you started on another device offers to continue from the same paragraph.
- **Mute rules** hide stories, or mark them read, by word, phrase or regular expression, for everything, a folder or one feed. Puzzles and games are hidden by default.
- **Managing.** A table shows each feed's pace and health, with a fix for a failing feed. A feed page offers to pause a feed you keep skipping.

## Listen

- **Up next** is one queue of episodes and stories, shared by all your devices. Drag to reorder; a finished item leaves by itself. At the end the player stops, or goes on with New if you choose that.
- **New** is a tray of new episodes: queue, play or skip each one. What stays there for 14 days moves to its show's library.
- **Shows** have their own rules: where new episodes go, order, speed, intro and outro skip, trim silence, voice boost and what to keep downloaded.
- **Now playing** has show notes with timestamps that seek, chapters, and a transcript that follows the voice when the feed has one.
- **Sleep timer** by minutes, end of chapter or end of episode.
- **Downloads** of the first episodes in Up next are automatic (3 by default, Wi-Fi only); any episode can be downloaded by hand.
- **Stories read aloud** in English or Dutch by a computer voice that runs on your own server, when Compass is connected.
- Playback controls also work on the lock screen and with media keys.

## Watch

- **New** shows videos of the channels and playlists you follow, by day. **Watch later** is a shared queue, **History** what you watched.
- Shorts are left out unless a channel allows them. Live streams and premieres wait until they are ordinary videos. The foot of New says what was left out.
- **The video page** plays YouTube's embedded player under Lighthouse's own controls, with chapters, captions, speed, the description and top comments. There are no related videos or end screens. The video can float in a small window while you read on.
- **Sponsor segments** are skipped through SponsorBlock, with Undo. You choose the categories and can switch it off per channel.
- **Calm titles** tone down capitals, emoji and exclamation marks. The original title is in the tooltip.
- **Search YouTube** finds channels and videos without an API key. A result plays without following anything.
- **Live broadcasts**, off by default, offers free live TV channels with a programme guide.

## Books

- Upload EPUB files; the library shows covers with your progress. Sort, search, and group by status, author, series or your own collections. Title, author, series, language and cover can be edited.
- **The reader** shows one page or a spread, with search in the book, bookmarks, highlights, notes, chapter progress and the time left at your own pace.
- **Look up** shows a word's definition from Wiktionary.
- Progress, bookmarks and highlights are shared between devices. The last opened books stay available offline.
- **Lights out** reminds you to stop at a time you set. You can set a yearly goal.
- An **OPDS** address opens the library in another reading app, such as KOReader.

## Search

⌘K or `/` searches stories, episodes, videos, feeds and books. Filters narrow stories by unread, read later, date, folder and feed, and can be typed: `feed:verge`, `in:Dev`, `is:unread`, `after:7d`. A search can be saved as a view in the Feeds pane. The results can be marked read or sent to Listen together.

## AI features

Optional, and only with [Compass](https://github.com/jessevl/compass), the suite's AI service that runs on your own hardware. Machine text always carries an AI mark, and each person can hide it.

- A summary at the top of a story: one sentence and three points.
- The same news from several feeds folded into one row.
- Translation of a story into your language.
- A digest after three days or more away.
- The voice that reads stories aloud.

## Accounts and settings

- A server has an owner, admins and members. Each person has their own feeds, queues, books, progress and preferences. Admins also see the server settings: scheduling, storage, retention, modules, Compass and people.
- Under Yard, people are managed in Yard and sign in with "Continue with Yard".
- Settings are pages with their own address, with a search. Most apply as you change them; typed text has Save.
- Themes are Light, Dark, Match the system and **E-ink**. E-ink is for e-paper devices: black and one grey, no motion, stories and lists in pages, and no Watch section.

## Offline

Today's edition, Read later, downloaded episodes, spoken stories and saved books work without a connection. Reading marks, Read later, book progress, highlights, notes and bookmarks wait in a queue and go out when you are online again. The app updates itself. Where the system supports it, you can share a link to Lighthouse to save or follow it.

## Keyboard shortcuts

`?` shows this list in the app. Shortcuts do nothing while you type in a field.

| Where | Keys | Does |
| --- | --- | --- |
| Everywhere | ⌘K or `/`; `,`; `?` | Search; Settings; shortcuts |
| | ⌘\ or `[` | Hide or show the pane (`[` outside Today) |
| | R; ⇧A | Refresh feeds; mark the Feeds list on screen read |
| Lists and stories | J or ↓, K or ↑ | Next, previous story |
| | Enter or O; Esc or H | Open; close |
| | M; S or D; V | Read or unread; Read later; open the original |
| | U; ⇧K, ⇧J | Unread only; mark everything above, below read |
| | L; I; T; F | Listen; details and discussion; reading settings; full view |
| | ←, →, Space, PageUp, PageDown | Turn the page (in pages) |
| | Ctrl/⌘+A, Esc | Pick every story, clear the picks |
| Today | ←, →, Space, ⇧Space | Turn the page |
| | `[`, `]`; Home, End | Previous, next section; cover, last page |
| | 1 to 9; ⇧F10 | Open a story on the page; its menu |
| Listen | J, K; Q, Enter, S | Move in New; queue, play, skip |
| | Space; ←, →; `[`, `]` | Play or pause; back 15 s, forward 30 s; slower, faster (Now playing) |
| Watch | L, S, arrows, Enter | Watch later, skip, move, open (New) |
| | Space or K; J, L; ←, → | Play or pause; 10 s back, forward; 5 s back, forward |
| | `[`, `]`; M, C, D, T, F, P | Slower, faster; mute, captions, lights, theater, full screen, float |
| Books | ←, →, Space, PageUp, PageDown | Turn the page |
| | `/` or Ctrl/⌘F; B | Search in the book; bookmark |
| Search | ↑, ↓; Enter; ⌘↵; ⇧↵; Tab | Move; open; open the original; mark results read; next scope |
