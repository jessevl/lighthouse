/**
 * @file SuiteCallback.tsx
 * @description `/suite/callback`: where Yard sends the browser back after "Continue with Yard" (Yard's docs/api/suite-accounts.md). It reads the id token from the address fragment, clears the fragment at once (history.replaceState) so the token never stays in the address bar, checks `state` against the one kept in sessionStorage, posts the token and nonce to the server, and lands on the page the person started from. A refusal or a state that was not started here says so plainly with a way back to sign-in.
 * Used by: the /suite/callback route.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Button } from '@frameer/components';
import { FormError } from '@frameer/shell';
import { suiteSignIn } from '@/api/suite';
import { readCallback, WRONG_STATE_MESSAGE } from '@/lib/suite-flow';
import { useAuthStore } from '@/stores/auth';
import { AuthShell } from './AuthShell';
import { useServerConnection } from './useServerConnection';

export function SuiteCallback() {
  const connection = useServerConnection();
  return (
    <AuthShell title="Signing you in" subtitle="Finishing your sign-in with Yard." connection={connection}>
      <CallbackBody />
    </AuthShell>
  );
}

function CallbackBody() {
  const navigate = useNavigate();
  const adoptToken = useAuthStore((s) => s.adoptToken);
  const [message, setMessage] = useState<string | null>(null);
  // The fragment is read once: the effect can run twice in development and a state is spent when it is read.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const hash = window.location.hash;
    window.history.replaceState(null, '', window.location.pathname);
    const result = readCallback(hash);
    void (async () => {
      if (result.kind === 'nothing') return void navigate({ to: '/login', replace: true });
      if (result.kind === 'wrong-state') return setMessage(WRONG_STATE_MESSAGE);
      if (result.kind === 'refused') return setMessage(result.message);
      const answer = await suiteSignIn(result.idToken, result.nonce);
      if (answer.kind === 'refused') return setMessage(answer.message);
      if (answer.kind === 'error') return setMessage('Lighthouse did not answer. Try again.');
      if (!(await adoptToken(answer.email, answer.token))) return setMessage('Lighthouse did not answer. Try again.');
      // Land where the person started, as a plain path on this site.
      window.location.replace(result.returnTo);
    })();
  }, [adoptToken, navigate]);

  if (message) {
    return (
      <div className="space-y-4">
        <FormError message={message} />
        <Button type="button" variant="primary" size="md" className="w-full" onClick={() => navigate({ to: '/login', replace: true })}>
          Back to sign in
        </Button>
      </div>
    );
  }
  return (
    <p className="m-0 text-sm text-[var(--ink-2)]" role="status">
      Signing you in…
    </p>
  );
}
