/**
 * @file listen-queue.ts
 * @description "Listen to all": adds stories to the end of Up next in the order given, skipping the one that is already loaded or waiting and any with nothing to say, and starts the first when the player is idle (nothing loaded). Returns how many stories were added.
 * Used by: the Read later pane, the selection pill, the entry menu, Search.
 */
import type { Entry } from '@/types/api';
import { fullTextOf } from '@/lib/full-text';
import { prepareTextForTTS } from '@/lib/listen-passages';
import { enqueue, togglePlay } from '@/lib/player/api';
import { usePlayerStore } from '@/lib/player/store';
import { useMediaStore } from '@/stores/media';
import { useTTSStore } from '@/stores/tts';
import { canSpeak } from '@/stores/ai';

export function queueEntries(entries: Entry[]): number {
  const tts = useTTSStore.getState();
  const loaded = usePlayerStore.getState().item;
  const idle = loaded === null;
  const waiting = new Set(useMediaStore.getState().upNext.filter((i) => i.kind === 'story' && i.entry_id != null).map((i) => i.entry_id));
  if (loaded?.kind === 'story' && loaded.entry_id != null) waiting.add(loaded.entry_id);
  const seen = new Set<string>();
  let queued = 0;

  for (const entry of entries) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    if (tts.currentEntry?.id === entry.id || waiting.has(entry.id)) continue;
    // Only the computer voice reads stories, and only in the languages it speaks.
    if (!canSpeak(entry, fullTextOf(entry))) continue;
    // The full article when the reader fetched one; when the story starts, Listen fetches it if the feed gave only a preview.
    if (prepareTextForTTS(fullTextOf(entry)).length === 0) continue;
    enqueue('story', entry, 'last');
    queued += 1;
  }
  // Idle: Up next starts from its top (the stories went to the end of it).
  if (idle && queued > 0) {
    togglePlay();
  }
  return queued;
}
