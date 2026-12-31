// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  computePlanHash,
  deploymentAdapters,
  getDeploymentAdapter,
  simulatedWebhookProbe,
  type AdapterPlanInput,
  type DeploymentAdapter,
  type PlanHashInput,
} from '../../../server/agents/deploymentAdapters';
import type { DeploymentTargetKind } from '../../../server/db/agentSchema';

const KINDS: DeploymentTargetKind[] = ['website_widget', 'rest_webhook', 'docker'];

function baseInput(overrides: Partial<AdapterPlanInput> = {}): AdapterPlanInput {
  return {
    workspaceId: 'ws-1',
    agentId: 'agent-1',
    version: 3,
    profileVersionId: null,
    manifestDigest: 'd'.repeat(64),
    config: {},
    ...overrides,
  };
}

function configFor(kind: DeploymentTargetKind): Record<string, unknown> {
  switch (kind) {
    case 'website_widget':
      return { origin: 'https://shop.example.com' };
    case 'rest_webhook':
      return { endpointUrl: 'https://hooks.example.com/agents/agent-1' };
    case 'docker':
      return { image: 'ghcr.io/acme/agent:1.2.3' };
  }
}

describe('adapter registry and capabilities', () => {
  it('exposes exactly the three mock adapters', () => {
    expect(Object.keys(deploymentAdapters).sort()).toEqual([...KINDS].sort());
    for (const kind of KINDS) {
      expect(getDeploymentAdapter(kind).kind).toBe(kind);
    }
  });

  it('throws for an unknown target kind', () => {
    const lookup = getDeploymentAdapter as unknown as (kind: string) => DeploymentAdapter;
    expect(() => lookup('kubernetes')).toThrow(/unknown/i);
  });

  it('describes capabilities honestly as simulated', () => {
    for (const kind of KINDS) {
      const caps = getDeploymentAdapter(kind).describeCapabilities();
      expect(caps.kind).toBe(kind);
      expect(caps.adapterVersion.length).toBeGreaterThan(0);
      expect(caps.simulated).toBe(true);
      expect(caps.supportsRollback).toBe(true);
      expect(caps.supportsReconcile).toBe(true);
    }
    const webhookFields = getDeploymentAdapter('rest_webhook').describeCapabilities().configFields;
    expect(webhookFields).toContainEqual(expect.objectContaining({ name: 'endpointUrl', required: true }));
    const dockerFields = getDeploymentAdapter('docker').describeCapabilities().configFields;
    expect(dockerFields).toContainEqual(expect.objectContaining({ name: 'image', required: true }));
  });

  it('derives the same three plan steps for every adapter', () => {
    for (const kind of KINDS) {
      const steps = getDeploymentAdapter(kind).planSteps(baseInput({ config: configFor(kind) }));
      expect(steps.map((s) => s.kind)).toEqual(['preflight', 'apply', 'verify']);
    }
  });
});

describe('preflight', () => {
  it('widget accepts empty config and a valid https origin', () => {
    const adapter = getDeploymentAdapter('website_widget');
    expect(adapter.preflight(baseInput({ config: {} })).ok).toBe(true);
    const withOrigin = adapter.preflight(baseInput({ config: { origin: 'https://shop.example.com' } }));
    expect(withOrigin).toMatchObject({ ok: true, config: { origin: 'https://shop.example.com' } });
  });

  it('widget rejects non-https origins, junk, and unknown keys', () => {
    const adapter = getDeploymentAdapter('website_widget');
    for (const config of [
      { origin: 'http://shop.example.com' },
      { origin: 'not a url' },
      { origin: 'https://shop.example.com/path' },
      { theme: 'dark' },
    ]) {
      const result = adapter.preflight(baseInput({ config }));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors.length).toBeGreaterThan(0);
    }
  });

  it('webhook accepts a public https endpoint and normalizes it', () => {
    const adapter = getDeploymentAdapter('rest_webhook');
    const result = adapter.preflight(baseInput({
      config: { endpointUrl: 'https://hooks.example.com/agents/agent-1' },
    }));
    expect(result).toMatchObject({
      ok: true,
      config: { endpointUrl: 'https://hooks.example.com/agents/agent-1' },
    });
  });

  it('webhook rejects SSRF-bad and malformed endpoint URLs', () => {
    const adapter = getDeploymentAdapter('rest_webhook');
    for (const config of [
      {},
      { endpointUrl: '' },
      { endpointUrl: 42 },
      { endpointUrl: 'http://hooks.example.com/hook' },
      { endpointUrl: 'https://10.0.0.5/hook' },
      { endpointUrl: 'https://127.0.0.1/hook' },
      { endpointUrl: 'https://[::1]/hook' },
      { endpointUrl: 'https://user:secret@hooks.example.com/hook' },
      { endpointUrl: 'https://hooks.example.com/hook#frag' },
      { endpointUrl: 'https://localhost/hook' },
      { endpointUrl: 'https://hooks.example.com/hook', retries: 3 },
    ]) {
      const result = adapter.preflight(baseInput({ config }));
      expect(result.ok, JSON.stringify(config)).toBe(false);
      if (!result.ok) expect(result.errors.length).toBeGreaterThan(0);
    }
  });

  it('docker requires a sane image name', () => {
    const adapter = getDeploymentAdapter('docker');
    expect(adapter.preflight(baseInput({
      config: { image: 'ghcr.io/acme/agent:1.2.3' },
    })).ok).toBe(true);
    for (const config of [
      {},
      { image: '' },
      { image: '   ' },
      { image: 'has space' },
      { image: 7 },
      { image: 'ok/image', pull: 'always' },
    ]) {
      expect(adapter.preflight(baseInput({ config })).ok, JSON.stringify(config)).toBe(false);
    }
  });

  it('rejects non-object configs for every adapter', () => {
    for (const kind of KINDS) {
      const adapter = getDeploymentAdapter(kind);
      for (const config of [null, [], 'x', 5] as unknown[]) {
        expect(adapter.preflight(baseInput({ config: config as Record<string, unknown> })).ok).toBe(false);
      }
    }
  });
});

describe('deterministic apply', () => {
  it('same input yields same external id, artifact, and digest', () => {
    for (const kind of KINDS) {
      const adapter = getDeploymentAdapter(kind);
      const input = baseInput({ config: configFor(kind) });
      const first = adapter.apply(structuredClone(input));
      const second = adapter.apply(structuredClone(input));
      expect(second).toEqual(first);
      expect(first.externalId.length).toBeGreaterThan(0);
      expect(first.artifactDigest).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('different manifest digest, version, or tenant yields a different external id', () => {
    const adapter = getDeploymentAdapter('website_widget');
    const base = adapter.apply(baseInput({ config: {} }));
    expect(adapter.apply(baseInput({ config: {}, manifestDigest: 'e'.repeat(64) })).externalId).not.toBe(base.externalId);
    expect(adapter.apply(baseInput({ config: {}, version: 4 })).externalId).not.toBe(base.externalId);
    expect(adapter.apply(baseInput({ config: {}, workspaceId: 'ws-2' })).externalId).not.toBe(base.externalId);
    expect(adapter.apply(baseInput({ config: {}, agentId: 'agent-2' })).externalId).not.toBe(base.externalId);
  });

  it('produces recognizable artifacts per kind', () => {
    const widget = getDeploymentAdapter('website_widget').apply(baseInput({ config: {} }));
    expect(widget.artifact).toContain('<script');
    expect(widget.artifact).toContain(widget.externalId);

    const webhook = getDeploymentAdapter('rest_webhook').apply(baseInput({ config: configFor('rest_webhook') }));
    const descriptor = JSON.parse(webhook.artifact) as Record<string, unknown>;
    expect(descriptor.endpointUrl).toBe('https://hooks.example.com/agents/agent-1');
    expect(descriptor.manifestDigest).toBe('d'.repeat(64));

    const docker = getDeploymentAdapter('docker').apply(baseInput({ config: configFor('docker') }));
    expect(docker.artifact).toContain('ghcr.io/acme/agent:1.2.3');
    expect(docker.artifact).toContain('agent-1');
  });
});

describe('verify', () => {
  it('passes for freshly applied artifacts on every adapter', async () => {
    for (const kind of KINDS) {
      const adapter = getDeploymentAdapter(kind);
      const input = baseInput({ config: configFor(kind) });
      const applied = adapter.apply(input);
      const result = await adapter.verify(input, applied);
      expect(result.ok, kind).toBe(true);
      expect(result.resultDigest).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('labels the default webhook probe as simulated', async () => {
    const adapter = getDeploymentAdapter('rest_webhook');
    const input = baseInput({ config: configFor('rest_webhook') });
    const applied = adapter.apply(input);
    const result = await adapter.verify(input, applied);
    expect(result.ok).toBe(true);
    expect(result.detail.toLowerCase()).toContain('simulated');
  });

  it('fails when the stored artifact was tampered with', async () => {
    const adapter = getDeploymentAdapter('docker');
    const input = baseInput({ config: configFor('docker') });
    const applied = adapter.apply(input);
    const tampered = { ...applied, artifact: `${applied.artifact}\n# extra` };
    const result = await adapter.verify(input, tampered);
    expect(result.ok).toBe(false);
    expect(result.detail.toLowerCase()).toMatch(/drift|digest|mismatch/);
  });

  it('fails when the applied digest does not match the artifact', async () => {
    const adapter = getDeploymentAdapter('website_widget');
    const input = baseInput({ config: {} });
    const applied = adapter.apply(input);
    const result = await adapter.verify(input, { ...applied, artifactDigest: 'f'.repeat(64) });
    expect(result.ok).toBe(false);
  });

  it('webhook verify honours an injected failing probe', async () => {
    const adapter = getDeploymentAdapter('rest_webhook');
    const input = baseInput({ config: configFor('rest_webhook') });
    const applied = adapter.apply(input);
    const failingProbe = async () => ({ ok: false, detail: 'endpoint returned 503' });
    const result = await adapter.verify(input, applied, { probe: failingProbe });
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('503');
  });

  it('simulated probe never claims real contact', async () => {
    const probe = await simulatedWebhookProbe({ endpointUrl: 'https://hooks.example.com/x', externalId: 'rel-1' });
    expect(probe.ok).toBe(true);
    expect(probe.detail.toLowerCase()).toContain('simulated');
  });
});

describe('rollback and reconcile', () => {
  it('rollback is deterministic and bound to the release', () => {
    const adapter = getDeploymentAdapter('website_widget');
    const input = baseInput({ config: {} });
    const applied = adapter.apply(input);
    const first = adapter.rollback(input, applied);
    expect(first).toEqual(adapter.rollback(input, applied));
    expect(first.ok).toBe(true);
    expect(first.resultDigest).toMatch(/^[0-9a-f]{64}$/);
    const other = adapter.apply(baseInput({ config: {}, version: 9 }));
    expect(adapter.rollback(input, other).resultDigest).not.toBe(first.resultDigest);
  });

  it('reconcile reports in-sync when observed matches desired', () => {
    for (const kind of KINDS) {
      const adapter = getDeploymentAdapter(kind);
      const input = baseInput({ config: configFor(kind) });
      const applied = adapter.apply(input);
      const result = adapter.reconcile(input, {
        externalId: applied.externalId,
        artifactDigest: applied.artifactDigest,
      });
      expect(result.inSync, kind).toBe(true);
      expect(result.drift).toEqual([]);
    }
  });

  it('reconcile reports drift for missing, wrong-id, and wrong-digest observations', () => {
    const adapter = getDeploymentAdapter('rest_webhook');
    const input = baseInput({ config: configFor('rest_webhook') });
    const applied = adapter.apply(input);

    const missing = adapter.reconcile(input, null);
    expect(missing.inSync).toBe(false);
    expect(missing.drift.join(' ')).toMatch(/missing/i);

    const wrongId = adapter.reconcile(input, {
      externalId: 'rel-other',
      artifactDigest: applied.artifactDigest,
    });
    expect(wrongId.inSync).toBe(false);
    expect(wrongId.drift.join(' ')).toMatch(/external/i);

    const wrongDigest = adapter.reconcile(input, {
      externalId: applied.externalId,
      artifactDigest: 'f'.repeat(64),
    });
    expect(wrongDigest.inSync).toBe(false);
    expect(wrongDigest.drift.join(' ')).toMatch(/digest/i);
  });
});

describe('plan hash', () => {
  const planInput: PlanHashInput = {
    kind: 'website_widget',
    adapterVersion: 'widget-1',
    workspaceId: 'ws-1',
    agentId: 'agent-1',
    version: 3,
    profileVersionId: null,
    manifestDigest: 'd'.repeat(64),
    config: { origin: 'https://shop.example.com' },
    steps: ['preflight', 'apply', 'verify'],
  };

  it('is stable and insensitive to config key order', () => {
    expect(computePlanHash(structuredClone(planInput))).toBe(computePlanHash(structuredClone(planInput)));
    const reordered = { ...planInput, config: { b: 1, origin: 'https://shop.example.com' } };
    const original = { ...planInput, config: { origin: 'https://shop.example.com', b: 1 } };
    expect(computePlanHash(reordered)).toBe(computePlanHash(original));
  });

  it('changes when any bound field changes', () => {
    const base = computePlanHash(structuredClone(planInput));
    const variants: Array<Parameters<typeof computePlanHash>[0]> = [
      { ...planInput, kind: 'docker' },
      { ...planInput, adapterVersion: 'widget-2' },
      { ...planInput, version: 4 },
      { ...planInput, profileVersionId: 'pv-1' },
      { ...planInput, manifestDigest: 'e'.repeat(64) },
      { ...planInput, config: { origin: 'https://other.example.com' } },
      { ...planInput, steps: ['preflight', 'apply'] },
      { ...planInput, agentId: 'agent-2' },
      { ...planInput, workspaceId: 'ws-2' },
    ];
    for (const variant of variants) {
      expect(computePlanHash(variant)).not.toBe(base);
    }
    expect(base).toMatch(/^[0-9a-f]{64}$/);
  });
});
