/**
 * @file LoginForm.managed.test.tsx
 * @description The sign-in screen under Yard: Continue with Yard and nothing else (no password form, no owner link), and the plain form when standalone.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginForm } from './LoginForm';

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));

function stubServer(suite: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: RequestInfo | URL) => ({
      ok: true,
      status: 200,
      json: async () => (String(url).includes('/api/suite/info') ? suite : { status: 'ok', version: '1.4.0' }),
    })),
  );
}

const assign = vi.fn();
const realLocation = window.location;
beforeEach(() => {
  sessionStorage.clear();
  assign.mockClear();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, assign, origin: 'https://lighthouse.example.net', pathname: '/login', search: '' } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
});

describe('LoginForm', () => {
  it('shows only Continue with Yard when Yard manages the accounts', async () => {
    stubServer({ managed: true, yardUrl: 'https://box.local', clientId: 'lighthouse', public: false });
    render(<LoginForm />);
    await screen.findByRole('button', { name: 'Continue with Yard' });
    expect(screen.queryByLabelText(/^password$/i)).toBeNull();
    expect(screen.queryByLabelText(/e-?mail/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /owner sign-in/i })).toBeNull();
    expect(screen.queryByRole('form', { name: 'Sign in' })).toBeNull();
  });

  it('keeps the password form when standalone', async () => {
    stubServer({ managed: false });
    render(<LoginForm />);
    await screen.findByRole('form', { name: 'Sign in' });
    expect(screen.queryByRole('button', { name: 'Continue with Yard' })).toBeNull();
  });

  it('on a public name goes straight to Yard once per tab, and the button retries', async () => {
    stubServer({ managed: true, yardUrl: 'https://signin.example.net', clientId: 'lighthouse', public: true });
    const { unmount } = render(<LoginForm />);
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    const target = String(assign.mock.calls[0]?.[0]);
    expect(target.startsWith('https://signin.example.net/authorize?')).toBe(true);
    expect(target).toContain('redirect_uri=https%3A%2F%2Flighthouse.example.net%2Fsuite%2Fcallback');
    unmount();
    render(<LoginForm />); // a refusal comes back here: no second automatic redirect
    const button = await screen.findByRole('button', { name: 'Continue with Yard' });
    await new Promise((r) => setTimeout(r, 20));
    expect(assign).toHaveBeenCalledTimes(1);
    fireEvent.click(button);
    expect(assign).toHaveBeenCalledTimes(2);
  });

  it('does not redirect on the home name', async () => {
    stubServer({ managed: true, yardUrl: 'https://box.local', clientId: 'lighthouse', public: false });
    render(<LoginForm />);
    await screen.findByRole('button', { name: 'Continue with Yard' });
    await new Promise((r) => setTimeout(r, 20));
    expect(assign).not.toHaveBeenCalled();
  });
});
