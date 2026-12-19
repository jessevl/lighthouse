/**
 * @file PageView.tsx
 * @description One page of Today's edition on its grid. The root is a CSS grid of `cols` x `rows` equal cells with the binder's gap (14 px, 10 on the phone); the page box around it supplies the inset, so the grid fills this element's content box. Each template places its slots on it from the binder's `place` output, and nothing scrolls (`overflow: hidden`). Text is sized by the slots' `fit`; pictures are `object-fit: cover`; a story without a picture sits on paper-2. A section's hue shows only as a dot or a rule.
 * A page with a band (a section too small for an Opener) draws a slim band over its first row (on the phone the section band, as the Opener's head there); on a section's last page a pill names the next section.
 * Used by: the Today stage, the dev gallery (components/edition/dev).
 */
import type { CSSProperties } from 'react';
import type { EditionPage, Grid, SectionSummary, StoryCard } from '@/lib/edition/types';
import { Band, SECTION_BAND_PX, SectionBand } from './templates/Band';
import { Briefing } from './templates/Briefing';
import { Cover } from './templates/Cover';
import { Duo } from './templates/Duo';
import { LeadThree } from './templates/LeadThree';
import { Mosaic } from './templates/Mosaic';
import { Opener } from './templates/Opener';
import { PageObjects } from './PageObjects';
import { NEXT_ROOM_PX, NextPill, NextRoom, useSectionVars, type TemplateProps } from './templates/parts';
import { QuotePage } from './templates/QuotePage';
import { Spotlight } from './templates/Spotlight';
import './pages.css';

export interface PageViewProps {
  page: EditionPage;
  /** Every card of the edition, by story id. */
  cards: Record<string, StoryCard>;
  grid: Grid;
  sections: SectionSummary[];
  /** Stories read so far; a story read since the last reflow keeps its place and shows a quiet "Read" mark. */
  readIds: ReadonlySet<string>;
  /** Show the 1-9 badges (after a key press). */
  showNumbers: boolean;
  /** A story was chosen (title, picture or Start reading). */
  onOpen(storyId: string): void;
  /** A section tile was chosen. */
  onJumpSection(sectionId: string): void;
  /** Drawn beside the current page for a drag to bring in: no test id, and the stage makes it inert. */
  neighbour?: boolean;
}

/** The band takes a slim strip of its row. */
const BAND_PX = 40;

function Body(props: TemplateProps) {
  switch (props.page.template) {
    case 'cover':
      return <Cover {...props} />;
    case 'opener':
      return <Opener {...props} />;
    case 'lead3':
      return <LeadThree {...props} />;
    case 'mosaic':
      return <Mosaic {...props} />;
    case 'spotlight':
      return <Spotlight {...props} />;
    case 'duo':
      return <Duo {...props} />;
    case 'quote':
      return <QuotePage {...props} />;
    case 'briefing':
      return <Briefing {...props} />;
    default:
      return null;
  }
}

export function PageView({ page, cards, grid, sections, readIds, showNumbers, onOpen, onJumpSection, neighbour = false }: PageViewProps) {
  const summary = sections.find((s) => s.id === page.sectionId);
  const vars = useSectionVars(summary);
  const phoneBand = !!grid.phone && grid.cols < 3;
  const bandH = page.band ? Math.round(Math.min(grid.cellH, phoneBand ? SECTION_BAND_PX : BAND_PX)) : 0;
  const rows = page.band ? `${bandH}px repeat(${Math.max(1, grid.rows - 1)}, minmax(0, 1fr))` : `repeat(${grid.rows}, minmax(0, 1fr))`;
  const style = {
    gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))`,
    gridTemplateRows: rows,
    gap: grid.gap,
    ['--cell-w' as string]: `${grid.cellW}px`,
    ['--cell-h' as string]: `${grid.cellH}px`,
    ['--ed-r' as string]: grid.phone ? '14px' : '16px',
    ...vars,
  } as CSSProperties;
  return (
    <div className="ed-page" data-testid={neighbour ? undefined : 'edition-page'} data-template={page.template ?? undefined} data-grid={grid.key} data-keys={showNumbers ? 'true' : undefined} style={style}>
      {page.band && (phoneBand ? <SectionBand summary={summary} page={page} cards={cards} style={{ gridColumn: '1 / -1', gridRow: 1 }} as="band" /> : <Band summary={summary} columns={grid.cols} />)}
      <PageObjects page={page} cards={cards}>
        {/* On the phone the tiles along the bottom edge keep the pill's height free, so it never sits on a headline. */}
        <NextRoom.Provider value={grid.phone && page.next ? NEXT_ROOM_PX : 0}>
          <Body page={page} cards={cards} grid={grid} sections={sections} readIds={readIds} onOpen={onOpen} onJumpSection={onJumpSection} />
        </NextRoom.Provider>
      </PageObjects>
      {page.next && <NextPill next={page.next} sections={sections} onJump={onJumpSection} />}
    </div>
  );
}
