// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { wireCapabilities } from '../../generate/capabilities';

const none = { spa: false, needsApi: false, needsDb: false, needsAuth: false };

describe('stage 6: wire capabilities', () => {
  it('a static template wires no modules', () => {
    expect(wireCapabilities({ capabilities: none }, 'static')).toEqual({ ok: true, modules: [], requiresReview: false });
  });

  it('maps each flag to its module', () => {
    const result = wireCapabilities({ capabilities: { spa: true, needsApi: true, needsDb: true, needsAuth: true } }, 'data_app');
    expect(result).toMatchObject({ ok: true, modules: ['spa-fallback', 'api-route', 'supabase-db', 'supabase-auth'] });
  });

  it('requires review for gated and ai categories', () => {
    expect(wireCapabilities({ capabilities: none }, 'gated')).toMatchObject({ ok: true, requiresReview: true });
    expect(wireCapabilities({ capabilities: none }, 'ai')).toMatchObject({ ok: true, requiresReview: true });
  });

  it('refuses an integration template without a positive cacheTtl', () => {
    expect(wireCapabilities({ capabilities: none }, 'integration')).toMatchObject({ ok: false, reason: expect.stringContaining('cacheTtl') });
    expect(wireCapabilities({ capabilities: { ...none, cacheTtl: 0 } }, 'integration')).toMatchObject({ ok: false });
  });

  it('accepts an integration template with a cacheTtl', () => {
    expect(wireCapabilities({ capabilities: { ...none, cacheTtl: 300 } }, 'integration')).toMatchObject({ ok: true });
  });
});
