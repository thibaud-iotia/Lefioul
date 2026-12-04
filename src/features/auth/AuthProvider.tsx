import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useServices } from '../../app/ServicesContext';
import type { UserProfile } from '../../domain/user';
import type { OAuthProvider } from '../../ports';

interface AuthState {
  readonly user: UserProfile | null;
  readonly status: 'loading' | 'ready';
}

interface AuthActions {
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<void>;
  signInWithProvider(provider: OAuthProvider): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  updateDisplayName(name: string): Promise<void>;
  signOut(): Promise<void>;
  deleteAccount(): Promise<void>;
  readonly supportsOAuth: boolean;
}

/*
 * State and actions live in two contexts: components that only trigger actions
 * (buttons) never re-render when the user object changes.
 */
const AuthStateContext = createContext<AuthState | null>(null);
const AuthActionsContext = createContext<AuthActions | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { auth } = useServices();
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>({ user: null, status: 'loading' });

  useEffect(() => {
    let alive = true;
    auth.getCurrentUser().then((user) => alive && setState({ user, status: 'ready' }));
    const unsubscribe = auth.onChange((user) => setState({ user, status: 'ready' }));
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [auth]);

  const actions = useMemo<AuthActions>(
    () => ({
      supportsOAuth: auth.supportsOAuth,
      signIn: async (email, password) => {
        setState({ user: await auth.signIn(email, password), status: 'ready' });
      },
      signUp: async (email, password) => {
        setState({ user: await auth.signUp(email, password), status: 'ready' });
      },
      signInWithProvider: (provider) => auth.signInWithProvider(provider),
      sendPasswordReset: (email) => auth.sendPasswordReset(email),
      updateDisplayName: async (name) => {
        setState({ user: await auth.updateDisplayName(name), status: 'ready' });
      },
      signOut: async () => {
        await auth.signOut();
        queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'stations' });
        setState({ user: null, status: 'ready' });
      },
      deleteAccount: async () => {
        await auth.deleteAccount();
        queryClient.clear();
        setState({ user: null, status: 'ready' });
      },
    }),
    [auth, queryClient],
  );

  return (
    <AuthActionsContext.Provider value={actions}>
      <AuthStateContext.Provider value={state}>{children}</AuthStateContext.Provider>
    </AuthActionsContext.Provider>
  );
}

export function useAuthState(): AuthState {
  const ctx = useContext(AuthStateContext);
  if (!ctx) throw new Error('useAuthState must be used inside <AuthProvider>');
  return ctx;
}

export function useAuthActions(): AuthActions {
  const ctx = useContext(AuthActionsContext);
  if (!ctx) throw new Error('useAuthActions must be used inside <AuthProvider>');
  return ctx;
}

/** For screens rendered behind the auth guard. */
export function useCurrentUser(): UserProfile {
  const { user } = useAuthState();
  if (!user) throw new Error('useCurrentUser called without an authenticated user');
  return user;
}
