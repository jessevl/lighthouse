/**
 * @file StoryArt.tsx
 * @description The picture of a story that has none: a clay object for its topic on its feed's hue, filling its parent (the parent sets the size and the corners). The topic is read from the story's own words and the object is picked in the lazy Pictures chunk, or given by a page that has already shared its objects out (components/edition/PageObjects); `pending` keeps the box empty until that is known. Decoration: hidden from assistive technology. Until the chunk loads the box shows the hue's fill.
 *
 * Used by: components/edition/templates/parts, components/entries/EntryList, components/entries/ArticleCover, components/player/parts.
 */
import { StoryPicture } from '@/components/pictures/LazyPictures';
import { hueVar } from '@frameer/lib/hues';
import type { StoryObject, StoryRef } from '@/lib/pictures/topics';
import { useFeedHue } from '@/stores/hues';

interface StoryArtProps {
  story: StoryRef;
  /** The object a page chose for this story; without one the story picks its own. */
  object?: StoryObject;
  /** The page has not shared its objects out yet: draw nothing but the hue until it has. */
  pending?: boolean;
  /** The share of the height the object keeps to, from the top (a scrim darkens the rest). */
  focus?: number;
  /** Px the object has sunk (the article cover). */
  sink?: number;
}

export function StoryArt({ story, object, pending = false, focus, sink }: StoryArtProps) {
  const hue = useFeedHue(story.feedId);
  return (
    <span aria-hidden="true" className="block h-full w-full" style={{ background: hueVar(hue, 'fill') }}>
      {!pending && <StoryPicture story={story} hue={hue} object={object} focus={focus} sink={sink} />}
    </span>
  );
}
