/**
 * @file useTally.ts
 * @description What the last page of Today counts: the edition's stories, how many are read and left, and the stories held for tomorrow as the boats at the jetty (today's edition only).
 * Used by: EndPage, PhoneEndPage.
 */
import { useMemo } from 'react';
import { heldBoats, type HeldBoat } from '@/lib/pictures/coastBoats';
import { useEditionStore } from '@/stores/edition';
import { defaultHue, useHuesStore } from '@/stores/hues';

export interface Tally {
  total: number;
  /** Stories opened from this edition. */
  opened: number;
  /** Stories neither opened here nor read elsewhere: what "Mark the other N read" marks. */
  rest: number;
  held: HeldBoat[];
}

export function useTally(): Tally {
  const binding = useEditionStore((s) => s.binding);
  const readIds = useEditionStore((s) => s.readIds);
  const issue = useEditionStore((s) => s.issue);
  const heldForTomorrow = useEditionStore((s) => s.meta?.heldForTomorrow);
  const feedHues = useHuesStore((s) => s.feedHues);
  const held = useMemo(() => {
    if (issue || !binding || !heldForTomorrow) return [];
    return heldBoats(heldForTomorrow, (feed) => feedHues[feed] ?? defaultHue(feed));
  }, [issue, binding, heldForTomorrow, feedHues]);
  const ids = binding ? Object.keys(binding.cards) : [];
  const opened = new Set(binding?.opened ?? []);
  return { total: ids.length, opened: opened.size, rest: ids.filter((id) => !opened.has(id) && !readIds.has(id)).length, held };
}
