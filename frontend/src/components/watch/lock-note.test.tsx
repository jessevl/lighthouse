import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { KEYS } from '@/lib/storage-keys';
import { useLockNote } from './useLockNote';

describe('the lock note', () => {
  beforeEach(() => localStorage.clear());
  it('shows once per device: the declared key is set the first time and the note stays away after', () => {
    const first = renderHook(() => useLockNote(true));
    expect(first.result.current[0]).toBe(true);
    expect(localStorage.getItem(KEYS.videoLockNote)).toBe('1');
    first.unmount();
    const second = renderHook(() => useLockNote(true));
    expect(second.result.current[0]).toBe(false);
  });
  it('is for the phone only', () => {
    const { result } = renderHook(() => useLockNote(false));
    expect(result.current[0]).toBe(false);
    expect(localStorage.getItem(KEYS.videoLockNote)).toBeNull();
  });
});
