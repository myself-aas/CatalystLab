/**
 * The frame-ancestors policy for the app shell. The default is 'none' (no embedding), which is production's policy.
 *
 * PREVIEW_FRAME_ANCESTORS lets an operator name the exact parent origins allowed to frame the app (for example the
 * platform page that shows a preview). It accepts only exact https origins: no wildcards, no paths, no 'self'. Anything
 * else throws at startup, so a typo cannot silently widen the policy.
 */
export interface FrameAncestorsPolicy {
  /** Value for the CSP frame-ancestors directive. */
  sources: string[];
  /** True when the policy allows some origin. X-Frame-Options must then be dropped, or browsers keep blocking. */
  embeddable: boolean;
}

export function frameAncestorsFromEnv(raw: string | undefined): FrameAncestorsPolicy {
  const entries = (raw ?? '').split(/[\s,]+/).filter(Boolean);
  if (entries.length === 0) return { sources: ["'none'"], embeddable: false };

  const origins = entries.map((entry) => {
    let url: URL;
    try { url = new URL(entry); } catch { throw new Error(`PREVIEW_FRAME_ANCESTORS: "${entry}" is not a URL.`); }
    if (url.protocol !== 'https:') throw new Error(`PREVIEW_FRAME_ANCESTORS: "${entry}" must use https.`);
    if (entry.includes('*')) throw new Error(`PREVIEW_FRAME_ANCESTORS: wildcards are not allowed ("${entry}").`);
    if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
      throw new Error(`PREVIEW_FRAME_ANCESTORS: "${entry}" must be an origin only (scheme, host and port).`);
    }
    return url.origin;
  });
  return { sources: [...new Set(origins)], embeddable: true };
}
