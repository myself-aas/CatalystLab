import { isPublicSupabaseKey, supabaseProjectUrl } from './supabaseShared';

export interface SupabaseConfig { url: string; key: string }
export { isPublicSupabaseKey, supabaseProjectUrl } from './supabaseShared';

export function supabaseBrowserConfig(): SupabaseConfig | null {
  const url = supabaseProjectUrl(import.meta.env?.VITE_SUPABASE_URL);
  const key = (import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env?.VITE_SUPABASE_ANON_KEY)?.trim();
  return url && key && isPublicSupabaseKey(key) ? { url, key } : null;
}

export function isSupabaseConfigured(): boolean {
  return supabaseBrowserConfig() !== null;
}

/** Mobile browsers are more reliable with a same-tab redirect than a popup. */
export function prefersGoogleRedirect(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent, maxTouchPoints = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints): boolean {
  return /Android|iPhone|iPad|iPod|IEMobile|Mobile/i.test(userAgent)
    || (maxTouchPoints > 1 && /Macintosh|Mac OS X/i.test(userAgent));
}
