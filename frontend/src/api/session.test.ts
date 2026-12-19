/**
 * @file session.test.ts
 * @description Tests the sign-in session: where the token is kept (localStorage, or sessionStorage without "Keep me signed in"), reading a token's expiry, PocketBase sign-in and renewal, renewing before expiry and once on a 401, ending the session only when the server refuses, and keeping it when the network is down.
 * Used by: Vitest.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KEYS } from '@/lib/storage-keys';
import { authedFetch, clearToken, ensureFresh, freshAuthHeader, getToken, isExpiring, onSessionExpired, refreshToken, setToken, signIn, tokenExpiresAt } from './session';

const callAt = <A extends unknown[]>(mock: { mock: { calls: A[] } }, index: number): A => {
  const call = mock.mock.calls[index];
  if (!call) throw new Error(`fetch call #${index} was never made`);
  return call;
};

/** A JWT-shaped token that expires `inMs` from now. */
const token = (inMs: number, tag = 'a') => {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${b64({ alg: 'HS256' })}.${b64({ exp: Math.floor((Date.now() + inMs) / 1000), tag })}.sig`;
};
const DAY = 24 * 3600_000;

const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const auth = (t: string) => ({ token: t, record: { email: 'jelle@example.com' } });
const headerOf = (call: unknown[]) => new Headers((call[1] as RequestInit).headers).get('Authorization');

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearToken();
  vi.restoreAllMocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

describe('the token', () => {
  it('reads the expiry from the JWT and treats an unreadable token as fine', () => {
    const t = token(2 * DAY);
    expect(tokenExpiresAt(t)).toBeGreaterThan(Date.now() + DAY);
    expect(tokenExpiresAt('not-a-jwt')).toBeNull();
    expect(isExpiring(t)).toBe(false);
    expect(isExpiring(token(3600_000))).toBe(true);
    expect(isExpiring(token(-1000))).toBe(true);
    expect(isExpiring('not-a-jwt')).toBe(false);
  });

  it('is kept in localStorage under its own key and forgotten on clear', () => {
    setToken('abc');
    expect(localStorage.getItem(KEYS.authToken)).toBe('abc');
    expect(getToken()).toBe('abc');
    clearToken();
    expect(localStorage.getItem(KEYS.authToken)).toBeNull();
    expect(getToken()).toBeNull();
  });

  it('goes to sessionStorage when "Keep me signed in" is off, and a renewal stays there', () => {
    setToken('abc', false);
    expect(localStorage.getItem(KEYS.authToken)).toBeNull();
    expect(sessionStorage.getItem(KEYS.authToken)).toBe('abc');
    setToken('renewed');
    expect(localStorage.getItem(KEYS.authToken)).toBeNull();
    expect(sessionStorage.getItem(KEYS.authToken)).toBe('renewed');
    clearToken();
    expect(sessionStorage.getItem(KEYS.authToken)).toBeNull();
  });
});

describe('signIn', () => {
  it('posts the e-mail and password to PocketBase and returns the token', async () => {
    const f = vi.fn<typeof fetch>(async () => reply(200, auth('tok')));
    expect(await signIn('jelle@example.com', 'pw', f)).toEqual({ token: 'tok', email: 'jelle@example.com' });
    const [url, init] = callAt(f, 0);
    expect(url).toBe('/api/collections/users/auth-with-password');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ identity: 'jelle@example.com', password: 'pw' }));
    expect(getToken()).toBeNull(); // the caller stores it once the rest of sign-in worked
  });

  it('sends no Authorization header, even with a dead token stored (PocketBase v0.42 answers 401 to a token that loads no account)', async () => {
    setToken(token(-DAY, 'dead'));
    const f = vi.fn<typeof fetch>(async () => reply(200, auth('fresh')));
    await signIn('jelle@example.com', 'pw', f);
    expect(headerOf(callAt(f, 0))).toBeNull();
  });

  it('reads a refusal (PocketBase answers 400 with {message}) as a 401 the sign-in screen understands', async () => {
    const f = vi.fn<typeof fetch>(async () => reply(400, { status: 400, message: 'Failed to authenticate.', data: {} }));
    await expect(signIn('a@b.c', 'bad', f)).rejects.toThrow('API Error 401: Failed to authenticate.');
  });

  it('keeps a 403 and its reason (under Yard, a password sign-in)', async () => {
    const f = vi.fn<typeof fetch>(async () => reply(403, { status: 403, message: 'Sign in with Yard.', data: {} }));
    await expect(signIn('a@b.c', 'pw', f)).rejects.toThrow('API Error 403: Sign in with Yard.');
  });

  it('keeps a server failure as its own status', async () => {
    const f = vi.fn<typeof fetch>(async () => reply(503, { message: 'down' }));
    await expect(signIn('a@b.c', 'pw', f)).rejects.toThrow('API Error 503: down');
  });
});

describe('refreshToken', () => {
  it('exchanges the token for a fresh one and keeps it', async () => {
    setToken('old');
    const f = vi.fn<typeof fetch>(async () => reply(200, auth('new')));
    expect(await refreshToken(f)).toBe('ok');
    expect(callAt(f, 0)[0]).toBe('/api/collections/users/auth-refresh');
    expect(headerOf(callAt(f, 0))).toBe('Bearer old');
    expect(getToken()).toBe('new');
  });

  it('shares one call between concurrent callers', async () => {
    setToken('old');
    const f = vi.fn<typeof fetch>(async () => reply(200, auth('new')));
    await Promise.all([refreshToken(f), refreshToken(f), refreshToken(f)]);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('is rejected when the server will not renew (and unreachable when it cannot answer)', async () => {
    setToken('old');
    expect(await refreshToken(vi.fn<typeof fetch>(async () => reply(401)))).toBe('rejected');
    expect(await refreshToken(vi.fn<typeof fetch>(async () => reply(502)))).toBe('unreachable');
    expect(await refreshToken(vi.fn<typeof fetch>(async () => { throw new TypeError('Failed to fetch'); }))).toBe('unreachable');
    expect(getToken()).toBe('old');
  });

  it('does not bring a signed-out session back', async () => {
    setToken('old');
    const f = vi.fn<typeof fetch>(async () => {
      clearToken();
      return reply(200, auth('new'));
    });
    expect(await refreshToken(f)).toBe('ok');
    expect(getToken()).toBeNull();
  });
});

describe('ensureFresh', () => {
  it('leaves a token with time left alone', async () => {
    setToken(token(5 * DAY));
    const f = vi.fn<typeof fetch>(async () => reply(200, auth('new')));
    await ensureFresh(f);
    expect(f).not.toHaveBeenCalled();
  });

  it('renews a token that is about to expire', async () => {
    setToken(token(3600_000));
    const f = vi.fn<typeof fetch>(async () => reply(200, auth('new')));
    await ensureFresh(f);
    expect(getToken()).toBe('new');
  });

  it('does not try while offline, and keeps the token', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const expiring = token(3600_000);
    setToken(expiring);
    const f = vi.fn<typeof fetch>(async () => reply(200, auth('new')));
    await ensureFresh(f);
    expect(f).not.toHaveBeenCalled();
    expect(getToken()).toBe(expiring);
  });

  it('keeps the token when the server cannot be reached, ends the session when it refuses', async () => {
    const expired = vi.fn();
    onSessionExpired(expired);
    const expiring = token(-1000);
    setToken(expiring);
    await ensureFresh(vi.fn<typeof fetch>(async () => { throw new TypeError('Failed to fetch'); }));
    expect(getToken()).toBe(expiring);
    expect(expired).not.toHaveBeenCalled();
    await ensureFresh(vi.fn<typeof fetch>(async () => reply(401)));
    expect(getToken()).toBeNull();
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('hands out a fresh header', async () => {
    setToken(token(1000, 'old'));
    const f = vi.fn<typeof fetch>(async () => reply(200, auth('renewed')));
    expect(await freshAuthHeader(f)).toBe('Bearer renewed');
  });
});

describe('authedFetch', () => {
  it('sends the Bearer token', async () => {
    setToken(token(5 * DAY, 'a'));
    const f = vi.fn<typeof fetch>(async () => reply(200, { ok: true }));
    await authedFetch('/v1/me', {}, f);
    expect(headerOf(callAt(f, 0))).toBe(`Bearer ${getToken()}`);
  });

  it('refuses without a token', async () => {
    await expect(authedFetch('/v1/me', {}, vi.fn<typeof fetch>())).rejects.toThrow('Not authenticated');
  });

  it('renews an expiring token before the request and sends the new one', async () => {
    setToken(token(3600_000, 'old'));
    const f = vi.fn<typeof fetch>(async (url) => (String(url).endsWith('/auth-refresh') ? reply(200, auth('fresh')) : reply(200, {})));
    await authedFetch('/v1/entries', { method: 'PUT', body: '{}' }, f);
    expect(String(callAt(f, 0)[0])).toContain('auth-refresh');
    expect(headerOf(callAt(f, 1))).toBe('Bearer fresh');
  });

  it('on a 401 renews once and sends the request again with the new token', async () => {
    setToken(token(5 * DAY, 'old'));
    const f = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).endsWith('/auth-refresh')) return reply(200, auth('fresh'));
      return new Headers(init?.headers).get('Authorization') === 'Bearer fresh' ? reply(200, { done: true }) : reply(401);
    });
    const res = await authedFetch('/v1/entries', { method: 'PUT', body: '{"a":1}' }, f);
    expect(res.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(3);
    expect((callAt(f, 2)[1] as RequestInit).body).toBe('{"a":1}');
  });

  it('asks again only once: a second 401 comes back to the caller', async () => {
    setToken(token(5 * DAY, 'old'));
    const f = vi.fn<typeof fetch>(async (url) => (String(url).endsWith('/auth-refresh') ? reply(200, auth('fresh')) : reply(401)));
    expect((await authedFetch('/v1/me', {}, f)).status).toBe(401);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('ends the session when the 401 cannot be renewed', async () => {
    const expired = vi.fn();
    onSessionExpired(expired);
    setToken(token(5 * DAY, 'old'));
    const f = vi.fn<typeof fetch>(async (url) => (String(url).endsWith('/auth-refresh') ? reply(401) : reply(401)));
    expect((await authedFetch('/v1/me', {}, f)).status).toBe(401);
    expect(getToken()).toBeNull();
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('keeps the token when the 401 could not be renewed because the server is unreachable', async () => {
    setToken(token(5 * DAY, 'old'));
    const kept = getToken();
    const f = vi.fn<typeof fetch>(async (url) => {
      if (String(url).endsWith('/auth-refresh')) throw new TypeError('Failed to fetch');
      return reply(401);
    });
    expect((await authedFetch('/v1/me', {}, f)).status).toBe(401);
    expect(getToken()).toBe(kept);
  });
});
