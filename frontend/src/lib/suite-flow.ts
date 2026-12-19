/**
 * @file suite-flow.ts
 * @description The browser's half of signing in with Yard (Yard's docs/api/suite-accounts.md): make `state` and `nonce`, keep them with the path to come back to in sessionStorage, build Yard's /authorize address, and on the way back read the token from the fragment, check the state and say where to land. Pure and storage-injected, so the rules are tested without a page.
 * Used by: api/suite (the calls), components/auth (LoginForm's button, SuiteCallback).
 */
import { SESSION_KEYS } from '@/lib/storage-keys';

export interface SuiteInfoManaged {
  managed: true;
  yardUrl: string;
  clientId: string;
  /** True when the browser reached this server on a public name; `yardUrl` is then Yard's public sign-in address. */
  public: boolean;
}
export type SuiteInfo = { managed: false } | SuiteInfoManaged;

export interface PendingSignIn {
  state: string;
  nonce: string;
  /** The path (with search) to land on after signing in. */
  returnTo: string;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** 16 random bytes as base64url. */
export function randomToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Only a path on this site is a place to return to: never another origin, never `//host`. */
export function safeReturnTo(path: string | null | undefined): string {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return '/';
  if (path.startsWith('/suite/callback') || path.startsWith('/login')) return '/';
  return path;
}

/** Yard's address that starts the sign-in. */
export function authorizeUrl(info: SuiteInfoManaged, pending: PendingSignIn, origin: string): string {
  const q = new URLSearchParams({
    client_id: info.clientId,
    response_type: 'id_token',
    response_mode: 'fragment',
    redirect_uri: `${origin}/suite/callback`,
    scope: 'openid profile email',
    state: pending.state,
    nonce: pending.nonce,
  });
  return `${info.yardUrl.replace(/\/+$/, '')}/authorize?${q.toString().replace(/\+/g, '%20')}`;
}

/** Remember a new sign-in and return Yard's address for it. */
export function beginSuiteSignIn(info: SuiteInfoManaged, returnTo: string, origin: string, store: Store = sessionStorage): string {
  const pending: PendingSignIn = { state: randomToken(), nonce: randomToken(), returnTo: safeReturnTo(returnTo) };
  store.setItem(SESSION_KEYS.suiteSignIn, JSON.stringify(pending));
  return authorizeUrl(info, pending, origin);
}

function readPending(store: Store): PendingSignIn | null {
  try {
    const raw = store.getItem(SESSION_KEYS.suiteSignIn);
    const v: unknown = raw ? JSON.parse(raw) : null;
    if (v && typeof v === 'object' && 'state' in v && 'nonce' in v && typeof v.state === 'string' && typeof v.nonce === 'string') {
      const returnTo = 'returnTo' in v && typeof v.returnTo === 'string' ? v.returnTo : '/';
      return { state: v.state, nonce: v.nonce, returnTo: safeReturnTo(returnTo) };
    }
  } catch {
    /* nothing usable */
  }
  return null;
}

export type CallbackResult =
  | { kind: 'ok'; idToken: string; nonce: string; returnTo: string }
  | { kind: 'wrong-state' }
  | { kind: 'refused'; message: string }
  | { kind: 'nothing' };

export const WRONG_STATE_MESSAGE = 'This sign-in link was not started here. Try again.';

/**
 * Read the fragment Yard sent the browser back with. The pending sign-in is spent either way (one try per start).
 * `error` comes from Yard when it refused to issue a token.
 */
export function readCallback(hash: string, store: Store = sessionStorage): CallbackResult {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const pending = readPending(store);
  store.removeItem(SESSION_KEYS.suiteSignIn);
  const idToken = params.get('id_token');
  const error = params.get('error');
  if (!idToken && !error) return { kind: 'nothing' };
  if (!pending || params.get('state') !== pending.state) return { kind: 'wrong-state' };
  if (!idToken) return { kind: 'refused', message: params.get('error_description') || 'Yard did not sign you in.' };
  return { kind: 'ok', idToken, nonce: pending.nonce, returnTo: pending.returnTo };
}

/** The guard keeps the page a signed-out visit started from, so Continue with Yard can bring the person back to it. */
export function rememberReturn(path: string, store: Store = sessionStorage): void {
  const safe = safeReturnTo(path);
  if (safe === '/') store.removeItem(SESSION_KEYS.signInReturn);
  else store.setItem(SESSION_KEYS.signInReturn, safe);
}

/** The page remembered by `rememberReturn`, or `/`. */
export function recallReturn(store: Store = sessionStorage): string {
  return safeReturnTo(store.getItem(SESSION_KEYS.signInReturn));
}
