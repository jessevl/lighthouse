/**
 * @file AccountSection.tsx
 * @description Settings › Account: who is signed in (their avatar, name and e-mail) with Log out, and the password. The password is a row that opens in place to the current and the new password twice, with Change password; the change signs out every other device and keeps this one (the answer's new token). Under Yard the name, e-mail and password are Yard's: the rows say so and lead to Yard's account page. The server's own settings are on Server.
 * Used by: SettingsPage (Account).
 */
import { useState, type FormEvent } from 'react';
import { FIELD, Group, Note, ROW_BUTTON, Row, SAVE_BUTTON } from '@frameer/settings';
import { Avatar } from '@frameer/components/ui/Avatar';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { personHue } from '@/lib/personHue';
import { useUnsavedText } from '../unsavedText';

function PasswordRow() {
  const setToken = useAuthStore((s) => s.setToken);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useUnsavedText('account-password', open && (current !== '' || next !== '' || confirm !== ''));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!current || !next) return setError('Fill in both the current and the new password');
    if (next.length < 8) return setError('The new password needs at least 8 characters');
    if (next !== confirm) return setError('The new password and its confirmation differ');
    if (next === current) return setError('The new password must differ from the current one');
    setBusy(true);
    try {
      // The change ends every older token; the answer's new one keeps this device signed in.
      const { token } = await api.changePassword(current, next);
      setToken(token);
      setCurrent('');
      setNext('');
      setConfirm('');
      setOpen(false);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change the password');
    } finally {
      setBusy(false);
    }
  };

  const field = (id: string, label: string, value: string, set: (v: string) => void, autoComplete: string) => (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[12.5px] font-medium text-[var(--ink-2)]">
        {label}
      </label>
      <input id={id} type="password" autoComplete={autoComplete} className={FIELD} value={value} onChange={(e) => set(e.target.value)} />
    </div>
  );

  return (
    <Row
      line="key"
      label="Password"
      hint={done ? 'Changed. Other devices were signed out' : 'Other devices are signed out when it changes'}
      value="••••••"
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setError(null);
        setDone(false);
      }}
      testId="account-password"
    >
      <form className="space-y-2.5" aria-label="Change password" onSubmit={(e) => void submit(e)}>
        {field('pw-current', 'Current password', current, setCurrent, 'current-password')}
        {field('pw-new', 'New password (at least 8 characters)', next, setNext, 'new-password')}
        {field('pw-confirm', 'New password again', confirm, setConfirm, 'new-password')}
        {error ? (
          <p role="alert" className="text-[12.5px] text-[var(--hue-red-ink)]">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end">
          <button type="submit" className={SAVE_BUTTON} disabled={busy}>
            {busy ? 'Changing…' : 'Change password'}
          </button>
        </div>
      </form>
    </Row>
  );
}

export default function AccountSection() {
  const { user, logout } = useAuthStore();
  // Under Yard the name, e-mail and password are changed there; nobody has a password sign-in in the app.
  const yardUrl = user?.yard_url ? user.yard_url.replace(/\/+$/, '') : '';
  const name = user?.name || user?.username || 'You';

  const logOut = () => {
    logout();
    window.location.href = '/login';
  };

  return (
    <>
      <Group label="You">
        <Row
          lead={<Avatar name={name} hue={personHue(user?.id ?? '')} size="lg" className="h-9 w-9 text-[13px]" />}
          label={name}
          hint={user?.email || user?.username ? `${user?.email || user?.username} · signed in` : 'Signed in'}
          control={
            <button type="button" className={ROW_BUTTON} onClick={logOut}>
              Log out
            </button>
          }
          testId="account-me"
        />
      </Group>
      {yardUrl ? (
        <Group title="In Yard" foot="Your account is Yard’s: change your name, e-mail and password there.">
          <Row line="user" label="Name" value={name} href={`${yardUrl}/account`} external />
          <Row line="mail" label="E-mail" value={user?.email || user?.username || '—'} href={`${yardUrl}/account`} external />
          <Row line="key" label="Password" value="Set in Yard" href={`${yardUrl}/account`} external />
        </Group>
      ) : (
        <Group title="Sign-in">
          <PasswordRow />
        </Group>
      )}
      {!user ? <Note>Not signed in.</Note> : null}
    </>
  );
}
