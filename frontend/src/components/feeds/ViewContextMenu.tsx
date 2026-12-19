/**
 * @file ViewContextMenu.tsx
 * @description The menu of a saved view in the Feeds pane: Rename, Move up, Move down and Delete (with Undo). Reordering is by menu so it works from the keyboard and on a phone.
 * Used by: MenusHost.
 */
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { LineIcon } from '@/icons/LineIcon';
import { useMenusStore } from '@/stores/menus';
import { toastUndo } from '@/stores/toasts';
import { useViewsStore } from '@/stores/views';
import type { SavedView } from '@/types/api';

const icon = (name: Parameters<typeof LineIcon>[0]['name']) => <LineIcon name={name} size={18} />;

export function ViewContextMenu({ view, ...at }: { view: SavedView; x: number; y: number; onClose: () => void; restoreFocus?: HTMLElement | null }) {
  const views = useViewsStore((s) => s.views);
  const ids = views.map((v) => v.id);
  const index = ids.indexOf(view.id);
  const move = (by: -1 | 1) => {
    const next = [...ids];
    next.splice(index, 1);
    next.splice(index + by, 0, view.id);
    void useViewsStore.getState().reorderViews(next);
  };
  const nodes: MenuNode[] = [
    { type: 'label', label: `View · ${view.name}` },
    { type: 'item', id: 'view-rename', label: 'Rename', icon: icon('rename'), onSelect: () => useMenusStore.getState().requestRenameView(view) },
    { type: 'item', id: 'view-up', label: 'Move up', icon: icon('moveup'), disabled: index <= 0, onSelect: () => move(-1) },
    { type: 'item', id: 'view-down', label: 'Move down', icon: icon('movedown'), disabled: index < 0 || index >= ids.length - 1, onSelect: () => move(1) },
    { type: 'sep' },
    {
      type: 'item',
      id: 'view-delete',
      label: 'Delete view',
      icon: icon('trash'),
      danger: true,
      onSelect: () => {
        void useViewsStore.getState().deleteView(view.id);
        toastUndo(`Deleted the view ${view.name}`, () => void useViewsStore.getState().createView(view.name, view.query));
      },
    },
  ];
  return <Menu nodes={nodes} ariaLabel={view.name} {...at} />;
}
