/**
 * @file PeopleSection.test.tsx
 * @description Settings › People: the owner and yourself are fixed rows, anyone else opens in place to change their role; Add a person opens to its form; under Yard the rows lead to Yard.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { PeopleList, Person } from '@/types/api';

const getPeople = vi.fn<() => Promise<PeopleList>>();
const addPerson = vi.fn();
const changePerson = vi.fn();
vi.mock('@/api/client', () => ({
  api: { getPeople: () => getPeople(), addPerson: (d: unknown) => addPerson(d), changePerson: (...a: unknown[]) => changePerson(...a), removePerson: vi.fn() },
  apiErrorMessage: (_e: unknown, f: string) => f,
}));
vi.mock('@/stores/auth', () => ({ useAuthStore: (sel: (s: { user: { id: string } }) => unknown) => sel({ user: { id: 'me' } }) }));

import PeopleSection from './PeopleSection';

const person = (over: Partial<Person>): Person => ({ id: 'x', name: 'X', email: 'x@example.com', role: 'member', enabled: true, linked: false, last_login_at: '', created_at: '', ...over });

beforeEach(() => {
  getPeople.mockReset();
  addPerson.mockReset();
  changePerson.mockReset();
});

describe('PeopleSection', () => {
  it('lists people, fixes the owner and yourself, and changes a role', async () => {
    getPeople.mockResolvedValue({ managed: false, yard_url: '', people: [person({ id: 'o', name: 'Jelle', role: 'owner' }), person({ id: 'me', name: 'Iris', role: 'admin' }), person({ id: 's', name: 'Sanne' })] });
    changePerson.mockResolvedValue(person({}));
    render(<PeopleSection />);
    // One row opens: Sanne's. The owner and the signed-in admin show their role as words.
    fireEvent.click(await screen.findByRole('button', { name: 'Change Sanne' }));
    expect(screen.queryByRole('button', { name: 'Change Jelle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change Iris' })).toBeNull();
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Role of Sanne' })).getByRole('radio', { name: 'Admin' }));
    await waitFor(() => expect(changePerson).toHaveBeenCalledWith('s', { role: 'admin' }));
  });

  it('adds a person with an initial password', async () => {
    getPeople.mockResolvedValue({ managed: false, yard_url: '', people: [] });
    addPerson.mockResolvedValue(person({}));
    render(<PeopleSection />);
    fireEvent.click(await screen.findByRole('button', { name: /Add a person/ }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sanne' } });
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'sanne@example.com' } });
    fireEvent.change(screen.getByLabelText(/^Initial password/), { target: { value: 'correct-horse-9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add person' }));
    await waitFor(() => expect(addPerson).toHaveBeenCalledWith({ name: 'Sanne', email: 'sanne@example.com', role: 'member', password: 'correct-horse-9' }));
  });

  it('is read-only under Yard and links there', async () => {
    getPeople.mockResolvedValue({ managed: true, yard_url: 'https://box.local', people: [person({ id: 's', name: 'Sanne' })] });
    render(<PeopleSection />);
    expect((await screen.findByRole('link', { name: /Sanne/ })).getAttribute('href')).toBe('https://box.local/people');
    expect(screen.queryByRole('button', { name: 'Change Sanne' })).toBeNull();
    expect(screen.queryByRole('form', { name: 'Add a person' })).toBeNull();
    expect(screen.getByRole('link', { name: /Add a person in Yard/ }).getAttribute('href')).toBe('https://box.local/people');
    expect(screen.getByText(/Removing a person in Yard deletes everything they have here/)).toBeTruthy();
  });
});
