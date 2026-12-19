/**
 * @file back-stack.test.ts
 * @description The back stack against a history that behaves like TanStack's (an `__TSR_index` on every entry, pushes notify at once, `go` lands later): a layer owns an entry and Back closes it; Settings' routes stack real entries above the layers, so a navigation leaves them open, Back closes only those above the entry it lands on, and a layer closed from the UI under a route gives its entry up in place instead of going back across the route.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachBackStack, createBackGroup, resetBackStack, setBackGroupDepth, type BackStackHistory } from './back-stack';

type Entry = { href: string; state: Record<string, unknown> };

function fakeHistory() {
  const entries: Entry[] = [{ href: '/', state: { __TSR_index: 0 } }];
  let index = 0;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());
  const history: BackStackHistory & { readonly index: number; readonly entries: Entry[] } = {
    get location() {
      return entries[index];
    },
    push(path: string, state: Record<string, unknown> = {}) {
      entries.splice(index + 1);
      entries.push({ href: path, state: { ...state, __TSR_index: index + 1 } });
      index += 1;
      notify();
    },
    go(delta: number) {
      setTimeout(() => {
        index = Math.max(0, Math.min(entries.length - 1, index + delta));
        notify();
      }, 0);
    },
    flush() {},
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get index() {
      return index;
    },
    entries,
  };
  return history;
}

/**
 * Lets a `go` land, and the back stack's own steps after it. Each step is a 0 ms timer that starts the next, so this
 * waits hop by hop (timers run in order) rather than for a fixed time, which a loaded test run can outlast.
 */
const settle = async () => {
  for (let hop = 0; hop < 10; hop += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

describe('back stack', () => {
  let history: ReturnType<typeof fakeHistory>;
  beforeEach(() => {
    resetBackStack();
    history = fakeHistory();
    attachBackStack(history);
  });
  afterEach(() => resetBackStack());

  it('gives an open layer an entry, and Back closes it', async () => {
    const onPop = vi.fn();
    const layer = createBackGroup(onPop);
    setBackGroupDepth(layer, 1);
    expect(history.index).toBe(1);
    history.go(-1);
    await settle();
    expect(onPop).toHaveBeenCalledTimes(1);
    expect(history.index).toBe(0);
  });

  it('takes the entry back when the layer closes from the UI', async () => {
    const onPop = vi.fn();
    const layer = createBackGroup(onPop);
    setBackGroupDepth(layer, 1);
    setBackGroupDepth(layer, 0);
    await settle();
    expect(history.index).toBe(0);
    expect(onPop).not.toHaveBeenCalled();
  });

  it('leaves the layers open when a route is pushed over them, and closes them only when Back passes them', async () => {
    const onPop = vi.fn();
    const layer = createBackGroup(onPop);
    setBackGroupDepth(layer, 1);
    history.push('/settings');
    history.push('/settings/reading');
    expect(onPop).not.toHaveBeenCalled();

    history.go(-1); // to /settings
    await settle();
    expect(history.location.href).toBe('/settings');
    expect(onPop).not.toHaveBeenCalled();

    history.go(-1); // to the layer's own entry
    await settle();
    expect(history.index).toBe(1);
    expect(onPop).not.toHaveBeenCalled();

    history.go(-1); // under the layer
    await settle();
    expect(history.index).toBe(0);
    expect(onPop).toHaveBeenCalledTimes(1);
  });

  it('keeps every layer under a route open when Back lands on an earlier route entry', async () => {
    const a = vi.fn();
    const b = vi.fn();
    setBackGroupDepth(createBackGroup(a), 1);
    setBackGroupDepth(createBackGroup(b), 1);
    history.push('/settings');
    history.push('/settings/books');
    history.go(-1);
    await settle();
    expect(history.location.href).toBe('/settings');
    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();
  });

  it('gives a layer up in place when it closes under a route, and Back then steps over its entry', async () => {
    const onPop = vi.fn();
    const layer = createBackGroup(onPop);
    setBackGroupDepth(layer, 1);
    history.push('/settings');
    setBackGroupDepth(layer, 0);
    await settle();
    // Still on Settings: closing the layer did not go back across the route.
    expect(history.location.href).toBe('/settings');

    history.go(-1); // lands on the given-up entry, which is stepped out of
    await settle();
    expect(history.index).toBe(0);
    expect(onPop).not.toHaveBeenCalled();
  });
});
