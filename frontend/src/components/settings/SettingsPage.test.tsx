/**
 * @file SettingsPage.test.tsx
 * @description Settings as a section of the shell, under a real router: the pane lists the pages as links under their groups (You, Library, Connections and server) with the current one marked, and its search lists the matching settings instead; a row goes to its page's URL; the stage names the page in the bar's crumb (alone while the pane docks, after Settings when it does not) and in its frame; the phone's `/settings` is the list of pages; a page's save status lands in the page's status slot.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SettingsPane } from './SettingsNav';
import { SettingsPhoneScreen, SettingsStage } from './SettingsPage';
import { SectionTitle, SettingsStatusSlot } from './ui';
import { useSettingsRoute } from './useSettingsRoute';

vi.mock('@/components/shell/SyncStatus', () => ({ BarSync: () => null, SyncStatus: () => null }));

function Shell() {
  const settings = useSettingsRoute();
  return (
    <>
      <SettingsPane />
      {settings.section ? <SettingsStage section={settings.section} /> : null}
    </>
  );
}

function PhoneShell() {
  const settings = useSettingsRoute();
  return <SettingsPhoneScreen section={settings.section} />;
}

function renderAt(path: string, component: () => React.ReactNode = Shell) {
  const root = createRootRoute({ component });
  const routes = [
    createRoute({ getParentRoute: () => root, path: '/' }),
    createRoute({ getParentRoute: () => root, path: '/settings/' }),
    createRoute({ getParentRoute: () => root, path: '/settings/$section' }),
  ];
  const router = createRouter({ routeTree: root.addChildren(routes), history: createMemoryHistory({ initialEntries: [path] }) });
  render(<RouterProvider router={router} />);
  return router;
}

describe('Settings in the shell', () => {
  it('lists the pages as links under their groups, the current one marked', async () => {
    renderAt('/settings/appearance');
    const pane = await screen.findByRole('navigation', { name: 'Settings sections' });
    expect(within(pane).getByRole('heading', { name: 'Settings', level: 2 })).toBeTruthy();
    expect(within(pane).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['You', 'Library', 'Connections and server']);
    const appearance = within(pane).getByRole('link', { name: 'Appearance' });
    expect(appearance.getAttribute('href')).toBe('/settings/appearance');
    expect(appearance.getAttribute('aria-current')).toBe('page');
    expect(within(pane).getByRole('link', { name: 'Listen and Watch' }).getAttribute('href')).toBe('/settings/listen-watch');
    expect(within(pane).getByRole('link', { name: 'Reading' }).getAttribute('aria-current')).toBeNull();
    // People is for admins; this person is not one.
    expect(within(pane).queryByRole('link', { name: 'People' })).toBeNull();
  });

  it('leaves Settings out of the crumb while the pane docks: its heading row says it', async () => {
    renderAt('/settings/appearance', () => <SettingsStage section="appearance" paneDocked />);
    const crumbs = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(crumbs.textContent).toBe('Appearance');
    expect(within(crumbs).getByText('Appearance').getAttribute('aria-current')).toBe('page');
  });

  it('names the page in the bar’s crumb and in its frame', async () => {
    renderAt('/settings/appearance');
    const crumbs = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(crumbs.textContent).toBe('SettingsAppearance');
    expect(within(crumbs).getByText('Appearance').getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('heading', { name: 'Appearance', level: 1 })).toBeTruthy();
    expect(screen.getByText('Theme, e-ink and how lists look, on this device.')).toBeTruthy();
    // The page itself, with no Save button and no close button.
    expect(screen.getByTestId('appearance-settings')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Save|Close/ })).toBeNull();
  });

  it('goes to a page’s own URL from its row', async () => {
    const router = renderAt('/settings/appearance');
    const pane = await screen.findByRole('navigation', { name: 'Settings sections' });
    fireEvent.click(within(pane).getByRole('link', { name: 'Listen and Watch' }));
    expect(await screen.findByRole('heading', { name: 'Listen and Watch', level: 1 })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/settings/listen-watch');
    expect(within(pane).getByRole('link', { name: 'Listen and Watch' }).getAttribute('aria-current')).toBe('page');
  });

  it('lists the matching settings while you search, and Escape brings the pages back', async () => {
    const router = renderAt('/settings/appearance');
    const pane = await screen.findByRole('navigation', { name: 'Settings sections' });
    const search = within(pane).getByRole('searchbox', { name: 'Search settings' });

    fireEvent.change(search, { target: { value: 'opml' } });
    expect(within(pane).getAllByRole('link').map((a) => a.textContent)).toEqual(['Your feeds as OPML · Feeds']);

    fireEvent.change(search, { target: { value: 'zebra' } });
    expect(within(pane).queryAllByRole('link')).toHaveLength(0);
    expect(within(pane).getByText(/No settings match “zebra”/)).toBeTruthy();

    fireEvent.change(search, { target: { value: 'sponsors' } });
    fireEvent.click(within(pane).getByRole('link', { name: /Skipped in Watch/ }));
    expect(await screen.findByRole('heading', { name: 'Listen and Watch', level: 1 })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/settings/listen-watch');

    fireEvent.change(search, { target: { value: 'dark' } });
    fireEvent.keyDown(search, { key: 'Escape' });
    expect((search as HTMLInputElement).value).toBe('');
    expect(within(pane).getAllByRole('link')).toHaveLength(10);
  });

  it('is the list of pages at /settings on a phone, and a page under the phone header', async () => {
    renderAt('/settings', PhoneShell);
    const list = await screen.findByRole('navigation', { name: 'Settings sections' });
    expect(within(list).getByRole('searchbox', { name: 'Search settings' })).toBeTruthy();
    expect(within(list).getByRole('link', { name: /Storage/ }).getAttribute('href')).toBe('/settings/storage');
    fireEvent.click(within(list).getByRole('link', { name: /Speech/ }));
    expect(await screen.findByTestId('speech-settings')).toBeTruthy();
    expect(screen.getByTestId('settings-status')).toBeTruthy();
  });
});

describe('SectionTitle', () => {
  it('puts the save status in the page’s slot and draws no title of its own', () => {
    const slot = document.createElement('span');
    document.body.appendChild(slot);
    const { container } = render(
      <SettingsStatusSlot.Provider value={slot}>
        <SectionTitle title="Reading" status="saved" onRetry={() => undefined} />
      </SettingsStatusSlot.Provider>,
    );
    expect(slot.textContent).toBe('Saved');
    expect(container.textContent).toBe('');
    expect(screen.queryByRole('heading', { name: 'Reading' })).toBeNull();
    slot.remove();
  });

  it('draws nothing for a section without server settings', () => {
    const slot = document.createElement('span');
    render(
      <SettingsStatusSlot.Provider value={slot}>
        <SectionTitle title="Appearance" />
      </SettingsStatusSlot.Provider>,
    );
    expect(slot.textContent).toBe('');
  });
});
