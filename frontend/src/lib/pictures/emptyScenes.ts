/**
 * @file emptyScenes.ts
 * @description The clay objects a place can show. Kept apart from the drawings, so a place can name its object without loading the clay chunk. An empty state names one of EMPTY_SCENES; the Add dialog's ways in, the settings headers, the shortcut sheet and the error screen name one of the PLACE_OBJECTS. Each caller names its own object, because one kind (queue) serves Up next, Watch later and the player.
 *
 * Used by: components/ui/EmptyState, components/pictures/scenes/empties.
 */

/** The objects an empty state can show. */
export const EMPTY_SCENES = [
  'folded',
  'armchair',
  'postbox',
  'chairs',
  'tote',
  'radio',
  'tv',
  'shelf',
  'highlighter',
  'drawer',
  // The small lists.
  'mat',
  'basket',
  'recordCrate',
  'phones',
  'gramophone',
  'reel',
  'popcorn',
  'aerial',
  'cubby',
  'lens',
  'reader',
  // Today cannot bind.
  'bindOffline',
] as const;
export type EmptyScene = (typeof EMPTY_SCENES)[number];

/** Objects for places that are not empty states: the Add dialog's ways in, the settings headers (the lamp, the key ring), the shortcut sheet and the error screen (the lighthouse unlit, then lit). */
export const PLACE_OBJECTS = ['letterbox', 'noticeboard', 'letterCrate', 'bookStack', 'lamp', 'keys', 'keycaps', 'lightout', 'lightlit'] as const;

/** Every object the empties module draws. */
export type EmptyObject = EmptyScene | (typeof PLACE_OBJECTS)[number];
