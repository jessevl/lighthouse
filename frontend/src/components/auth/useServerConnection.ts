/**
 * @file useServerConnection.ts
 * @description The sign-in server's state (the chip and the change-address link): which server the form will use, whether /health answers, and the change-in-place flow. A valid, reachable address is stored; a bad one is shown as not connected and never stored.
 * Used by: ServerAddress, AuthShell, LoginForm, ClaimForm.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getConfiguredServerUrl, setStoredServerUrl } from '@/api/base-url';
import { probeServerDetails, serverHost } from '@/api/connection';
import { parseServerInput, type ServerState } from './serverStatus';

export interface ServerConnection {
  /** The address sign-in will use; '' is this origin. */
  serverUrl: string;
  host: string;
  state: ServerState;
  /** The server's version from /health, '' until it answered or when it did not say. */
  version: string;
  /** Why the last edit was not accepted. */
  error: string | null;
  /** Apply a typed address. Resolves true when it was accepted (the edit can close). */
  change: (raw: string) => Promise<boolean>;
  clearError: () => void;
}

export function useServerConnection(): ServerConnection {
  const [serverUrl, setServerUrl] = useState(() => getConfiguredServerUrl());
  const [state, setState] = useState<ServerState>('checking');
  const [version, setVersion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const changing = useRef<AbortController | null>(null);

  // Probe on mount and whenever the address changes.
  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a probe effect: the status reads 'checking' as soon as the address changes
    setState('checking');
    setVersion('');
    probeServerDetails(serverUrl, { signal: controller.signal }).then(({ result, version: answered }) => {
      if (controller.signal.aborted) return;
      setState(result === 'ok' ? 'ok' : 'failed');
      setVersion(answered);
    });
    return () => controller.abort();
  }, [serverUrl]);

  useEffect(() => () => changing.current?.abort(), []);

  const change = useCallback(async (raw: string): Promise<boolean> => {
    const parsed = parseServerInput(raw);
    if ('error' in parsed) {
      setError(parsed.error);
      return false;
    }
    setError(null);
    if (parsed.url === serverUrl) return true;

    changing.current?.abort();
    const controller = new AbortController();
    changing.current = controller;
    setState('checking');
    const { result, version: answered } = await probeServerDetails(parsed.url, { signal: controller.signal });
    if (controller.signal.aborted) return false;

    if (result !== 'ok') {
      // Show what the form would now use, but keep it out of storage.
      setServerUrl(parsed.url);
      setState('failed');
      setError(`Can't reach ${serverHost(parsed.url, window.location.host)}. Check the address and try again.`);
      return false;
    }
    setStoredServerUrl(parsed.url);
    setServerUrl(parsed.url);
    setVersion(answered);
    setState('ok');
    return true;
  }, [serverUrl]);

  return {
    serverUrl,
    host: serverHost(serverUrl, typeof window === 'undefined' ? '' : window.location.host),
    state,
    version,
    error,
    change,
    clearError: () => setError(null),
  };
}
