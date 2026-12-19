/**
 * @file MenusHost.tsx
 * @description Renders whichever menu stores/menus has open, plus the dialogs the menus ask for (edit a feed in a phone sheet, unfollow, rename a folder), and binds Shift+A to "mark this view read" (article lists only). Mounted once, so a row or a pane only calls openMenu.
 * Used by: routes/__root.tsx.
 */
import { closestOf } from '@/lib/event-target';
import { useEffect, useState } from 'react';
import { Modal, ModalFooter } from '@frameer/components';
import { FeedPanel, openFeedPanel } from '@/components/feeds/FeedPanel';
import { PhoneSheet } from '@/components/shell/mobile/PhoneSheet';
import { useIsMobile } from '@frameer/shell/useShellMode';
import { FeedContextMenu, FolderContextMenu } from '@/components/feeds/FeedContextMenu';
import { EntryContextMenu } from '@/components/entries/EntryContextMenu';
import { useEntriesStore } from '@/stores/entries';
import { useFeedsStore } from '@/stores/feeds';
import { useMenusStore } from '@/stores/menus';
import { useSelectionStore } from '@/stores/selection';
import { ViewContextMenu } from '@/components/feeds/ViewContextMenu';
import { useViewsStore } from '@/stores/views';
import { MuteRuleDialog } from '@/components/feeds/MuteRuleDialog';
import { markReadScope } from '@/lib/mark-view-read';

function UnfollowFeedDialog() {
  const feed = useMenusStore((s) => s.unfollowFeed);
  const close = () => useMenusStore.getState().requestUnfollow(null);
  const deleteFeed = useFeedsStore((s) => s.deleteFeed);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      isOpen={feed !== null}
      onClose={close}
      title={feed ? `Unfollow ${feed.title}?` : 'Unfollow'}
      size="sm"
      footer={
        <ModalFooter
          onCancel={close}
          isSubmitting={busy}
          submitLabel="Unfollow"
          submitVariant="danger"
          onSubmit={async () => {
            if (!feed) return;
            setBusy(true);
            try {
              await deleteFeed(feed.id);
              // The feed on screen is gone: back to Home.
              if (useEntriesStore.getState().feedId === feed.id) {
                useEntriesStore.getState().setFilter({ feedId: null, categoryId: null, starred: false, status: 'all' });
              }
              close();
            } catch {
              // the store keeps the error; the dialog stays so it can be tried again
            } finally {
              setBusy(false);
            }
          }}
        />
      }
    >
      <p data-testid="unfollow-feed-dialog" className="text-sm text-[var(--color-text-secondary)]">
        You will stop receiving its stories. Stories in Read later stay there.
      </p>
    </Modal>
  );
}

const FIELD_CLASS =
  'w-full rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-inset)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent-fg)]';

/** Delete folder…: an empty folder just goes; with feeds, the choice is to move them to another folder or unfollow them. */
function DeleteFolderDialog() {
  const category = useMenusStore((s) => s.deleteFolder);
  const close = () => useMenusStore.getState().requestDeleteFolder(null);
  const deleteFolder = useFeedsStore((s) => s.deleteFolder);
  const categories = useFeedsStore((s) => s.categories);
  const feeds = useFeedsStore((s) => s.feeds);
  const [choice, setChoice] = useState<'move' | 'unfollow'>('move');
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const count = category ? feeds.filter((f) => f.category?.id === category.id).length : 0;
  const noun = count === 1 ? 'feed' : 'feeds';
  const targets = categories.filter((c) => c.id !== category?.id);
  const chosen = targets.some((c) => c.id === target) ? target : (targets[0]?.id ?? null);
  // With nowhere to move them, unfollowing is the only way.
  const effective = count > 0 && chosen == null ? 'unfollow' : choice;

  // Another folder starts with the default answer.
  const categoryId = category?.id;
  const [seenCategoryId, setSeenCategoryId] = useState(categoryId);
  if (seenCategoryId !== categoryId) {
    setSeenCategoryId(categoryId);
    setChoice('move');
    setTarget(null);
  }

  const submit = async () => {
    if (!category) return;
    setBusy(true);
    try {
      if (count > 0 && effective === 'move' && chosen != null) await deleteFolder(category.id, { feeds: 'move', to: chosen });
      else await deleteFolder(category.id, { feeds: 'unfollow' });
      const entries = useEntriesStore.getState();
      if (entries.categoryId === category.id) entries.setFilter({ feedId: null, categoryId: null, starred: false, status: 'all' });
      close();
    } catch {
      // the store keeps the error; the dialog stays so it can be tried again
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={category !== null}
      onClose={close}
      title={category ? `Delete ${category.title}?` : 'Delete folder'}
      size="sm"
      footer={
        <ModalFooter
          onCancel={close}
          isSubmitting={busy}
          submitLabel={count > 0 && effective === 'unfollow' ? `Unfollow ${count} ${noun} and delete` : 'Delete folder'}
          submitVariant="danger"
          onSubmit={() => void submit()}
        />
      }
    >
      <div data-testid="delete-folder-dialog" className="space-y-3 text-sm text-[var(--color-text-secondary)]">
        {count === 0 ? (
          <p>The folder is empty. Nothing else is lost.</p>
        ) : (
          <fieldset className="space-y-3">
            <legend className="sr-only">What happens to its {noun}</legend>
            {chosen != null ? (
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-[var(--color-text-primary)]">
                  <input type="radio" name="delete-folder-feeds" checked={effective === 'move'} onChange={() => setChoice('move')} />
                  Move {count} {noun} to…
                </label>
                <select
                  aria-label="Move feeds to folder"
                  className={FIELD_CLASS}
                  value={chosen}
                  disabled={effective !== 'move'}
                  onChange={(event) => setTarget(event.target.value)}
                >
                  {targets.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <label className="flex items-center gap-2 text-[var(--color-text-primary)]">
              <input type="radio" name="delete-folder-feeds" checked={effective === 'unfollow'} onChange={() => setChoice('unfollow')} />
              Unfollow {count} {noun}
            </label>
            {effective === 'unfollow' ? <p>You will stop receiving their stories. Stories in Read later stay there.</p> : null}
          </fieldset>
        )}
      </div>
    </Modal>
  );
}

function RenameFolderDialog() {
  const category = useMenusStore((s) => s.renameFolder);
  const close = () => useMenusStore.getState().requestRenameFolder(null);
  const updateCategory = useFeedsStore((s) => s.updateCategory);
  const [title, setTitle] = useState('');
  // Each folder opens with its own title in the field.
  const [seenCategory, setSeenCategory] = useState(category);
  if (seenCategory !== category) {
    setSeenCategory(category);
    setTitle(category?.title ?? '');
  }
  const submit = async () => {
    const next = title.trim();
    if (!category || !next) return;
    if (next !== category.title) await updateCategory(category.id, { title: next }).catch(() => {});
    close();
  };
  return (
    <Modal
      isOpen={category !== null}
      onClose={close}
      title="Rename folder"
      size="sm"
      footer={<ModalFooter onCancel={close} onSubmit={() => void submit()} submitLabel="Rename" submitDisabled={!title.trim()} />}
    >
      <label className="block text-sm text-[var(--color-text-secondary)]">
        Name
        <input
          autoFocus
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void submit();
          }}
          className="mt-1.5 w-full rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-inset)] px-4 py-2.5 text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent-fg)]"
        />
      </label>
    </Modal>
  );
}

function RenameViewDialog() {
  const view = useMenusStore((s) => s.renameView);
  const close = () => useMenusStore.getState().requestRenameView(null);
  const [name, setName] = useState('');
  const [seen, setSeen] = useState(view);
  if (seen !== view) {
    setSeen(view);
    setName(view?.name ?? '');
  }
  const submit = () => {
    const next = name.trim();
    if (view && next && next !== view.name) void useViewsStore.getState().renameView(view.id, next);
    close();
  };
  return (
    <Modal isOpen={view !== null} onClose={close} title="Rename view" size="sm" footer={<ModalFooter onCancel={close} onSubmit={submit} submitLabel="Rename" submitDisabled={!name.trim()} />}>
      <label className="block text-sm text-[var(--color-text-secondary)]">
        Name
        <input
          autoFocus
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') submit(); }}
          className="mt-1.5 w-full rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-inset)] px-4 py-2.5 text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent-fg)]"
        />
      </label>
    </Modal>
  );
}

/** Shift+A: mark what an article list shows as read (the feed or folder on screen, else every loaded story), with Undo. Elsewhere it does nothing (lib/mark-view-read). */
function useMarkViewReadShortcut() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'A' || !event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
      if (closestOf(event.target, 'input, textarea, select, [contenteditable="true"], [role="menu"], [role="dialog"]')) return;
      const scope = markReadScope(useEntriesStore.getState());
      if (!scope) return;
      event.preventDefault();
      const feeds = useFeedsStore.getState();
      if (scope.kind === 'feed') void feeds.markFeedAsRead(scope.feedId);
      else if (scope.kind === 'folder') void feeds.markCategoryAsRead(scope.categoryId);
      else void useEntriesStore.getState().markAllAsRead();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

/** Esc ends the picking; Ctrl/Cmd+A picks every story of the list while it has focus. */
function useSelectionKeys() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (closestOf(event.target, 'input, textarea, select, [contenteditable="true"], [role="menu"], [role="dialog"]')) return;
      const picks = useSelectionStore.getState();
      if (event.key === 'Escape' && picks.selectedIds.size > 0) {
        // Captured first, so the same Esc does not also close the open story.
        event.stopPropagation();
        picks.clear();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' && closestOf(event.target, '[data-testid="story-list"]')) {
        event.preventDefault();
        picks.selectAll(useEntriesStore.getState().getFilteredEntries().map((e) => e.id));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);
}

/** Switching to another view drops the selection: its rows are no longer on screen. */
function useClearSelectionOnViewChange() {
  const scope = useEntriesStore((s) => `${s.status}|${s.feedId}|${s.categoryId}|${s.starred}|${s.mediaType}|${s.searchQuery}`);
  useEffect(() => {
    useSelectionStore.getState().clear();
  }, [scope]);
}

export function MenusHost() {
  const open = useMenusStore((s) => s.open);
  const closeMenu = useMenusStore((s) => s.closeMenu);
  const editFeed = useMenusStore((s) => s.editFeed);
  // Both hooks run every render: `a() || b()` would skip one when the first is true, and the hook order changes on a resize.
  const isMobile = useIsMobile();
  const handheld = isMobile;
  // On the desktop shell a feed's settings open in the side panel; the phone's is a sheet.
  useEffect(() => {
    if (editFeed && !handheld) {
      openFeedPanel(editFeed);
      useMenusStore.getState().requestEditFeed(null);
    }
  }, [editFeed, handheld]);
  useMarkViewReadShortcut();
  useClearSelectionOnViewChange();
  useSelectionKeys();

  return (
    <>
      {open?.kind === 'entry' ? <EntryContextMenu key={open.entry.id} entry={open.entry} orderedIds={open.orderedIds} x={open.x} y={open.y} restoreFocus={open.restoreFocus} onClose={closeMenu} /> : null}
      {open?.kind === 'feed' ? <FeedContextMenu key={open.feed.id} feed={open.feed} x={open.x} y={open.y} restoreFocus={open.restoreFocus} onClose={closeMenu} /> : null}
      {open?.kind === 'folder' ? <FolderContextMenu key={open.category.id} category={open.category} x={open.x} y={open.y} restoreFocus={open.restoreFocus} onClose={closeMenu} /> : null}
      {open?.kind === 'view' ? <ViewContextMenu key={open.view.id} view={open.view} x={open.x} y={open.y} restoreFocus={open.restoreFocus} onClose={closeMenu} /> : null}
      <RenameViewDialog />
      <UnfollowFeedDialog />
      <RenameFolderDialog />
      <DeleteFolderDialog />
      <MuteRuleDialog />
      <PhoneSheet open={editFeed !== null && handheld} onClose={() => useMenusStore.getState().requestEditFeed(null)} label="Feed settings">
        {editFeed ? <FeedPanel key={editFeed.id} feedId={editFeed.id} onClose={() => useMenusStore.getState().requestEditFeed(null)} /> : null}
      </PhoneSheet>
    </>
  );
}
