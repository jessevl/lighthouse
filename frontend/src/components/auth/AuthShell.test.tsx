/**
 * @file AuthShell.test.tsx
 * @description The signed-out layout: the sign-in and claim screens render through Frameer's AuthShell (split layout), the chip names the server with its state, the form comes before the art in the DOM, the art is hidden from assistive tech, and the server address can still be changed.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
afterEach(() => vi.unstubAllGlobals());

describe('the sign-in screen through AuthShell', () => {
  it('shows the brand, the chip with host, online and version, and the footnote', async () => {
    render(<LoginForm />);
    const chip = screen.getByTestId('server-status');
    expect(chip.textContent).toBe(`${window.location.host} · checking…`);
    await waitFor(() => expect(chip.textContent).toBe(`${window.location.host} · online · v1.4.0`));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Welcome back');
    expect(screen.getByText('Lighthouse')).toBeTruthy();
    expect(screen.getByText('Your feeds, shows and books stay on this server.')).toBeTruthy();
  });

  it('says offline in the chip when /health does not answer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    render(<LoginForm />);
    await waitFor(() => expect(screen.getByTestId('server-status').textContent).toBe(`${window.location.host} · offline`));
  });

  it('puts the form before the art and hides the art from assistive tech', () => {
    render(<LoginForm />);
    const art = document.querySelector<HTMLElement>('[data-auth-art]');
    if (!art) throw new Error('the sign-in art is missing');
    expect(art.getAttribute('aria-hidden')).toBe('true');
    expect(art.classList.contains('hidden') && art.classList.contains('lg:block')).toBe(true);
    expect(art.querySelectorAll('.signin-tile').length).toBeGreaterThan(0);
    expect(art.querySelectorAll('.signin-card')).toHaveLength(4);
    const form = screen.getByRole('form', { name: 'Sign in' });
    expect(form.compareDocumentPosition(art) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(form.querySelector('input[autocomplete="email"]')).not.toBeNull();
    expect(form.querySelector('input[autocomplete="current-password"]')).not.toBeNull();
  });

  it('keeps the way to change the server address', () => {
    render(<LoginForm />);
    fireEvent.click(screen.getByRole('button', { name: 'Change server address' }));
    expect(screen.getByLabelText('Server address')).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText('Server address'), { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Change server address' })).toBeTruthy();
  });
});

describe('the claim screen through AuthShell', () => {
  it('sits in the same frame and asks for a password in a labelled field', async () => {
    render(<ClaimForm secret="abc" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Welcome to Lighthouse');
    expect(screen.getByTestId('server-status')).toBeTruthy();
    const field = await screen.findByLabelText('Choose a password');
    expect(field.getAttribute('autocomplete')).toBe('new-password');
    expect(screen.getByText('Sam, your sign-in is sam@home.lan.')).toBeTruthy();
    expect(document.querySelector('[data-auth-art]')?.getAttribute('aria-hidden')).toBe('true');
  });
});
