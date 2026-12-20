import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '@/types/api';

vi.mock('@/api/client', () => ({
  api: {
    getQueue: vi.fn(async () => []),
    addToQueue: vi.fn(),
    removeFromQueue: vi.fn(async () => undefined),
    setMediaState: vi.fn(async () => undefined),
    getMediaSummary: vi.fn(async () => ({ listen: { new: 0, up_next: 0 }, watch: { new: 0, watch_later: 0, left_out: { shorts: 0, live: 0 } }, last_sweep: null })),
    putEntryProgress: vi.fn(async () => undefined),
    getFeedMedia: vi.fn(async () => {
      throw new Error('offline');
    }),
    getEntryChapters: vi.fn(async () => []),
  },
}));

import { api } from '@/api/client';
import { registerEngine } from '@/lib/player/api';
import { resetController } from '@/lib/player/controller';
import { resetLocalCache } from '@/lib/player/local';
import { usePlayerStore } from '@/lib/player/store';
import { useMediaStore } from '@/stores/media';
import { useTTSStore } from '@/stores/tts';
import { useAiStore } from '@/stores/ai';
import type { AiStatus } from '@/types/api';
import { queueEntries } from './listen-queue';

function entry(id: string, content = `<p>Story ${id} is here.</p>`): Entry {
  return { id, title: `Story ${id}`, content, reading_time: 3, feed_id: '1' } as unknown as Entry;
}

let seq = 0;
const load = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  seq = 0;
  localStorage.clear();
  resetLocalCache();
  resetController();
  useMediaStore.setState({ upNext: [], watchLater: [] });
  vi.mocked(api.addToQueue).mockImplementation(async (b) => ({ id: String(++seq + 100), queue: b.queue, kind: b.kind, entry_id: b.entry_id ?? null, ref: '', title: b.title ?? '', position: 1, added_at: 0, entry: null }));
  registerEngine({ kind: 'story', load, play: vi.fn(), pause: vi.fn(), seek: vi.fn(), setRate: vi.fn(), stop: vi.fn() });
  // The computer voice is there: Compass offers it.
  useAiStore.setState({ status: { can: { voice: true }, show: {}, voices: [{ id: 'en-alba', name: 'Alba', lang: 'en-GB', gender: 'female' }], voice_by_lang: { en: 'en-alba' }, languages: ['en'], hidden: [], models: {}, configured: true } as unknown as AiStatus });
  useTTSStore.setState({ currentEntry: null, chunks: [], generationStatus: 'idle' });
});

const waiting = () => useMediaStore.getState().upNext.map((i) => i.entry_id);

describe('queueEntries', () => {
  it('adds the stories to Up next in order and starts the first when nothing is loaded', () => {
    const n = queueEntries([entry('1'), entry('2'), entry('3')]);
    expect(n).toBe(3);
    expect(waiting()).toEqual(['1', '2', '3']);
    expect(usePlayerStore.getState().item?.entry_id).toBe('1');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('puts the stories after what already waits, and starts nothing while something is loaded', () => {
    queueEntries([entry('9')]);
    load.mockClear();
    const n = queueEntries([entry('1'), entry('2')]);
    expect(n).toBe(2);
    expect(waiting()).toEqual(['9', '1', '2']);
    expect(load).not.toHaveBeenCalled();
  });

  it('skips duplicates, the story that is loaded and stories already waiting', () => {
    queueEntries([entry('1'), entry('2')]);
    const n = queueEntries([entry('1'), entry('2'), entry('3'), entry('3'), entry('4')]);
    expect(n).toBe(2);
    expect(waiting()).toEqual(['1', '2', '3', '4']);
    expect(usePlayerStore.getState().item?.entry_id).toBe('1');
  });

  it('leaves out stories with nothing to say', () => {
    expect(queueEntries([entry('5', '<img src="x.png">')])).toBe(0);
    expect(waiting()).toEqual([]);
  });
});
