/**
 * @file bookDesk.test.ts
 * @description The bookcase's geometry: shelf boards span exactly between the side panels, every book of every slot count (none, a few, the whole goal, a goal beyond 24) stands inside its shelf's gap, depth and slot, a tipped book stays inside the case's front edge, and the glow helper fades to nothing inside the canvas.
 */
import { describe, expect, it, vi } from 'vitest';
import { MAX_SLOTS, ONE_SHELF_MAX, slotsFor } from '@/lib/pictures/bookDesk';
import { softGlow } from '../draw';
import { BOOK, CASE, TIP_MAX, caseGeometry, slotBox } from './bookDesk';

const GOALS = [0, 1, 3, 12, 13, 24, 48];

describe('caseGeometry', () => {
  it('keeps one shelf up to 12 slots and two beyond', () => {
    expect(caseGeometry(ONE_SHELF_MAX).rows).toBe(1);
    expect(caseGeometry(ONE_SHELF_MAX + 1).rows).toBe(2);
    expect(caseGeometry(MAX_SLOTS).perRow).toBe(12);
  });

  it('puts the boards between the side panels and the slots inside the boards', () => {
    for (const goal of GOALS) {
      const g = caseGeometry(slotsFor(goal).slots);
      expect(g.ix0).toBeCloseTo(CASE.x0 + CASE.t);
      expect(g.ix1).toBeCloseTo(CASE.x1 - CASE.t);
      expect(g.ix0 + g.slot * g.perRow).toBeLessThanOrEqual(g.ix1);
    }
  });

  it('stacks the shelves without touching: each floor is a gap and a board above the last, the top is the last gap', () => {
    const g = caseGeometry(24);
    expect(g.floors).toHaveLength(2);
    expect(g.floors[1]).toBeCloseTo((g.floors[0] ?? 0) + g.gap + CASE.bt);
    expect(g.top).toBeCloseTo((g.floors[1] ?? 0) + g.gap);
  });
});

describe('slotBox', () => {
  it('stands every book inside its slot, under the board above it, on its own shelf', () => {
    for (const goal of GOALS) {
      const { slots } = slotsFor(goal);
      const g = caseGeometry(slots);
      for (let i = 0; i < slots; i++) {
        const b = slotBox(g, i);
        const row = Math.floor(i / g.perRow);
        const col = i % g.perRow;
        expect(b.x).toBeGreaterThanOrEqual(g.ix0 + col * g.slot);
        expect(b.x + b.w).toBeLessThanOrEqual(g.ix0 + (col + 1) * g.slot);
        expect(b.z).toBeCloseTo(g.floors[row] ?? NaN);
        expect(b.z + b.h).toBeLessThanOrEqual((g.floors[row] ?? 0) + g.gap);
        expect(b.h).toBeGreaterThan(0.15);
      }
    }
  });

  it('keeps a book, even leaning, inside the front edge of the case', () => {
    expect(CASE.y0 + BOOK.inset).toBeGreaterThan(CASE.y0);
    expect(CASE.y0 + BOOK.inset + BOOK.d + TIP_MAX).toBeLessThanOrEqual(CASE.y0 + CASE.d + 1e-9);
  });

  it('leaves a book at the shelf end clear of the near panel', () => {
    const g = caseGeometry(12);
    const last = slotBox(g, 11);
    expect(last.x + last.w).toBeLessThan(g.ix1 - 0.05);
  });
});

describe('softGlow', () => {
  const fake = () => {
    const calls: string[] = [];
    const stops: number[] = [];
    const g = { addColorStop: (offset: number) => void stops.push(offset) };
    const c = {
      createRadialGradient: vi.fn((_x: number, _y: number, _r0: number, _x1: number, _y1: number, r1: number) => {
        calls.push(`radius ${r1}`);
        return g;
      }),
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
      beginPath: () => calls.push('beginPath'),
      arc: () => calls.push('arc'),
      clip: () => calls.push('clip'),
      fillRect: () => calls.push('fillRect'),
      fillStyle: '',
    };
    return { c: c as unknown as CanvasRenderingContext2D, calls, stops };
  };

  it('clips the fill to a circle so no square edge can show', () => {
    const { c, calls } = fake();
    softGlow(c, 100, 100, 40, 300, 200, '255,200,150', 0.5);
    expect(calls.indexOf('clip')).toBeGreaterThan(calls.indexOf('arc'));
    expect(calls.indexOf('fillRect')).toBeGreaterThan(calls.indexOf('clip'));
  });

  it('cuts its radius to the room before the canvas edge, so the glow fades out before it is cut off', () => {
    const { c, calls } = fake();
    softGlow(c, 100, 30, 48, 300, 200, '255,200,150', 0.5);
    expect(calls).toContain('radius 30');
  });

  it('eases out to nothing at its rim', () => {
    const { c, stops } = fake();
    softGlow(c, 100, 100, 40, 300, 200, '255,200,150', 0.5);
    expect(stops[0]).toBe(0);
    expect(stops[stops.length - 1]).toBe(1);
    expect(stops.length).toBeGreaterThan(3);
  });
});
