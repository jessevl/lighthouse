/**
 * @file auth.test.ts
 * @description Tests the order of sign-in (the server is probed, PocketBase signs in, /v1/me answers, and only then is the server URL stored), that the token and never the password is kept, and that a save holding a password loses it.
 * Used by: Vitest.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  setToken: vi.fn(),
  clearCredentials: vi.fn(),
  isAuthenticated: vi.fn(() => true),
  getCurrentUser: vi.fn(),
}));
vi.mock('@/api/client', () => ({ api }));
const session = vi.hoisted(() => ({ signIn: vi.fn(), onSessionExpired: vi.fn(() => () => {}) }));
vi.mock('@/api/session', () => session);

import { getConfiguredServerUrl, getStoredServerUrl } from '@/api/base-url';
import { KEYS } from '@/lib/storage-keys';
import { useAuthStore } from './auth';

const fetchMock = vi.fn();

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  api.isAuthenticated.mockReturnValue(true);
  session.signIn.mockResolvedValue({ token: 'tok', email: 'jelle@example.com' });
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockResolvedValue({ ok: true });
  useAuthStore.setState({ user: null, username: '', isAuthenticated: false, error: null, isLoading: false });
});

describe('login', () => {
  it('probes the candidate server, signs in, asks /v1/me, then stores the server', async () => {
    const order: string[] = [];
    fetchMock.mockImplementation(async () => {
      order.push('health');
      return { ok: true };
    });
    session.signIn.mockImplementation(async () => {
      order.push('sign-in');
      return { token: 'tok', email: 'jelle@example.com' };
    });
    api.setToken.mockImplementation(() => order.push('token'));
    api.getCurrentUser.mockImplementation(async () => {
      order.push('me');
      expect(getConfiguredServerUrl()).toBe('http://a.lan:3011');
      expect(getStoredServerUrl()).toBe('');
      return { id: 'abc123def456ghi', username: 'jelle' };
    });
    expect(await useAuthStore.getState().login('jelle@example.com', 'pw', 'http://a.lan:3011/')).toBe(true);
    expect(order).toEqual(['health', 'sign-in', 'token', 'me']);
    expect(fetchMock.mock.calls[0][0]).toBe('http://a.lan:3011/health');
    expect(session.signIn).toHaveBeenCalledWith('jelle@example.com', 'pw');
    expect(api.setToken).toHaveBeenCalledWith('tok', true);
    expect(getStoredServerUrl()).toBe('http://a.lan:3011');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('keeps the token and never the password', async () => {
    api.getCurrentUser.mockResolvedValue({ id: 'abc123def456ghi', username: 'jelle' });
    await useAuthStore.getState().login('jelle@example.com', 'super-secret-pw', 'http://a.lan');
    const saved = localStorage.getItem(KEYS.auth) ?? '';
    expect(saved).not.toContain('super-secret-pw');
    expect(saved).not.toContain('"password"');
    expect(JSON.parse(saved).state.username).toBe('jelle@example.com');
    expect(useAuthStore.getState()).not.toHaveProperty('password');
  });

  it('does not store a server that cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await useAuthStore.getState().login('jelle@example.com', 'pw', 'http://nope.lan')).toBe(false);
    expect(getStoredServerUrl()).toBe('');
    expect(getConfiguredServerUrl()).toBe('');
    expect(session.signIn).not.toHaveBeenCalled();
    expect(api.getCurrentUser).not.toHaveBeenCalled();
    expect(useAuthStore.getState().error).toBe("Can't reach nope.lan.");
  });

  it('does not store the server when the password is wrong', async () => {
    session.signIn.mockRejectedValue(new Error('API Error 401: Failed to authenticate.'));
    expect(await useAuthStore.getState().login('jelle@example.com', 'bad', 'http://a.lan')).toBe(false);
    expect(getStoredServerUrl()).toBe('');
    expect(api.setToken).not.toHaveBeenCalled();
    expect(api.clearCredentials).toHaveBeenCalled();
    expect(useAuthStore.getState().error).toBe("That e-mail and password didn't work.");
  });

  it('drops the token again when /v1/me refuses it', async () => {
    api.getCurrentUser.mockRejectedValue(new Error('API Error 401: nope'));
    expect(await useAuthStore.getState().login('jelle@example.com', 'pw', 'http://a.lan')).toBe(false);
    expect(api.clearCredentials).toHaveBeenCalled();
    expect(getStoredServerUrl()).toBe('');
  });

  it('rejects a malformed URL with the validation message and stores nothing', async () => {
    expect(await useAuthStore.getState().login('jelle@example.com', 'pw', 'not a url')).toBe(false);
    expect(useAuthStore.getState().error).toContain('full server URL');
    expect(getStoredServerUrl()).toBe('');
  });
});

describe('adoptToken (the claim link)', () => {
  it('keeps the token the claim answered and goes straight in', async () => {
    api.getCurrentUser.mockResolvedValue({ id: 'abc123def456ghi', username: 'jelle' });
    expect(await useAuthStore.getState().adoptToken('jelle@example.com', 'claim-token')).toBe(true);
    expect(api.setToken).toHaveBeenCalledWith('claim-token');
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, username: 'jelle@example.com' });
  });

  it('forgets a token the server will not use', async () => {
    api.getCurrentUser.mockRejectedValue(new Error('API Error 401: nope'));
    expect(await useAuthStore.getState().adoptToken('jelle@example.com', 'bad')).toBe(false);
    expect(api.clearCredentials).toHaveBeenCalled();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });
});

describe('checkAuth', () => {
  it('is signed out without a token', async () => {
    api.isAuthenticated.mockReturnValue(false);
    expect(await useAuthStore.getState().checkAuth()).toBe(false);
    expect(api.getCurrentUser).not.toHaveBeenCalled();
  });

  it('keeps the session offline when a user is cached, and keeps the token', async () => {
    useAuthStore.setState({ user: { id: 'abc123def456ghi', username: 'jelle' } as never });
    api.getCurrentUser.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await useAuthStore.getState().checkAuth()).toBe(true);
    expect(api.clearCredentials).not.toHaveBeenCalled();
  });

  it('ends the session when the server refuses the token', async () => {
    useAuthStore.setState({ user: { id: 'abc123def456ghi', username: 'jelle' } as never });
    api.getCurrentUser.mockRejectedValue(new Error('API Error 401: nope'));
    expect(await useAuthStore.getState().checkAuth()).toBe(false);
    expect(api.clearCredentials).toHaveBeenCalled();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });
});

describe('a save that holds a password', () => {
  it('loses its stored password when it loads, and the save is written back without it', async () => {
    localStorage.setItem(KEYS.auth, JSON.stringify({ state: { user: { id: '1', username: 'jelle' }, username: 'jelle', password: 'old-plain-password', serverUrl: '' }, version: 0 }));
    await useAuthStore.persist.rehydrate();
    expect(useAuthStore.getState()).not.toHaveProperty('password');
    expect(useAuthStore.getState().username).toBe('jelle');
    expect(localStorage.getItem(KEYS.auth)).not.toContain('old-plain-password');
  });
});

describe('logout', () => {
  it('clears the token', () => {
    useAuthStore.getState().logout();
    expect(api.clearCredentials).toHaveBeenCalled();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });
});
