import { beforeEach, describe, expect, it } from 'vitest';
import { paneMode } from '@frameer/shell';
import { isReaderOpen, paneOptions } from './usePane';
import { useShellStore } from '@/stores/shell';

/** Lighthouse's pane rules, run through Frameer's decision (`paneMode`, tested in Frameer). */
const mode = (state: { compact?: boolean; collapsed?: boolean; readerOpen?: boolean; today?: boolean; settings?: boolean }) => {
  const { compact = false, collapsed = false, readerOpen = false, today = false, settings = false } = state;
  return paneMode({ compact, collapsed, ...paneOptions({ readerOpen, today, settings }) });
};

describe('the pane rules', () => {
  it('docks on a wide window with no story open', () => {
    expect(mode({})).toEqual({ docked: true, floating: false, forced: false, none: false });
  });
  it('floats when collapsed, but not forced', () => {
    expect(mode({ collapsed: true })).toEqual({ docked: false, floating: true, forced: false, none: false });
  });
  it('tucks away while a story is open, and in a compact window', () => {
    expect(mode({ readerOpen: true })).toMatchObject({ docked: false, floating: true, forced: true });
    expect(mode({ compact: true })).toMatchObject({ docked: false, floating: true, forced: true });
  });
  it('has no pane at all on Today (not docked, not floating), so its stage never changes size', () => {
    expect(mode({ today: true })).toEqual({ docked: false, floating: false, forced: true, none: true });
  });
  it('docks the Settings pane over Today and over an open story, which wait under it', () => {
    expect(mode({ today: true, settings: true })).toEqual({ docked: true, floating: false, forced: false, none: false });
    expect(mode({ readerOpen: true, settings: true })).toEqual({ docked: true, floating: false, forced: false, none: false });
  });
  it('keeps the Settings pane minimised, or floating in a compact window, like any pane', () => {
    expect(mode({ collapsed: true, settings: true })).toEqual({ docked: false, floating: true, forced: false, none: false });
    expect(mode({ compact: true, readerOpen: true, today: true, settings: true })).toEqual({ docked: false, floating: true, forced: true, none: false });
  });
});

describe('isReaderOpen', () => {
  it('counts an open story in every layout', () => {
    expect(isReaderOpen({ hasSelected: true, mediaType: 'all' })).toBe(true);
    expect(isReaderOpen({ hasSelected: true, mediaType: 'readlater' })).toBe(true);
  });
  it('counts a story opened from Today, which always opens full screen', () => {
    expect(isReaderOpen({ hasSelected: true, mediaType: 'today' })).toBe(true);
    expect(isReaderOpen({ hasSelected: false, mediaType: 'today' })).toBe(false);
  });
  it('is closed with no story, and for the shelves', () => {
    expect(isReaderOpen({ hasSelected: false, mediaType: 'all' })).toBe(false);
    expect(isReaderOpen({ hasSelected: true, mediaType: 'books' })).toBe(false);
  });
});

describe('the floating pane in the shell store', () => {
  beforeEach(() => useShellStore.setState({ paneCollapsed: false, floatingOpen: false, floatingHover: false }));

  it('collapses and restores the docked pane, and opens and closes the floating one', () => {
    useShellStore.getState().togglePane();
    expect(useShellStore.getState().paneCollapsed).toBe(true);
    useShellStore.getState().togglePane();
    expect(useShellStore.getState().paneCollapsed).toBe(false);
    useShellStore.getState().toggleFloating();
    expect(useShellStore.getState().floatingOpen).toBe(true);
    expect(useShellStore.getState().paneCollapsed).toBe(false);
  });

  it('closes the floating pane when the pointer leaves, however it opened', () => {
    useShellStore.getState().openPaneOnHover();
    expect(useShellStore.getState().floatingHover).toBe(true);
    useShellStore.getState().closePaneOnLeave();
    expect(useShellStore.getState().floatingOpen).toBe(false);
    useShellStore.getState().toggleFloating();
    expect(useShellStore.getState().floatingHover).toBe(false);
    useShellStore.getState().closePaneOnLeave(); // opened by the shortcut: leaving closes it too
    expect(useShellStore.getState().floatingOpen).toBe(false);
  });
});
