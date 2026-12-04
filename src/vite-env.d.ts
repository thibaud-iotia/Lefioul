/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_BASE?: string;
  readonly VITE_DISABLE_PWA?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
