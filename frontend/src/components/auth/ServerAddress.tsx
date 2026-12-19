/**
 * @file ServerAddress.tsx
 * @description The "Change server address" link under the sign-in form (for signing in to another server than the one that served the app). It turns into an address field in place: Enter or leaving the field applies the address, Escape cancels, and a refused address says why in an alert. The server's status itself is the chip in AuthShell.
 * Used by: LoginForm.
 */
import { useEffect, useRef, useState } from 'react';
import { Input } from '@frameer/components';
import type { ServerConnection } from './useServerConnection';

export function ServerAddress({ connection }: { connection: ServerConnection }) {
  const { serverUrl, error, change, clearError } = connection;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const linkRef = useRef<HTMLButtonElement>(null);
  const done = useRef(false);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const open = () => {
    done.current = false;
    setDraft(serverUrl);
    clearError();
    setEditing(true);
  };

  const close = () => {
    done.current = true;
    setEditing(false);
    requestAnimationFrame(() => linkRef.current?.focus());
  };

  const commit = async () => {
    if (done.current) return;
    if (draft.trim() === serverUrl) {
      close();
      return;
    }
    done.current = true;
    const accepted = await change(draft);
    if (accepted) close();
    else {
      done.current = false;
      inputRef.current?.focus();
    }
  };

  return (
    <div className="signin-server">
      {editing ? (
        <Input
          ref={inputRef}
          label="Server address"
          type="text"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={error ? 'signin-server-error' : undefined}
          placeholder={window.location.host}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              clearError();
              close();
            }
          }}
        />
      ) : (
        <button ref={linkRef} type="button" className="signin-change" onClick={open}>
          Change server address
        </button>
      )}
      {error ? (
        <p id="signin-server-error" className="signin-srv-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
