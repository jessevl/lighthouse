/**
 * @file LoginForm.tsx
 * @description The sign-in screen: Email address, Password, "Keep me signed in" (unchecked, the token goes to sessionStorage and the session ends with the tab) and the button on Frameer's shared sign-in parts, with plain-language errors from the auth store in a Frameer FormError, and the quiet link that changes the server. The chip in the shell says which server the form will use; the auth store only stores it once sign-in works.
 * Used by: the /login route.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Button, Input } from '@frameer/components';
import { AuthEmailInput, AuthHint, ContinueWithYard, FormError, KeepSignedIn } from '@frameer/shell';
import { useAuthStore } from '@/stores/auth';
import { fetchSuiteInfo } from '@/api/suite';
import { beginSuiteSignIn, recallReturn, type SuiteInfo } from '@/lib/suite-flow';
import { SESSION_KEYS } from '@/lib/storage-keys';
import { AuthShell } from './AuthShell';
import { ServerAddress } from './ServerAddress';
import { useServerConnection } from './useServerConnection';

export function LoginForm() {
  const navigate = useNavigate();
  const { login, isLoading, error } = useAuthStore();
  const connection = useServerConnection();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [suite, setSuite] = useState<SuiteInfo>({ managed: false });

  // Under Yard the sign-in starts there. Nobody, the owner included, has a password form then.
  useEffect(() => {
    let live = true;
    void fetchSuiteInfo().then((info) => live && setSuite(info));
    return () => {
      live = false;
    };
  }, [connection.serverUrl]);

  const continueWithYard = () => {
    if (!suite.managed) return;
    window.location.assign(beginSuiteSignIn(suite, recallReturn(), window.location.origin));
  };

  // On a public name (Yard's gate) the only way in is Yard: go there once per tab. A refusal or an error comes back to
  // this page and must not loop; the button stays for a retry.
  const autoYard = suite.managed && suite.public;
  useEffect(() => {
    if (!autoYard || sessionStorage.getItem(SESSION_KEYS.suiteAuto)) return;
    sessionStorage.setItem(SESSION_KEYS.suiteAuto, '1');
    continueWithYard();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- starts once when the info says public
  }, [autoYard]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const success = await login(email.trim(), password, connection.serverUrl, keepSignedIn);
    if (success) navigate({ to: '/', replace: true });
  };

  const form = (
    <form className="space-y-4" aria-label="Sign in" onSubmit={handleSubmit}>
        <FormError message={error} />
        <AuthEmailInput value={email} onChange={setEmail} />
        <Input
          type="password"
          label="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="current-password"
        />
        <KeepSignedIn checked={keepSignedIn} onChange={setKeepSignedIn} />
        <Button type="submit" variant="primary" size="md" className="w-full" disabled={isLoading || !email.trim() || !password}>
          {isLoading ? 'Signing in…' : 'Sign in'}
        </Button>
        <AuthHint small>Forgot your password? Ask the person who runs this server to reset it.</AuthHint>
    </form>
  );

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to read and listen on this server." connection={connection}>
      {suite.managed ? (
        <div className="space-y-4" data-testid="managed-sign-in">
          <ContinueWithYard onClick={continueWithYard} />
        </div>
      ) : (
        form
      )}
      <div className="mt-4">
        <ServerAddress connection={connection} />
      </div>
    </AuthShell>
  );
}
