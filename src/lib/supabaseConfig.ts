import { isPublicSupabaseKey, supabaseProjectUrl } from './supabaseShared';

export interface SupabaseConfig { url: string; key: string }
export { isPublicSupabaseKey, supabaseProjectUrl } from './supabaseShared';

declare global {
  interface Window {
    /** Public Supabase values injected at runtime by the server/worker (`/__clab/config.js`). */
    __CLAB_PUBLIC_CONFIG__?: { supabaseUrl?: unknown; supabasePublishableKey?: unknown };
  }
}

/** Runtime-injected public config; used when the bundle was built without `VITE_SUPABASE_*` values. */
function runtimePublicConfig(): { url: string | null; key?: string } {
  if (typeof window === 'undefined') return { url: null };
  const raw = window.__CLAB_PUBLIC_CONFIG__;
  return {
    url: typeof raw?.supabaseUrl === 'string' ? supabaseProjectUrl(raw.supabaseUrl) : null,
    key: typeof raw?.supabasePublishableKey === 'string' ? raw.supabasePublishableKey.trim() : undefined,
  };
}

export function supabaseBrowserConfig(): SupabaseConfig | null {
  const runtime = runtimePublicConfig();
  const url = supabaseProjectUrl(import.meta.env?.VITE_SUPABASE_URL) ?? runtime.url;
  const buildKey = (import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env?.VITE_SUPABASE_ANON_KEY)?.trim();
  const key = [buildKey, runtime.key].find((candidate): candidate is string => candidate !== undefined && isPublicSupabaseKey(candidate));
  return url && key ? { url, key } : null;
}

export function isSupabaseConfigured(): boolean {
  return supabaseBrowserConfig() !== null;
}

/** Mobile browsers are more reliable with a same-tab redirect than a popup. */
export function prefersGoogleRedirect(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent, maxTouchPoints = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints): boolean {
  return /Android|iPhone|iPad|iPod|IEMobile|Mobile/i.test(userAgent)
    || (maxTouchPoints > 1 && /Macintosh|Mac OS X/i.test(userAgent));
}
