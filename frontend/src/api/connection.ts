/**
 * @file connection.ts
 * @description Pure helpers for "which server am I talking to": the host to show, a health probe with a timeout, and plain-language sign-in errors.
 * Used by: the auth store, useServerConnection (the sign-in chip and address link).
 */
export type ProbeResult = 'ok' | 'failed';

export const PROBE_TIMEOUT_MS = 6000;

/** The host to show for a configured server URL; same-origin installs (no URL) show where the page was loaded from. */
export function serverHost(configuredUrl: string, fallbackHost: string): string {
  if (!configuredUrl) return fallbackHost;
  try {
    return new URL(configuredUrl).host;
  } catch {
    return configuredUrl;
  }
}

/** What GET /health told us: whether it answered, and the server's version when it said one. */
export interface ProbeDetails {
  result: ProbeResult;
  version: string;
}

/** Does GET /health answer on this server ('' = same origin), and which version is it? Never throws; aborts after the timeout or when `signal` fires. */
export async function probeServerDetails(
  serverUrl: string,
  { signal, timeoutMs = PROBE_TIMEOUT_MS, fetchImpl = fetch }: { signal?: AbortSignal; timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<ProbeDetails> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const url = serverUrl ? `${serverUrl}/health` : '/health';
  try {
    const response = await fetchImpl(url, { method: 'GET', cache: 'no-store', signal: combined });
    if (!response.ok) return { result: 'failed', version: '' };
    // The version is only for the sign-in chip: a body that is not JSON still counts as an answer.
    const body: unknown = await Promise.resolve().then(() => response.json()).catch(() => null);
    const version = body && typeof body === 'object' && 'version' in body && typeof body.version === 'string' ? body.version : '';
    return { result: 'ok', version };
  } catch {
    return { result: 'failed', version: '' };
  }
}

/** Does GET /health answer on this server ('' = same origin)? Never throws. */
export async function probeServer(serverUrl: string, options: Parameters<typeof probeServerDetails>[1] = {}): Promise<ProbeResult> {
  return (await probeServerDetails(serverUrl, options)).result;
}


/** Sign-in failure copy: a wrong password and an unreachable server read differently; anything else keeps its own message. */
export function describeLoginError(error: unknown, host: string, reachable: boolean): string {
  const message = error instanceof Error ? error.message : '';
  if (/\b401\b/.test(message)) return "That e-mail and password didn't work.";
  const refused = /^API Error 403: (.+)$/.exec(message);
  if (refused) return refused[1];
  if (!reachable || error instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(message)) return `Can't reach ${host}.`;
  return message || 'Failed to authenticate';
}
