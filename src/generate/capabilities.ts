/**
 * Stage 6 — wire capabilities (deterministic). Capability flags map to prebuilt wiring modules. The module names are
 * declared here; the modules themselves are not built yet, so a generation that needs one is reported as needing it.
 */
import { type Category } from './classify';

export interface CapabilityManifest {
  capabilities: Record<string, boolean | number>;
}

export const WIRING: Record<string, string> = {
  spa: 'spa-fallback',
  needsApi: 'api-route',
  needsDb: 'supabase-db',
  needsAuth: 'supabase-auth',
};

export type WiringResult =
  | { ok: true; modules: string[]; requiresReview: boolean }
  | { ok: false; reason: string };

export function wireCapabilities(manifest: CapabilityManifest, category: Category): WiringResult {
  const modules = Object.entries(WIRING).filter(([flag]) => manifest.capabilities[flag] === true).map(([, module]) => module);
  if (category === 'integration') {
    const ttl = manifest.capabilities.cacheTtl;
    if (typeof ttl !== 'number' || ttl <= 0) return { ok: false, reason: 'integration templates must declare a positive cacheTtl' };
  }
  return { ok: true, modules, requiresReview: category === 'gated' || category === 'ai' };
}
