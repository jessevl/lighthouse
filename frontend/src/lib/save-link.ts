/**
 * @file save-link.ts
 * @description Save a link for later: sends the address to the server (which fetches the page to full text and files it in Read later under the Saved source), says so with Undo, and brings Read later up to date. Also builds the bookmarklet's address. Used by the share sheet, the bookmarklet launch, Add and Settings.
 * Used by: routes/_app.tsx, ShareLinkDialog, SubscribeDialog, FeedsStorageSection.
 */
import { api } from '@/api/client';
import { useEntriesStore } from '@/stores/entries';
import { useReadLaterStore } from '@/stores/readLater';
import { toastUndo, useToastsStore } from '@/stores/toasts';

/** The host of an address without "www.", for messages. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Saves `url` to Read later. Resolves true when it is saved. */
export async function saveLinkForLater(url: string): Promise<boolean> {
  try {
    const entry = await api.saveLink(url);
    void useReadLaterStore.getState().sync();
    if (useEntriesStore.getState().mediaType === 'readlater') void useEntriesStore.getState().fetchEntries(true);
    toastUndo(`Saved ${entry.title && entry.title !== url ? `“${entry.title}”` : hostOf(url)} to Read later`, () => {
      void api.setBookmark(entry.id, false).then(() => {
        void useReadLaterStore.getState().sync();
        if (useEntriesStore.getState().mediaType === 'readlater') void useEntriesStore.getState().fetchEntries(true);
      });
    });
    return true;
  } catch {
    useToastsStore.getState().push({ message: `Could not save ${hostOf(url)}`, durationMs: 4000 });
    return false;
  }
}

/** The bookmarklet: on any page it opens a small Lighthouse window that saves the page's address. */
export function bookmarkletHref(origin: string): string {
  const code = `window.open(${JSON.stringify(`${origin}/?save=`)}+encodeURIComponent(location.href),'lighthouse-save','width=440,height=260')`;
  return `javascript:void(${code})`;
}
