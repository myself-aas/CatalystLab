/** Profiles are template properties, not per-app strings. Phase 7 extends this map; it does not add per-app values. */
export const CSP_PROFILES = {
  web: "frame-ancestors 'none'",
  discord: 'frame-ancestors https://discord.com https://*.discordsays.com',
} as const;

export type CspProfile = keyof typeof CSP_PROFILES;

/** Until a template property exists in D1, every tenant uses the web profile. */
export const DEFAULT_CSP_PROFILE: CspProfile = 'web';

export function cspHeaders(profile: CspProfile = DEFAULT_CSP_PROFILE): Record<string, string> {
  return { 'Content-Security-Policy': CSP_PROFILES[profile] };
}

/** Adds headers without mutating the upstream response (fetch responses can have immutable headers). */
export function withHeaders(response: Response, headers: Record<string, string>): Response {
  const merged = new Headers(response.headers);
  for (const [name, value] of Object.entries(headers)) merged.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: merged });
}
