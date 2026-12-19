/**
 * @file triage.test.ts
 * @description Unread only is remembered per view: toggling writes the view's scope, and a view opens as it was left.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEntriesStore } from '@/stores/entries';
import { useSettingsStore } from '@/stores/settings';
import { statusForScope, toggleUnreadOnly } from './triage';

describe('unread only per view', () => {
  beforeEach(() => {
    useSettingsStore.setState({ unreadByScope: {} });
  });

  it('opens a view as it was left, and only that view', () => {
    const setFilter = vi.fn();
    useEntriesStore.setState({ status: 'all', feedId: null, categoryId: 'c1', starred: false, mediaType: 'all', viewId: null, setFilter });
    toggleUnreadOnly();
    expect(setFilter).toHaveBeenCalledWith({ status: 'unread' });
    expect(statusForScope('category:c1', 'all')).toBe('unread');
    expect(statusForScope('category:c2', 'all')).toBe('all');
    expect(statusForScope('home', 'all')).toBe('all');
  });

  it('clears the choice when toggled back, and never applies to Read later', () => {
    useSettingsStore.setState({ unreadByScope: { home: true, readlater: true } });
    expect(statusForScope('home', 'all')).toBe('unread');
    expect(statusForScope('readlater', 'readlater')).toBe('all');
    const setFilter = vi.fn();
    useEntriesStore.setState({ status: 'unread', feedId: null, categoryId: null, starred: false, mediaType: 'all', viewId: null, setFilter });
    toggleUnreadOnly();
    expect(setFilter).toHaveBeenCalledWith({ status: 'all' });
    expect(useSettingsStore.getState().unreadByScope.home).toBeUndefined();
  });
});
