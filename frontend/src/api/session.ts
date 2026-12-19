/**
 * @file session.ts
 * @description The sign-in session: the PocketBase token, where it is kept, when it runs out and how it is renewed. Nothing here ever holds the password; the token alone is stored (KEYS.authToken) in localStorage, or in sessionStorage when the person unchecked "Keep me signed in". Sign-in and renewal are the two PocketBase `users` calls (`auth-with-password`, `auth-refresh`) made with fetch, so no SDK is needed. `authedFetch` is the one way the app sends a request with the token: it renews a token that is about to expire, and on a 401 renews once and sends the request again. A renewal the server refuses ends the session (listeners hear it); a renewal that fails because the network is down keeps the token, so offline reading and the sync queue carry on.
 * Used by: api/client (every /v1 request), stores/auth (sign-in, claim, password change), hooks and components that fetch files with the token.
 */
import { KEYS } from '@/lib/storage-keys';
import { buildBackendUrl } from './base-url';

const COLLECTION = '/api/collections/users';

/** Renew a token that has less than this left. PocketBase user tokens last 14 days by default, so this renews at most about once a day of use. */
export const REFRESH_WINDOW_MS = 24 * 60 * 60 * 1000;

export type RefreshResult = 'ok' | 'rejected' | 'unreachable';

export interface SignInResult {
  token: string;
  /** What PocketBase calls the user: the e-mail address the person signed in with. */
  email: string;
}

type Listener = () => void;

let token: string | null = null;
let loaded = false;
let inflight: Promise<RefreshResult> | null = null;
const expiredListeners = new Set<Listener>();

/** Where the token lives: localStorage ("Keep me signed in", survives the browser) or sessionStorage (gone when the tab or window closes). */
let keep = true;

function readStored(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const kept = localStorage.getItem(KEYS.authToken);
    if (kept) {
      keep = true;
      return kept;
    }
    // A token found only in sessionStorage was started without "Keep me signed in".
    const brief = sessionStorage.getItem(KEYS.authToken);
    if (brief) keep = false;
    return brief || null;
  } catch {
    return null;
  }
}

function load(): void {
  if (loaded) return;
  loaded = true;
  token = readStored();
}

/** The current token, or null when nobody is signed in. */
export function getToken(): string | null {
  load();
  return token;
}

/** Keep this token in memory and in browser storage. `keepSignedIn` picks the storage (localStorage, or sessionStorage so the session ends with the tab); left out, a renewal stays where the session already was. */
export function setToken(next: string, keepSignedIn?: boolean): void {
  if (keepSignedIn === undefined) load();
  else keep = keepSignedIn;
  loaded = true;
  token = next;
  try {
    const [into, other] = keep ? [localStorage, sessionStorage] : [sessionStorage, localStorage];
    other.removeItem(KEYS.authToken);
    into.setItem(KEYS.authToken, next);
  } catch {
    /* private mode: the session lasts until the tab closes */
  }
}

/** Forget the token (sign-out, or a session the server ended). */
export function clearToken(): void {
  loaded = true;
  token = null;
  try {
    localStorage.removeItem(KEYS.authToken);
    sessionStorage.removeItem(KEYS.authToken);
  } catch {
    /* nothing stored */
  }
}

/** Called once when the server ends the session (a renewal was refused). Returns the unsubscribe. */
export function onSessionExpired(listener: Listener): () => void {
  expiredListeners.add(listener);
  return () => void expiredListeners.delete(listener);
}

function endSession(): void {
  clearToken();
  expiredListeners.forEach((l) => l());
}

/** When a PocketBase (JWT) token expires, in epoch ms; null when it cannot be read. */
export function tokenExpiresAt(value: string): number | null {
  const part = value.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const payload: unknown = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
    if (payload && typeof payload === 'object' && 'exp' in payload && typeof payload.exp === 'number') return payload.exp * 1000;
  } catch {
    /* not a JWT */
  }
  return null;
}

/** Does this token need renewing now? A token whose expiry cannot be read counts as fine: a 401 renews it. */
export function isExpiring(value: string, now: number = Date.now(), windowMs: number = REFRESH_WINDOW_MS): boolean {
  const exp = tokenExpiresAt(value);
  return exp !== null && exp - now < windowMs;
}

/** PocketBase's error body is `{message, status, data}`; this is its message, else `fallback`. */
async function pbMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body: unknown = await res.json();
    if (body && typeof body === 'object' && 'message' in body && typeof body.message === 'string' && body.message) return body.message;
  } catch {
    /* not JSON */
  }
  return fallback;
}

async function readAuth(res: Response): Promise<SignInResult> {
  const body: unknown = await res.json();
  const record = body && typeof body === 'object' && 'record' in body ? (body.record as { email?: unknown } | null) : null;
  if (!body || typeof body !== 'object' || !('token' in body) || typeof body.token !== 'string' || !body.token) throw new Error('The server did not return a sign-in token');
  return { token: body.token, email: typeof record?.email === 'string' ? record.email : '' };
}

/**
 * Sign in with an e-mail and a password: PocketBase `auth-with-password`. A refused sign-in throws "API Error 401: <message>" whatever status PocketBase used (it answers 400), except 403, which keeps its status and message, so the sign-in screen can tell a wrong password from an unreachable server. The token is not stored here; the caller stores it once the rest of the sign-in worked.
 */
export async function signIn(identity: string, password: string, fetchImpl: typeof fetch = fetch): Promise<SignInResult> {
  const res = await fetchImpl(buildBackendUrl(`${COLLECTION}/auth-with-password`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identity, password }),
  });
  if (res.ok) return readAuth(res);
  const message = await pbMessage(res, 'Failed to authenticate.');
  // 403 keeps its status: it is a refusal with a reason the person must read (under Yard, any password), not a wrong password.
  const status = res.status === 403 || res.status === 429 || res.status >= 500 ? res.status : 401;
  throw new Error(`API Error ${status}: ${message}`);
}

/** Exchange the current token for a fresh one (PocketBase `auth-refresh`) and keep it. Concurrent callers share one call. */
export function refreshToken(fetchImpl: typeof fetch = fetch): Promise<RefreshResult> {
  if (inflight) return inflight;
  const current = getToken();
  if (!current) return Promise.resolve('rejected');
  inflight = (async (): Promise<RefreshResult> => {
    try {
      const res = await fetchImpl(buildBackendUrl(`${COLLECTION}/auth-refresh`), { method: 'POST', headers: { Authorization: `Bearer ${current}` } });
      if (res.ok) {
        const next = await readAuth(res);
        // A sign-out or a password change while the call was out wins: do not bring the old session back.
        if (getToken() === current) setToken(next.token);
        return 'ok';
      }
      // The token is no good (expired, revoked by a password change, user gone): the session is over. Anything else is the server having a bad moment.
      return res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404 ? 'rejected' : 'unreachable';
    } catch {
      return 'unreachable';
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Renew the token when it is about to expire and the browser is online. Ends the session if the server refuses. */
export async function ensureFresh(fetchImpl: typeof fetch = fetch): Promise<void> {
  const current = getToken();
  if (!current || !isExpiring(current)) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if ((await refreshToken(fetchImpl)) === 'rejected') endSession();
}

/** `Authorization` header value for the current token. Throws "Not authenticated" when there is none. */
export function authHeader(): string {
  const current = getToken();
  if (!current) throw new Error('Not authenticated');
  return `Bearer ${current}`;
}

/** The header value after making sure the token is fresh: for code that hands the header to something else (an offline save). */
export async function freshAuthHeader(fetchImpl: typeof fetch = fetch): Promise<string> {
  await ensureFresh(fetchImpl);
  return authHeader();
}

/**
 * fetch with the Bearer token. Renews an expiring token first; on a 401 it renews once and sends the request again. If the renewal is refused the session ends and the 401 comes back to the caller.
 */
export async function authedFetch(input: string, init: RequestInit = {}, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (!getToken()) throw new Error('Not authenticated');
  await ensureFresh(fetchImpl);
  const send = () => {
    const headers = new Headers(init.headers);
    headers.set('Authorization', authHeader());
    return fetchImpl(input, { ...init, headers });
  };
  const first = await send();
  if (first.status !== 401) return first;
  const sent = getToken();
  const result = await refreshToken(fetchImpl);
  if (result === 'rejected') {
    // Another call may have renewed it already; only end the session if this token is still the one in use.
    if (getToken() === sent) endSession();
    return first;
  }
  if (result === 'unreachable' || !getToken()) return first;
  return send();
}
