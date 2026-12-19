/**
 * @file enclosure.ts
 * @description Which file of an episode to play or save: the first audio enclosure, else the first one.
 * Used by: lib/player/audioEngine, lib/player/downloads.
 */
import type { Entry } from '@/types/api';

export function pickEnclosure(entry: Pick<Entry, 'enclosures'> | null): NonNullable<Entry['enclosures']>[number] | null {
  const list = entry?.enclosures ?? [];
  return list.find((e) => e.mime_type?.startsWith('audio')) ?? list[0] ?? null;
}
