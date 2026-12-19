/**
 * @file ClaimForm.tsx
 * @description The page behind the claim link Yard hands out after setting Lighthouse up (docs/api/setup.md): it says who the link is for, takes a password of 8 to 72 characters (under Yard none: one "Open Lighthouse" button), then signs that person in with the token the server hands back and lands in the app. A link that is unknown, used or expired says so plainly and points to the sign-in; the secret is never stored or shown.
 * Used by: the /claim/$token route.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Button, Input } from '@frameer/components';
import { FormError } from '@frameer/shell';
import { useAuthStore } from '@/stores/auth';
import { acceptClaim, lookupClaim, type ClaimDetails } from '@frameer/auth';
import { AuthShell } from './AuthShell';
import { useServerConnection } from './useServerConnection';

type Phase = { kind: 'loading' } | { kind: 'ready'; details: ClaimDetails } | { kind: 'dead' } | { kind: 'error' };

/** The claim screen: the same frame as sign-in, so the person sees which server the link belongs to. */
export function ClaimForm({ secret }: { secret: string }) {
  const connection = useServerConnection();
  const [managed, setManaged] = useState(false);
  return (
    <AuthShell title="Welcome to Lighthouse" subtitle={managed ? 'You sign in with Yard from now on.' : 'Choose a password to finish setting up.'} connection={connection}>
      <ClaimBody secret={secret} onManaged={setManaged} />
    </AuthShell>
  );
}

function ClaimBody({ secret, onManaged }: { secret: string; onManaged: (managed: boolean) => void }) {
  const navigate = useNavigate();
  const adoptToken = useAuthStore((s) => s.adoptToken);
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void lookupClaim(secret).then((r) => {
      if (!live) return;
      if (r.kind === 'ok') onManaged(r.details.managed === true);
      setPhase(r.kind === 'ok' ? { kind: 'ready', details: r.details } : { kind: r.kind });
    });
    return () => {
      live = false;
    };
  }, [secret, onManaged]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const managed = phase.kind === 'ready' && phase.details.managed === true;
    const result = await acceptClaim(secret, managed ? undefined : password);
    if (result.kind === 'ok') {
      const signedIn = await adoptToken(result.username, result.token);
      if (signedIn) {
        navigate({ to: '/', replace: true });
        return;
      }
      setError('Your password is set. Sign in with your email and that password.');
      setBusy(false);
      return;
    }
    if (result.kind === 'dead') setPhase({ kind: 'dead' });
    else setError(result.kind === 'invalid' ? result.message : 'Lighthouse did not answer. Try again.');
    setBusy(false);
  };

  if (phase.kind === 'loading') {
    return (
      <p className="m-0 text-sm text-[var(--ink-2)]" role="status">
        Checking your link…
      </p>
    );
  }
  if (phase.kind === 'dead') {
    return (
      <div className="space-y-4">
        <FormError message="This link has been used or has expired. Links last one hour." />
        <Button type="button" variant="primary" size="md" className="w-full" onClick={() => navigate({ to: '/login', replace: true })}>
          Go to sign in
        </Button>
      </div>
    );
  }
  if (phase.kind === 'error') {
    return <FormError message="Lighthouse did not answer. Reload to try again." />;
  }

  const managed = phase.details.managed === true;
  return (
    <form className="space-y-4" aria-label={managed ? 'Open Lighthouse' : 'Set your password'} onSubmit={submit}>
      <p className="m-0 text-sm text-[var(--ink-2)]">
        {phase.details.person.name}, your sign-in is {phase.details.person.email}.
      </p>
      <FormError message={error} />
      {!managed && (
        <Input
          type="password"
          label="Choose a password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={8}
          maxLength={72}
          autoComplete="new-password"
        />
      )}
      <Button type="submit" variant="primary" size="md" className="w-full" disabled={busy}>
        {busy ? 'Opening…' : managed ? 'Open Lighthouse' : 'Set password and sign in'}
      </Button>
    </form>
  );
}
