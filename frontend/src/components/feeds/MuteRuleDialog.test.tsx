/**
 * @file MuteRuleDialog.test.tsx
 * @description The Hide stories button answers on the click itself: "Saving..." and disabled are on screen before the request has answered.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/mute-rules', () => ({
  isBrokenRegex: () => false,
  suggestWords: () => [],
  saveVideoMute: vi.fn(),
  saveMuteRule: vi.fn(() => new Promise(() => undefined)),
}));

import { MuteRuleDialog } from './MuteRuleDialog';
import { useMenusStore } from '@/stores/menus';

describe('MuteRuleDialog', () => {
  it('shows the pending state synchronously on Hide stories, before the request answers', () => {
    act(() => useMenusStore.getState().requestMute({ pattern: 'sponsor' }));
    render(<MuteRuleDialog />);
    const button = screen.getByRole('button', { name: 'Hide stories' });
    fireEvent.click(button);
    const pending = screen.getByRole('button', { name: 'Saving...' }) as HTMLButtonElement;
    expect(pending.disabled).toBe(true);
  });
});
