/**
 * @file ViewSheet.test.tsx
 * @description The phone's More sheet ends with the other installed suite apps, and draws no list when Yard knows of none. The API and the settings hooks are stubbed.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSuiteApps } from '@frameer/shell/suiteApps';
import { ViewSheet } from './ViewSheet';

const suite = vi.hoisted(() => ({ apps: [] as unknown[] }));
vi.mock('@/api/client', () => ({ api: { getSuiteApps: () => Promise.resolve({ apps: suite.apps }) } }));
vi.mock('@tanstack/react-router', () => ({ useRouter: () => ({ history: { push: vi.fn(), flush: vi.fn(), subscribe: () => () => undefined, location: { pathname: '/' } } }) }));
vi.mock('@/components/shell/useOfflineToggle', () => ({ useOfflineToggle: () => ({ offline: false, toggle: vi.fn() }) }));

const sheet = () => render(<ViewSheet open onClose={vi.fn()} listing={false} onOpenSettings={vi.fn()} onSelectView={vi.fn()} />);

describe('ViewSheet suite apps', () => {
  beforeEach(() => resetSuiteApps());

  it('lists the other suite apps at the end of More', async () => {
    suite.apps = [{ id: 'drift', url: 'https://drift.test' }];
    sheet();
    expect((await screen.findByTestId('suite-apps-drift')).getAttribute('href')).toBe('https://drift.test');
  });

  it('draws nothing without another app', async () => {
    suite.apps = [];
    sheet();
    await screen.findByText('Settings');
    expect(screen.queryByTestId('suite-apps-list')).toBeNull();
  });
});
