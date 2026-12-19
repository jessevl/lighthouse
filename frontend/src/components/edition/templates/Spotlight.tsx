/**
 * @file Spotlight.tsx
 * @description Spotlight: one long read on a page of its own. The picture takes the left half to the edge (the top on a narrow grid) and the right half holds "Long read · N min", the title, the dek, the story's quote when it has one, and a Start reading button. The title is fitted again for the half-width column.
 * Used by: components/edition/PageView.
 */
import { spanPx } from '@/lib/edition/grid';
import { PAD, refit, StoryPanel, type TemplateProps } from './parts';

const QUOTE_H = 64;
const BUTTON_H = 40;
const KICKER_H = 20;

export function Spotlight({ page, cards, grid, readIds, onOpen }: TemplateProps) {
  const slot = page.slots[0];
  const card = slot && slot.storyId !== null ? cards[slot.storyId] : undefined;
  if (!slot || !card) return null;
  const box = spanPx(grid, slot.colSpan, slot.rowSpan);
  const pad = PAD[slot.role];
  const split = grid.cols >= 4 && !!card.picture;
  const quote = card.quote && box.h > 300 ? card.quote : null;
  const extra = BUTTON_H + (quote ? QUOTE_H : 0);
  const fit = split ? refit(slot.role, box.w / 2 - 2 * pad, box.h - 2 * pad - KICKER_H - extra, card.title, card.excerpt) : undefined;
  return (
    <StoryPanel
      slot={slot}
      card={card}
      grid={grid}
      read={readIds.has(card.id)}
      onOpen={onOpen}
      layout={split ? 'split' : 'stack'}
      prefix="Long read"
      fit={fit}
      extraH={extra}
      className="ed-spotlight"
    >
      {quote && <blockquote className="ed-pull">&ldquo;{quote}&rdquo;</blockquote>}
      <button type="button" className="ed-start" onClick={() => onOpen(card.id)}>
        Start reading
      </button>
    </StoryPanel>
  );
}
