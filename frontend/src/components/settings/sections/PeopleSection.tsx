/**
 * @file PeopleSection.tsx
 * @description Settings › People (admins only): who uses this server, in numbers (people, admins, turned off) and as rows (avatar, name, e-mail, role). A person an admin may change opens in place: the role (Member or Admin), Turn off or on, and Remove with everything they have, after a confirmation that says what is lost. The owner is fixed; nobody changes their own role here. "Add a person" opens to a name, an e-mail, a role and an initial password. Each person has their own feeds, books, queues and progress; the server's settings stay with the admins.
 * Under Yard the list stays and its changes are made in Yard: the rows are read-only and lead to Yard's People, and removing a person in Yard deletes their reading data whichever choice is made there (keep and delete are the same here).
 * Used by: SettingsPage (People).
 */
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { Segmented } from '@frameer/components/ui/Segmented';
import { Avatar } from '@frameer/components/ui/Avatar';
import { DANGER_BUTTON, FIELD, Group, Note, ROW_BUTTON, Row, SAVE_BUTTON, StatTile, StatTiles, StatsGroup } from '@frameer/settings';
import { api, apiErrorMessage } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { personHue } from '@/lib/personHue';
import type { Person } from '@/types/api';
import { useUnsavedText } from '../unsavedText';

type Role = 'admin' | 'member';
const ROLE_WORDS: Record<Person['role'], string> = { owner: 'Owner', admin: 'Admin', member: 'Member' };
const ROLE_OPTIONS: ReadonlyArray<{ id: Role; label: string }> = [
  { id: 'member', label: 'Member' },
  { id: 'admin', label: 'Admin' },
];

function PersonRow({ person, self, managed, yardUrl, onChanged, onError }: { person: Person; self: boolean; managed: boolean; yardUrl: string; onChanged: () => void; onError: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const fixed = person.role === 'owner' || self || managed;
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await task();
      onChanged();
    } catch (err) {
      onError(apiErrorMessage(err, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  const hint = [person.email, person.enabled ? null : 'Turned off', self ? 'You' : null].filter(Boolean).join(' · ');
  const lead = <Avatar name={person.name} hue={personHue(person.id)} size="lg" className="h-8 w-8 text-[12px]" />;
  if (fixed) {
    return <Row lead={lead} label={person.name} hint={hint} value={ROLE_WORDS[person.role]} off={!person.enabled} href={managed && yardUrl ? `${yardUrl}/people` : undefined} external={managed && yardUrl !== ''} testId={`person-${person.id}`} />;
  }
  return (
    <Row lead={lead} label={person.name} hint={hint} value={ROLE_WORDS[person.role]} off={!person.enabled} name={`Change ${person.name}`} testId={`person-${person.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented<Role> label={`Role of ${person.name}`} options={ROLE_OPTIONS} value={person.role === 'admin' ? 'admin' : 'member'} disabled={busy} onChange={(role) => void run(() => api.changePerson(person.id, { role }))} />
        <button type="button" className={ROW_BUTTON} disabled={busy} onClick={() => void run(() => api.changePerson(person.id, { enabled: !person.enabled }))}>
          {person.enabled ? 'Turn off' : 'Turn on'}
        </button>
        <button type="button" className={`${ROW_BUTTON} ml-auto text-[var(--hue-red-ink)]`} disabled={busy} aria-expanded={removing} onClick={() => setRemoving(!removing)}>
          Remove…
        </button>
      </div>
      {removing ? (
        <div className="space-y-2">
          <p className="text-[13px] text-[var(--ink-2)]">Their feeds, books, progress and everything else they have here are deleted. This cannot be undone.</p>
          <div className="flex justify-end">
            <button type="button" className={DANGER_BUTTON} disabled={busy} onClick={() => void run(() => api.removePerson(person.id))}>
              Remove {person.name}
            </button>
          </div>
        </div>
      ) : null}
    </Row>
  );
}

function AddPerson({ onAdded }: { onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('member');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const ready = name.trim() !== '' && email.trim() !== '' && password.length >= 8;
  useUnsavedText('people-add', open && (name !== '' || email !== '' || password !== ''));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.addPerson({ name: name.trim(), email: email.trim(), role, password });
      setName('');
      setEmail('');
      setPassword('');
      setRole('member');
      setOpen(false);
      onAdded();
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not add the person. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  const field = (key: string, label: string, value: string, set: (v: string) => void, type = 'text', autoComplete = 'off') => (
    <div className="space-y-1">
      <label htmlFor={`${id}-${key}`} className="block text-[12.5px] font-medium text-[var(--ink-2)]">
        {label}
      </label>
      <input id={`${id}-${key}`} type={type} autoComplete={autoComplete} className={FIELD} value={value} onChange={(e) => set(e.target.value)} />
    </div>
  );
  return (
    <Row line="plus" label="Add a person" hint="They start with an empty library" open={open} onOpenChange={setOpen} testId="people-add">
      <form className="space-y-2.5" aria-label="Add a person" onSubmit={(e) => void submit(e)}>
        {field('name', 'Name', name, setName)}
        {field('email', 'E-mail', email, setEmail, 'email')}
        {field('password', 'Initial password (at least 8 characters)', password, setPassword, 'password', 'new-password')}
        <div className="flex flex-wrap items-center gap-2">
          <Segmented<Role> label="Role" options={ROLE_OPTIONS} value={role} onChange={setRole} />
          <span className="flex-1" />
          <button type="submit" className={SAVE_BUTTON} disabled={busy || !ready}>
            {busy ? 'Adding…' : 'Add person'}
          </button>
        </div>
        {error ? (
          <p role="alert" className="text-[12.5px] text-[var(--hue-red-ink)]">
            {error}
          </p>
        ) : null}
        <p className="text-[12.5px] text-[var(--ink-2)]">They sign in with their e-mail and this password, and can change it under Account.</p>
      </form>
    </Row>
  );
}

export default function PeopleSection() {
  const me = useAuthStore((s) => s.user);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [managed, setManaged] = useState(false);
  const [yardUrl, setYardUrl] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .getPeople()
      .then((r) => {
        setPeople(r.people);
        setManaged(r.managed);
        setYardUrl(r.yard_url);
        setError(null);
      })
      .catch((err) => setError(apiErrorMessage(err, 'Could not load the people.')));
  }, []);
  useEffect(load, [load]);

  const admins = people?.filter((p) => p.role !== 'member').length ?? 0;
  const off = people?.filter((p) => !p.enabled).length ?? 0;

  return (
    <>
      {error ? <Note role="alert">{error}</Note> : null}
      {people ? (
        <StatsGroup title="Who is here" testId="people-stats">
          <StatTiles label="People in numbers">
            <StatTile line="people" label="People" value={people.length.toLocaleString()} hint="Each with their own library" />
            <StatTile line="crown" label="Owner and admins" value={admins.toLocaleString()} hint="Run the server's settings" />
            <StatTile line="lock" label="Turned off" value={off.toLocaleString()} hint={off === 0 ? 'Everyone can sign in' : 'Cannot sign in'} />
          </StatTiles>
        </StatsGroup>
      ) : !error ? (
        <Note role="status">Loading…</Note>
      ) : null}
      {people ? (
        <Group
          title="People"
          foot={managed ? 'Names, e-mails and roles are changed in Yard. Removing a person in Yard deletes everything they have here.' : 'The owner is fixed; nobody changes their own role.'}
          testId="people-list"
        >
          {people.map((p) => (
            <PersonRow key={p.id} person={p} self={p.id === me?.id} managed={managed} yardUrl={yardUrl} onChanged={load} onError={setError} />
          ))}
          {managed ? yardUrl ? <Row line="plus" label="Add a person in Yard" href={`${yardUrl}/people`} external /> : null : <AddPerson onAdded={load} />}
        </Group>
      ) : null}
    </>
  );
}
