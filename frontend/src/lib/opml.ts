/**
 * @file opml.ts
 * @description Import and export of the followed feeds as an OPML file, shared by the Subscribe dialog (OPML file kind) and the Feeds view bar ("Import or export"). Exports are named `lighthouse-feeds-<date>.opml`.
 * An import from Listen or Watch passes `kind` so every feed in the file becomes a show or a channel; from anywhere else they are articles in the file's folders.
 * Used by: SubscribeDialog, FeedsBar.
 */
import { api } from '@/api/client';
import { useFeedsStore } from '@/stores/feeds';
import type { Arrival, FeedKind } from '@/types/api';

export interface OpmlImportResult {
  /** The server's summary, e.g. "Imported 12 feeds". */
  message: string;
  /** The number of feeds the server says it imported, when it said. */
  count: number | null;
}

export function opmlFilename(now: Date = new Date()): string {
  return `lighthouse-feeds-${now.toISOString().split('T')[0]}.opml`;
}

/** Download every followed feed as an OPML file. */
export async function exportOpml(): Promise<void> {
  const xml = await api.exportOPML();
  const url = URL.createObjectURL(new Blob([xml], { type: 'text/xml' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = opmlFilename();
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Send an OPML file to the server, then reload the feeds and folders it created. */
export async function importOpmlFile(file: File, options: { kind?: FeedKind; arrival?: Arrival } = {}): Promise<OpmlImportResult> {
  const { message } = await api.importOPML(await file.text(), options);
  const feeds = useFeedsStore.getState();
  await Promise.all([feeds.fetchFeeds(), feeds.fetchCategories(), feeds.fetchCounters()]);
  const match = /(\d+)/.exec(message ?? '');
  return { message: message ?? '', count: match ? Number(match[1]) : null };
}
