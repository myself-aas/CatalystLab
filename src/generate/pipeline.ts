/**
 * The generation pipeline (Phase 12). Deterministic stages run locally. The three model stages (intent, content,
 * polish) sit behind the ModelStages interface, so the pipeline is proven with recorded model outputs and a real model
 * is a drop-in. Nothing reaches a model until classification and template selection have succeeded, and every model
 * output is validated before use. A refusal or a clarifying question spends zero model tokens.
 *
 * Not built here: the rewrite_ratio measurement (it needs a real stage 7 diff), persistence of generations, rendering to
 * HTML, the feature flag, and tier-2 classification.
 */
import { compose } from './compose';
import { classify, type Category } from './classify';
import { parseTokenPatch } from './intent';
import { type CatalogueEntry, MANIFESTS, selectTemplate } from './select';
import { wireCapabilities } from './capabilities';
import { type TokenPatch } from '../design/patch';
import { LIST_SCHEMAS, SLOT_SCHEMAS, slotProblem } from './slots';
import { type CompileResult } from '../design/compile';

export interface ModelUsage { tokensIn: number; tokensOut: number }
/** `text` is the raw completion, kept only so a refusal can be logged. Recorded fixtures may omit it. */
export interface IntentOutput extends ModelUsage { raw: unknown; text?: string }
export interface ContentOutput extends ModelUsage { slots: Record<string, string>; lists?: Record<string, Record<string, string>[]>; text?: string }
export interface PolishOutput extends ModelUsage { replacements: Record<string, string>; text?: string }

/** The three model stages. Implementations may call a model; tests use recorded outputs. */
export interface ModelStages {
  intent(input: { prompt: string; templateId: string; sections: string[] }): Promise<IntentOutput>;
  content(input: { prompt: string; templateId: string; sections: string[] }): Promise<ContentOutput>;
  polish(input: { changes: { slot: string; text: string }[] }): Promise<PolishOutput>;
}

export interface GenerationCache {
  get(key: string): Promise<Generation | undefined>;
  set(key: string, generation: Generation): Promise<void>;
}

export interface Generation {
  promptKey: string;
  category: Category;
  subcategory: string;
  templateId: string;
  templateCategory: string;
  patch: TokenPatch;
  clamped: string[];
  sections: string[];
  tokens: CompileResult;
  modules: string[];
  requiresReview: boolean;
  slots: Record<string, string>;
  /** Repeated content (projects, features, links). Text fields only; URLs come from the site, never from a model. */
  lists: Record<string, Record<string, string>[]>;
  /** Slot names the polish stage replaced. Input to rewrite_ratio. */
  polished: string[];
  usage: { intent: ModelUsage; content: ModelUsage; polish: ModelUsage; total: number };
}

export type PipelineResult =
  | { status: 'generated'; generation: Generation }
  | { status: 'cached'; generation: Generation }
  | { status: 'clarify'; question: string; reason: 'no-match' | 'ambiguous'; candidates: string[] }
  /** `raw` is set only when a model stage's output was refused: the completion the validator rejected. */
  | { status: 'refused'; stage: string; reason: string; raw?: string };

const SLOT_KEY = /^[a-z][A-Za-z0-9]{0,63}$/; // camelCase, matching the renderer and the schemas
const MAX_SLOTS = 40;
const MAX_SLOT_CHARS = 500;

/** Lowercase, punctuation and spacing folded, so near-identical prompts share one key. */
export function normalizePrompt(prompt: string): string {
  return prompt.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

export async function promptKey(prompt: string): Promise<string> {
  const bytes = new TextEncoder().encode(normalizePrompt(prompt));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const sumUsage = (...parts: ModelUsage[]) => parts.reduce((n, p) => n + p.tokensIn + p.tokensOut, 0);

export interface GenerateOptions {
  /** Template registry. Defaults to the shipped manifests; tests pass a variant to exercise the category check. */
  catalogue?: readonly CatalogueEntry[];
}

export async function generate(prompt: string, models: ModelStages, cache?: GenerationCache, options: GenerateOptions = {}): Promise<PipelineResult> {
  const key = await promptKey(prompt);
  const cached = cache ? await cache.get(key) : undefined;
  if (cached) return { status: 'cached', generation: cached };

  const classification = classify(prompt);
  if (classification.kind === 'clarify') return { status: 'clarify', question: classification.question, reason: classification.reason, candidates: classification.candidates };

  const selection = selectTemplate(classification.subcategory, options.catalogue);
  if (selection.kind === 'refused') return { status: 'refused', stage: 'select', reason: selection.reason };
  const manifest = MANIFESTS[selection.templateId];
  if (classification.category !== selection.templateCategory) {
    return { status: 'refused', stage: 'category', reason: `classified as ${classification.category} but ${manifest.id} is ${selection.templateCategory}` };
  }

  const intentOut = await models.intent({ prompt, templateId: manifest.id, sections: manifest.sections });
  const intent = parseTokenPatch(intentOut.raw, prompt.split(/\s+/));
  if (!intent.ok) return { status: 'refused', stage: 'intent', reason: intent.reason, raw: intentOut.text };

  const composed = compose(manifest, intent.patch);
  if (!composed.ok) return { status: 'refused', stage: 'compose', reason: composed.reason, raw: intentOut.text };

  const wiring = wireCapabilities(manifest, selection.templateCategory as Category);
  if (!wiring.ok) return { status: 'refused', stage: 'capabilities', reason: wiring.reason, raw: intentOut.text };

  const contentOut = await models.content({ prompt, templateId: manifest.id, sections: composed.sections });
  const slots = validateSlots(manifest.id, contentOut.slots);
  if (!slots.ok) return { status: 'refused', stage: 'content', reason: slots.reason, raw: contentOut.text };
  const lists = validateLists(manifest.id, contentOut.lists ?? {});
  if (!lists.ok) return { status: 'refused', stage: 'content', reason: lists.reason, raw: contentOut.text };

  const polishOut = await models.polish({ changes: Object.entries(slots.slots).map(([slot, text]) => ({ slot, text })) });
  const polished = applyPolish(manifest.id, slots.slots, polishOut.replacements);
  if (!polished.ok) return { status: 'refused', stage: 'polish', reason: polished.reason, raw: polishOut.text };

  const usage = { intent: intentOut, content: contentOut, polish: polishOut };
  const generation: Generation = {
    promptKey: key,
    category: classification.category,
    subcategory: classification.subcategory,
    templateId: manifest.id,
    templateCategory: selection.templateCategory,
    patch: intent.patch,
    clamped: intent.clamped,
    sections: composed.sections,
    tokens: composed.tokens,
    modules: wiring.modules,
    requiresReview: wiring.requiresReview,
    slots: polished.slots,
    lists: lists.lists,
    polished: Object.keys(polishOut.replacements),
    usage: { intent: { tokensIn: intentOut.tokensIn, tokensOut: intentOut.tokensOut }, content: { tokensIn: contentOut.tokensIn, tokensOut: contentOut.tokensOut }, polish: { tokensIn: polishOut.tokensIn, tokensOut: polishOut.tokensOut }, total: sumUsage(usage.intent, usage.content, usage.polish) },
  };
  if (cache) await cache.set(key, generation);
  return { status: 'generated', generation };
}

/** Every list must be declared by the template, hold a count within its bounds, and carry only text fields that fit their schema. */
function validateLists(templateId: string, lists: Record<string, Record<string, string>[]>): { ok: true; lists: Record<string, Record<string, string>[]> } | { ok: false; reason: string } {
  const schemas = LIST_SCHEMAS[templateId];
  if (!schemas) return { ok: false, reason: `no list schema for ${templateId}` };
  for (const name of Object.keys(lists)) if (!Object.prototype.hasOwnProperty.call(schemas, name)) return { ok: false, reason: `list "${name}" is not in the schema for ${templateId}` };
  for (const [name, schema] of Object.entries(schemas)) {
    const items = lists[name];
    if (!items) return { ok: false, reason: `list "${name}" is missing` };
    if (items.length < schema.min || items.length > schema.max) return { ok: false, reason: `list "${name}" has ${items.length} items; it needs ${schema.min} to ${schema.max}` };
    for (const [index, item] of items.entries()) {
      for (const [field, value] of Object.entries(item)) {
        const fieldSchema = schema.fields[field];
        if (fieldSchema === undefined) return { ok: false, reason: `list "${name}" item ${index} has an unknown field "${field}"` };
        if (fieldSchema === 'url') return { ok: false, reason: `list "${name}" field "${field}" is a URL; URLs come from the site, not from a model` };
        if (typeof value !== 'string' || value.length > MAX_SLOT_CHARS) return { ok: false, reason: `list "${name}" item ${index} field "${field}" is not acceptable text` };
        const problem = slotProblem(fieldSchema, value);
        if (problem) return { ok: false, reason: `list "${name}" item ${index} field "${field}" ${problem}` };
      }
      for (const field of Object.keys(schema.fields)) if (schema.fields[field] !== 'url' && item[field] === undefined) return { ok: false, reason: `list "${name}" item ${index} is missing "${field}"` };
    }
  }
  return { ok: true, lists };
}

/** Every slot must be named by the template's schema, and every value must fit its kind. */
function validateSlots(templateId: string, slots: Record<string, string>): { ok: true; slots: Record<string, string> } | { ok: false; reason: string } {
  const schema = SLOT_SCHEMAS[templateId];
  if (!schema) return { ok: false, reason: `no slot schema for ${templateId}` };
  const entries = Object.entries(slots);
  if (entries.length > MAX_SLOTS) return { ok: false, reason: `more than ${MAX_SLOTS} slots` };
  for (const [key, value] of entries) {
    if (!SLOT_KEY.test(key)) return { ok: false, reason: 'a slot name is not a plain identifier' };
    if (!Object.prototype.hasOwnProperty.call(schema, key)) return { ok: false, reason: `slot "${key}" is not in the schema for ${templateId}` };
    if (value.length > MAX_SLOT_CHARS) return { ok: false, reason: `slot "${key}" is longer than ${MAX_SLOT_CHARS} characters` };
    const problem = slotProblem(schema[key], value);
    if (problem) return { ok: false, reason: `slot "${key}" ${problem}` };
  }
  return { ok: true, slots };
}

/** Polish may only replace slots that exist, and each replacement must still fit its schema. It cannot add content. */
function applyPolish(templateId: string, slots: Record<string, string>, replacements: Record<string, string>): { ok: true; slots: Record<string, string> } | { ok: false; reason: string } {
  const out = { ...slots };
  for (const [key, value] of Object.entries(replacements)) {
    if (!(key in slots)) return { ok: false, reason: `polish named a slot that does not exist: "${key}"` };
    const checked = validateSlots(templateId, { [key]: value });
    if (!checked.ok) return checked;
    out[key] = value;
  }
  return { ok: true, slots: out };
}
