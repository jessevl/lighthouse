/**
 * @file view-scope.ts
 * @description Which remembered view the entries filter is (scope key), the Layout x Open stories it resolves to, and its Arrange (a front page or a plain list, lib/arrange; not a choice).
 * All feeds, a folder and a feed are always a front page; Read later, Search and Today are always plain.
 * `resolveView` and `resolveArrange` are pure; `useResolvedView` is a selector over the filter and settings, so there is no store field to go stale.
 * Used by: useViewNavigation, DockedBar, ViewSheet, DesktopShell, routes/_app.
 */
import { useEntriesStore } from '@/stores/entries';
import { useSettingsStore, type Arrange, type ListLayout, type OpenStories, type ViewChoice } from '@/stores/settings';

export interface ScopeFilter {
  feedId?: string | null;
  categoryId?: string | null;
  starred?: boolean;
  mediaType?: string;
  viewId?: string | null;
}

/** The key a view's layout choice is stored under: one per section, `feed:<id>` and `category:<id>` for a feed or folder, `view:<id>` for a saved view, and `home` for All feeds. */
export function scopeKeyOf({ mediaType, starred, feedId, categoryId, viewId }: ScopeFilter): string {
  if (viewId) return `view:${viewId}`;
  if (mediaType === 'today') return 'today';
  if (mediaType === 'books') return 'books';
  if (mediaType === 'listen') return 'listen';
  if (mediaType === 'watch') return 'watch';
  if (mediaType === 'feeds') return 'feeds';
  // Read later is the starred flag; the two are one scope.
  if (mediaType === 'readlater' || starred) return 'readlater';
  if (feedId) return `feed:${feedId}`;
  if (categoryId) return `category:${categoryId}`;
  return 'home';
}

export interface ViewDefaults {
  defaultViewMode: ListLayout;
  defaultOpenMode: OpenStories;
}

/** The stored choice or the defaults. Audio is always a List and video always Cards (the dormant media views). */
export function resolveView(scope: string, viewsByScope: Record<string, ViewChoice>, defaults: ViewDefaults): ViewChoice {
  const stored = viewsByScope[scope];
  const base: ViewChoice = stored ?? {
    layout: scope === 'video' ? 'cards' : scope === 'audio' ? 'list' : defaults.defaultViewMode,
    open: defaults.defaultOpenMode,
  };
  if (scope === 'audio') return { ...base, layout: 'list' };
  if (scope === 'video') return { ...base, layout: 'cards' };
  return base;
}

/** All feeds, a folder or a feed: the views that can be arranged as a front page. */
export function isFrontScope(scope: string): boolean {
  return scope === 'home' || scope.startsWith('feed:') || scope.startsWith('category:');
}

/** The view's Arrange: All feeds, a folder and a feed are always a front page; every other view is a plain list. */
export function resolveArrange(scope: string): Arrange {
  return isFrontScope(scope) ? 'front' : 'plain';
}

/** Arrange of one scope (kept as a hook so the list and the route ask the same way). */
export function useResolvedArrange(scope: string): Arrange {
  return resolveArrange(scope);
}

/** The scope key of the current filter. */
export function useViewScope(): string {
  const feedId = useEntriesStore((s) => s.feedId);
  const categoryId = useEntriesStore((s) => s.categoryId);
  const starred = useEntriesStore((s) => s.starred);
  const mediaType = useEntriesStore((s) => s.mediaType);
  const viewId = useEntriesStore((s) => s.viewId);
  return scopeKeyOf({ feedId, categoryId, starred, mediaType, viewId });
}

/** Layout and Open stories of one scope, resolved from settings in the same render. */
export function useResolvedView(scope: string): ViewChoice {
  const viewsByScope = useSettingsStore((s) => s.viewsByScope);
  const defaultViewMode = useSettingsStore((s) => s.defaultViewMode);
  const defaultOpenMode = useSettingsStore((s) => s.defaultOpenMode);
  return resolveView(scope, viewsByScope, { defaultViewMode, defaultOpenMode });
}
