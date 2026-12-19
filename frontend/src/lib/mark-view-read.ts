/**
 * @file mark-view-read.ts
 * @description What ⇧A ("mark this view read") marks. Only an article list has stories to mark: the feed on screen, else the folder, else the stories the list has loaded (All feeds, Unread, Starred, a search). Today is the bound edition, Listen and Watch hold episodes and videos, Books, Manage feeds and Read later are not article lists (Read later offers no Mark all read, as in the docked bar): there ⇧A does nothing, so it never falls through to whatever stories the entries store still holds from another view.
 * Pure, so the rule is tested apart from the key binding.
 * Used by: components/ui/MenusHost (the ⇧A binding), components/shell/mobile/PhoneShell (the ⋮ sheet's Mark all read).
 */

/** The view's part of the entries store this rule reads. */
export interface MarkReadView {
  mediaType: string;
  feedId: string | null;
  categoryId: string | null;
}

export type MarkReadScope =
  | { kind: 'feed'; feedId: string }
  | { kind: 'folder'; categoryId: string }
  | { kind: 'loaded' }
  | null;

/** The article views: the Feeds section's lists (mediaType 'all'). */
export function isArticleList(view: Pick<MarkReadView, 'mediaType'>): boolean {
  return view.mediaType === 'all';
}

export function markReadScope(view: MarkReadView): MarkReadScope {
  if (!isArticleList(view)) return null;
  if (view.feedId) return { kind: 'feed', feedId: view.feedId };
  if (view.categoryId) return { kind: 'folder', categoryId: view.categoryId };
  return { kind: 'loaded' };
}
