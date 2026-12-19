/**
 * Authentication Store
 * Manages Lighthouse authentication state: the signed-in user, the e-mail they used and a persisted server origin.
 * Sign-in is PocketBase's: the password goes to `auth-with-password` once and only the returned token is kept (api/session); the password is never stored. The signed-in session ends when the server refuses to renew the token.
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api } from '@/api/client';
import { onSessionExpired, signIn } from '@/api/session';
import { getConfiguredServerUrl, normalizeServerUrl, setServerUrlOverride, setStoredServerUrl } from '@/api/base-url';
import { describeLoginError, probeServer, serverHost } from '@/api/connection';
import { isNetworkError } from '@frameer/lib/errors';
import { resetSuiteApps } from '@frameer/shell';
import type { User } from '@/types/api';
import { KEYS } from '@/lib/storage-keys';
import { adoptPerson } from '@/lib/person-switch';
import { isAdminUser } from '@/lib/roles';

/** Someone else is on this device now: the stores in memory hold the last person's lists, so the app starts over (their token is already kept). */
async function startCleanIfAnotherPerson(userId: string): Promise<void> {
  if (await adoptPerson(userId)) window.location.replace('/');
}

interface AuthState {
  // State
  user: User | null;
  /** The e-mail address signed in with, for display. */
  username: string;
  serverUrl: string;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;

  // Actions
  /** With `keepSignedIn` false the session lasts until the tab or window closes. */
  login: (username: string, password: string, serverUrl: string, keepSignedIn?: boolean) => Promise<boolean>;
  logout: () => void;
  checkAuth: () => Promise<boolean>;
  /** Keep the new token a password change returned (the old one stopped working). */
  setToken: (token: string) => void;
  /** Go straight in with a token the server handed over (the claim link's accept answers one). */
  adoptToken: (username: string, token: string) => Promise<boolean>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      // Initial state
      user: null,
      username: '',
      serverUrl: getConfiguredServerUrl(),
      isAuthenticated: false,
      isLoading: false,
      error: null,

      // Login with an e-mail and a password. The server is validated, probed and authenticated against BEFORE it is
      // stored, so a wrong address never stays behind. Order: probe /health, PocketBase sign-in, then /v1/me.
      login: async (username: string, password: string, serverUrl: string, keepSignedIn = true) => {
        set({ isLoading: true, error: null });

        let host = serverUrl;
        let reachable = true;
        try {
          const normalizedServerUrl = normalizeServerUrl(serverUrl);
          host = serverHost(normalizedServerUrl, typeof window === 'undefined' ? '' : window.location.host);

          setServerUrlOverride(normalizedServerUrl);
          reachable = (await probeServer(normalizedServerUrl)) === 'ok';
          if (!reachable) throw new Error(`Can't reach ${host}.`);

          const { token } = await signIn(username, password);
          api.setToken(token, keepSignedIn);

          // Test the connection by fetching user info
          const user = await api.getCurrentUser();
          await startCleanIfAnotherPerson(user.id);

          setStoredServerUrl(normalizedServerUrl);
          set({
            user,
            username,
            serverUrl: normalizedServerUrl,
            isAuthenticated: true,
            isLoading: false,
            error: null,
          });

          return true;
        } catch (error) {
          api.clearCredentials();
          set({
            user: null,
            isAuthenticated: false,
            isLoading: false,
            error: describeLoginError(error, host, reachable),
          });
          return false;
        } finally {
          setServerUrlOverride(null);
        }
      },

      // Logout
      logout: () => {
        api.clearCredentials();
        resetSuiteApps();
        set({
          user: null,
          username: '',
          serverUrl: get().serverUrl,
          isAuthenticated: false,
          error: null,
        });
      },

      // A password change ends every older token, so the answer's new one replaces it.
      setToken: (token: string) => {
        api.setToken(token);
      },

      adoptToken: async (username: string, token: string) => {
        set({ isLoading: true, error: null });
        try {
          api.setToken(token);
          const user = await api.getCurrentUser();
          await startCleanIfAnotherPerson(user.id);
          set({ user, username, isAuthenticated: true, isLoading: false, error: null });
          return true;
        } catch (error) {
          api.clearCredentials();
          set({ user: null, isAuthenticated: false, isLoading: false, error: describeLoginError(error, serverHost(get().serverUrl, typeof window === 'undefined' ? '' : window.location.host), true) });
          return false;
        }
      },

      // Check if stored credentials are still valid
      checkAuth: async () => {
        const { serverUrl, user } = get();

        // No token, no session: a save that holds only a password signs in again.
        if (!api.isAuthenticated()) {
          return false;
        }

        set({ isLoading: true });

        try {
          const user = await api.getCurrentUser();

          set({
            user,
            serverUrl,
            isAuthenticated: true,
            isLoading: false,
            error: null,
          });

          return true;
        } catch (error) {
          // Only a refused token ends the session. A network failure or a server having a bad moment keeps it: a cached user means the app opens offline.
          const refused = error instanceof Error && /\b401\b/.test(error.message);
          if (!refused && (isNetworkError(error) || user)) {
            set({
              user,
              serverUrl,
              isAuthenticated: user !== null,
              isLoading: false,
              error: null,
            });
            return user !== null;
          }

          if (refused) api.clearCredentials();
          set({
            user: null,
            isAuthenticated: false,
            isLoading: false,
            error: null,
          });
          return false;
        }
      },
    }),
    {
      name: KEYS.auth,
      // Version 1: no password in the store. Loading a save that holds one drops it (and writes the save back without it).
      version: 1,
      migrate: (persisted) => {
        const rest = { ...((persisted ?? {}) as Record<string, unknown>) };
        delete rest.password;
        return rest as unknown as AuthState;
      },
      partialize: (state) => ({
        user: state.user,
        username: state.username,
        serverUrl: state.serverUrl,
      }),
    }
  )
);

// The server refused to renew the token: the session is over. The route guard sends the person to sign-in; queued changes stay in the sync queue.
onSessionExpired(() => {
  useAuthStore.setState({ user: null, isAuthenticated: false, isLoading: false, error: null });
});

/** Is the signed-in person the owner or an admin of this server? */
export function useIsAdmin(): boolean {
  return useAuthStore((s) => isAdminUser(s.user));
}
