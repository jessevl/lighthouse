/**
 * @file connection.test.ts
 * @description Tests the server host, the health probe and the plain-language sign-in errors.
 * Used by: Vitest.
 */
import { describe, expect, it, vi } from 'vitest';
import { describeLoginError, probeServer, probeServerDetails, serverHost } from './connection';
import { normalizeServerUrl } from './base-url';

describe('serverHost', () => {
  it('shows the configured server host, port included', () => {
    expect(serverHost('http://news.home.lan:3011', 'x')).toBe('news.home.lan:3011');
    expect(serverHost('https://lh.example.com/sub', 'x')).toBe('lh.example.com');
  });

  it('falls back to where the page was loaded from when nothing is configured', () => {
    expect(serverHost('', 'localhost:4317')).toBe('localhost:4317');
  });
});

describe('normalizeServerUrl', () => {
  it('strips trailing slashes and /v1, and treats empty as same-origin', () => {
    expect(normalizeServerUrl(' https://a.example.com/v1/ ')).toBe('https://a.example.com');
    expect(normalizeServerUrl('')).toBe('');
  });

  it('rejects a bare host and other protocols', () => {
    expect(() => normalizeServerUrl('news.home.lan')).toThrow('full server URL');
    expect(() => normalizeServerUrl('ftp://a.example.com')).toThrow('http or https');
  });
});

describe('probeServer', () => {
  it('is ok when /health answers, on the server given or the same origin', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true });
    expect(await probeServer('http://a.lan', { fetchImpl })).toBe('ok');
    expect(fetchImpl.mock.calls[0][0]).toBe('http://a.lan/health');
    await probeServer('', { fetchImpl });
    expect(fetchImpl.mock.calls[1][0]).toBe('/health');
  });

  it('fails on a bad status or a thrown fetch, and never rejects', async () => {
    expect(await probeServer('http://a.lan', { fetchImpl: vi.fn().mockResolvedValue({ ok: false }) })).toBe('failed');
    expect(await probeServer('http://a.lan', { fetchImpl: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) })).toBe('failed');
  });

  it('gives up when the caller aborts', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))));
    const pending = probeServer('http://a.lan', { signal: controller.signal, fetchImpl: fetchImpl as unknown as typeof fetch });
    controller.abort();
    expect(await pending).toBe('failed');
  });
});

describe('probeServerDetails', () => {
  it('reads the version /health reports', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'ok', version: '1.4.0' }) });
    expect(await probeServerDetails('http://a.lan', { fetchImpl })).toEqual({ result: 'ok', version: '1.4.0' });
  });

  it('is still an answer when the body has no version or is not JSON', async () => {
    const noVersion = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'ok' }) });
    expect(await probeServerDetails('', { fetchImpl: noVersion })).toEqual({ result: 'ok', version: '' });
    const notJson = vi.fn().mockResolvedValue({ ok: true, json: async () => Promise.reject(new SyntaxError('bad')) });
    expect(await probeServerDetails('', { fetchImpl: notJson })).toEqual({ result: 'ok', version: '' });
  });

  it('has no version when the server did not answer', async () => {
    expect(await probeServerDetails('', { fetchImpl: vi.fn().mockResolvedValue({ ok: false }) })).toEqual({ result: 'failed', version: '' });
  });
});

describe('describeLoginError', () => {
it('shows the reason of a refusal (403), such as a password sign-in under Yard', () => {
    expect(describeLoginError(new Error('API Error 403: Sign in with Yard.'), 'a.lan', true)).toBe('Sign in with Yard.');
  });

    it('names a rejected password plainly', () => {
    expect(describeLoginError(new Error('API Error 401: unauthorized'), 'a.lan', true)).toBe("That e-mail and password didn't work.");
    // PocketBase's sign-in answers 400; api/session turns every refusal into the 401 this reads.
    expect(describeLoginError(new Error('API Error 401: Failed to authenticate.'), 'a.lan', true)).toBe("That e-mail and password didn't work.");
  });

  it('names an unreachable server', () => {
    expect(describeLoginError(new Error('x'), 'a.lan', false)).toBe("Can't reach a.lan.");
    expect(describeLoginError(new TypeError('Failed to fetch'), 'a.lan', true)).toBe("Can't reach a.lan.");
  });

  it('keeps any other message', () => {
    expect(describeLoginError(new Error('API Error 500: boom'), 'a.lan', true)).toBe('API Error 500: boom');
  });
});
