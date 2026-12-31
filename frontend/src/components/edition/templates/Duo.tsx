/**
 * @file Duo.tsx
 * @description Duo: two stories of equal weight, each with a dek, side by side (stacked when the grid has fewer than four columns).
 * Used by: components/edition/PageView.
 */
import { duoLook } from '@/lib/edition/looks';
import type { StoryCard } from '@/lib/edition/types';
import { StoryPanel, type TemplateProps } from './parts';

export function Duo({ page, cards, grid, readIds, onOpen }: TemplateProps) {
  // On the phone two photos under short headlines are filled, the text on the pictures; otherwise both are picture-first cards (lib/edition/looks).
  const picked = page.slots.flatMap((s) => (s.storyId !== null && cards[s.storyId] ? [cards[s.storyId] as StoryCard] : []));
  const layout = grid.phone && duoLook(picked) === 'filled' ? 'overlay' : 'stack';
  return (
    <>
      {page.slots.map((slot) => {
        const card = slot.storyId !== null ? cards[slot.storyId] : undefined;
        if (!card) return null;
        return <StoryPanel key={slot.storyId} slot={slot} card={card} grid={grid} read={readIds.has(card.id)} onOpen={onOpen} layout={layout} className="ed-duo" />;
      })}
    </>
  );
}
