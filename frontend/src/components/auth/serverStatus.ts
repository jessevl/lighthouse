/**
 * @file serverStatus.ts
 * @description Pure helpers for the sign-in server: what a typed server address becomes (the chip's words are Frameer's serverStatusLine). Unit tested.
 * Used by: useServerConnection.
 */
import { normalizeServerUrl } from '@/api/base-url';

export type ServerState = 'checking' | 'ok' | 'failed';

/**
 * What a typed server address becomes: empty means this origin, a bare host gets http://,
 * anything else is validated by normalizeServerUrl, whose message is the error. Never throws.
 */
export function parseServerInput(raw: string): { url: string } | { error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { url: '' };
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    return { url: normalizeServerUrl(withScheme) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Enter a valid server address.' };
  }
}
