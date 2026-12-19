/**
 * @file epubInternals.ts
 * @description Typed views of the parts of epubjs that its own typings leave out (page list, locations model, the
 * paginated manager, the spine's sections, a content's event hooks). The reader reads these through one cast here,
 * so no `any` spreads through it.
 * Used by: EPUBReader, EpubReaderChrome, useBookSearch.
 */
import type { Book as EpubBook, Contents, Rendition } from 'epubjs';

/** Options for `book.renderTo`; epubjs's typings omit `gap`, which the reader sets as the side margin. */
export type EpubRenderOptions = NonNullable<Parameters<EpubBook['renderTo']>[1]> & { gap?: number };

export interface EpubPageList {
  locations?: unknown[];
  /** The page-list numbers may be missing at runtime; the reader checks `Number.isFinite` before using them. */
  firstPage: number;
  lastPage: number;
  totalPages: number;
  pageFromCfi(cfi: string): number;
  percentageFromPage(page: number): number;
  cfiFromPage(page: number): string | number;
}

/** The locations model once generated. */
export interface EpubLocationsModel {
  total?: number;
  locationFromCfi(cfi: string): number;
  percentageFromLocation(location: number): number;
  cfiFromLocation(location: number): string;
}

/** One spine section. */
export interface EpubSection {
  index?: number;
  href?: string;
  cfiBase?: string;
  /** The section's parsed document, once `load` has resolved. */
  document?: Document;
  load?(request: (path: string) => Promise<unknown>): Promise<unknown>;
  unload?(): void;
  cfiFromRange?(range: Range): string;
}

export interface EpubBookInternals {
  /** Fetches a resource of the book (what a section's `load` asks for). */
  load?(path: string): Promise<unknown>;
  pageList?: EpubPageList;
  locations?: EpubLocationsModel;
  spine?: {
    spineItems?: EpubSection[];
    items?: EpubSection[];
    get(target: string): EpubSection | null | undefined;
  };
}

/** The paginated manager's container, layout and settings. */
export interface EpubManagerInternals {
  container?: HTMLElement;
  layout?: { delta?: number; gap?: number };
  settings?: { gap?: number; direction?: string };
  isRendered?(): boolean;
  updateLayout(): void;
}

export interface EpubRenditionInternals {
  manager?: EpubManagerInternals;
  settings?: { gap?: number };
  currentLocation?(): { start?: { cfi?: string }; end?: { cfi?: string } } | undefined;
  views?(): { _views?: Array<{ document?: Document } | undefined> } | undefined;
  spread(mode: string, minWidth?: number): void;
}

/** A content (one chapter's iframe) with the event methods epubjs mixes in. */
export interface EpubContentsEvents {
  on?(event: string, listener: () => void): void;
}

export const bookInternals = (book: EpubBook | null | undefined): EpubBookInternals | undefined =>
  (book ?? undefined) as unknown as EpubBookInternals | undefined;

export const renditionInternals = (rendition: Rendition | null | undefined): EpubRenditionInternals | undefined =>
  (rendition ?? undefined) as unknown as EpubRenditionInternals | undefined;

export const contentsEvents = (contents: Contents): EpubContentsEvents => contents as unknown as EpubContentsEvents;
