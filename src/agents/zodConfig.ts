import { z } from 'zod';

/**
 * Browser bundles run under a strict CSP (`script-src 'self'`, no eval).
 * Zod's `allowsEval` probe (`new Function("")`) is caught internally, but
 * Firefox still reports the CSP violation to the console. `jitless` is
 * Zod's documented opt-out: schemas validate identically through the
 * interpreter path. Gated to browsers so Node keeps the JIT path.
 * Imported for its side effect by every client zod entry module
 * (manifest, genui, streaming) before their schemas are first parsed.
 */
if (typeof window !== 'undefined') {
  z.config({ jitless: true });
}
