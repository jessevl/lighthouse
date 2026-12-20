/**
 * @file speech-copies.ts
 * @description Stories in Up next go offline with their voice: each spoken passage (MP3 from the server voice) is kept
 * in the offline cache (`CACHES.offline`, keys `/offline/speech/<entry>/<voice>/<n>`), listed under
 * `KEYS.speechCopies`. The server makes the voice ahead in the background (`later`), so fetching a passage here is
 * usually a file read; a passage not made yet is asked with `ahead=1` (Compass does it when it is idle). Copies of a
 * story that left Up next are dropped. The story engine plays a copy before asking the server.
 * Used by: lib/player/downloads (syncDownloads), stores/tts (requestNextPassage).
 */
import { api } from '@/api/client';
import { CACHES, KEYS } from '../storage-keys';

interface CopyRecord {
  voice: string;
  passages: number;
  savedAt: number;
}

/** At most this many stories of Up next are kept with their voice. */
export const MAX_SPOKEN_STORIES = 5;

const keyOf = (entryId: string, voice: string, index: number) => `/offline/speech/${entryId}/${encodeURIComponent(voice)}/${index}`;

function readRecords(): Record<string, CopyRecord> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEYS.speechCopies) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Record<string, CopyRecord>) : {};
  } catch {
    return {};
  }
}

function writeRecords(records: Record<string, CopyRecord>): void {
  try {
    localStorage.setItem(KEYS.speechCopies, JSON.stringify(records));
  } catch {
    // Full: the copies still play; the list is rebuilt at the next sync.
  }
}

async function cache(): Promise<Cache | null> {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(CACHES.offline);
  } catch {
    return null;
  }
}

/** A passage kept on this device, or null. */
export async function speechCopy(entryId: string, index: number, voice: string): Promise<Blob | null> {
  if (!entryId || !voice) return null;
  const c = await cache();
  const hit = await c?.match(keyOf(entryId, voice, index));
  return hit ? hit.blob() : null;
}

/** Whether a story's voice is all on this device. */
export function hasSpeechCopy(entryId: string): boolean {
  return entryId in readRecords();
}

/** Keeps every passage of a story on the device in the person's voice for its language. */
async function saveSpeechCopy(entryId: string): Promise<void> {
  const c = await cache();
  if (!c) return;
  const { passages, voice } = await api.getSpeechPassages(entryId);
  if (!voice) return;
  for (let i = 0; i < passages.length; i++) {
    const key = keyOf(entryId, voice, i);
    if (await c.match(key)) continue;
    const res = await api.authedFetch(`${api.speechUrl(entryId, i, voice)}&ahead=1`);
    if (!res.ok) throw new Error(`speech ${res.status}`);
    await c.put(key, new Response(await res.blob(), { headers: { 'Content-Type': 'audio/mpeg' } }));
  }
  writeRecords({ ...readRecords(), [entryId]: { voice, passages: passages.length, savedAt: Date.now() } });
}

/** Drops the voice of a story from the device. */
export async function removeSpeechCopy(entryId: string): Promise<void> {
  const records = readRecords();
  delete records[entryId];
  writeRecords(records);
  const c = await cache();
  if (!c) return;
  const prefix = `/offline/speech/${entryId}/`;
  for (const req of await c.keys()) {
    if (new URL(req.url).pathname.startsWith(prefix)) await c.delete(req);
  }
}

/**
 * Keeps the first stories of Up next with their voice and drops the rest, also those in a voice the person left. Errors
 * leave a story for the next sync.
 */
export async function syncSpeechCopies(storyIds: string[], voices: string[], allowed: boolean): Promise<void> {
  const wanted = new Set(storyIds.slice(0, MAX_SPOKEN_STORIES));
  for (const [id, rec] of Object.entries(readRecords())) {
    if (!wanted.has(id) || !voices.includes(rec.voice)) await removeSpeechCopy(id);
  }
  if (!allowed || voices.length === 0) return;
  for (const id of wanted) {
    if (hasSpeechCopy(id)) continue;
    try {
      await saveSpeechCopy(id);
    } catch {
      // Compass away or the story gone: tried again at the next sync.
    }
  }
}
