/**
 * @file LeadThree.tsx
 * @description Lead and three: one wide picture leads, the stories beside it keep a picture only as tall as the text leaves, and are text otherwise.
 * Used by: components/edition/PageView.
 */
import { StoryPanel, type TemplateProps } from './parts';

export function LeadThree({ page, cards, grid, readIds, onOpen }: TemplateProps) {
  return (
    <>
      {page.slots.map((slot) => {
        const card = slot.storyId !== null ? cards[slot.storyId] : undefined;
        if (!card) return null;
        return <StoryPanel key={slot.storyId} slot={slot} card={card} grid={grid} read={readIds.has(card.id)} onOpen={onOpen} layout="stack" />;
      })}
    </>
  );
}
