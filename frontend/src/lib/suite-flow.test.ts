import { beforeEach, describe, expect, it } from 'vitest';
import { SESSION_KEYS } from './storage-keys';
import { authorizeUrl, beginSuiteSignIn, randomToken, readCallback, recallReturn, rememberReturn, safeReturnTo, WRONG_STATE_MESSAGE, type SuiteInfoManaged } from './suite-flow';

const info: SuiteInfoManaged = { managed: true, yardUrl: 'https://box.local/', clientId: 'lighthouse', public: false };

function memoryStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

function param(url: string, name: string): string {
  const v = new URL(url).searchParams.get(name);
  if (v === null) throw new Error(`no ${name}`);
  return v;
}

function saved(store: { getItem: (k: string) => string | null }): string {
  const v = store.getItem(SESSION_KEYS.suiteSignIn);
  if (v === null) throw new Error('nothing kept');
  return v;
}

describe('suite sign-in', () => {
  let store: ReturnType<typeof memoryStore>;
  beforeEach(() => {
    store = memoryStore();
  });

  it('makes 16-byte base64url tokens', () => {
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(randomToken()).not.toBe(randomToken());
  });

  it('builds the authorize address exactly as the contract says', () => {
    const url = new URL(authorizeUrl(info, { state: 's1', nonce: 'n1', returnTo: '/' }, 'https://news.example'));
    expect(url.origin + url.pathname).toBe('https://box.local/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'lighthouse', response_type: 'id_token', response_mode: 'fragment', redirect_uri: 'https://news.example/suite/callback',
      scope: 'openid profile email', state: 's1', nonce: 'n1',
    });
  });

  it('keeps state, nonce and the way back, and lands there after a matching state', () => {
    const url = beginSuiteSignIn(info, '/feeds?x=1', 'https://news.example', store);
    const state = param(url, 'state');
    const nonce = param(url, 'nonce');
    expect(JSON.parse(saved(store))).toMatchObject({ state, nonce, returnTo: '/feeds?x=1' });
    expect(readCallback(`#id_token=abc.def.ghi&state=${state}`, store)).toEqual({ kind: 'ok', idToken: 'abc.def.ghi', nonce, returnTo: '/feeds?x=1' });
    expect(store.getItem(SESSION_KEYS.suiteSignIn)).toBeNull(); // spent
  });

  it('refuses a state that was not started here, and a second try', () => {
    const state = param(beginSuiteSignIn(info, '/', 'https://a', store), 'state');
    expect(readCallback('#id_token=x&state=other', store)).toEqual({ kind: 'wrong-state' });
    expect(readCallback(`#id_token=x&state=${state}`, store)).toEqual({ kind: 'wrong-state' }); // already spent
    expect(WRONG_STATE_MESSAGE).toBe('This sign-in link was not started here. Try again.');
  });

  it('says what Yard refused, and ignores a visit with no token', () => {
    const state = param(beginSuiteSignIn(info, '/', 'https://a', store), 'state');
    expect(readCallback(`#error=access_denied&error_description=No%20access&state=${state}`, store)).toEqual({ kind: 'refused', message: 'No access' });
    expect(readCallback('', store)).toEqual({ kind: 'nothing' });
  });

  it('only returns to a path on this site', () => {
    expect(safeReturnTo('/feeds')).toBe('/feeds');
    for (const bad of ['//evil.example', 'https://evil.example', '/\\evil', '', null, undefined, '/login', '/suite/callback#x']) expect(safeReturnTo(bad)).toBe('/');
  });
});

describe('the page a signed-out visit started from', () => {
  beforeEach(() => sessionStorage.clear());

  it('is kept for the sign-in page and read back', () => {
    rememberReturn('/feeds/12?x=1');
    expect(recallReturn()).toBe('/feeds/12?x=1');
  });

  it('forgets a plain start and never keeps another site or the sign-in pages', () => {
    rememberReturn('/feeds/12');
    rememberReturn('/');
    expect(recallReturn()).toBe('/');
    rememberReturn('//evil.example/x');
    expect(recallReturn()).toBe('/');
    rememberReturn('/login');
    expect(recallReturn()).toBe('/');
  });
});
