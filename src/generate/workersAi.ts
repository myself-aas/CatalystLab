/**
 * Workers AI adapters for the model stages and the embedder. Each adapter is a thin shell: it builds a prompt from the
 * same schemas the validators use, calls the binding, and hands the raw output to the existing validators. Nothing here
 * is trusted. A malformed model output becomes an empty value that the validators refuse, so it can never reach a site.
 *
 * Prompts are not tuned. The eval (evals/selection) and a live run decide quality; this file decides only shape.
 */
import { PRESETS } from '../design/patch';
import { DENSITY, MOTION, RADIUS, SCALE, SURFACE } from './intent';
import { LIST_SCHEMAS, SLOT_SCHEMAS, limitsFor } from './slots';
import type { ContentOutput, IntentOutput, ModelStages, PolishOutput } from './pipeline';
import type { Embedder } from '../library/embed';

/** The subset of the Workers AI binding this code uses. Tests pass a fake with the same shape. */
export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

/** Pinned model ids. Verify against the Workers AI catalogue before a live run; a rename must fail loudly, not silently. */
// Confirmed present in the account's Workers AI catalogue (2026-12-24). The 8B ids previously used were not present.
export const GENERATION_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const EMBEDDING_MODEL = '@cf/baai/bge-small-en-v1.5';
export const EMBEDDING_DIMENSIONS = 384;
/** Set for bge-small. Not calibrated: real calibration needs production embeddings and is operator-gated. */
export const WORKERS_AI_SIMILARITY_THRESHOLD = 0.9;

/** The model call failed (quota, outage, unbound model). Distinct from a bad output, which the validators refuse. */
export class ModelUnavailable extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ModelUnavailable';
  }
}

type Json = Record<string, unknown>;
const isObj = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Pulls the first JSON object out of a model reply, tolerating code fences and prose around it. Returns undefined if none. */
export function parseJsonObject(text: string): Json | undefined {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return undefined;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return isObj(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

async function callModel(ai: AiBinding, system: string, user: string): Promise<{ json: Json | undefined; text: string; tokensIn: number; tokensOut: number }> {
  let result: unknown;
  try {
    result = await ai.run(GENERATION_MODEL, { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: 1024 });
  } catch (error) {
    throw new ModelUnavailable('the generation model did not answer', { cause: error });
  }
  const body = isObj(result) ? result : {};
  const usage = isObj(body.usage) ? body.usage : {};
  const text = typeof body.response === 'string' ? body.response : '';
  // The raw completion is returned so a refusal can be logged with what the model actually said. It is never stored.
  return {
    json: parseJsonObject(text),
    text,
    tokensIn: typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : 0,
    tokensOut: typeof usage.completion_tokens === 'number' ? usage.completion_tokens : 0,
  };
}

const INTENT_SYSTEM = [
  'You read a short brief for a website and return ONLY one JSON object, no prose.',
  `Keys (all optional): "preset" one of ${PRESETS.join(', ')}; "color" {"brand": "#rrggbb"}; "type" {"display": "font family name"};`,
  `"radius" one of ${RADIUS.join(', ')}; "motion" one of ${MOTION.join(', ')}; "density" one of ${DENSITY.join(', ')}.`,
  `Also allowed: "scale" one of ${SCALE.join(', ')}; "surface" one of ${SURFACE.join(', ')}. Omit a key rather than guess.`,
].join(' ');

/** Slot and list names come from the schemas, so the prompt cannot ask for something the validator will refuse. */
export function contentSystem(templateId: string): string {
  const slots = Object.entries(SLOT_SCHEMAS[templateId] ?? {}).map(([name, schema]) => {
    const { maxWords } = limitsFor(schema);
    return `"${name}" (${schema.kind}, at most ${maxWords} words)`;
  });
  const lists = Object.entries(LIST_SCHEMAS[templateId] ?? {}).map(([name, list]) => {
    const fields = Object.entries(list.fields).filter(([, field]) => field !== 'url').map(([field]) => `"${field}"`);
    return `"${name}": ${list.min} to ${list.max} items, each with only ${fields.join(' and ')}`;
  });
  return [
    'You write website copy from a brief. Return ONLY one JSON object with keys "slots" and "lists". No prose, no URLs.',
    `"slots" is an object whose keys are exactly: ${slots.join('; ')}.`,
    `"lists" is an object whose keys are exactly: ${lists.join('; ')}.`,
    'Write plain sentences about the person or business in the brief. Do not invent facts you were not given.',
  ].join(' ');
}

const POLISH_SYSTEM = 'You tighten website copy. You receive {"changes":[{"slot","text"}]}. Return ONLY one JSON object {"replacements": {"<slot>": "<new text>"}} containing only slots whose text you improve. Keep every fact. Never add URLs.';

export function workersAiModels(ai: AiBinding): ModelStages {
  return {
    async intent({ prompt, templateId, sections }): Promise<IntentOutput> {
      const out = await callModel(ai, INTENT_SYSTEM, JSON.stringify({ brief: prompt, template: templateId, sections }));
      // An unparsed reply becomes undefined; parseTokenPatch refuses it as "intent is not an object".
      return { raw: out.json, text: out.text, tokensIn: out.tokensIn, tokensOut: out.tokensOut };
    },
    async content({ prompt, templateId, sections }): Promise<ContentOutput> {
      const out = await callModel(ai, contentSystem(templateId), JSON.stringify({ brief: prompt, sections }));
      const slots = isObj(out.json?.slots) ? (out.json!.slots as Record<string, string>) : {};
      const lists = isObj(out.json?.lists) ? (out.json!.lists as Record<string, Record<string, string>[]>) : undefined;
      // An empty slots object fails validateSlots (missing slots), so a bad reply is refused, not published.
      return { slots, lists, text: out.text, tokensIn: out.tokensIn, tokensOut: out.tokensOut };
    },
    async polish({ changes }): Promise<PolishOutput> {
      const out = await callModel(ai, POLISH_SYSTEM, JSON.stringify({ changes }));
      const replacements = isObj(out.json?.replacements) ? (out.json!.replacements as Record<string, string>) : {};
      // Polish is optional. A bad reply means no replacements: the text is kept, and rewrite_ratio reports zero.
      return { replacements, text: out.text, tokensIn: out.tokensIn, tokensOut: out.tokensOut };
    },
  };
}

export function workersAiEmbedder(ai: AiBinding): Embedder {
  return {
    name: 'workers-ai-bge-small-en-v1.5',
    dimensions: EMBEDDING_DIMENSIONS,
    similarityThreshold: WORKERS_AI_SIMILARITY_THRESHOLD,
    async embed(text: string): Promise<Float32Array> {
      let result: unknown;
      try {
        result = await ai.run(EMBEDDING_MODEL, { text: [text] });
      } catch (error) {
        throw new ModelUnavailable('the embedding model did not answer', { cause: error });
      }
      const data = isObj(result) && Array.isArray(result.data) ? result.data : undefined;
      const vector = data?.[0];
      if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSIONS || !vector.every((v) => typeof v === 'number' && Number.isFinite(v))) {
        throw new ModelUnavailable('the embedding model returned a vector of the wrong shape');
      }
      return Float32Array.from(vector as number[]);
    },
  };
}
