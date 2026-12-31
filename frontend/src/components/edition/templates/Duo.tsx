/**
 * @file Duo.tsx
 * @description Duo: two stories of equal weight, each with a dek, side by side (stacked when the grid has fewer than four columns).
 * Used by: components/edition/PageView.
 */
import { StoryPanel, type TemplateProps } from './parts';

export function Duo({ page, cards, grid, readIds, onOpen }: TemplateProps) {
  return (
    <>
      {page.slots.map((slot) => {
        const card = slot.storyId !== null ? cards[slot.storyId] : undefined;
        if (!card) return null;
        return <StoryPanel key={slot.storyId} slot={slot} card={card} grid={grid} read={readIds.has(card.id)} onOpen={onOpen} layout="stack" className="ed-duo" />;
      })}
    </>
  );
}
