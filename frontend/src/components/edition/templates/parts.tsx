/**
 * @file parts.tsx
 * @description The pieces every page template is built from: the story panel (one article per slot: the story tile, its title the single button, the picture flush with the tile, the kicker, the roman excerpt), the 1-9 badge, the "Read" chip, and the helpers that give each slot its section hue (a dot or a rule, never a wall) and its fitted text.
 * A story slot is `<article data-slot data-story-id data-n data-read>`. The title is the only button; its ::after covers the slot, so a click on the title, the picture or the text opens the story once. Text sizes come from the slot's `fit` (lib/edition/fit); a template that gives a slot a different width re-fits it with `refit`.
 * A stack tile of 260 x 260 px or more that has no picture gets its feed's pattern as a band at the top (35 % of its height, at most 140 px); the text-only feature styling stays below it.
 * On the phone a stack tile one row tall is a row: the text beside a square thumbnail (`PhoneRow`), the excerpt in the lines the headline leaves. A taller stack tile with a picture is picture first: the picture keeps about 45 % of the tile and the headline (capped by fit's PHONE_MAX) and excerpt are fitted to the rest, so a headline never crowds its picture out.
 * A tile also opens the tile menu (TileMenu): right click, a long press, the ContextMenu key on its title.
 * Used by: components/edition/PageView and the templates beside it.
 */
/* eslint-disable react-refresh/only-export-components -- the shared template parts export their sizing rules and hooks next to the components that use them (hot reload falls back to a full reload) */
import { createContext, useContext, useState, type CSSProperties, type ReactNode } from 'react';
import { StoryArt } from '@/components/ui/StoryArt';
import { hueVar } from '@frameer/lib/hues';
import { DEK_LINE_HEIGHT, fitSlot, maxLinesOf, maxPxOf, ROLE_FIT, TITLE_LINE_HEIGHT, wrapLines } from '@/lib/edition/fit';
import { spanPx } from '@/lib/edition/grid';
import { aggregatorLine, excerptOf } from '@/lib/edition/links';
import type { EditionPage, Grid, SectionSummary, Slot, SlotFit, SlotRole, StoryCard } from '@/lib/edition/types';
import { storyOfCard } from '@/lib/pictures/storyRef';
import { useFolderHue } from '@/stores/hues';
import { usePageObject } from '../PageObjects';
import { useTileMenu } from '../TileMenu';

/** The height a tile on the page's bottom edge keeps free for the "Next: …" pill (PageView sets it on a phone page that has the pill, else 0). */
export const NextRoom = createContext(0);
/** The pill's 26 px and the gaps around it. */
export const NEXT_ROOM_PX = 32;
/** The room `slot` keeps free at its foot: the pill's, when it touches the page's bottom edge. */
const useNextRoom = (slot: Slot, grid: Grid): number => {
  const room = useContext(NextRoom);
  return room > 0 && slot.row + slot.rowSpan >= grid.rows ? room : 0;
};

/** What a template needs to draw its page. */
export interface TemplateProps {
  page: EditionPage;
  cards: Record<string, StoryCard>;
  grid: Grid;
  sections: SectionSummary[];
  readIds: ReadonlySet<string>;
  onOpen(storyId: string): void;
  onJumpSection(sectionId: string): void;
}

/** Padding inside a slot of each role, as lib/edition/templates fitted the text with. */
export const PAD: Record<SlotRole, number> = { lead: 16, side: 12, tile: 10, item: 8, teaser: 10, quote: 24, section: 10 };
/** The height of the kicker line and the gap under it (10.5 px at 1.3, and the body's 6 px gap). */
const KICKER_H = 20;
/** The tile's 1 px hairline, top and bottom, which the fit did not count. */
const BORDER = 2;
const DEK_GAP = 6;
/** Under a scrim the object keeps to the part of the tile the text leaves (at most this share of it, at least the next one). */
const OVERLAY_FOCUS = 0.7;
const OVERLAY_FOCUS_MIN = 0.3;
/** When the text would take more than this share of an overlay tile (a phone's lead) the object gets its own band above the text, which is set in ink below it: nothing of the object lies under a letter. */
const TIGHT_TEXT = 0.5;
/** The band's share of the tile's height. */
const TIGHT_BAND = 0.4;
/** A picture shorter than this is not worth drawing. */
const MIN_PIC = 56;
/** The phone's picture-first shares of a tile's height, tried in turn until the headline fits under the picture. */
const PHONE_PIC_SHARES = [0.45, 0.34, 0.26];
/** The shortest picture a picture-first tile keeps. */
const PHONE_PIC_MIN = 80;

export const placement = (slot: Slot): CSSProperties => ({
  gridColumn: `${slot.col + 1} / span ${slot.colSpan}`,
  gridRow: `${slot.row + 1} / span ${slot.rowSpan}`,
});

/**
 * The colours of a section: a folder takes its hue, Top stories only a coral dot, everything else `--ink-2`.
 * Sets `--ed-fill`, `--ed-stroke`, `--ed-ink` and `--ed-dot` on the element that carries the style; pages.css uses `--ed-dot` and `--ed-stroke` for dots and rules only.
 */
export function useSectionVars(summary: SectionSummary | undefined): CSSProperties {
  const hue = useFolderHue(summary?.folderId ?? '');
  const folder = summary?.kind === 'folder' && summary.folderId != null;
  const vars: Record<string, string> = folder
    ? { '--ed-fill': hueVar(hue, 'fill'), '--ed-stroke': hueVar(hue, 'stroke'), '--ed-ink': hueVar(hue, 'ink'), '--ed-dot': hueVar(hue, 'stroke') }
    : { '--ed-fill': 'var(--paper-3)', '--ed-stroke': 'var(--ink-2)', '--ed-ink': 'var(--ink-2)', '--ed-dot': summary?.kind === 'top' ? 'var(--coral)' : 'var(--ink-2)' };
  return vars as CSSProperties;
}

/** "about 40 min of reading" (the cover line). */
export function readingTotal(minutes: number): string {
  if (minutes < 55) return `about ${Math.max(1, Math.round(minutes / 5) * 5)} min`;
  return `about ${Math.round(minutes / 60)} h`;
}

/** A fit for a slot whose text gets a different width or height than the binder assumed. `ok` is false when even the smallest size does not fit. */
export function refit(role: SlotRole, widthPx: number, heightPx: number, title: string, dek = ''): SlotFit & { ok: boolean } {
  const r = fitSlot({ widthPx, heightPx, title, dek, role });
  return { ok: r.ok, titlePx: r.titlePx, titleLines: r.titleLines, dekLines: r.dekLines };
}

export const kickerText = (card: StoryCard, prefix?: string): string =>
  [prefix, card.feedTitle, `${Math.max(1, card.minutes)} min`].filter(Boolean).join(' · ');

export function Num({ n }: { n: number }) {
  return (
    <span className="ed-num" aria-hidden="true">
      {n}
    </span>
  );
}

export function ReadMark() {
  return <span className="ed-read">Read</span>;
}

export function Kicker({ children }: { children: ReactNode }) {
  return <span className="ed-src">{children}</span>;
}

/** The title: the slot's single button. Size and lines come from the fit; the title is never cut short. */
export function Headline({ text, fit, onOpen, className = '' }: { text: string; fit: SlotFit; onOpen(): void; className?: string }) {
  const style: CSSProperties = {
    fontSize: `clamp(var(--ed-hl-min), ${fit.titlePx}px, var(--ed-hl-max))`,
    WebkitLineClamp: fit.titleLines + 1,
  };
  return (
    <button type="button" className={`ed-hl ${className}`.trim()} style={style} onClick={onOpen}>
      {text}
    </button>
  );
}

export function Dek({ text, lines, className = '', px }: { text: string; lines: number; className?: string; /** A size other than the role's (a text-only feature tile). */ px?: number }) {
  if (lines <= 0 || !text.trim()) return null;
  return (
    <p className={`ed-dek ${className}`.trim()} style={{ WebkitLineClamp: lines, ...(px ? { fontSize: px } : null) }}>
      {text}
    </p>
  );
}

export type PanelLayout = 'stack' | 'overlay' | 'split';

export interface StoryPanelProps {
  slot: Slot;
  card: StoryCard;
  grid: Grid;
  read: boolean;
  onOpen(storyId: string): void;
  layout: PanelLayout;
  /** Said before the source in the kicker ("Top story", "Long read"). */
  prefix?: string;
  /** Show the kicker (default true). */
  kicker?: boolean;
  /** A fit for this slot other than the binder's (Spotlight's half-width text). */
  fit?: SlotFit;
  /** Show the dek (default true). */
  dek?: boolean;
  /** Below the dek: Spotlight's quote and button. */
  children?: ReactNode;
  /** Height in px those children take, off the picture. */
  extraH?: number;
  /** The 1-9 badge shows only after a key press; `none` leaves it out. */
  numeral?: 'badge' | 'none';
  className?: string;
  /** A filled one-row strip (LeadThree on the phone): its headline is fitted at up to STRIP_TITLE_PX under its kicker. */
  strip?: boolean;
  /** Extra px the tile reaches up past its grid cell (the Opener gives its head's spare height to the tiles). */
  lift?: number;
  /** Extra px the tile's bottom edge is pulled up (the Opener shares its spare height between its tile rows, so each row grows alike). */
  trim?: number;
}

/** A tile at least this big (px, both ways) fits a text-only headline with the lead's sizes. */
const TEXT_ONLY_LEAD = 260;
/** What a text-only tile's body spends on its gaps, plus slack for the line estimates (pages.css .ed-body, a feature's 12 px gaps). */
const TEXT_ONLY_GAPS = 2 * 12 + 8;

/** The pattern band of a big picture-less tile: 35 % of its height, at most 140 px; 0 when the tile is smaller than the lead's size. */
export function patternBandPx(widthPx: number, heightPx: number): number {
  return widthPx >= TEXT_ONLY_LEAD && heightPx >= TEXT_ONLY_LEAD ? Math.min(PATTERN_MAX, Math.round(heightPx * 0.35)) : 0;
}
const PATTERN_MAX = 140;

/** Excerpt sizes a big text-only tile may set its excerpt in, largest first (a feature's deck); the phone's are smaller. */
const FEATURE_DEK_PX = [24, 22, 20, 18];
const FEATURE_DEK_PX_PHONE = [18, 17, 16];

/**
 * The fit for a story's text when it has the whole tile: the headline at the largest size that leaves room, the excerpt in every line left (not capped by the role, the excerpt itself is short). A big tile is a feature: its excerpt is set larger, as a deck (`dekPx`), and the block sits in the middle of the tile (`feature`).
 */
export function textOnlyFit(card: StoryCard, role: SlotRole, widthPx: number, heightPx: number, dekPx: number, phone = false): SlotFit & { dekPx: number; feature: boolean } {
  const big = widthPx >= TEXT_ONLY_LEAD && heightPx >= TEXT_ONLY_LEAD;
  const textRole: SlotRole = big ? 'lead' : role === 'tile' || role === 'teaser' || role === 'item' ? 'side' : role;
  // Fit the headline in about 60 % of the height so the excerpt has room under it.
  const head = fitSlot({ widthPx, heightPx: heightPx * 0.6, title: card.title, role: textRole, maxPx: maxPxOf(textRole, phone) });
  const titleH = head.titleLines * head.titlePx * TITLE_LINE_HEIGHT;
  // The body's gaps (kicker, headline, excerpt; a feature's are wider) and a little slack for the estimate.
  const room = heightPx - titleH - DEK_GAP - TEXT_ONLY_GAPS;
  const linesAt = (px: number) => {
    const fits = room > 0 ? Math.floor(room / (px * DEK_LINE_HEIGHT)) : 0;
    const needed = card.excerpt.trim() ? wrapLines(card.excerpt, widthPx, px) : 0;
    return { fits, needed, lines: Math.max(0, Math.min(fits, needed)) };
  };
  if (big) {
    // The largest deck size at which the whole excerpt fits.
    for (const px of phone ? FEATURE_DEK_PX_PHONE : FEATURE_DEK_PX) {
      const at = linesAt(px);
      if (at.needed > 0 && at.needed <= at.fits) return { titlePx: head.titlePx, titleLines: head.titleLines, dekLines: at.lines, dekPx: px, feature: true };
    }
  }
  return { titlePx: head.titlePx, titleLines: head.titleLines, dekLines: linesAt(dekPx).lines, dekPx, feature: big };
}

/** A filled strip's largest headline: two lines and the kicker fit a one-row tile. */
const STRIP_TITLE_PX = 16;

/** A picture narrower than this share of the room it is drawn in would be stretched past sharpness (a 240 px feed thumbnail over a 640 px lead). */
const MIN_PIC_SHARE = 0.6;

/** Whether a picture `natural` px wide is too small for `room` CSS px; the tile then draws as if it had none (its clay object or its text). */
export const tooSmall = (natural: number, room: number): boolean => natural > 0 && natural < room * MIN_PIC_SHARE;

/**
 * One story slot, drawn as the story tile. The picture takes what the text leaves (`stack`; it shrinks to a strip and goes under 56 px), the whole slot under a scrim (`overlay`) or the left half (`split`); without a picture the tile is plain paper-2, never an empty picture box and never a tinted wall. A picture that fails, or loads far smaller than its room (`tooSmall`), counts as none.
 */
export function StoryPanel({ slot, card, grid, read, onOpen, layout, prefix, kicker = true, fit: fitIn, dek: showDek = true, children, extraH: extraIn = 0, numeral = 'badge', className = '', lift = 0, trim = 0, strip = false }: StoryPanelProps) {
  const [broken, setBroken] = useState(false);
  const footRoom = useNextRoom(slot, grid);
  const extraH = extraIn + footRoom;
  const tile = useTileMenu(card, onOpen);
  const pad = PAD[slot.role];
  const { w: boxW, h: boxH } = spanPx(grid, slot.colSpan, slot.rowSpan);
  const box = { w: boxW, h: boxH - BORDER };
  const hasPic = !!card.picture && !broken;
  const { object, pending } = usePageObject(card.id);
  const phone = !!grid.phone;
  if (phone && layout === 'stack' && slot.rowSpan === 1 && !fitIn && !children) {
    return <PhoneRow slot={slot} card={card} grid={grid} read={read} onOpen={onOpen} prefix={prefix} kicker={kicker} dek={showDek} numeral={numeral} className={className} lift={lift} trim={trim} />;
  }
  // A lead tile or a split tile without a photo shows its topic's clay object in the photo's place; smaller tiles stay plain.
  const art = !hasPic && ((layout === 'overlay' && slot.role === 'lead') || layout === 'split');
  const dekPx = ROLE_FIT[slot.role].dekPx;
  // A stack tile without a picture gives its text the whole tile: the headline is fitted again to all of it (a big tile takes the lead's sizes) and the excerpt fills what is left, from the top. Never a small title under an empty box.
  const textOnly = layout === 'stack' && !hasPic && !fitIn;
  const bandH = textOnly ? patternBandPx(box.w, box.h) : 0;
  const textOnlyOwn = textOnly ? textOnlyFit(card, slot.role, box.w - 2 * pad, box.h - 2 * pad - (kicker ? KICKER_H : 0) - extraH - bandH, dekPx, phone) : null;
  // The phone's picture first: the headline and excerpt are fitted to what is left under a picture of about 45 % of the tile (less only when the headline cannot fit otherwise).
  // A small tile (a half-width card) sets its headline semibold with the row's leading (pages.css), so it is fitted with it.
  const cardLike = phone && layout === 'stack' && hasPic && !fitIn && slot.role === 'tile';
  const cardLh = cardLike ? ROW_TITLE_LH : TITLE_LINE_HEIGHT;
  let pictureFirst: SlotFit | null = null;
  if (phone && layout === 'stack' && hasPic && !fitIn) {
    for (const share of PHONE_PIC_SHARES) {
      const picH = Math.max(PHONE_PIC_MIN, Math.round(box.h * share));
      const textH = box.h - picH - 2 * pad - (kicker ? KICKER_H : 0) - extraH;
      const r = fitSlot({ widthPx: box.w - 2 * pad, heightPx: (textH * TITLE_LINE_HEIGHT) / cardLh, title: card.title, dek: showDek ? card.excerpt : '', role: slot.role, maxPx: maxPxOf(slot.role, true), maxLines: maxLinesOf(slot.role, true) });
      if (r.ok) {
        pictureFirst = { titlePx: r.titlePx, titleLines: r.titleLines, dekLines: r.dekLines };
        break;
      }
    }
  }
  // A lead whose text would take most of the tile (a phone's) keeps a band for its object, and its headline is fitted again to what is left under it.
  const base = fitIn ?? slot.fit;
  const probe = (2 * pad + base.titleLines * base.titlePx * TITLE_LINE_HEIGHT + (kicker ? KICKER_H : 0) + extraH) / box.h;
  const artBand = art && layout === 'overlay' && probe > TIGHT_TEXT ? Math.round(box.h * TIGHT_BAND) : 0;
  const artFit = artBand > 0 ? fitSlot({ widthPx: box.w - 2 * pad, heightPx: box.h - artBand - 2 * pad - (kicker ? KICKER_H : 0) - extraH, title: card.title, role: slot.role }) : null;
  const stripFit = strip && layout === 'overlay' && hasPic && !fitIn ? fitSlot({ widthPx: box.w - 2 * pad, heightPx: box.h - 2 * pad - KICKER_H - extraH, title: card.title, role: slot.role, maxPx: STRIP_TITLE_PX }) : null;
  const own = (stripFit?.ok ? { titlePx: stripFit.titlePx, titleLines: stripFit.titleLines, dekLines: 0, dekPx, feature: false } : null) ?? textOnlyOwn ?? (artFit ? { titlePx: artFit.titlePx, titleLines: artFit.titleLines, dekLines: 0, dekPx, feature: false } : null);
  const fit = own ?? pictureFirst ?? fitIn ?? slot.fit;

  const asCard = cardLike && fit === pictureFirst;
  const titleH = fit.titleLines * fit.titlePx * (asCard ? cardLh : TITLE_LINE_HEIGHT);
  let dekLines = showDek || textOnly ? fit.dekLines : 0;
  const dekH = (n: number) => (n > 0 ? n * dekPx * DEK_LINE_HEIGHT + DEK_GAP : 0);
  const free = box.h - 2 * pad - titleH - dekH(dekLines) - extraH - bandH;
  let showKicker = kicker;
  if (showKicker && free < KICKER_H) {
    if (dekLines > 0) dekLines -= 1;
    else showKicker = false;
  }
  const picRoom = box.h - 2 * pad - titleH - dekH(dekLines) - (showKicker ? KICKER_H : 0) - extraH - bandH;
  const stackPic = layout === 'stack' && hasPic && picRoom >= MIN_PIC;
  const fullPic = (layout === 'overlay' || layout === 'split') && (hasPic || art);
  const showPic = stackPic || fullPic;
  const textShare = (2 * pad + titleH + dekH(dekLines) + (showKicker ? KICKER_H : 0) + extraH) / box.h;
  const tight = artBand > 0;
  const focus = layout !== 'overlay' ? undefined : tight ? 1 : Math.min(OVERLAY_FOCUS, Math.max(OVERLAY_FOCUS_MIN, 1 - textShare));

  const open = () => onOpen(slot.storyId as string);
  const picture = showPic ? (
    <div className="ed-pic-box" style={tight ? { height: artBand } : undefined}>
      {hasPic ? <img className="ed-pic" src={card.picture as string} alt="" decoding="async" draggable={false} onError={() => setBroken(true)} onLoad={(e) => { if (tooSmall(e.currentTarget.naturalWidth, layout === 'split' ? box.w / 2 : box.w)) setBroken(true); }} /> : <StoryArt story={storyOfCard(card)} object={object} pending={pending} focus={focus} />}
    </div>
  ) : bandH > 0 ? (
    <div className="ed-pat" style={{ height: bandH }}>
      <StoryArt story={storyOfCard(card)} object={object} pending={pending} />
    </div>
  ) : null;

  return (
    <article
      className={`ed-story ${className}`.trim()}
      data-slot
      data-story-id={slot.storyId as string}
      data-n={slot.n}
      data-role={slot.role}
      data-layout={layout}
      data-pic={showPic ? 'yes' : 'no'}
      data-art={showPic && !hasPic ? (tight ? 'tight' : 'object') : undefined}
      data-feature={own?.feature ? 'true' : undefined}
      data-card={asCard ? 'true' : undefined}
      data-read={read ? 'true' : undefined}
      style={{ ...placement(slot), ['--ed-pad' as string]: `${pad}px`, ...(lift > 0 ? { marginTop: -lift } : null), ...(trim > 0 ? { marginBottom: trim } : null) }}
      {...tile.handlers}
    >
      {picture}
      <div className="ed-body" style={footRoom > 0 ? { paddingBottom: pad + footRoom } : undefined}>
        {showKicker && <Kicker>{(phone && aggregatorLine(card)) || kickerText(card, prefix)}</Kicker>}
        <Headline text={card.title} fit={fit} onOpen={open} />
        {(showDek || textOnly) && <Dek text={card.excerpt} lines={dekLines} px={own && own.dekPx !== dekPx ? own.dekPx : undefined} />}
        {children}
      </div>
      {slot.n !== undefined && numeral === 'badge' && <Num n={slot.n} />}
      {read && <ReadMark />}
      {tile.menu}
    </article>
  );
}

/** A row's thumbnail and the gap beside it, its padding, its kicker line, the gaps between its lines and the excerpt's size (pages.css, the phone). */
const ROW_THUMB = 68;
const ROW_GAP = 10;
const ROW_PAD = 9;
const ROW_KICKER = 16;
const ROW_LINE_GAP = 3;
const ROW_DEK_PX = 12.5;
const ROW_DEK_LH = 1.4;
/** A row's headline: 14 to 14.5 px, its lines 1.22 apart (pages.css), beside a 68 px picture, so two lines leave room for a line of excerpt. */
const ROW_TITLE_MAX = 14.5;
const ROW_TITLE_LH = 1.22;

/** The phone's one-row tile: the kicker, headline and excerpt beside a square thumbnail. Without a picture (or when it fails) the text takes the whole row. */
function PhoneRow({ slot, card, grid, read, onOpen, prefix, kicker = true, dek = true, numeral = 'badge', className = '', lift = 0, trim = 0 }: Omit<StoryPanelProps, 'layout' | 'fit' | 'children' | 'extraH'>) {
  const [broken, setBroken] = useState(false);
  const tile = useTileMenu(card, onOpen);
  const foot = useNextRoom(slot, grid);
  const { w, h } = spanPx(grid, slot.colSpan, slot.rowSpan);
  const height = h - BORDER + lift - trim;
  const hasPic = !!card.picture && !broken;
  // Above the "Next" pill the row keeps its height; its text and thumbnail stay clear of the pill's strip.
  const thumb = Math.max(40, Math.min(ROW_THUMB, height - 2 * ROW_PAD - foot));
  const textW = w - BORDER - 2 * ROW_PAD - 3 - (hasPic ? thumb + ROW_GAP : 0);
  let showKicker = kicker;
  const room = () => height - 2 * ROW_PAD - foot - (showKicker ? ROW_KICKER : 0);
  // Fitted with the row's own leading (the fit's lines are 1.05 apart).
  const fitHead = () => fitSlot({ widthPx: textW, heightPx: (room() * TITLE_LINE_HEIGHT) / ROW_TITLE_LH, title: card.title, role: 'tile', maxPx: ROW_TITLE_MAX });
  let head = fitHead();
  if (!head.ok && showKicker) {
    showKicker = false;
    head = fitHead();
  }
  const titleH = head.titleLines * head.titlePx * ROW_TITLE_LH;
  const excerpt = dek ? excerptOf(card) : '';
  const dekLines = excerpt ? Math.max(0, Math.min(2, Math.floor((room() - titleH - ROW_LINE_GAP) / (ROW_DEK_PX * ROW_DEK_LH)), wrapLines(excerpt, textW, ROW_DEK_PX))) : 0;
  const fit: SlotFit = { titlePx: head.titlePx, titleLines: head.titleLines, dekLines };
  return (
    <article
      className={`ed-story ${className}`.trim()}
      data-slot
      data-story-id={slot.storyId as string}
      data-n={slot.n}
      data-role={slot.role}
      data-layout="row"
      data-pic={hasPic ? 'yes' : 'no'}
      data-read={read ? 'true' : undefined}
      style={{ ...placement(slot), ['--ed-pad' as string]: `${ROW_PAD}px`, ['--ed-thumb' as string]: `${thumb}px`, ...(lift > 0 ? { marginTop: -lift } : null), ...(trim > 0 ? { marginBottom: trim } : null) }}
      {...tile.handlers}
    >
      <div className="ed-body">
        {showKicker && <Kicker>{aggregatorLine(card) ?? kickerText(card, prefix)}</Kicker>}
        <Headline text={card.title} fit={fit} onOpen={() => onOpen(slot.storyId as string)} />
        <Dek text={excerpt} lines={dekLines} px={ROW_DEK_PX} />
      </div>
      {hasPic && (
        <div className="ed-thumb">
          <img className="ed-pic" src={card.picture as string} alt="" decoding="async" draggable={false} onError={() => setBroken(true)} />
        </div>
      )}
      {slot.n !== undefined && numeral === 'badge' && <Num n={slot.n} />}
      {read && <ReadMark />}
      {tile.menu}
    </article>
  );
}

/** The "Next: Science, 6 stories" pill on a section's last page. */
export function NextPill({ next, sections, onJump }: { next: NonNullable<EditionPage['next']>; sections: SectionSummary[]; onJump(id: string): void }) {
  const vars = useSectionVars(sections.find((s) => s.id === next.sectionId));
  return (
    <button type="button" className="ed-next" style={vars} onClick={() => onJump(next.sectionId)}>
      <span className="ed-dot" aria-hidden="true" />
      <span>
        Next: <b>{next.title}</b>, {next.count} {next.count === 1 ? 'story' : 'stories'}
      </span>
    </button>
  );
}
