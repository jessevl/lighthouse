/**
 * @file transcript.ts
 * @description An episode's transcript on the player's side: the pure rules (which line is current, which lines match a search, whether the lines can be followed and tapped to seek) and a small hook that fetches it once per episode and keeps it for the session. An episode without a `podcast:transcript` link never asks.
 * Used by: components/player/TranscriptPanel, components/player/NowPlaying, components/player/NowPlayingSheet.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import { api } from '@/api/client';
import type { Entry, TranscriptSegment } from '@/types/api';

/** Whether the episode carries a transcript link (the only thing that makes the Transcript tab appear). */
export function hasTranscript(entry: Pick<Entry, 'media_meta'> | null | undefined): boolean {
  return !!entry?.media_meta?.transcript_url;
}

/** Whether the lines carry times (an HTML transcript often does not): only then are they followed and tapped to seek. */
export function isTimed(segments: readonly TranscriptSegment[]): boolean {
  return segments.some((s) => s.t >= 0);
}

/** The index of the line being spoken at `position` (-1 before the first). Lines must be sorted by time; untimed lines are skipped. */
export function activeLine(segments: readonly TranscriptSegment[], position: number): number {
  let lo = 0;
  let hi = segments.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (segments[mid].t >= 0 && segments[mid].t <= position + 0.25) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** The indexes of the lines that contain every word of `query` (case and accents ignored). An empty query matches nothing. */
export function matchLines(segments: readonly TranscriptSegment[], query: string): number[] {
  const words = fold(query).split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const out: number[] = [];
  segments.forEach((s, i) => {
    const text = fold(`${s.speaker ?? ''} ${s.text}`);
    if (words.every((w) => text.includes(w))) out.push(i);
  });
  return out;
}

function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export type TranscriptState = { status: 'idle' | 'loading' | 'ready' | 'failed'; segments: TranscriptSegment[] };

const IDLE: TranscriptState = { status: 'idle', segments: [] };
const LOADING: TranscriptState = { status: 'loading', segments: [] };

/** Transcripts fetched this session, by entry id. */
const useTranscripts = create<Record<string, TranscriptState>>(() => ({}));

function load(id: string): void {
  if (useTranscripts.getState()[id]) return;
  useTranscripts.setState({ [id]: LOADING });
  api
    .getEntryTranscript(id)
    .then((segments) => useTranscripts.setState({ [id]: { status: 'ready', segments } }))
    .catch(() => useTranscripts.setState({ [id]: { status: 'failed', segments: [] } }));
}

/** The transcript of an episode: asked for once, kept for the session. Loading shows as soon as it is asked; no link never asks. */
export function useTranscript(entry: Entry | null): TranscriptState {
  const id = entry && hasTranscript(entry) ? entry.id : null;
  const state = useTranscripts((s) => (id ? s[id] : undefined));
  useEffect(() => {
    if (id) load(id);
  }, [id]);
  return id ? (state ?? LOADING) : IDLE;
}
