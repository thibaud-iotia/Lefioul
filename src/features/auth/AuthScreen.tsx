import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router';
import { Button, Input } from '../../ui/ds';
import { AppIcon, Screen, SplashScreen } from '../../ui/layout';
import type { OAuthProvider } from '../../ports';
import { useAuthActions, useAuthState } from './AuthProvider';
import './auth.css';

type Mode = 'signin' | 'signup' | 'reset';

const TITLES: Record<Mode, string> = { signin: 'Se connecter', signup: 'Créer mon compte', reset: 'Envoyer le lien' };

/** 3a — Connexion / inscription (compte obligatoire). */
export default function AuthScreen() {
  const { user, status } = useAuthState();
  const { signIn, signUp, signInWithProvider, sendPasswordReset, supportsOAuth } = useAuthActions();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status === 'loading') return <SplashScreen />;
  if (user) return <Navigate to="/" replace />;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Une erreur est survenue');
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (mode === 'reset') {
      void run(async () => {
        await sendPasswordReset(email);
        setInfo('Si un compte existe, un e-mail de réinitialisation a été envoyé.');
      });
    } else {
      void run(() => (mode === 'signin' ? signIn(email, password) : signUp(email, password)));
    }
  };

  const oauth = (provider: OAuthProvider) => void run(() => signInWithProvider(provider));

  return (
    <Screen testId="auth-screen">
      <div className="auth">
        <div className="auth__brand">
          <AppIcon />
          <h1 className="auth__name">LeFioul</h1>
          <p className="auth__tagline">Trouve la station la moins chère, près de toi.</p>
        </div>

        <form className="auth__form" onSubmit={onSubmit} noValidate>
          <Input
            type="email"
            placeholder="E-mail"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          {mode !== 'reset' && (
            <Input
              type="password"
              placeholder="Mot de passe"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
          {error && (
            <div className="banner banner--error" role="alert">
              {error}
            </div>
          )}
          {info && (
            <div className="banner banner--info" role="status">
              {info}
            </div>
          )}
          <Button type="submit" block size="lg" disabled={busy}>
            {TITLES[mode]}
          </Button>

          {mode !== 'reset' && (
            <>
              <div className="auth__or">
                <span />
                ou
                <span />
              </div>
              <Button variant="secondary" block onClick={() => oauth('google')} disabled={busy || !supportsOAuth}>
                Continuer avec Google
              </Button>
            </>
          )}
        </form>

        <div className="auth__links">
          {mode === 'signin' ? (
            <>
              Pas de compte ?{' '}
              <button type="button" className="link-btn link-btn--strong" onClick={() => setMode('signup')}>
                Créer un compte
              </button>
              <br />
              <button type="button" className="link-btn" onClick={() => setMode('reset')}>
                Mot de passe oublié
              </button>
            </>
          ) : (
            <>
              Déjà un compte ?{' '}
              <button type="button" className="link-btn link-btn--strong" onClick={() => setMode('signin')}>
                Se connecter
              </button>
            </>
          )}
        </div>
      </div>
    </Screen>
  );
}
