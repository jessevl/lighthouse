/**
 * @file away.ts
 * @description When the person was last here, for "While you were away": after three days or more away, Today offers
 * an AI digest of what they missed (Compass, on demand). The time is read once per app start (the visit before this
 * one) and the store then says "seen now"; the offer is gone once its digest was opened, or for good on this device
 * for that absence. Stored per device in KEYS.aiDigest.
 * Used by: hooks/useAway, components/edition/AwayCard, TodayMore.
 */
import { KEYS } from './storage-keys';

/** Away this long or longer earns the digest. */
export const AWAY_MS = 3 * 24 * 3_600_000;

interface AwayRecord {
  /** Epoch ms of the last app start. */
  seen: number;
  /** The start of an absence whose digest was offered and not yet opened: a reload keeps offering it. */
  pending?: number;
}

function read(): AwayRecord | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEYS.aiDigest) ?? 'null') as Partial<AwayRecord> | null;
    if (!raw || typeof raw.seen !== 'number') return null;
    return { seen: raw.seen, ...(typeof raw.pending === 'number' ? { pending: raw.pending } : {}) };
  } catch {
    return null;
  }
}

function write(r: AwayRecord): void {
  try {
    localStorage.setItem(KEYS.aiDigest, JSON.stringify(r));
  } catch {
    /* storage full or off: the offer simply does not come */
  }
}

let captured: { from: number | null } | null = null;

/** The start of the absence this visit ended (epoch ms), or null when the person was here within three days. */
export function awayFrom(now = Date.now()): number | null {
  if (!captured) {
    const before = read();
    const from = before?.pending ?? (before && now - before.seen >= AWAY_MS ? before.seen : null);
    captured = { from };
    write({ seen: now, ...(from !== null ? { pending: from } : {}) });
  }
  return captured.from;
}

/** The digest for this absence was opened: do not offer it again. */
export function markAwayHandled(): void {
  if (captured) captured = { from: null };
  write({ seen: read()?.seen ?? Date.now() });
}

/** Whole days away, as the pill says it (three at least: less is not an absence). */
export function awayDays(from: number, now = Date.now()): number {
  return Math.max(3, Math.floor((now - from) / (24 * 3_600_000)));
}

/** Tests: forget what this app start read. */
export function resetAway(): void {
  captured = null;
}
