/**
 * @file suite.ts
 * @description The two public calls of Yard's suite accounts (Yard's docs/api/suite-accounts.md): whether this server is managed by Yard, and exchanging the token Yard signed for Lighthouse's own session. Plain fetches on the page's own origin; nobody is signed in yet. The answer of the second is PocketBase's sign-in answer, the same as a password's.
 * Used by: LoginForm (the Continue with Yard button), SuiteCallback.
 */
import { buildBackendUrl } from './base-url';
import type { SuiteInfo } from '@/lib/suite-flow';

/** Is this server managed by Yard? Anything unreadable counts as standalone, so the password form always works. */
export async function fetchSuiteInfo(fetchImpl: typeof fetch = fetch): Promise<SuiteInfo> {
  try {
    const res = await fetchImpl(buildBackendUrl('/api/suite/info'), { cache: 'no-store' });
    if (!res.ok) return { managed: false };
    const body: unknown = await res.json();
    if (body && typeof body === 'object' && 'managed' in body && body.managed === true && 'yardUrl' in body && typeof body.yardUrl === 'string' && body.yardUrl && 'clientId' in body && typeof body.clientId === 'string') {
      return { managed: true, yardUrl: body.yardUrl, clientId: body.clientId, public: 'public' in body && body.public === true };
    }
  } catch {
    /* unreachable: standalone */
  }
  return { managed: false };
}

export type SuiteSignInResult = { kind: 'ok'; email: string; token: string } | { kind: 'refused'; message: string } | { kind: 'error' };

/** Post the id token and the nonce. 401 and 403 carry the server's plain message ("You don't have access to Lighthouse. Ask your Yard admin."). */
export async function suiteSignIn(idToken: string, nonce: string, fetchImpl: typeof fetch = fetch): Promise<SuiteSignInResult> {
  try {
    const res = await fetchImpl(buildBackendUrl('/api/suite/signin'), {
      method: 'POST',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken, nonce }),
    });
    const body = (await res.json().catch(() => null)) as { token?: string; record?: { email?: string }; message?: string } | null;
    if (res.ok && body?.token) return { kind: 'ok', token: body.token, email: body.record?.email ?? '' };
    if (res.status === 403) return { kind: 'refused', message: body?.message || 'You don’t have access to Lighthouse. Ask your Yard admin.' };
    if (res.status === 400 || res.status === 401) return { kind: 'refused', message: 'This sign-in did not work. Try again.' };
    return { kind: 'error' };
  } catch {
    return { kind: 'error' };
  }
}
