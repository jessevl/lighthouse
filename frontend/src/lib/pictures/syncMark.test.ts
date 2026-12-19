import { describe, expect, it } from 'vitest';
import { syncMarkOf, syncMarkText, type SyncFacts } from './syncMark';

const calm: SyncFacts = { offline: false, fetching: false, flushing: false, waiting: 0, error: false, hour: 12 };

describe('syncMarkOf', () => {
  it('rests as idle by day and night at night', () => {
    expect(syncMarkOf(calm)).toBe('idle');
    expect(syncMarkOf({ ...calm, hour: 2 })).toBe('night');
    expect(syncMarkOf({ ...calm, hour: 23.5 })).toBe('night');
  });

  it('fetches while feeds load or the queue is sent', () => {
    expect(syncMarkOf({ ...calm, fetching: true })).toBe('fetch');
    expect(syncMarkOf({ ...calm, flushing: true })).toBe('fetch');
  });

  it('shows an error, then waiting read marks', () => {
    expect(syncMarkOf({ ...calm, error: true })).toBe('error');
    expect(syncMarkOf({ ...calm, waiting: 3 })).toBe('waiting');
  });

  it('keeps the order: offline, fetch, error, waiting, night', () => {
    const all: SyncFacts = { offline: true, fetching: true, flushing: true, waiting: 2, error: true, hour: 1 };
    expect(syncMarkOf(all)).toBe('offline');
    expect(syncMarkOf({ ...all, offline: false })).toBe('fetch');
    expect(syncMarkOf({ ...all, offline: false, fetching: false, flushing: false })).toBe('error');
    expect(syncMarkOf({ ...all, offline: false, fetching: false, flushing: false, error: false })).toBe('waiting');
    expect(syncMarkOf({ ...all, offline: false, fetching: false, flushing: false, error: false, waiting: 0 })).toBe('night');
  });
});

describe('syncMarkText', () => {
  const o = { feedCount: 18, waiting: 3, updatedAt: new Date(2026, 9, 30, 14, 2).getTime() };
  it('says each state in words', () => {
    expect(syncMarkText('idle', o)).toBe('Up to date · updated 14:02');
    expect(syncMarkText('night', o)).toBe('Up to date · updated 14:02');
    expect(syncMarkText('idle', { ...o, updatedAt: null })).toBe('Up to date');
    expect(syncMarkText('fetch', o)).toBe('Fetching 18 feeds');
    expect(syncMarkText('fetch', { ...o, feedCount: 1 })).toBe('Fetching 1 feed');
    expect(syncMarkText('fetch', { ...o, feedCount: 0 })).toBe('Fetching');
    expect(syncMarkText('waiting', o)).toBe('3 read marks waiting to go up');
    expect(syncMarkText('waiting', { ...o, waiting: 1 })).toBe('1 read mark waiting to go up');
    expect(syncMarkText('offline', o)).toBe('Offline');
    expect(syncMarkText('error', o)).toBe('Could not fetch feeds');
  });
});
