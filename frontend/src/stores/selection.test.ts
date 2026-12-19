import { beforeEach, describe, expect, it } from 'vitest';
import { useSelectionStore } from './selection';
import { idsAbove, readLaterPlan, unreadIdsOf } from '@/lib/entry-actions';
import type { Entry } from '@/types/api';

const order = ['10', '11', '12', '13', '14', '15'];
const ids = () => [...useSelectionStore.getState().selectedIds].sort((a, b) => Number(a) - Number(b));
const entry = (id: string, over: Partial<Entry> = {}) => ({ id, status: 'unread', starred: false, ...over }) as Entry;

describe('selection store', () => {
  beforeEach(() => useSelectionStore.getState().clear());

  it('toggles one story and remembers the anchor', () => {
    const s = useSelectionStore.getState();
    s.toggle('11');
    s.toggle('13');
    expect(ids()).toEqual(['11', '13']);
    expect(useSelectionStore.getState().anchorId).toBe('13');
    useSelectionStore.getState().toggle('13');
    expect(ids()).toEqual(['11']);
  });

  it('selects a range from the anchor in either direction', () => {
    useSelectionStore.getState().toggle('11');
    useSelectionStore.getState().selectRange('13', order);
    expect(ids()).toEqual(['11', '12', '13']);
    useSelectionStore.getState().clear();
    useSelectionStore.getState().toggle('14');
    useSelectionStore.getState().selectRange('12', order);
    expect(ids()).toEqual(['12', '13', '14']);
  });

  it('picks only the target when there is no anchor', () => {
    useSelectionStore.getState().selectRange('12', order);
    expect(ids()).toEqual(['12']);
  });

  it('selects all and clears', () => {
    useSelectionStore.getState().selectAll(order);
    expect(ids()).toEqual(order);
    useSelectionStore.getState().clear();
    expect(ids()).toEqual([]);
    expect(useSelectionStore.getState().anchorId).toBeNull();
  });
});

describe('entry action helpers', () => {
  it('finds the rows above a row in list order', () => {
    expect(idsAbove(order, '13')).toEqual(['10', '11', '12']);
    expect(idsAbove(order, '10')).toEqual([]);
    expect(idsAbove(order, '99')).toEqual([]);
  });

  it('keeps only the unread of the wanted ids', () => {
    const entries = [entry('1'), entry('2', { status: 'read' }), entry('3')];
    expect(unreadIdsOf(entries, ['1', '2'])).toEqual(['1']);
  });

  it('plans a bulk Read later: keep the ones not kept, or remove all when all are kept', () => {
    const entries = [entry('1'), entry('2'), entry('3')];
    const kept = new Set(['1']);
    const mixed = readLaterPlan(entries, ['1', '2', '3'], kept);
    expect(mixed.keeping).toBe(true);
    expect(mixed.targets.map((e) => e.id)).toEqual(['2', '3']);
    const all = readLaterPlan(entries, ['1'], kept);
    expect(all.keeping).toBe(false);
    expect(all.targets.map((e) => e.id)).toEqual(['1']);
    expect(readLaterPlan(entries, [], kept)).toEqual({ targets: [], keeping: false });
  });
});
