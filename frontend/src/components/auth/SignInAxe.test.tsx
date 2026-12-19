/**
 * @file SignInAxe.test.tsx
 * @description axe-core on the sign-in and claim screens, each in the light and the dark theme (the `dark` class on <html>, as ThemeInitializer sets it). Reuses Frameer's axeViolations helper.
 * jsdom draws nothing and cannot compute colour contrast, so the contrast rule is off in that helper and contrast is NOT checked here; this covers the rules axe can run on the DOM alone (names, labels, roles, landmarks, ARIA, ids).
 */
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from '../../frameer/src/test/axe';
import { LoginForm } from './LoginForm';
import { ClaimForm } from './ClaimForm';

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@frameer/auth', () => ({
  lookupClaim: vi.fn().mockResolvedValue({ kind: 'ok', details: { person: { name: 'Sam', email: 'sam@home.lan' } } }),
  acceptClaim: vi.fn(),
}));

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'ok', version: '1.4.0' }) }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.classList.remove('dark');
});

describe.each([
  ['light', false],
  ['dark', true],
])('axe on the sign-in screens in the %s theme', (_name, dark) => {
  beforeEach(() => document.documentElement.classList.toggle('dark', dark));

  it('finds no violations on the sign-in screen', async () => {
    render(<LoginForm />);
    await screen.findByRole('form', { name: 'Sign in' });
    expect(await axeViolations()).toEqual([]);
  });

  it('finds no violations on the claim screen', async () => {
    render(<ClaimForm secret="abc" />);
    await screen.findByLabelText('Choose a password');
    expect(await axeViolations()).toEqual([]);
  });
});
