import type { UserProfile } from '../../domain/user';
import type { AuthService, KeyValueStore, OAuthProvider } from '../../ports';

interface StoredUser extends UserProfile {
  readonly passwordHash: string;
}

const USERS_KEY = 'local-auth:users';
const SESSION_KEY = 'local-auth:session';

async function hash(text: string): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return btoa(text);
}

const randomId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const toProfile = ({ id, email, displayName }: StoredUser): UserProfile => ({ id, email, displayName });

/**
 * In-browser account used when Supabase is not configured (local dev, e2e tests).
 * NOT a security boundary — data never leaves the device.
 */
export class LocalAuthService implements AuthService {
  readonly supportsOAuth = false;
  private readonly listeners = new Set<(u: UserProfile | null) => void>();

  constructor(private readonly store: KeyValueStore) {}

  async getCurrentUser(): Promise<UserProfile | null> {
    const id = this.store.get<string>(SESSION_KEY);
    const user = id ? this.users()[id] : undefined;
    return user ? toProfile(user) : null;
  }

  onChange(listener: (user: UserProfile | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async signIn(email: string, password: string): Promise<UserProfile> {
    const user = Object.values(this.users()).find((u) => u.email === email.trim().toLowerCase());
    if (!user || user.passwordHash !== (await hash(password))) throw new Error('E-mail ou mot de passe incorrect');
    return this.startSession(user);
  }

  async signUp(email: string, password: string): Promise<UserProfile> {
    const normalized = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(normalized)) throw new Error('E-mail invalide');
    if (password.length < 6) throw new Error('Mot de passe : 6 caractères minimum');
    const users = this.users();
    if (Object.values(users).some((u) => u.email === normalized)) throw new Error('Un compte existe déjà avec cet e-mail');
    const user: StoredUser = {
      id: randomId(),
      email: normalized,
      displayName: capitalize(normalized.split('@')[0] ?? ''),
      passwordHash: await hash(password),
    };
    this.store.set(USERS_KEY, { ...users, [user.id]: user });
    return this.startSession(user);
  }

  async signInWithProvider(_provider: OAuthProvider): Promise<void> {
    throw new Error('Connexion Google disponible une fois Supabase configuré');
  }

  async sendPasswordReset(_email: string): Promise<void> {
    /* no-op locally */
  }

  async updateDisplayName(name: string): Promise<UserProfile> {
    const current = await this.requireUser();
    const updated: StoredUser = { ...current, displayName: name.trim() || current.displayName };
    this.store.set(USERS_KEY, { ...this.users(), [updated.id]: updated });
    const profile = toProfile(updated);
    this.emit(profile);
    return profile;
  }

  async signOut(): Promise<void> {
    this.store.remove(SESSION_KEY);
    this.emit(null);
  }

  async deleteAccount(): Promise<void> {
    const current = await this.requireUser();
    const users = { ...this.users() };
    delete users[current.id];
    this.store.set(USERS_KEY, users);
    await this.signOut();
  }

  private users(): Record<string, StoredUser> {
    return this.store.get<Record<string, StoredUser>>(USERS_KEY) ?? {};
  }

  private async requireUser(): Promise<StoredUser> {
    const id = this.store.get<string>(SESSION_KEY);
    const user = id ? this.users()[id] : undefined;
    if (!user) throw new Error('Non connecté');
    return user;
  }

  private startSession(user: StoredUser): UserProfile {
    this.store.set(SESSION_KEY, user.id);
    const profile = toProfile(user);
    this.emit(profile);
    return profile;
  }

  private emit(user: UserProfile | null) {
    this.listeners.forEach((l) => l(user));
  }
}

function capitalize(s: string) {
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
}
