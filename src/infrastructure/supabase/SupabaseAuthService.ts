import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { UserProfile } from '../../domain/user';
import type { AuthService, OAuthProvider } from '../../ports';

const toProfile = (u: User): UserProfile => {
  const email = u.email ?? '';
  const meta = (u.user_metadata ?? {}) as { display_name?: string; full_name?: string; name?: string };
  const fallback = email.split('@')[0] ?? '';
  return {
    id: u.id,
    email,
    displayName: meta.display_name ?? meta.full_name ?? meta.name ?? fallback.charAt(0).toUpperCase() + fallback.slice(1),
  };
};

const translate = (message: string): string => {
  if (/invalid login credentials/i.test(message)) return 'E-mail ou mot de passe incorrect';
  if (/already registered/i.test(message)) return 'Un compte existe déjà avec cet e-mail';
  if (/password should be at least/i.test(message)) return 'Mot de passe : 6 caractères minimum';
  if (/email not confirmed/i.test(message)) return 'Confirme ton e-mail avant de te connecter';
  return message;
};

export class SupabaseAuthService implements AuthService {
  readonly supportsOAuth = true;

  constructor(
    private readonly client: SupabaseClient,
    private readonly redirectTo: string,
  ) {}

  async getCurrentUser(): Promise<UserProfile | null> {
    const { data } = await this.client.auth.getSession();
    return data.session?.user ? toProfile(data.session.user) : null;
  }

  onChange(listener: (user: UserProfile | null) => void): () => void {
    const { data } = this.client.auth.onAuthStateChange((_event, session) => {
      listener(session?.user ? toProfile(session.user) : null);
    });
    return () => data.subscription.unsubscribe();
  }

  async signIn(email: string, password: string): Promise<UserProfile> {
    const { data, error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw new Error(translate(error.message));
    return toProfile(data.user);
  }

  async signUp(email: string, password: string): Promise<UserProfile> {
    const { data, error } = await this.client.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: this.redirectTo },
    });
    if (error) throw new Error(translate(error.message));
    if (!data.user) throw new Error('Inscription impossible');
    if (!data.session) throw new Error('Compte créé : confirme ton e-mail puis connecte-toi');
    return toProfile(data.user);
  }

  async signInWithProvider(provider: OAuthProvider): Promise<void> {
    const { error } = await this.client.auth.signInWithOAuth({ provider, options: { redirectTo: this.redirectTo } });
    if (error) throw new Error(translate(error.message));
  }

  async sendPasswordReset(email: string): Promise<void> {
    const { error } = await this.client.auth.resetPasswordForEmail(email, { redirectTo: this.redirectTo });
    if (error) throw new Error(translate(error.message));
  }

  async updateDisplayName(name: string): Promise<UserProfile> {
    const { data, error } = await this.client.auth.updateUser({ data: { display_name: name.trim() } });
    if (error) throw new Error(translate(error.message));
    return toProfile(data.user);
  }

  async signOut(): Promise<void> {
    await this.client.auth.signOut();
  }

  async deleteAccount(): Promise<void> {
    // SECURITY DEFINER function, see supabase/schema.sql
    const { error } = await this.client.rpc('delete_user');
    if (error) throw new Error(translate(error.message));
    await this.client.auth.signOut();
  }
}
