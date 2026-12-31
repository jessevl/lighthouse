/**
 * @file Band.tsx
 * @description The bands that name a section on a page.
 * - `Band`: the slim band over the first row of a small section's first page: a dot in the section's hue, the name and its count, on paper-3 (the hue is the dot only).
 * - `SectionBand`: the phone's band, in place of both that band and the Opener's head (whose display-size name has no room on a phone): the section's fill, a dot and the name as a kicker, one line "9 stories · 9 min · Hacker News, Lobsters", and for a folder its clay object at the right end (not under e-ink, where the object's grey ground would be a box on the white band). One line each, never clipped mid-word: the summary line ends in an ellipsis when it is too long.
 * Used by: components/edition/PageView, templates/Opener.
 */
/* eslint-disable react-refresh/only-export-components -- bandLine is a pure rule its test imports from here (hot reload falls back to a full reload) */
import type { CSSProperties } from 'react';
import type { EditionPage, EditionSection, SectionSummary, StoryCard } from '@/lib/edition/types';
import { useEditionStore } from '@/stores/edition';
import { SECTION_BAND_PX } from '@/lib/edition/list';
import { OpenerArt } from '../OpenerArt';

export function Band({ summary, columns }: { summary: SectionSummary | undefined; columns: number }) {
  return (
    <div className="ed-band" data-band style={{ gridColumn: `1 / span ${columns}`, gridRow: 1 }}>
      <span className="ed-dot" aria-hidden="true" />
      <b>{summary?.title ?? ''}</b>
      {summary && (
        <span>
          {summary.count} {summary.count === 1 ? 'story' : 'stories'}
        </span>
      )}
    </div>
  );
}

/** The phone's band height, in px (lib/edition/list, where the list under it is sized). */
export { SECTION_BAND_PX } from '@/lib/edition/list';
/** The clay object's box at the band's right end (the object is drawn 340 x 260, a little bigger than the box; the text keeps clear of it, pages.css). */
const BAND_ART_W = 92;

/** "9 stories · 9 min · Hacker News, Lobsters", the first two feeds and how many more. */
export function bandLine(summary: SectionSummary | undefined): string {
  if (!summary) return '';
  const parts = [`${summary.count} ${summary.count === 1 ? 'story' : 'stories'}`];
  if (summary.minutes) parts.push(`${Math.max(1, Math.round(summary.minutes))} min`);
  const feeds = summary.feeds ?? [];
  if (feeds.length) parts.push(feeds.slice(0, 2).join(', ') + (feeds.length > 2 ? ` and ${feeds.length - 2} more` : ''));
  return parts.join(' · ');
}

interface SectionBandProps {
  summary: SectionSummary | undefined;
  page: EditionPage;
  cards: Record<string, StoryCard>;
  /** Where it sits in the page's grid. */
  style: CSSProperties;
  /** `head` for an Opener's head (a slot, measured by the page checks), `band` for a small section's first row. */
  as: 'head' | 'band';
}

export function SectionBand({ summary, page, cards, style, as }: SectionBandProps) {
  const stored = useEditionStore((s) => s.binding?.sections);
  const art = summary?.kind === 'folder' && summary.folderId != null;
  return (
    <div
      className="ed-sband"
      data-band={as === 'band' ? true : undefined}
      data-slot={as === 'head' ? true : undefined}
      data-section-id={page.sectionId ?? undefined}
      data-art={art ? 'true' : undefined}
      style={{ ...style, height: SECTION_BAND_PX }}
    >
      {art && summary && <OpenerArt section={summary} page={page} cards={cards} sections={sectionsFor(stored, summary, page)} width={BAND_ART_W} bare />}
      <span className="ed-src">
        <span className="ed-dot" aria-hidden="true" />
        {summary?.title ?? ''}
      </span>
      <span className="ed-sband-line">{bandLine(summary)}</span>
    </div>
  );
}

/** The edition's sections, or (the dev gallery has none in the store) this section with the stories on its page. */
function sectionsFor(stored: readonly EditionSection[] | undefined, summary: SectionSummary, page: EditionPage): readonly EditionSection[] {
  if (stored?.some((s) => s.id === summary.id)) return stored;
  return [{ id: summary.id, kind: summary.kind, title: summary.title, folderId: summary.folderId, storyIds: page.slots.flatMap((s) => (s.storyId === null ? [] : [s.storyId])) }];
}
