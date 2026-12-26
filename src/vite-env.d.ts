/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public Supabase project URL and publishable (or legacy anon) key. Never use a service-role key. */
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
}
