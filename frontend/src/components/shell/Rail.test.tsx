/**
 * @file Rail.test.tsx
 * @description The rail reads mark, Search, sections, and its foot is the app switcher, Settings, account last, with no divider after Search. The suite apps list, router hooks and pane are stubbed.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Rail } from './Rail';

vi.mock('@/api/client', () => ({ api: { getSuiteApps: () => Promise.resolve({ apps: [{ id: 'drift', name: 'Drift', url: 'https://drift.test' }] }) } }));
vi.mock('./usePane', () => ({ usePane: () => ({ docked: true, forced: false, none: false, open: false, toggle: vi.fn(), hover: {} }) }));
vi.mock('@/components/settings/useSettingsRoute', () => ({
  useOpenSettings: () => vi.fn(),
  useSettingsRoute: () => ({ open: false }),
}));

describe('Rail', () => {
  it('puts the app switcher, Settings and the account last, in that order', async () => {
    render(<Rail section="today" onSelectView={vi.fn()} onOpenSearch={vi.fn()} />);
    const rail = screen.getByTestId('rail');
    const sync = await waitFor(() => screen.getByTestId('app-switcher'));
    const settings = screen.getByRole('link', { name: /settings/i });
    const account = screen.getByRole('button', { name: /^Account/ });
    const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(sync, settings)).toBe(true);
    expect(follows(settings, account)).toBe(true);
    const buttons = Array.from(rail.querySelectorAll('button, a'));
    expect(buttons[buttons.length - 1]).toBe(account);
  });

  it('has no divider after Search', () => {
    render(<Rail section="today" onSelectView={vi.fn()} onOpenSearch={vi.fn()} />);
    expect(screen.getByTestId('rail').querySelector('[role="separator"], .lh-rail-divider')).toBeNull();
  });
});
