# Components

Where each component lives. The file headers (`@description`) have the detail, [docs/architecture.md](../../../docs/architecture.md) how it fits together, and [docs/design/README.md](../../../docs/design/README.md) the UI rules. Each area's stylesheet sits beside its components.

## Rendering chains

```text
routes/_app.tsx (layout route over / and /settings/...) -> AppLayout
  desktop:      DesktopShell -> Rail + pane + stage (list | story, or SettingsStage) + DockedBar + SidePanel + Band
  phone:        PhoneShell   -> PhoneHeader + screen (or SettingsPhoneScreen) + PhoneCapsule + PhoneTabBar + ViewSheet
Stage content:  EditionView (Today), StoryList (Feeds), FeedsView, ListenView, WatchView, BooksView, CommonplaceView
Open story:     ArticleReader -> ArticleContent + StoryBar + ReaderFooter + NextStoryTile; ReadingPanel and StoryPanel in the side panel
Open book:      EPUBReader + EpubReaderChrome, with the hooks of reader/
Modals:         ShellModals -> SearchModal, SubscribeDialog, ShareLinkDialog, ShortcutSheet
Always mounted: PlayerHost, ListenEngine (speech audio), VideoHost (the YouTube iframe), ToastHost, MenusHost
```

## `shell/` (desktop)

- `DesktopShell` the rail and the card with pane and stage; `frameMotion` whether the frame is easing, so pages lay out once when it settles.
- `Rail` the sections, Search, app switcher, Settings and account (`AccountMenu`).
- `panes.tsx` the Feeds and Books panes over `PaneParts`; `paneModel` which row and bar title belong to a view; `usePane` docked, floating or tucked (the floating card is Frameer's `FloatingPane`).
- `StageBar` the presentational top bar; `DockedBar` the bar of the lists and Books, with the View menu.
- `useStageLayout` measures the stage and publishes `data-stage-layout`.
- `SidePanel` the right-hand slot, filled with `openSidePanel(...)`.
- `QueueHero` the hero card of Up next, Watch later and the TV guide.
- `StatusLine`, `SyncStatus`, `ReadLaterBar`, `TickingCount` the foot line of a list, the sync dot, Read later's bar action, a count that ticks.
- `ShellModals`, `ShortcutSheet`, `useOfflineToggle`, `useDragOrganize` (dragging feeds and folders).
- `LazySections` Listen, Watch and Books as chunks, loaded when the browser is idle.

## `shell/mobile/` (phone)

- `PhoneShell`, `PhoneHeader`, `PhoneTabBar`, `PhoneScreens`, `PhoneSegments` the layout and its parts; `usePhoneHeader` lets a view set the header.
- `PhoneSheet`, `ViewSheet` the bottom sheet and the view actions; `SwipeRow` a row that swipes.

## `edition/` (Today)

- `EditionView` the stage; `EditionBar` its bar, with `EditionSectionPill`, `SectionMenu`, `NewPill`, `TodayPills` and `IssuesMenu`; `EditionStrip` the foot line with the section map.
- `PageView` draws a bound page from `templates/*`; `PageObjects` shares the clay objects out over a page; `OpenerArt`, `BindingScene` pictures.
- On the phone: `PhonePage` the front page and the section lists, `EditionFoot` the row under them, `ContentsSheet` the sections and past editions, `PhoneEndPage` the last page, `TodayMore` the rows Today adds to `ViewSheet`, `WhatsNewCard` the release notes.
- `useTally` what was read of the edition, for both last pages.
- `TileMenu` a story's menu; `useShelf` the cover's shelf; `EndPage` the last page; `useEditionKeys` the keys.
- `EditionAi` the editor's note, drawn only when the server sends one; `AwayCard` the "While you were away" digest.
- `dev/EditionGallery` the template gallery at `/dev/icons?edition`.

## `entries/`

- `EntryList` picks the layout, arranges the list and its empty states; `StoryList` the windowed rows; `EntryCard` a row or card; `LeadBlock` the lead of a front page; `ContinueRow` stories and books in progress.
- `SelectionPill` what you can do with picked stories; `useListGestures` picking and menus; `EntryContextMenu` the story menu.
- `ArticleReader`, `ArticleContent` the open story; `ArticleCover` its clay cover; `CommentsPanel` the discussion.
- `useArticleHighlights` highlights and notes; `useArticlePagination` the pages.
- `StoryAi` the AI summary and translation.

## `commonplace/`

- `CommonplaceView` the highlights of books and stories, with filters and export.

## `reader/` (shared by stories and books)

- `StoryBar` the bar of an open story, docked or as the phone's capsule; `MoreList` its More menu; `StorySheets` the phone sheets.
- `ReadingCard` the reading settings, bound to the store by `ReadingPanel`; `StoryPanel` details and discussion.
- `ReaderFooter` page ticks and progress, and `NextStoryTile`.
- `SyncPositionToast` "Continue from ..."; `ReaderNavButtons`, `ImageGallery`.
- Hooks: `useReaderGestures`, `useReaderAnimation`, `useReaderKeyboard`, `usePaginationWheel`, `useAutoHideControls`, `useCapsuleFold`. Pure: `tap-zones`, `swipe-follow`.

## `player/` and `tts/`

- `PlayerHost` registers the engines and wires downloads and the Media Session.
- `Band` the now-playing strip; `PhoneCapsule` the phone's; `FloatPlayer` the floating window; `SpeedSleepMenus` speed and sleep timer.
- `NowPlaying`, `NowPlayingSheet` the full view and its phone sheet, with `TranscriptPanel`; `parts`, `nowParts` shared pieces.
- `ListenEngine` the audio element of spoken stories; `NowPlayingPanel` their text with the passage lit; `TTSSettingsPanel` voice and speed.

## `listen/`

- `ListenView`, `ListenPane` the stage and the pane; `UpNext`, `NewView`, `Downloaded`, `History` the lists; `OnAirBand` the top of Up next.
- `ShowPage`, `ManageShows`, `UnfollowShow`, `ShowArt` shows; `DownloadButton`, `EpisodeMore` an episode's actions.
- Logic: `model`, `rules`, `useRowReorder`, `listenUi`.

## `watch/`

- `WatchView`, `WatchPane` the stage and the pane; `NewGrid`, `VideoTile` New; `WatchLater`, `WatchBand`, `VideoRow` the queue; `WatchHistory`; `ChannelPage`; `WatchSearch` searching YouTube.
- `VideoPage` a video's page with `Comments`; `EndCard` what covers the frame at the end.
- `VideoHost` the one layer that holds the iframe and sits over the visible `[data-video-slot]`; `VideoControls`, `Scrubber`, `CaptionLayer`, `Fill` (the covers over YouTube's own marks), `VideoAmbient`, `LightsButton`.

## `tv/` (Live broadcasts)

- `LazyTv` the only way in, loaded while the setting is on.
- `TvGuideView`, `TvGuideGrid`, `TvTile` the guide page; `TvView` the player page; `TvHost` the layer with the `<video>`, with `TvOverlay`, `TvFloat`, `TvAmbient` and `TvLogo`; `useTvKeys` the keyboard remote.

## `books/`

- `BooksView` the stage; `BookGrid`, `BookHero`, `BookCover`, `ReadingPills`, `ReadingDesk`, `BooksBar`, `BooksPaneParts` its parts; `SelectionBar` actions on picked books.
- `BookSidePanel`, `BookDetailsForm` details and editing; `BookAsk` the popover that asks for a name or a yes.
- `EPUBReader`, `EpubReaderChrome` the reader; `EpubSearch` search; `LookupCard` the dictionary; `LightsOut` the bedtime screen.
- Logic: `useBookSearch`, `epubChapters`, `keepPlace`, `libraryModel`, `libraryFilters`.

## `feeds/`

- `FeedsView`, `FeedsBar`, `FolderChips`, `HealthChip`, `PigeonholeBand` Manage feeds.
- `SubscribeDialog` Add, with `WaysIn` and `AddPreview`; `addModel` its rules; `ShareLinkDialog` a link shared to the app.
- `FeedPanel` a feed's settings; `FeedFront` a feed's page above its list; `FeedIcon`.
- `MuteRuleDialog`, `FeedContextMenu`, `ViewContextMenu`.

## `search/`, `settings/`, `auth/`

- `SearchModal` the search palette; `model`, `useSearchData` its logic.
- `SettingsNav`, `SettingsPage` the pane and the pages, drawn with Frameer's settings kit; `settingsModel` the pages; `settingsSearch` what the search finds; `unsavedText` the question before typed text is lost; `sections/` one file per page.
- `AuthShell`, `LoginForm`, `ServerAddress`, `SignInArt` signing in; `ClaimForm` the first password from Yard's link; `SuiteCallback` the return from Yard.

## `ui/`, `layout/`, `pictures/`, `brand/`

- `ui/`: `Menu`, `MenusHost`, `MenuSelect`, `ToastHost`, `EmptyState`, `FootLine`, `ArtImg` (a picture at the size it is drawn), `StoryArt` (the picture of a story without one), `FeedPattern`, `ReadingWeekCard`.
- `layout/`: `AppLayout` picks the shell; `ErrorScreen`, `OfflineBanner`, `PullToRefreshIndicator`, `ViewTransition`.
- `pictures/`: `LazyPictures` the only entry point; `LhClay` the canvas with the e-ink and rest rules; `scenes/` the drawings; their models are in `lib/pictures/`.
- `brand/`: `LighthouseMark`. Icons are in `src/icons/`.
