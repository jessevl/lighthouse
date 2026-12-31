/**
 * @file Mosaic.tsx
 * @description Mosaic: five stories that all have pictures; the titles sit on the pictures over a scrim, and the big tile takes the newest. Under E-ink the scrim goes and the text sits in a solid box.
 * On the phone (the lead across the top, four tiles two by two) the page takes its look from its stories (lib/edition/looks): filled, the text on the pictures, when they are photos under short headlines; else picture-top cards. A tile that cannot be filled on a filled page is a card. Every phone tile shows its kicker.
 * Used by: components/edition/PageView.
 */
import { canFill, mosaicLook } from '@/lib/edition/looks';
import type { StoryCard } from '@/lib/edition/types';
import { StoryPanel, type TemplateProps } from './parts';

export function Mosaic({ page, cards, grid, readIds, onOpen }: TemplateProps) {
  const phone = !!grid.phone;
  const picked = page.slots.flatMap((s) => (s.storyId !== null && cards[s.storyId] ? [cards[s.storyId] as StoryCard] : []));
  const filled = !phone || mosaicLook(picked) === 'filled';
  return (
    <>
      {page.slots.map((slot) => {
        const card = slot.storyId !== null ? cards[slot.storyId] : undefined;
        if (!card) return null;
        return (
          <StoryPanel key={slot.storyId} slot={slot} card={card} grid={grid} read={readIds.has(card.id)} onOpen={onOpen} layout={filled && (!phone || canFill(card, slot.role)) ? 'overlay' : 'stack'} kicker={phone || slot.role === 'lead'} dek={slot.role === 'lead'} />
        );
      })}
    </>
  );
}
