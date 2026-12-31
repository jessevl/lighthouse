import { describe, expect, it } from 'vitest';
import { fitSlot, maxLinesOf, maxPxOf, ROLE_FIT, wrapLines } from './fit';
import type { SlotRole } from './types';

const ROLES = Object.keys(ROLE_FIT) as SlotRole[];

describe('wrapLines', () => {
  it('counts one line for a short title', () => {
    expect(wrapLines('Short', 300, 20)).toBe(1);
  });
  it('breaks at spaces', () => {
    // 20 px * 0.55 = 11 px a character, 100 px = 9 characters a line.
    expect(wrapLines('aaaa bbbb cccc', 100, 20)).toBe(2);
  });
  it('breaks a word longer than a line', () => {
    expect(wrapLines('x'.repeat(30), 110, 20)).toBe(3);
  });
  it('is zero for no text', () => {
    expect(wrapLines('   ', 100, 20)).toBe(0);
  });
});

describe('fitSlot', () => {
  const title = 'The last lighthouse keepers and the coast that still needs them';
  it('takes the largest size in the role range that fits', () => {
    const big = fitSlot({ widthPx: 900, heightPx: 600, title, role: 'lead' });
    expect(big.ok).toBe(true);
    expect(big.titlePx).toBe(ROLE_FIT.lead.max);
    const small = fitSlot({ widthPx: 300, heightPx: 300, title, role: 'lead' });
    expect(small.ok).toBe(true);
    expect(small.titlePx).toBeLessThan(big.titlePx);
  });
  it('never goes below the role minimum', () => {
    const r = fitSlot({ widthPx: 120, heightPx: 40, title, role: 'side' });
    expect(r.ok).toBe(false);
    expect(r.titlePx).toBe(ROLE_FIT.side.min);
  });
  it('rejects a title instead of clamping it', () => {
    const r = fitSlot({ widthPx: 160, heightPx: 60, title, role: 'item' });
    expect(r.ok).toBe(false);
  });
  it('gives the dek the lines that are left, else none', () => {
    const dek = 'A few sentences that say what the story is about and why it is worth the time it takes to read it today.';
    const roomy = fitSlot({ widthPx: 500, heightPx: 400, title: 'Short title', dek, role: 'lead' });
    expect(roomy.dekLines).toBeGreaterThan(0);
    expect(roomy.dekLines).toBeLessThanOrEqual(ROLE_FIT.lead.maxDekLines);
    const tight = fitSlot({ widthPx: 500, heightPx: 20, title: 'Short title', dek, role: 'lead' });
    expect(tight.ok).toBe(false);
    const noRoom = fitSlot({ widthPx: 500, heightPx: Math.ceil(24 * 1.05) + 2, title: 'Short', dek, role: 'lead' });
    expect(noRoom.ok).toBe(true);
    expect(noRoom.dekLines).toBe(0);
  });
  it('gives roles without a dek none', () => {
    expect(fitSlot({ widthPx: 500, heightPx: 400, title: 'Short', dek: 'Some words here.', role: 'item' }).dekLines).toBe(0);
  });
  it('is not ok in an empty box', () => {
    expect(fitSlot({ widthPx: 0, heightPx: 100, title, role: 'tile' }).ok).toBe(false);
  });
  it('never returns ok with more title lines than the role allows, or more height than the box', () => {
    let seed = 1;
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const words = ['the', 'lighthouse', 'keepers', 'quiet', 'comeback', 'of', 'a', 'map', 'electric', 'ferry', 'typography', 'markets'];
    for (let i = 0; i < 600; i++) {
      const role = ROLES[Math.floor(next() * ROLES.length)];
      const text = Array.from({ length: 1 + Math.floor(next() * 18) }, () => words[Math.floor(next() * words.length)]).join(' ');
      const widthPx = 60 + Math.floor(next() * 800);
      const heightPx = 20 + Math.floor(next() * 600);
      const r = fitSlot({ widthPx, heightPx, title: text, dek: text, role });
      if (!r.ok) continue;
      expect(r.titleLines).toBeLessThanOrEqual(ROLE_FIT[role].maxLines);
      expect(r.titlePx).toBeGreaterThanOrEqual(ROLE_FIT[role].min);
      expect(r.titlePx).toBeLessThanOrEqual(ROLE_FIT[role].max);
      expect(r.titleLines * r.titlePx * 1.05).toBeLessThanOrEqual(heightPx + 1e-6);
      expect(r.dekLines).toBeLessThanOrEqual(ROLE_FIT[role].maxDekLines);
    }
  });
});

describe('the phone caps', () => {
  it('keeps headlines small on the phone and lets a half-width card take a fifth line', () => {
    expect(maxPxOf('lead', true)).toBe(24);
    expect(maxPxOf('lead', false)).toBe(ROLE_FIT.lead.max);
    expect(maxPxOf('item', true)).toBe(14.5);
    expect(maxLinesOf('tile', true)).toBe(5);
    expect(maxLinesOf('tile', false)).toBe(ROLE_FIT.tile.maxLines);
  });
  it('fits a title in up to maxLines lines', () => {
    const title = 'myQ revises terms of service after seeking irrevocable rights to users footage';
    const input = { widthPx: 150, heightPx: 400, title, role: 'tile' as const, maxPx: 14 };
    expect(fitSlot(input).ok).toBe(false);
    const five = fitSlot({ ...input, maxLines: 5 });
    expect(five.ok).toBe(true);
    expect(five.titleLines).toBe(5);
  });
});
