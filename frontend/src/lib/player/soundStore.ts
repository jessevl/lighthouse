/**
 * @file soundStore.ts
 * @description What the sound options are doing for the loaded episode, and what trim silence has saved: whether they run ('off', 'on'), or cannot ('unavailable': the host sends no CORS headers and the episode is not downloaded, so plain playback is kept), the seconds saved on this episode and in all. The totals are kept on this device (lib/player/local) at most every 10 s. Engines write here; the menus read.
 * Used by: lib/player/audioEngine, lib/player/effects, components/player/SpeedSleepMenus, components/settings.
 */
import { create } from 'zustand';
import { MAX_SAVED_EPISODES, readLocal, writeLocal } from './local';

export type SoundStatus = 'off' | 'on' | 'unavailable';

interface SoundState {
  status: SoundStatus;
  /** The loaded episode's entry id. */
  entryId: string | null;
  /** Seconds saved on the loaded episode, ever. */
  episode: number;
  /** Seconds saved on everything. */
  total: number;
}

export const useSoundStore = create<SoundState>(() => ({ status: 'off', entryId: null, episode: 0, total: readLocal().saved?.total ?? 0 }));

let pending = 0;
let lastWrite = 0;
const WRITE_EVERY_MS = 10_000;

export function setSoundStatus(status: SoundStatus): void {
  if (useSoundStore.getState().status !== status) useSoundStore.setState({ status });
}

/** The episode now loaded (its saving so far comes from the device). */
export function setSoundEpisode(entryId: string | null): void {
  flushSaved();
  useSoundStore.setState({ entryId, episode: entryId ? (readLocal().saved?.byEntry[entryId] ?? 0) : 0 });
}

/** Adds seconds trim silence saved to the loaded episode and the total. */
export function addSaved(seconds: number): void {
  if (!(seconds > 0)) return;
  const s = useSoundStore.getState();
  useSoundStore.setState({ episode: s.episode + seconds, total: s.total + seconds });
  pending += seconds;
  if (Date.now() - lastWrite >= WRITE_EVERY_MS) flushSaved();
}

/** Writes what was saved since the last write. */
export function flushSaved(): void {
  if (pending <= 0) return;
  const s = useSoundStore.getState();
  const saved = readLocal().saved ?? { total: 0, byEntry: {} };
  const byEntry = { ...saved.byEntry };
  if (s.entryId) byEntry[s.entryId] = s.episode;
  const ids = Object.keys(byEntry);
  const keep = ids.length > MAX_SAVED_EPISODES ? ids.slice(-MAX_SAVED_EPISODES) : ids;
  writeLocal({ saved: { total: s.total, byEntry: Object.fromEntries(keep.map((id) => [id, byEntry[id]])) } });
  pending = 0;
  lastWrite = Date.now();
}
