import type { ComponentType } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuthState } from './AuthProvider';
import { usePreferences } from '../preferences/usePreferences';
import { SplashScreen } from '../../ui/layout/SplashScreen';

interface GuardOptions {
  /** Also require the onboarding to be completed (default true). */
  readonly requireOnboarding?: boolean;
}

/**
 * HOC: renders the wrapped screen only for authenticated users ("compte obligatoire"),
 * otherwise redirects to /auth (or /onboarding when not onboarded yet).
 */
export function withAuthGuard<P extends object>(Component: ComponentType<P>, { requireOnboarding = true }: GuardOptions = {}) {
  function Guarded(props: P) {
    const { user, status } = useAuthState();
    const { prefs, isLoading } = usePreferences();
    const location = useLocation();

    if (status === 'loading') return <SplashScreen />;
    if (!user) return <Navigate to="/auth" replace state={{ from: location.pathname }} />;
    // Trust the local mirror when it says "onboarded" (instant boot); otherwise wait for the server.
    if (requireOnboarding && !prefs.onboarded) {
      return isLoading ? <SplashScreen /> : <Navigate to="/onboarding" replace />;
    }
    return <Component {...props} />;
  }
  Guarded.displayName = `withAuthGuard(${Component.displayName ?? Component.name})`;
  return Guarded;
}
