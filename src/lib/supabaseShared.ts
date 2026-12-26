/** The publishable (or legacy anon) key is safe for browsers; never accept a secret key. */
export function isPublicSupabaseKey(value: string | undefined): boolean {
  if (!value?.trim() || value.trim().startsWith('sb_secret_')) return false;
  const parts = value.trim().split('.');
  if (parts.length === 3) {
    try {
      const encoded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      if (typeof atob !== 'function') return false;
      const payload = JSON.parse(atob(encoded)) as { role?: unknown };
      if (payload.role === 'service_role') return false;
    } catch {
      // A non-JWT public key (including sb_publishable_ keys) is supported.
    }
  }
  return true;
}

export function supabaseProjectUrl(value: string | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) return null;
    return url.origin;
  } catch {
    return null;
  }
}
