/**
 * @file BooksSection.tsx
 * @description Settings › Books: the library in numbers (books and their size, finished, kept on this device), the Books module for everyone on the server (admins; a server setting saved as it changes, after which the modules are read again since the tabs change), Lights out (the time an open book asks you to stop, until 05:00; this device) and the OPDS catalog: a row that opens to the address that lets KOReader and other reading apps browse and download the library, with Copy and New address (the old one stops working, after a confirmation).
 * Used by: SettingsPage (Books).
 */
import { useCallback, useEffect, useState } from 'react';
import { FIELD, Group, Note, ROW_BUTTON, Row, StatTile, StatTiles, StatsGroup, SwitchRow } from '@frameer/settings';
import { api } from '@/api/client';
import { useSettingsStore } from '@/stores/settings';
import { useModulesStore } from '@/stores/modules';
import { useIsAdmin } from '@/stores/auth';
import { getOfflineStats } from '@/lib/offline/blob-cache';
import { SectionTitle } from '../ui';
import { asBool, useServerSettings } from '../useServerSettings';
import { formatBytes, useServerStats } from './parts';

function Opds() {
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    let live = true;
    api.getOpdsToken().then((r) => live && setAddress(window.location.origin + r.path)).catch(() => live && setNote('Could not load the address'));
    return () => {
      live = false;
    };
  }, []);
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(address);
      setNote('Copied');
    } catch {
      setNote('Select the address and copy it');
    }
  }, [address]);
  const renew = useCallback(async () => {
    if (!window.confirm('Make a new address? The old one stops working, so reading apps that use it need the new one.')) return;
    try {
      const r = await api.rotateOpdsToken();
      setAddress(window.location.origin + r.path);
      setNote('New address ready');
    } catch {
      setNote('Could not make a new address');
    }
  }, []);
  return (
    <Group title="Other reading apps" foot="Anyone with the address can read your library; make a new one if it leaks.">
      <Row line="link" label="OPDS catalog" hint="For KOReader and other apps that speak OPDS" value={address ? 'Ready' : '…'} testId="opds">
        <label htmlFor="opds-address" className="block text-[12.5px] font-medium text-[var(--ink-2)]">
          Add this address as a catalog
        </label>
        <input id="opds-address" type="text" readOnly className={FIELD} data-testid="opds-address" value={address} onFocus={(e) => e.currentTarget.select()} />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span role="status" aria-live="polite" className="mr-auto text-[12.5px] text-[var(--ink-2)]">
            {note}
          </span>
          <button type="button" className={ROW_BUTTON} onClick={() => void renew()} disabled={!address}>
            New address
          </button>
          <button type="button" className={ROW_BUTTON} onClick={() => void copy()} disabled={!address}>
            Copy address
          </button>
        </div>
      </Row>
    </Group>
  );
}

export default function BooksSection() {
  // Turning the module on or off changes which tabs exist, so the modules store reloads after each save.
  const server = useServerSettings(() => void useModulesStore.getState().fetchModules());
  const isAdmin = useIsAdmin();
  const lightsOutTime = useSettingsStore((s) => s.lightsOutTime);
  const setLightsOutTime = useSettingsStore((s) => s.setLightsOutTime);
  const library = useServerStats().stats?.library;
  const [offline] = useState(() => getOfflineStats().byType['book'] ?? { count: 0, bytes: 0 });

  return (
    <>
      <SectionTitle title="Books" status={server.status} onRetry={server.retry} />
      {server.loadError ? <Note role="alert">{server.loadError}</Note> : null}

      {library ? (
        <StatsGroup title="Your library" testId="books-stats">
          <StatTiles label="Your library in numbers">
            <StatTile line="books" label="Books" value={library.books.toLocaleString()} hint={formatBytes(library.books_bytes)} testId="stat-books" />
            <StatTile line="check" label="Finished" value={library.books_finished.toLocaleString()} hint={library.books > 0 ? `${Math.round((library.books_finished / library.books) * 100)}% of the library` : 'None yet'} />
            <StatTile line="device" label="On this device" value={offline.count.toLocaleString()} hint={offline.count > 0 ? formatBytes(offline.bytes) : 'None kept offline'} />
          </StatTiles>
        </StatsGroup>
      ) : null}

      {isAdmin ? (
        <Group foot="Each person has their own library.">
          <SwitchRow
            line="books"
            label="Books"
            hint="The Books module, for everyone on this server"
            on={asBool(server.get('modules.books.enabled', true), true)}
            onChange={(v) => server.set('modules.books.enabled', v, true)}
            disabled={!server.loaded}
          />
        </Group>
      ) : null}

      <Group title="Reading books">
        <Row
          line="lights"
          label="Lights out"
          hint={lightsOutTime ? `An open book asks you to stop from ${lightsOutTime} until 05:00` : 'Off. Set a time to be asked to stop'}
          control={
            <span className="flex flex-none items-center gap-2">
              <input type="time" className={`${FIELD} w-[7.5rem]`} aria-label="Lights out time" value={lightsOutTime ?? ''} onChange={(e) => setLightsOutTime(e.target.value || null)} />
              {lightsOutTime ? (
                <button type="button" className={ROW_BUTTON} onClick={() => setLightsOutTime(null)}>
                  Off
                </button>
              ) : null}
            </span>
          }
        />
      </Group>

      <Opds />
    </>
  );
}
