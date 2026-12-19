/**
 * @file why.ts
 * @description The "Why here" line of a story in an edition: one plain sentence, sentence case, no full stop, from the story's card, its section and whether the person finishes its feed. Pure.
 * Used by: components/edition/TileMenu.
 */
import { LONG_READ_MINUTES } from './card';
import { timeLabel } from './schedule';
import type { EditionBinding, EditionSection, StoryCard } from './types';

export interface WhyInput {
  card: StoryCard;
  /** The section the story sits in. */
  section: Pick<EditionSection, 'id' | 'kind' | 'title'> | undefined;
  /** The edition it sits in. */
  binding: Pick<EditionBinding, 'kind' | 'lead' | 'held' | 'boundAt' | 'since'> | null;
  /** The person finishes most of what the story's feed runs (the server counts it from their reading). */
  finished?: boolean;
}

export function whyHere({ card, section, binding, finished }: WhyInput): string {
  if (binding?.lead === card.id) return 'You chose this as the lead';
  if (binding?.held?.includes(card.id)) return 'Held from yesterday';
  const long = card.minutes >= LONG_READ_MINUTES;
  switch (section?.kind) {
    case 'top':
      if (finished) return `You finish most of what ${card.feedTitle} runs`;
      if (long && card.strongPicture) return 'A long read with a strong picture';
      if (long) return `A long read, about ${card.minutes} min`;
      return 'A strong picture, among the newest';
    case 'new':
      return `Arrived after ${timeLabel(binding?.boundAt ?? 0)}`;
    case 'later':
      return 'In your Read later';
    case 'long':
      return `A long read, about ${card.minutes} min`;
    case 'briefing':
      return 'Short, from a quiet folder today';
    case 'folder':
      // An evening edition holds only what arrived after the morning's.
      return binding?.kind === 'evening' && binding.since ? `Arrived after ${timeLabel(binding.since)}` : `New in ${section.title}`;
    default:
      return `From ${card.feedTitle}`;
  }
}
