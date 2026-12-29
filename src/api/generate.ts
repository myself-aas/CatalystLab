/**
 * POST /api/generate: the flow as one request. Prompt → generate (classify, select, intent, compose, content,
 * capabilities, polish) → render → gates → publish → capture. Every stage that can refuse returns a status naming the
 * stage. Nothing is written before the gates pass.
 *
 * Fails loudly, never silently: no model binding, no template registry or no database answers 503 naming the missing
 * binding. The model stages are injected, so the endpoint ships before any model is chosen.
 */
import type { AssetStore } from '../storage/types';
import { json, type D1Database } from './apps';
import { type Embedder } from '../library/embed';
import { d1IngestStore } from '../library/d1Ingest';
import { generate, promptKey, type ModelStages } from '../generate/pipeline';
import { ModelUnavailable } from '../generate/workersAi';
import { type TemplateRegistry } from '../templates/registry';
import { randomUUID } from 'node:crypto';
import { type DemandRefusal, reasonForClarify, reasonForStage, recordRefusal } from './refusals';
import { publishGeneration, type PublishOutcome, type SiteAssets } from '../publish/site';
import { type deployTree } from '../../packages/cli/src/deploy';

export const MAX_GENERATE_BODY_BYTES = 16 * 1024;
const SITE_HOST = 'catalystlab.tech';
/** Raw model output logged per refusal. The reply is capped at 1024 tokens, so this keeps the whole reply in practice. */
export const MAX_LOGGED_OUTPUT_CHARS = 4000;

/** JSON.stringify escapes newlines and control characters, so model output cannot forge a log line. */
export function logRefusalOutput(generationId: string, stage: string, reason: string, raw: string): void {
  const output = raw.length > MAX_LOGGED_OUTPUT_CHARS ? `${raw.slice(0, MAX_LOGGED_OUTPUT_CHARS)}...[truncated ${raw.length - MAX_LOGGED_OUTPUT_CHARS} chars]` : raw;
  console.warn(JSON.stringify({ event: 'generate.refused', generationId, stage, reason, raw: output }));
}

export interface GenerateDependencies {
  ownerId: string;
  /** The caller's own bearer token: publish runs as the user, so the API authorises it the same way it would a CLI deploy. */
  token: string;
  models: ModelStages | null;
  /** The bundled template registry. Null, or an empty one, answers 503: the deployment has no templates. */
  registry: TemplateRegistry | null;
  db: D1Database | undefined;
  store: AssetStore | undefined;
  /** Capture is opt-in per deployment: null means the library is not written, and the response says so. */
  embedder: Embedder | null;
  fetch: typeof fetch;
  api: string;
  now?: () => number;
  deploy?: typeof deployTree;
}

interface GenerateBody {
  prompt: string;
  subdomain: string;
  name?: string;
  assets: SiteAssets;
}

function fault(binding: string): Response {
  return json(503, { ok: false, error: `Service misconfigured: ${binding} is not bound.` }, { 'Retry-After': '60', 'Cache-Control': 'no-store' });
}

function badRequest(message: string): Response {
  return json(400, { ok: false, error: message });
}

function isStringMap(value: unknown): value is Record<string, string> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && Object.values(value).every((item) => typeof item === 'string');
}

async function readBody(request: Request): Promise<GenerateBody | Response> {
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_GENERATE_BODY_BYTES) return json(413, { ok: false, error: `The request body may be at most ${MAX_GENERATE_BODY_BYTES} bytes.` });
  let raw: any;
  try { raw = JSON.parse(text); } catch { return badRequest('The request body must be valid JSON.'); }
  if (typeof raw?.prompt !== 'string' || raw.prompt.trim() === '' || raw.prompt.length > 500) return badRequest('prompt must be a non-empty string of at most 500 characters.');
  if (typeof raw.subdomain !== 'string' || raw.subdomain === '') return badRequest('subdomain is required.');
  if (raw.name !== undefined && typeof raw.name !== 'string') return badRequest('name must be a string.');
  const assets = raw.assets ?? { urls: {}, listUrls: {} };
  if (!isStringMap(assets.urls)) return badRequest('assets.urls must map names to URL strings.');
  const listUrls = assets.listUrls ?? {};
  if (typeof listUrls !== 'object' || listUrls === null || Array.isArray(listUrls) || !Object.values(listUrls).every((items) => Array.isArray(items) && items.every(isStringMap))) {
    return badRequest('assets.listUrls must map list names to arrays of URL objects.');
  }
  return { prompt: raw.prompt, subdomain: raw.subdomain, name: raw.name, assets: { urls: assets.urls, listUrls } };
}

function siteUrl(subdomain: string): string {
  return `https://${subdomain}.${SITE_HOST}`;
}

export async function generateRequest(request: Request, dependencies: GenerateDependencies): Promise<Response> {
  if (request.method !== 'POST') return json(405, { ok: false, error: 'Use POST to generate a site.' }, { Allow: 'POST' });
  if (!dependencies.models) return fault('the generation model binding (AI)');
  if (!dependencies.registry) return fault('the template registry');
  if (dependencies.registry.ids.length === 0) return json(503, { ok: false, error: 'Service misconfigured: the template registry is empty; no templates are bundled.' }, { 'Retry-After': '60', 'Cache-Control': 'no-store' });
  if (!dependencies.db) return fault('DB');
  const parsed = await readBody(request);
  if (parsed instanceof Response) return parsed;
  // One ID for the request: it keys the refusal row in D1 and the raw-output log line, so the two can be joined.
  const generationId = randomUUID();

  // The model did not answer (quota or outage). Not a refusal: nothing is recorded, and the caller may retry.
  const generated = await generate(parsed.prompt, dependencies.models).catch((error: unknown) => {
    if (error instanceof ModelUnavailable) {
      // The response says only "did not answer". The cause (quota, outage, or a wrong model ID) is logged here, so a typo is not mistaken for a quota problem.
      console.error('generate: model unavailable', error.message, error.cause instanceof Error ? error.cause.message : String(error.cause));
      return null;
    }
    throw error;
  });
  if (generated === null) return json(503, { ok: false, error: 'Service unavailable: the generation model did not answer. Try again shortly.' }, { 'Retry-After': '300', 'Cache-Control': 'no-store' });
  if (generated.status === 'clarify' || generated.status === 'refused') {
    // A refusal is a demand signal: it says which request the platform cannot serve yet. Record it, then answer.
    const clarify = generated.status === 'clarify';
    const reason: DemandRefusal = clarify ? reasonForClarify(generated.reason) : reasonForStage(generated.stage);
    await recordRefusal(dependencies.db, {
      ownerId: dependencies.ownerId,
      promptKey: await promptKey(parsed.prompt),
      status: clarify ? 'clarify' : 'refused',
      stage: clarify ? 'classify' : generated.stage,
      reason,
      now: (dependencies.now ?? Date.now)(),
    }, generationId);
    if (generated.status === 'refused' && generated.raw !== undefined) logRefusalOutput(generationId, generated.stage, generated.reason, generated.raw);
    if (generated.status === 'clarify') return json(422, { ok: false, status: 'clarify', question: generated.question, candidates: generated.candidates });
    return json(422, { ok: false, status: 'refused', stage: generated.stage, generationId, reason: generated.reason });
  }

  const template = dependencies.registry.get(generated.generation.templateId);
  if (!template) return json(503, { ok: false, error: `Service misconfigured: the template ${generated.generation.templateId} is not bundled.` }, { 'Retry-After': '60', 'Cache-Control': 'no-store' });

  const library = dependencies.embedder && dependencies.store
    ? { store: d1IngestStore(dependencies.db, dependencies.store, dependencies.now), embedder: dependencies.embedder, brief: parsed.prompt, projectName: parsed.name ?? parsed.subdomain }
    : null;

  const outcome: PublishOutcome = await publishGeneration({
    generation: generated.generation,
    template,
    assets: parsed.assets,
    ownerId: dependencies.ownerId,
    token: dependencies.token,
    subdomain: parsed.subdomain,
    api: dependencies.api,
    fetch: dependencies.fetch,
    db: dependencies.db,
    now: dependencies.now,
    library,
    deploy: dependencies.deploy,
  });

  if (outcome.status === 'published') {
    const captured = outcome.captured === null
      ? { status: 'off' as const }
      : 'error' in outcome.captured
        ? { status: 'failed' as const, error: outcome.captured.error }
        : { status: 'captured' as const, inserted: outcome.captured.inserted.length, variants: outcome.captured.variants.length, refused: outcome.captured.refused.length };
    return json(201, {
      ok: true,
      url: siteUrl(parsed.subdomain),
      generationId: outcome.generationId,
      rewriteRatio: outcome.ratio.ratio,
      captured,
    });
  }
  if (outcome.status === 'blocked') {
    return json(422, { ok: false, status: 'blocked', generationId: outcome.generationId, gates: outcome.gates.filter((gate) => !gate.pass).map((gate) => ({ gate: gate.gate, detail: gate.detail })) });
  }
  const status = outcome.stage === 'publish' ? 502 : 422;
  return json(status, { ok: false, status: 'refused', stage: outcome.stage, generationId: outcome.generationId, reason: outcome.reason });
}
