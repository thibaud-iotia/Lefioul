import { createClient } from '@supabase/supabase-js';
import { SupabaseAuthService } from './SupabaseAuthService';
import {
  SupabaseAlertsRepository,
  SupabaseFavoritesRepository,
  SupabasePreferencesRepository,
} from './SupabaseUserDataRepositories';

export function createSupabaseServices(url: string, anonKey: string) {
  const client = createClient(url, anonKey, {
    auth: {
      // PKCE returns ?code= in the query string, which doesn't clash with the HashRouter.
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  const redirectTo = `${window.location.origin}${import.meta.env.BASE_URL}`;
  return {
    auth: new SupabaseAuthService(client, redirectTo),
    favorites: new SupabaseFavoritesRepository(client),
    preferences: new SupabasePreferencesRepository(client),
    alerts: new SupabaseAlertsRepository(client),
  };
}
