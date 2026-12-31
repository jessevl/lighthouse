# Design

The UI rules of Lighthouse. It follows the design language of the suite (tokens, glass, line icons, rail, pane and docked bar) from the Frameer submodule, and adds its reading surfaces and an e-ink theme.

## Stylesheets

`frontend/src/index.css` loads Tailwind, then Frameer's styles, then `styles/fonts.css`, `styles/lighthouse.css`, `styles/paper.css` and `styles/eink.css`. The last one wins.

Each area has its own stylesheet next to its components, with its own `html.theme-eink` rules where e-ink differs. Components never hard-code a colour, shadow or radius.

Fonts are self-hosted: Geist and Geist Mono for the interface, Literata for reading (Bookerly when the device has it). No font CDN, because the app works offline.

## Tokens

From Frameer (`tokens.css`), light and dark (`html.dark`):

| Token | Use |
| --- | --- |
| `--canvas` | App background |
| `--paper`, `--paper-2`, `--paper-3` | Cards; table heads; segmented tracks |
| `--ink`, `--ink-2`, `--ink-3` | Text; secondary text; icons and placeholders, never body text |
| `--line`, `--line-2` | Hairlines and card borders; control borders |
| `--hover`, `--active` | Row hover; active tool |
| `--coral`, `--coral-strong`, `--coral-ink` | Active icons and meters; buttons with white text; coral text and links |
| `--coral-soft`, `--coral-line` | Selection fill; the ring of the current item |
| `--bar`, `--bar-height` | The docked bar, 56 px |
| `--shadow-card`, `--shadow-pill`, `--shadow-float` | Cards; pills; floating bars and menus |
| `--radius-*` | Card 24, list 18, track 16, thumb 13, tab 12, tree 10, glyph 9, pill |

From Lighthouse (`lighthouse.css`): `--spring`, `--lh-fade`, `--cap-bg` and `--chrome-glass` (capsule glass), `--reader-gutter`, `--shadow-lift`, and Today's `--ed-*` tokens.

## Colour

- **Coral marks** actions, the current item and selection, and nothing else. It is the only accent.
- **Hues.** Folders and feeds have one of Frameer's ten named hues, kept on the device and drawn through `hueVar(name, step)`. Coral is never a hue.
- No rounded item has a coloured edge on one side. Colour goes in the fill.
- Icons tell pages and sections apart, not colour.

## Motion

There are two motions:

- **The lift** on `--spring`: menus, sheets, a dragged row, panes and the side panel, Today's page turn.
- **The fade**, `--lh-fade`: a surface appearing.

Exempt are status marks (spinners, the listening bars, the sync dot, the lamp of the Lighthouse mark) and clay pictures. Reduced motion and e-ink drop all of it.

## Layout

- **The frame.** The rail (62 px) stands on the canvas. One card beside it holds the docked pane and the stage.
- **The pane** lists the section's places. Its heading row is level with the docked bar, so both read as one line. It is docked, minimised (remembered) or tucked; a tucked pane floats over the stage and slides away after a choice. An open story tucks it. Today has no pane.
- **The docked bar** has the view's icon, name, count, actions and one View menu. Content scrolls under it. While the pane docks, the pane names the section and the bar names the place in it.
- **The stage** is measured, not the window: wide (from 1280 px) docks the side panel, medium (from 1024 px) floats it, narrow also lays the story over the list.
- **The side panel** is 340 px. A discussion may take 680 px and at most half the stage.
- **The foot line** (36 px) says where you are on the left, with a figure or key hint on the right.
- **The band** is the one now-playing strip. It takes no room until something has played.
- **Sync** shows in one place only: the dot after the title. It is also the refresh button.
- **Paper.** `.lh-paper` gives the frame, pane, stage and phone screen a fine grain and a faint wash for the hour. Off in e-ink, print and forced colours.
- **Layers** (z-index): video 19, floating video 20, floating pane and phone header 30, tab bar 40, modals and sheets 260 to 270, menus 300, toasts 400.

## Settings pages

Settings is a section, not a dialog, drawn with Frameer's settings kit: a centred 680 px column, groups of 52 px rows on cards, rows that open in place, statistics as tiles, and a red danger zone. Settings apply at once. Only typed text has Save, and leaving it unsaved asks first.

## Menus, toasts and empty states

- **Context menus** are one component, `ui/Menu`. Right-click, a long press and Shift+F10 open them; on a phone they are bottom sheets. Rows that go somewhere are real links.
- **Toasts** have one message and at most one action, usually Undo. Actions that can be undone take effect at once; only deletions that cannot be undone ask first, in the app's own dialog.
- **Empty states** (`ui/EmptyState`) are one card with a picture and what to do next.
- **Machine text** always wears Frameer's AI mark and a label that says AI.

## Pictures

Pictures are clay objects drawn on a canvas with Frameer's clay kit, in `components/pictures`. Features place them through `LazyPictures` and never import the canvases.

- They are decoration: `aria-hidden`, with the meaning in the text beside them. A part you can click repeats a real button.
- They move for 14 seconds after they appear, change or are hovered, then rest. Reduced motion draws one still frame.
- Coral is one small detail per object, for the current thing or an action.
- A story without a picture shows an object for its topic on its feed's hue. A page never shows the same object twice. Text never lies over an object.
- Scenes are pure drawing functions in `pictures/scenes`. Colours that are not in the palette, such as lamp light, are constants in `scenes/colours.ts`.

## Phone

The phone layout is used below 768 px.

- **Header:** the mark or a back arrow, the title, the sync dot, Search and More; a large title that collapses as you scroll. Views set it through `usePhoneHeader`.
- **Tab bar:** Today, Feeds, Listen, Watch and Books. The current tab is coral; a tap on it scrolls to the top.
- **Segments** replace the pane in Listen and Watch.
- **Capsules** hold the player above the tab bar and the reader's actions across the top.
- **Today** has the same page templates as the desktop, on a smaller grid: two columns, and more on a wide phone such as an unfolded one. The header holds the date, and one row under the page holds Contents and the page number. Anything else that is not part of a page goes in Contents or More.
- **Sheets** hold view actions, reading settings and story details. Rows swipe.

## E-ink

E-ink is a theme, `html.theme-eink`, not a separate app. Every new surface needs its e-ink look.

- Two inks: black, and one grey (`#9a9a9a`) for hairlines and quiet marks. Coral becomes black.
- No shadows, blur, gradients, tints or motion. `e2e/eink.spec.ts` checks this.
- Cards and controls have 1.5 px outlines. Selection inverts. Photos are grayscale; clay pictures use the two inks only.
- Stories open full screen in pages, and lists page instead of scrolling.
- Round buttons in the player become words.
- Watch is hidden.
- The page stays light unless the theme is explicitly dark, because an e-ink panel does not follow the system's dark mode.

## Icons

Glyphs come from Frameer's line kit and Lighthouse's own `icons/lighthouseLine.ts`, drawn by `LineIcon`. No app component imports Lucide. Never redraw a name that Frameer draws; a drawing that differs on purpose gets its own name. `/dev/icons` shows the whole set in development.

## Accessibility

- Buttons are `<button>`, links are `<a href>`, and icon-only buttons have an `aria-label`.
- Everything works from the keyboard; see the [shortcuts](../product.md#keyboard-shortcuts).
- Text has a contrast of at least 4.5:1.

## Copy

Plain and specific, sentence case, no exclamation marks: "25 min left", "Left out: 3 Shorts".

## Brand

The mark (`brand/LighthouseMark`) is a small tower with a lamp. From 48 px it is the glass card, smaller the flat white card with a coral edge, and in e-ink the outline. It stays still except for the lamp, which glows on hover and swells with pull to refresh.

App icons are written by `npm run icons` in `frontend/` (`scripts/generate-icons.mjs`). Copies for documents are in [brand/](brand/).
