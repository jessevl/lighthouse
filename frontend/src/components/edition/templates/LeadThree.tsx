/**
 * @file LeadThree.tsx
 * @description Lead and three: one wide picture leads, the stories beside it keep a picture only as tall as the text leaves, and are text otherwise.
 * On the phone the lead takes its look from its story (lib/edition/looks): filled when it is a photo under a short headline, else picture first. The sides are rows with a thumbnail (StoryPanel's PhoneRow), or filled strips when the lead is filled and every side can be too (`stripLook`).
 * Used by: components/edition/PageView.
 */
import { leadLook, stripLook } from '@/lib/edition/looks';
import { StoryPanel, type TemplateProps } from './parts';

export function LeadThree({ page, cards, grid, readIds, onOpen }: TemplateProps) {
  const leadSlot = page.slots.find((s) => s.role === 'lead');
  const lead = leadSlot?.storyId ? cards[leadSlot.storyId] : undefined;
  const sides = page.slots.filter((s) => s !== leadSlot && s.storyId && cards[s.storyId]).map((s) => cards[s.storyId as string]);
  const strips = !!grid.phone && !!lead && page.slots.every((s) => s === leadSlot || s.rowSpan === 1) && stripLook(lead, sides) === 'filled';
  return (
    <>
      {page.slots.map((slot) => {
        const card = slot.storyId !== null ? cards[slot.storyId] : undefined;
        if (!card) return null;
        const filled = !!grid.phone && (slot === leadSlot ? leadLook(card) === 'filled' : strips);
        return (
          <StoryPanel key={slot.storyId} slot={slot} card={card} grid={grid} read={readIds.has(card.id)} onOpen={onOpen} layout={filled ? 'overlay' : 'stack'} className={filled && slot !== leadSlot ? 'ed-strip' : ''} strip={filled && slot !== leadSlot} />
        );
      })}
    </>
  );
}
