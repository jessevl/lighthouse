/**
 * @file ReadLaterBar.tsx
 * @description The Read later view's action in the docked bar: "Listen to all · N min" queues the kept stories in the player. Shown from two stories on.
 * Used by: routes/_app.tsx (through the bar's actions slot).
 */
import { useEntriesStore } from '@/stores/entries';
import { useTTSStore } from '@/stores/tts';
import { useAiCan } from '@/stores/ai';
import { listenMinutes } from '@/lib/listen-time';
import { queueEntries } from '@/lib/listen-queue';
import { LineIcon } from '@/icons/LineIcon';

export function ReadLaterBarActions() {
  const entries = useEntriesStore((s) => s.entries);
  const speed = useTTSStore((s) => s.speed);
  const canListen = useAiCan('voice');
  if (entries.length < 2 || !canListen) return null;
  const minutes = entries.reduce((sum, entry) => sum + (entry.reading_time > 0 ? listenMinutes(entry.reading_time, speed) : 0), 0);
  return (
    <button type="button" className="lh-tool" onClick={() => queueEntries(entries)} data-testid="listen-all">
      <LineIcon name="listen" size={18} />
      Listen to all{minutes > 0 ? ` · ${minutes} min` : ''}
    </button>
  );
}
