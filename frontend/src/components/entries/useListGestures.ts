/**
 * @file useListGestures.ts
 * @description What a click, a long press and the menu key do on a story of a list: Shift-click picks a range in the order the list shows (from the last row picked, else from the story that is open), Ctrl/⌘-click picks one more, a tap while picking picks more, a mouse click ends the picking and opens the story; a long press picks; the menu gets the list's order for "Mark everything above as read". The handlers are stable; the order and the open story are read when they fire.
 * Used by: StoryList (rows and the lead), EntryList (the lead above the cards).
 */
import { useMemo, useRef, useLayoutEffect } from 'react';
import { useSelectionStore } from '@/stores/selection';
import { useMenusStore } from '@/stores/menus';
import type { Entry } from '@/types/api';
import type { ClickModifiers, RowGestureHandlers } from './useRowGestures';

export function useListGestures(orderedIds: string[], selectedId: string | null | undefined, onSelect: (entry: Entry) => void): RowGestureHandlers {
  const live = useRef({ orderedIds, selectedId, onSelect });
  useLayoutEffect(() => { live.current = { orderedIds, selectedId, onSelect }; });

  return useMemo<RowGestureHandlers>(
    () => ({
      onActivate: (entry: Entry, mods: ClickModifiers) => {
        const picks = useSelectionStore.getState();
        const { orderedIds: ids, selectedId: openId, onSelect: open } = live.current;
        if (mods.shift) {
          // A range runs from the last row picked, else from the story that is open.
          if (picks.anchorId == null && openId != null && ids.includes(openId)) useSelectionStore.setState({ anchorId: openId });
          picks.selectRange(entry.id, ids);
          return;
        }
        if (mods.ctrl) {
          picks.toggle(entry.id);
          return;
        }
        if (picks.selectedIds.size > 0) {
          // While stories are picked a tap picks more; a mouse click ends the picking and opens the story.
          if (mods.touch) {
            picks.toggle(entry.id);
            return;
          }
          picks.clear();
        }
        open(entry);
      },
      onLongPress: (entry: Entry) => useSelectionStore.getState().toggle(entry.id),
      onMenu: (entry: Entry, anchor) => useMenusStore.getState().openMenu({ kind: 'entry', entry, orderedIds: live.current.orderedIds, ...anchor }),
    }),
    [],
  );
}
