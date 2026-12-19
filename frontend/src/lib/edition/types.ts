/**
 * @file types.ts
 * @description The shapes of Today's edition: the story cards a morning's binding keeps, its sections, the grid a page is set on, and the pages the binder returns. Pure types, no logic.
 * Used by: every module in lib/edition, components/edition, stores/edition.
 */

/** What an edition keeps of a story: enough to draw its tile and to open it when the server copy is gone. */
export interface StoryCard {
  id: string;
  feedId: string;
  feedTitle: string;
  folderId: string | null;
  title: string;
  /** At most 240 characters of the content's text. */
  excerpt: string;
  picture: string | null;
  /** The picture is big enough to lead a page. */
  strongPicture: boolean;
  minutes: number;
  /** ISO time, as the server sends it. */
  publishedAt: string;
  url: string;
  /** A real blockquote of 40 to 240 characters, else null. */
  quote: string | null;
  /** An aggregator's points and comments (Hacker News puts them in the item's text, which the excerpt leaves out). Absent elsewhere and on cards stored before them. */
  points?: number;
  comments?: number;
  /** The story's own tags (at most six), kept so a story without a picture gets an object for its topic. Absent when the card has none. */
  tags?: string[];
  /** The name of the feed's folder, for the same. */
  folderName?: string;
}

export type SectionKind = 'top' | 'folder' | 'long' | 'briefing' | 'new' | 'later';

/** Which edition of the day this is. Absent on a binding means the morning's. */
export type EditionKind = 'morning' | 'evening' | 'weekend';

export interface EditionSection {
  /** `top`, `folder:<id>`, `folder:other`, `long`, `briefing`, `new` or `later`. */
  id: string;
  kind: SectionKind;
  title: string;
  folderId: string | null;
  /** Story ids in reading order. */
  storyIds: string[];
}

export type TemplateId = 'cover' | 'opener' | 'lead3' | 'mosaic' | 'spotlight' | 'duo' | 'quote' | 'briefing';

/** One page as the binder planned it, enough to place it again without choosing. */
export interface CachedPage {
  sectionId: string;
  template: TemplateId;
  ids: string[];
  band: boolean;
  /** The page sets the reader's own highlight (binding.shelfQuote); it holds no story. */
  shelf?: boolean;
}

export interface CachedPages {
  /** The binder version that planned these pages; a bump drops the cache. */
  v: number;
  pages: CachedPage[];
}

/** A highlight from a book the reader is in, chosen at bind for the edition's Quote page. */
export interface ShelfQuote {
  bookId: string;
  highlightId: string;
  text: string;
  bookTitle: string;
  /** 0 to 1. */
  percentage: number;
}

/** The edition on this device: the server's binding plus what only this device keeps (what was opened here, the Quote page's choice, the reader's place, the page plans). Pages are not stored: they are re-flowed from the story order for the viewport. */
export interface EditionBinding {
  v: 1;
  /** The period, `YYYY-MM-DD`. */
  date: string;
  /** Epoch ms of the bind. */
  boundAt: number;
  /** The kind of edition; absent is the morning's. */
  kind?: EditionKind;
  /** The period key when it differs from `date` (`YYYY-MM-DD@evening`); absent is `date`. A morning edition carries the evening's key once the evening was handled without binding. */
  period?: string;
  /** Evening only: the morning edition's bind time, the stories came after it (epoch ms). */
  since?: number;
  /** Stories held from yesterday that lead Top stories. */
  held?: string[];
  /** The story the reader chose as the lead. */
  lead?: string;
  /** True for an edition the reader asked for ("New edition now"), bound on top of the day's. */
  manual?: boolean;
  /** Epoch ms of the last "Add them", when there was one. */
  addedAt?: number;
  seed: number;
  sections: EditionSection[];
  cards: Record<string, StoryCard>;
  /** Stories opened from this edition, in order. */
  opened: string[];
  /** The story whose quote an edition page shows, once chosen. */
  quoteStoryId: string | null;
  /** The reader's own highlight the Quote page may set instead of a story's. */
  shelfQuote?: ShelfQuote;
  /** The story the reader was on at the last layout; a reflow keeps it at the start of a page. */
  anchor: string | null;
  /** Page plans for the last two grid keys. */
  pageCache: Record<string, CachedPages>;
  /** The editor's note (Compass), bound into the edition once written so it reads offline. */
  ai?: EditionAi;
}

/** A sentence of the editor's note and the stories it cites: the ids come from the app's numbering, never from the
 * model. `para` is its paragraph, from 0. */
export interface EditionAiLine {
  text: string;
  ids: string[];
  para: number;
}

/** The cover's editor's note, as the server composed it for this edition: its sentences in reading order. */
export interface EditionAi {
  note: EditionAiLine[];
  model: string;
  /** The server finished: nothing more will come for this edition. */
  done: boolean;
}

/** An edition as the server bound it (`GET /v1/today`): its sections in reading order, the cards of its stories as they are now, and its lines. The device lays it out; it never chooses. */
export interface ServerEdition {
  /** The issue's id: its bind time. */
  id: string;
  boundAt: number;
  date: string;
  period: string;
  kind: EditionKind;
  manual: boolean;
  since?: number;
  addedAt?: number;
  seed: number;
  held: string[];
  lead?: string;
  sections: EditionSection[];
  cards: Record<string, StoryCard>;
  ai: EditionAi | null;
}

/** What the server says about Today beside the edition. */
export interface TodayMeta {
  /** Unread stories published since the bind (or the last Add them). */
  newCount: number;
  /** When the next edition comes due (epoch ms). */
  nextBindAt: number;
  /** The optional editions (Settings, Reading). */
  evening: boolean;
  weekend: boolean;
  /** Feeds the person finishes most of ("Why here"). */
  finishedFeeds: string[];
  /** Feeds with a "Fewer like this" weight. */
  weightedFeeds: number;
  /** Stories held for tomorrow, oldest first (the end page's boats). */
  heldForTomorrow: { id: string; feedId: string }[];
}

/** `GET /v1/today`. */
export interface TodayAnswer extends TodayMeta {
  edition: ServerEdition;
}

/** An earlier issue in the Issues menu (`GET /v1/today/issues`). */
export interface IssueInfo {
  id: string;
  boundAt: number;
  date: string;
  kind: EditionKind;
  manual: boolean;
  stories: number;
}

export interface Grid {
  cols: number;
  rows: number;
  /** Pixel size of one cell (the gaps are not in it). */
  cellW: number;
  cellH: number;
  gap: number;
  /** The phone's grid (10 px gaps, tiles with a 14 px radius). */
  phone?: boolean;
  /** The stage (the page box's content) in pixels. */
  width: number;
  height: number;
  /** `${cols}x${rows}`. */
  key: string;
}

export type SlotRole = 'lead' | 'side' | 'tile' | 'item' | 'teaser' | 'quote' | 'section';

export interface SlotFit {
  titlePx: number;
  titleLines: number;
  dekLines: number;
}

export interface Slot {
  /** Null for a section tile or header. */
  storyId: string | null;
  sectionId?: string;
  role: SlotRole;
  /** Zero-based cell position and span on the grid. */
  col: number;
  row: number;
  colSpan: number;
  rowSpan: number;
  /** The key (1-9) that opens this story; set in focus order. */
  n?: number;
  fit: SlotFit;
  /** A Quote slot that sets binding.shelfQuote (it has no story). */
  shelf?: boolean;
}

export interface EditionPage {
  index: number;
  kind: 'cover' | 'page' | 'end';
  template: TemplateId | null;
  sectionId: string | null;
  /** One-based place in the section; 0 on the cover and the end page. */
  sectionPage: number;
  sectionPages: number;
  /** The first row is a one-row band naming the section (a section too small for an Opener). */
  band: boolean;
  slots: Slot[];
  /** On a section's last page, the section that follows; null on the last section. */
  next: { sectionId: string; title: string; count: number } | null;
}

export interface SectionSummary {
  id: string;
  kind: SectionKind;
  title: string;
  folderId: string | null;
  /** Stories in the section when it was bound. */
  count: number;
  /** Stories not read yet. */
  left: number;
  /** The title of the first unread story (else the first story); never the cover's lead. */
  bestTitle: string;
  /** The titles of the section's first stories in reading order, read ones included, up to 3, never the cover's lead: the Cover's rows show them. */
  headlines?: string[];
  /** Per headline: has the story been read (the Cover dims it). */
  headlinesRead?: boolean[];
  /** Minutes of reading all the section's stories take, and the feeds they come from in reading order (the Opener's summary line). */
  minutes?: number;
  feeds?: string[];
  /** The page index where the section starts; 0 (the cover) when the section has no page of its own. */
  firstPage: number;
  /** Pages the section has in the given layout. */
  pages: number;
}
