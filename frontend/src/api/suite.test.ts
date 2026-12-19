import { describe, expect, it } from 'vitest';
import { fetchSuiteInfo, suiteSignIn } from './suite';

const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('fetchSuiteInfo', () => {
  it('reads a managed server', async () => {
    expect(await fetchSuiteInfo(reply(200, { managed: true, yardUrl: 'https://box.local', clientId: 'lighthouse' }))).toEqual({ managed: true, yardUrl: 'https://box.local', clientId: 'lighthouse', public: false });
  });
  it('reads the public flag and sign-in address of a public name', async () => {
    expect(await fetchSuiteInfo(reply(200, { managed: true, yardUrl: 'https://signin.example.net', clientId: 'lighthouse', public: true }))).toEqual({ managed: true, yardUrl: 'https://signin.example.net', clientId: 'lighthouse', public: true });
  });
  it('treats standalone, errors and nonsense as standalone', async () => {
    expect(await fetchSuiteInfo(reply(200, { managed: false }))).toEqual({ managed: false });
    expect(await fetchSuiteInfo(reply(500, {}))).toEqual({ managed: false });
    expect(await fetchSuiteInfo(reply(200, { managed: true }))).toEqual({ managed: false });
    expect(await fetchSuiteInfo((async () => { throw new Error('down'); }) as unknown as typeof fetch)).toEqual({ managed: false });
  });
});

describe('suiteSignIn', () => {
  it('answers the session token', async () => {
    expect(await suiteSignIn('t', 'n', reply(200, { token: 'tok', record: { email: 'a@b.nl' } }))).toEqual({ kind: 'ok', token: 'tok', email: 'a@b.nl' });
  });
  it('says what was refused', async () => {
    expect(await suiteSignIn('t', 'n', reply(403, { message: 'You don\'t have access to Lighthouse. Ask your Yard admin.' }))).toEqual({ kind: 'refused', message: 'You don\'t have access to Lighthouse. Ask your Yard admin.' });
    expect((await suiteSignIn('t', 'n', reply(401, {}))).kind).toBe('refused');
    expect((await suiteSignIn('t', 'n', reply(500, {}))).kind).toBe('error');
  });
});
