// Deployment adapter contract (spec §8) — whitespace between the ledger
// (deployments.ts) and any concrete target. The three implementations
// here are deterministic mock adapters: apply derives a content-addressed
// artifact (embed snippet / endpoint descriptor / compose descriptor),
// verify independently re-derives it. Nothing contacts an external
// system; the webhook probe is injected and simulated by default.
// See docs/architecture/deployment-decision.md.

import { createHash } from 'node:crypto';
import type { DeploymentStepKind, DeploymentTargetKind } from '../db/agentSchema';
import { validateOutboundUrl } from './outboundUrl';
import { canonicalStringify } from './profiles';

export interface AdapterPlanInput {
  workspaceId: string;
  agentId: string;
  version: number;
  profileVersionId: string | null;
  manifestDigest: string;
  /** Raw target_config for preflight; normalized config for apply/verify. */
  config: Record<string, unknown>;
  /**
   * D9: resolved credential values keyed by ref name, present only at
   * apply time. Never part of config/plan hash/artifact derivation;
   * mock adapters ignore it (they need no credentials).
   */
  credentials?: Record<string, string>;
}

export interface DeploymentCapabilityField {
  name: string;
  required: boolean;
  description: string;
}

export interface DeploymentCapabilities {
  kind: DeploymentTargetKind;
  adapterVersion: string;
  simulated: boolean;
  configFields: DeploymentCapabilityField[];
  supportsRollback: boolean;
  supportsReconcile: boolean;
}

export interface PlannedStep {
  kind: DeploymentStepKind;
  label: string;
}

export type AdapterPreflightResult =
  | { ok: true; config: Record<string, unknown> }
  | { ok: false; errors: string[] };

export interface AppliedArtifact {
  externalId: string;
  artifact: string;
  artifactDigest: string;
}

export interface ObservedArtifact {
  externalId: string;
  artifactDigest: string;
}

export interface AdapterVerifyResult {
  ok: boolean;
  detail: string;
  resultDigest: string;
}

export interface AdapterRollbackResult {
  ok: boolean;
  detail: string;
  resultDigest: string;
}

export interface AdapterReconcileResult {
  inSync: boolean;
  drift: string[];
}

/** Injected reachability probe for webhook verification; simulated by default. */
export type WebhookProbe = (target: { endpointUrl: string; externalId: string }) =>
  Promise<{ ok: boolean; detail: string }>;

export const simulatedWebhookProbe: WebhookProbe = async () => ({
  ok: true,
  detail: 'simulated probe acknowledged the endpoint (no outbound request was made)',
});

export interface DeploymentAdapter {
  kind: DeploymentTargetKind;
  version: string;
  describeCapabilities(): DeploymentCapabilities;
  preflight(input: AdapterPlanInput): AdapterPreflightResult;
  planSteps(input: AdapterPlanInput): PlannedStep[];
  apply(input: AdapterPlanInput): AppliedArtifact;
  verify(
    input: AdapterPlanInput,
    applied: AppliedArtifact,
    deps?: { probe?: WebhookProbe },
  ): Promise<AdapterVerifyResult>;
  rollback(input: AdapterPlanInput, applied: AppliedArtifact): AdapterRollbackResult;
  reconcile(input: AdapterPlanInput, observed: ObservedArtifact | null): AdapterReconcileResult;
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

const EXTERNAL_ID_PREFIX: Record<DeploymentTargetKind, string> = {
  website_widget: 'widget',
  rest_webhook: 'webhook',
  docker: 'docker',
};

/** Content-derived release id: same plan inputs → same id, always. */
function deriveExternalId(kind: DeploymentTargetKind, input: AdapterPlanInput): string {
  const seed = canonicalStringify({
    kind,
    workspaceId: input.workspaceId,
    agentId: input.agentId,
    version: input.version,
    profileVersionId: input.profileVersionId,
    manifestDigest: input.manifestDigest,
    config: input.config,
  });
  return `${EXTERNAL_ID_PREFIX[kind]}-${sha256(seed).slice(0, 16)}`;
}

const PLAN_STEPS: PlannedStep[] = [
  { kind: 'preflight', label: 'Preflight checks' },
  { kind: 'apply', label: 'Apply (simulated)' },
  { kind: 'verify', label: 'Verify artifact' },
];

/**
 * Immutable plan hash over every field the approval binds: target kind,
 * adapter version, agent/version identity, manifest digest, normalized
 * config, and the planned step list. Canonical JSON makes it insensitive
 * to key order; any change to a bound field changes the hash.
 */
export interface PlanHashInput {
  kind: DeploymentTargetKind;
  adapterVersion: string;
  workspaceId: string;
  agentId: string;
  version: number;
  profileVersionId: string | null;
  manifestDigest: string;
  config: Record<string, unknown>;
  steps: DeploymentStepKind[];
}

export function computePlanHash(input: PlanHashInput): string {
  return sha256(canonicalStringify(input));
}

// ---------------------------------------------------------------------------
// Config validation helpers
// ---------------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkConfigShape(
  config: unknown,
  allowedKeys: string[],
  errors: string[],
): Record<string, unknown> | null {
  if (!isPlainObject(config)) {
    errors.push('config must be an object');
    return null;
  }
  for (const key of Object.keys(config)) {
    if (!allowedKeys.includes(key)) errors.push(`unknown config field: ${key}`);
  }
  return config;
}

// ---------------------------------------------------------------------------
// Shared artifact verification: re-derive from the plan input and compare
// against what apply recorded. Any divergence means drift/tampering.
// ---------------------------------------------------------------------------

function verifyArtifact(
  kind: DeploymentTargetKind,
  derive: (externalId: string) => string,
  input: AdapterPlanInput,
  applied: AppliedArtifact,
): { ok: boolean; detail: string } {
  const expectedExternalId = deriveExternalId(kind, input);
  if (applied.externalId !== expectedExternalId) {
    return {
      ok: false,
      detail: `external id mismatch: expected ${expectedExternalId}, observed ${applied.externalId}`,
    };
  }
  if (sha256(applied.artifact) !== applied.artifactDigest) {
    return { ok: false, detail: 'artifact digest mismatch: stored artifact does not hash to its recorded digest' };
  }
  const expectedArtifact = derive(expectedExternalId);
  if (applied.artifact !== expectedArtifact) {
    return { ok: false, detail: 'artifact drift: stored artifact differs from the re-derived artifact digest' };
  }
  return { ok: true, detail: 'artifact re-derivation matched' };
}

function resultDigestFor(seed: Record<string, unknown>): string {
  return sha256(canonicalStringify(seed));
}

function reconcileAgainst(
  kind: DeploymentTargetKind,
  derive: (externalId: string) => string,
  input: AdapterPlanInput,
  observed: ObservedArtifact | null,
): AdapterReconcileResult {
  const expectedExternalId = deriveExternalId(kind, input);
  const expectedDigest = sha256(derive(expectedExternalId));
  if (observed === null) {
    return { inSync: false, drift: [`installation missing: expected external id ${expectedExternalId}`] };
  }
  const drift: string[] = [];
  if (observed.externalId !== expectedExternalId) {
    drift.push(`external id drift: expected ${expectedExternalId}, observed ${observed.externalId}`);
  }
  if (observed.artifactDigest !== expectedDigest) {
    drift.push(`artifact digest drift: expected ${expectedDigest}, observed ${observed.artifactDigest}`);
  }
  return { inSync: drift.length === 0, drift };
}

function rollbackOf(applied: AppliedArtifact): AdapterRollbackResult {
  return {
    ok: true,
    detail: `compensated release ${applied.externalId} (simulated rollback)`,
    resultDigest: resultDigestFor({
      action: 'rollback',
      externalId: applied.externalId,
      artifactDigest: applied.artifactDigest,
    }),
  };
}

// ---------------------------------------------------------------------------
// Website widget adapter — artifact is an embed snippet.
// ---------------------------------------------------------------------------

function widgetArtifact(input: AdapterPlanInput, externalId: string): string {
  const attributes = [
    'async',
    'src="https://cdn.catalystlab.example/widget.js"',
    `data-agent-id="${input.agentId}"`,
    `data-release="${externalId}"`,
    `data-version="${input.version}"`,
    `data-manifest-digest="${input.manifestDigest}"`,
  ];
  const origin = input.config['origin'];
  if (typeof origin === 'string' && origin.length > 0) {
    attributes.push(`data-origin="${origin}"`);
  }
  return `<script ${attributes.join(' ')}></script>`;
}

const widgetAdapter: DeploymentAdapter = {
  kind: 'website_widget',
  version: 'website-widget@1',
  describeCapabilities: () => ({
    kind: 'website_widget',
    adapterVersion: 'website-widget@1',
    simulated: true,
    configFields: [
      {
        name: 'origin',
        required: false,
        description: 'HTTPS origin of the host page the snippet is embedded on.',
      },
    ],
    supportsRollback: true,
    supportsReconcile: true,
  }),
  preflight: (input) => {
    const errors: string[] = [];
    const config = checkConfigShape(input.config, ['origin'], errors);
    if (config === null) return { ok: false, errors };
    const normalized: Record<string, unknown> = {};
    const origin = config['origin'];
    if (origin !== undefined) {
      if (typeof origin !== 'string' || origin.length === 0) {
        errors.push('origin must be a non-empty https origin string');
      } else {
        let url: URL | null = null;
        try {
          url = new URL(origin);
        } catch {
          errors.push('origin must be a valid https origin');
        }
        if (url !== null) {
          if (url.protocol !== 'https:') errors.push('origin must use https');
          else if (url.username || url.password) errors.push('origin must not embed credentials');
          else if (url.hash || url.search) errors.push('origin must be a bare origin (no query or fragment)');
          else if (url.pathname !== '/' && url.pathname !== '') errors.push('origin must be a bare origin (no path)');
          else normalized['origin'] = url.origin;
        }
      }
    }
    return errors.length > 0 ? { ok: false, errors } : { ok: true, config: normalized };
  },
  planSteps: () => PLAN_STEPS,
  apply: (input) => {
    const externalId = deriveExternalId('website_widget', input);
    const artifact = widgetArtifact(input, externalId);
    return { externalId, artifact, artifactDigest: sha256(artifact) };
  },
  verify: async (input, applied) => {
    const check = verifyArtifact('website_widget', (id) => widgetArtifact(input, id), input, applied);
    return {
      ...check,
      resultDigest: resultDigestFor({
        externalId: applied.externalId,
        artifactDigest: applied.artifactDigest,
        ok: check.ok,
        detail: check.detail,
      }),
    };
  },
  rollback: (_input, applied) => rollbackOf(applied),
  reconcile: (input, observed) =>
    reconcileAgainst('website_widget', (id) => widgetArtifact(input, id), input, observed),
};

// ---------------------------------------------------------------------------
// REST/webhook adapter — artifact is an endpoint descriptor; verify runs
// the injected probe (simulated by default, labelled as such).
// ---------------------------------------------------------------------------

function webhookArtifact(input: AdapterPlanInput, externalId: string): string {
  return canonicalStringify({
    kind: 'rest_webhook',
    endpointUrl: input.config['endpointUrl'],
    agentId: input.agentId,
    version: input.version,
    manifestDigest: input.manifestDigest,
    release: externalId,
  });
}

const webhookAdapter: DeploymentAdapter = {
  kind: 'rest_webhook',
  version: 'rest-webhook@1',
  describeCapabilities: () => ({
    kind: 'rest_webhook',
    adapterVersion: 'rest-webhook@1',
    simulated: true,
    configFields: [
      {
        name: 'endpointUrl',
        required: true,
        description: 'Public https URL that receives agent events for this release.',
      },
    ],
    supportsRollback: true,
    supportsReconcile: true,
  }),
  preflight: (input) => {
    const errors: string[] = [];
    const config = checkConfigShape(input.config, ['endpointUrl'], errors);
    if (config === null || errors.length > 0) return { ok: false, errors };
    const endpointUrl = config['endpointUrl'];
    if (typeof endpointUrl !== 'string' || endpointUrl.length === 0) {
      errors.push('endpointUrl is required and must be a string');
      return { ok: false, errors };
    }
    try {
      const url = validateOutboundUrl(endpointUrl);
      return { ok: true, config: { endpointUrl: url.href } };
    } catch (error) {
      errors.push(`endpointUrl: ${error instanceof Error ? error.message : 'invalid endpoint URL'}`);
      return { ok: false, errors };
    }
  },
  planSteps: () => PLAN_STEPS,
  apply: (input) => {
    const externalId = deriveExternalId('rest_webhook', input);
    const artifact = webhookArtifact(input, externalId);
    return { externalId, artifact, artifactDigest: sha256(artifact) };
  },
  verify: async (input, applied, deps) => {
    const check = verifyArtifact('rest_webhook', (id) => webhookArtifact(input, id), input, applied);
    if (!check.ok) {
      return {
        ...check,
        resultDigest: resultDigestFor({
          externalId: applied.externalId,
          artifactDigest: applied.artifactDigest,
          ok: false,
          detail: check.detail,
        }),
      };
    }
    const endpointUrl = typeof input.config['endpointUrl'] === 'string' ? input.config['endpointUrl'] : '';
    const probe = deps?.probe ?? simulatedWebhookProbe;
    const outcome = await probe({ endpointUrl, externalId: applied.externalId });
    const detail = outcome.ok ? `probe ok: ${outcome.detail}` : `webhook probe failed: ${outcome.detail}`;
    return {
      ok: outcome.ok,
      detail,
      resultDigest: resultDigestFor({
        externalId: applied.externalId,
        artifactDigest: applied.artifactDigest,
        ok: outcome.ok,
        detail,
      }),
    };
  },
  rollback: (_input, applied) => rollbackOf(applied),
  reconcile: (input, observed) =>
    reconcileAgainst('rest_webhook', (id) => webhookArtifact(input, id), input, observed),
};

// ---------------------------------------------------------------------------
// Docker adapter — artifact is a compose service descriptor.
// ---------------------------------------------------------------------------

const DOCKER_IMAGE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._\-/:@]*$/;

function dockerArtifact(input: AdapterPlanInput, externalId: string): string {
  return [
    'services:',
    `  agent-${input.agentId}:`,
    `    image: ${String(input.config['image'])}`,
    '    environment:',
    `      CATALYST_AGENT_ID: "${input.agentId}"`,
    `      CATALYST_AGENT_VERSION: "${input.version}"`,
    `      CATALYST_MANIFEST_DIGEST: "${input.manifestDigest}"`,
    `      CATALYST_RELEASE: "${externalId}"`,
    '',
  ].join('\n');
}

const dockerAdapter: DeploymentAdapter = {
  kind: 'docker',
  version: 'docker@1',
  describeCapabilities: () => ({
    kind: 'docker',
    adapterVersion: 'docker@1',
    simulated: true,
    configFields: [
      {
        name: 'image',
        required: true,
        description: 'Container image (name[:tag]) the compose descriptor references.',
      },
    ],
    supportsRollback: true,
    supportsReconcile: true,
  }),
  preflight: (input) => {
    const errors: string[] = [];
    const config = checkConfigShape(input.config, ['image'], errors);
    if (config === null) return { ok: false, errors };
    const image = config['image'];
    if (typeof image !== 'string' || image.trim().length === 0) {
      errors.push('image is required and must be a non-empty string');
    } else if (image !== image.trim() || /\s/.test(image)) {
      errors.push('image must not contain whitespace');
    } else if (!DOCKER_IMAGE_PATTERN.test(image)) {
      errors.push('image contains characters outside [A-Za-z0-9._/:@-]');
    } else if (image.length > 255) {
      errors.push('image must be at most 255 characters');
    }
    return errors.length > 0
      ? { ok: false, errors }
      : { ok: true, config: { image: image as string } };
  },
  planSteps: () => PLAN_STEPS,
  apply: (input) => {
    const externalId = deriveExternalId('docker', input);
    const artifact = dockerArtifact(input, externalId);
    return { externalId, artifact, artifactDigest: sha256(artifact) };
  },
  verify: async (input, applied) => {
    const check = verifyArtifact('docker', (id) => dockerArtifact(input, id), input, applied);
    return {
      ...check,
      resultDigest: resultDigestFor({
        externalId: applied.externalId,
        artifactDigest: applied.artifactDigest,
        ok: check.ok,
        detail: check.detail,
      }),
    };
  },
  rollback: (_input, applied) => rollbackOf(applied),
  reconcile: (input, observed) =>
    reconcileAgainst('docker', (id) => dockerArtifact(input, id), input, observed),
};

export const deploymentAdapters: Record<DeploymentTargetKind, DeploymentAdapter> = {
  website_widget: widgetAdapter,
  rest_webhook: webhookAdapter,
  docker: dockerAdapter,
};

export function getDeploymentAdapter(kind: DeploymentTargetKind): DeploymentAdapter {
  const adapter = deploymentAdapters[kind];
  if (!adapter) throw new Error(`unknown deployment target kind: ${String(kind)}`);
  return adapter;
}
