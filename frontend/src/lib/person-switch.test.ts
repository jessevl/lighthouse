import { describe, expect, it } from 'vitest';
import { KEYS } from './storage-keys';
import { adoptPerson, PERSONAL_KEYS } from './person-switch';

function deps() {
  const m = new Map<string, string>([[KEYS.feeds, '{}'], [KEYS.syncQueue, '[1]'], [KEYS.settings, '{"theme":"dark"}'], [KEYS.deviceId, 'dev']]);
  const deleted: string[] = [];
  return { m, deleted, d: { storage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }, deleteCache: async (n: string) => void deleted.push(n) } };
}

describe('adoptPerson', () => {
  it('keeps everything for the first person and for the same person', async () => {
    const { m, d } = deps();
    expect(await adoptPerson('u1', d)).toBe(false);
    expect(await adoptPerson('u1', d)).toBe(false);
    expect(m.get(KEYS.feeds)).toBe('{}');
    expect(m.get(KEYS.lastPerson)).toBe('u1');
  });

  it('clears the last person\'s things, not the device\'s, when someone else signs in', async () => {
    const { m, deleted, d } = deps();
    await adoptPerson('u1', d);
    expect(await adoptPerson('u2', d)).toBe(true);
    expect(m.has(KEYS.feeds)).toBe(false);
    expect(m.has(KEYS.syncQueue)).toBe(false);
    expect(m.get(KEYS.settings)).toBe('{"theme":"dark"}');
    expect(m.get(KEYS.deviceId)).toBe('dev');
    expect(m.get(KEYS.lastPerson)).toBe('u2');
    expect(deleted).toContain('lighthouse-offline');
  });

  it('never lists a device-wide key', () => {
    for (const k of [KEYS.auth, KEYS.authToken, KEYS.settings, KEYS.connection, KEYS.deviceId, KEYS.lastPerson]) expect(PERSONAL_KEYS).not.toContain(k);
  });
});
