/**
 * @file ClaimForm.test.tsx
 * @description The claim page under Yard: no password field, one "Open Lighthouse" button that accepts without a password; standalone keeps the password field.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaimForm } from './ClaimForm';

const api = vi.hoisted(() => ({ lookupClaim: vi.fn(), acceptClaim: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@frameer/auth', () => api);

const person = { name: 'Sam', email: 'sam@home.lan' };
const household = { name: 'Home', timeZone: 'Europe/Amsterdam' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'ok', version: '1.4.0' }) }));
});
afterEach(() => vi.unstubAllGlobals());

describe('ClaimForm', () => {
  it('under Yard has no password field and accepts without one', async () => {
    api.lookupClaim.mockResolvedValue({ kind: 'ok', details: { person, household, managed: true } });
    api.acceptClaim.mockResolvedValue({ kind: 'error' });
    render(<ClaimForm secret="abc" />);
    const button = await screen.findByRole('button', { name: 'Open Lighthouse' });
    expect(screen.getByText('Sam, your sign-in is sam@home.lan.')).toBeTruthy();
    expect(screen.queryByLabelText('Choose a password')).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(api.acceptClaim).toHaveBeenCalledWith('abc', undefined));
  });

  it('standalone still asks for a password', async () => {
    api.lookupClaim.mockResolvedValue({ kind: 'ok', details: { person, household, managed: false } });
    render(<ClaimForm secret="abc" />);
    expect(await screen.findByLabelText('Choose a password')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Set password and sign in' })).toBeTruthy();
  });
});
