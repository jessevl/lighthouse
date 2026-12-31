/**
 * @file Mosaic.tsx
 * @description Mosaic: five stories that all have pictures; the titles sit on the pictures over a scrim, and the big tile takes the newest. Under E-ink the scrim goes and the text sits in a solid box.
 * Used by: components/edition/PageView.
 */
import { StoryPanel, type TemplateProps } from './parts';

export function Mosaic({ page, cards, grid, readIds, onOpen }: TemplateProps) {
  return (
    <>
      {page.slots.map((slot) => {
        const card = slot.storyId !== null ? cards[slot.storyId] : undefined;
        if (!card) return null;
        return (
          <StoryPanel key={slot.storyId} slot={slot} card={card} grid={grid} read={readIds.has(card.id)} onOpen={onOpen} layout="overlay" kicker={slot.role === 'lead'} dek={slot.role === 'lead'} />
        );
      })}
    </>
  );
}
