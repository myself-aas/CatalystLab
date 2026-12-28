/**
 * Scrubber (Phase 13, step 4). Structure is shareable; content is not. It turns a captured artifact into a structural
 * one: no text, no URLs, no contact details, no secrets, no raw colours, no media, and no attributes beyond class and
 * role. Every tenant string known to the generation (brief, project name, subdomain, connector IDs) is removed wherever
 * it appears. A second pass (assertClean) re-checks the output, so a miss in the first pass refuses the artifact rather
 * than shipping it. A regex cannot know an unfamiliar brand name; the allowlist and the tenant strings are what catch one.
 */
import { type ArtifactKind, type ArtifactSource, validateSource } from './indexer';

export interface ScrubContext {
  /** Strings from the generation's own input: brief, project name, subdomain, connector IDs. Matched case-insensitively. */
  tenantStrings: readonly string[];
}

export interface ScrubbedArtifact {
  id: string;
  kind: ArtifactKind;
  tags: string[];
  tree: string;
  classes: string[];
  tokensUsed: string[];
  props: Record<string, string>;
  loc: number;
  weightKb: number;
  variantOf: string | null;
  body: string;
}

export interface Violation { field: string; check: string }

/**
 * The seal is a type. Only scrubArtifact returns a SealedArtifact, and only the library write (insertArtifact) accepts
 * one, so an unscrubbed insert is a compile error. The brand is erased at runtime, so a WeakSet records which objects
 * scrubArtifact actually produced; insertArtifact checks it too, which catches an `as` cast in untyped code.
 */
declare const sealed: unique symbol;
export type SealedArtifact = ScrubbedArtifact & { readonly [sealed]: true };
const issued = new WeakSet<object>();
export function isScrubbed(value: unknown): value is SealedArtifact {
  return typeof value === 'object' && value !== null && issued.has(value);
}

/** Injected only by tests. Production always uses assertClean as the second pass. */
export interface ScrubOptions {
  verify?: (artifact: ScrubbedArtifact, context: ScrubContext) => Violation[];
}

const CLASS_TOKEN = /^[a-z][a-z0-9-]{0,39}$/;
const TOKEN_NAME = /^--[a-z0-9-]+$/;
const PROP_KEY = /^[a-zA-Z][a-zA-Z0-9]{0,39}$/;
const ALLOWED_ATTRIBUTES = new Set(['class', 'classname', 'role']);
const COLOUR_PLACEHOLDER = 'var(--color-scrubbed)';

/** Each detector finds the substrings that must not reach the library. Names appear in violations; matches never do. */
export const DETECTORS: readonly { name: string; find: (text: string) => string[] }[] = [
  { name: 'email', find: (t) => t.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g) ?? [] },
  { name: 'url', find: (t) => t.match(/(?:https?:\/\/|www\.)[^\s"'<>()]+/gi) ?? [] },
  { name: 'domain', find: (t) => t.match(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|dev|app|tech|co|me|bd|ai|xyz|info|biz)\b/gi) ?? [] },
  { name: 'ipv4', find: (t) => t.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) ?? [] },
  {
    name: 'phone',
    // Not inside a larger token: a UUID or hash fragment is not a phone number, and must be matched whole by its own detector.
    find: (t) => (t.match(/(?<![0-9a-zA-Z-])\+?\d[\d\s().-]{7,}\d(?![0-9a-zA-Z-])/g) ?? []).filter((m) => { const digits = m.replace(/\D/g, '').length; return digits >= 9 && digits <= 15; }),
  },
  { name: 'uuid', find: (t) => t.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi) ?? [] },
  { name: 'opaque-id', find: (t) => t.match(/\b[a-z0-9]{20,}\b/gi) ?? [] },
  { name: 'secret', find: (t) => [...(t.match(/\b(?:sk|pk|rk|ghp|gho|ghs|xox[bp])[-_][A-Za-z0-9_-]{12,}/g) ?? []), ...(t.match(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g) ?? [])] },
  { name: 'env-value', find: (t) => t.match(/\b[A-Z][A-Z0-9_]{2,}\s*=\s*[^\s"'<>]+/g) ?? [] },
  { name: 'colour-literal', find: (t) => [...(t.match(/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g) ?? []), ...(t.match(/\b(?:rgba?|hsla?)\([^)]*\)/gi) ?? [])] },
  {
    name: 'address',
    find: (t) => [
      ...(t.match(/\b\d{1,5}[A-Za-z]?\s+(?:[A-Za-z.]+\s+){1,3}(?:Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Boulevard|Blvd|Drive|Dr)\b\.?/gi) ?? []),
      ...(t.match(/\b(?:House|Flat|Plot|Road|Block|Sector)\s+\d+[A-Za-z]?\b/gi) ?? []),
    ],
  },
];

/** Run in this order: specific identifiers first, so a generic numeric pattern cannot split one of them. */
const DETECTOR_ORDER = ['uuid', 'opaque-id', 'secret', 'env-value', 'email', 'url', 'domain', 'colour-literal', 'address', 'ipv4', 'phone'];
const orderedDetectors = () => DETECTOR_ORDER.map((name) => DETECTORS.find((d) => d.name === name)!);

/** Media and code elements that carry images, logos, scripts or styles. They are removed whole. */
const FORBIDDEN_BLOCK = /<svg\b[\s\S]*?<\/svg>|<(style|script)\b[\s\S]*?<\/\1>/gi;
const FORBIDDEN_TAG = /<\/?\s*(?:img|picture|video|audio|iframe|source|object|embed|svg)\b[^>]*>/gi;

const isMarkup = (body: string) => /<[a-zA-Z]/.test(body);

/** Lowercased attribute names of every tag in the markup. Values are consumed, so they are never read as names. */
function attributeNames(markup: string): string[] {
  const names: string[] = [];
  for (const tag of markup.matchAll(/<[a-zA-Z][\w-]*((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|\{[^}]*\}|[^\s>]+))?)*)/g)) {
    for (const attr of tag[1].matchAll(/\s+([^\s=>/]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|\{[^}]*\}|[^\s>]+))?/g)) names.push(attr[1].toLowerCase());
  }
  return names;
}
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Tenant strings whole, plus each word of four or more characters, so a brand word inside a longer phrase is caught too. */
export function tenantNeedles(context: ScrubContext): string[] {
  const needles = new Set<string>();
  for (const raw of context.tenantStrings) {
    const whole = raw.trim();
    if (whole.length >= 3) needles.add(whole.toLowerCase());
    for (const word of whole.split(/[^A-Za-z0-9]+/)) if (word.length >= 4) needles.add(word.toLowerCase());
  }
  return [...needles].sort((a, b) => b.length - a.length);
}

function stripTenant(text: string, needles: readonly string[]): string {
  let out = text;
  for (const needle of needles) out = out.replace(new RegExp(escapeRegex(needle), 'gi'), '');
  return out;
}

function containsTenant(text: string, needles: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return needles.some((needle) => lower.includes(needle));
}

/** Scrubs plain text (ids, classes, tree, props, body text). Colour literals become a placeholder; the rest is removed. */
function scrubText(text: string, needles: readonly string[]): string {
  let out = stripTenant(text, needles);
  out = out.replace(/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b|\b(?:rgba?|hsla?)\([^)]*\)/gi, COLOUR_PLACEHOLDER);
  for (const detector of orderedDetectors()) {
    if (detector.name === 'colour-literal') continue;
    for (const match of detector.find(out)) out = out.split(match).join('');
  }
  return out;
}

/** Scrubs a body (markup, TSX or CSS). Copy, media, code blocks, non-structural attributes and string literals go. */
function scrubBody(body: string, needles: readonly string[]): string {
  let out = body.replace(FORBIDDEN_BLOCK, '').replace(FORBIDDEN_TAG, '');
  out = stripTenant(out, needles);
  if (isMarkup(out)) {
    // Text nodes are copy. JSX expressions inside them are references, not copy, so they go too.
    out = out.replace(/>([^<]*)</g, (match, text: string) => (text.replace(/\{[^}]*\}/g, '').trim() === '' ? match : '><'));
    // Attributes: only class and role survive. Everything else (href, src, alt, aria-label, id, data-*) can carry content.
    out = out.replace(/<([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|\{[^}]*\}|[^\s>]+))?)*)\s*(\/?)>/g, (_m, tag: string, attrs: string, slash: string) => {
      const kept: string[] = [];
      for (const attr of attrs.matchAll(/([^\s=]+)(?:\s*=\s*("[^"]*"|'[^']*'|\{[^}]*\}|[^\s>]+))?/g)) {
        const name = attr[1].toLowerCase();
        if (!ALLOWED_ATTRIBUTES.has(name)) continue;
        const value = (attr[2] ?? '').replace(/^["']|["']$/g, '');
        const classes = value.split(/\s+/).filter((token) => CLASS_TOKEN.test(token));
        if (classes.length > 0) kept.push(`${attr[1]}="${classes.join(' ')}"`);
        else if (name === 'role' && /^[a-z]{3,20}$/.test(value)) kept.push(`role="${value}"`);
      }
      return `<${tag}${kept.length ? ` ${kept.join(' ')}` : ''}${slash}>`;
    });
  }
  // Quoted strings outside a class attribute are copy or config. Only class values survive.
  out = out.replace(/"[^"\n]*"|'[^'\n]*'|`[^`\n]*`/g, (match, offset: number) => {
    const before = out.slice(Math.max(0, offset - 12), offset);
    return /class(?:Name)?\s*=\s*\{?\s*$/.test(before) ? match : '""';
  });
  return scrubText(out, needles);
}

/** The tree is structure only: tag-like tokens joined by '>'. Anything else is dropped, so a stray address or word cannot ride along. */
function structuralTree(tree: string, needles: readonly string[]): string {
  return tree.split('>').map((token) => token.trim())
    .filter((token) => /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)?$/.test(token) && !containsTenant(token, needles))
    .join('>');
}

function markerFor(value: string): string {
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return '<number>';
  if (value === 'true' || value === 'false') return '<boolean>';
  return '<string>';
}

/** Scrubs an artifact into its shareable form, then re-checks it. Refuses (ok: false) rather than returning a leak. */
export function scrubArtifact(source: ArtifactSource, context: ScrubContext, options: ScrubOptions = {}): { ok: true; artifact: SealedArtifact } | { ok: false; violations: Violation[] } {
  try { validateSource(source); } catch { return { ok: false, violations: [{ field: 'id', check: 'invalid-source' }] }; }
  const needles = tenantNeedles(context);
  const violations: Violation[] = [];
  if (containsTenant(source.id, needles)) violations.push({ field: 'id', check: 'tenant-string' });
  if (source.variantOf !== null && containsTenant(source.variantOf, needles)) violations.push({ field: 'variantOf', check: 'tenant-string' });
  if (violations.length > 0) return { ok: false, violations };

  const props: Record<string, string> = {};
  for (const [key, value] of Object.entries(source.props)) {
    if (PROP_KEY.test(key)) props[key] = markerFor(value);
  }
  const artifact: ScrubbedArtifact = {
    id: source.id,
    kind: source.kind,
    tags: [...new Set(source.tags.map((tag) => scrubText(tag, needles).trim().toLowerCase()).filter((tag) => CLASS_TOKEN.test(tag)))].sort(),
    tree: structuralTree(source.tree, needles),
    classes: [...new Set(source.classes.map((cls) => scrubText(cls, needles).trim()).filter((cls) => CLASS_TOKEN.test(cls)))].sort(),
    tokensUsed: [...new Set(source.tokensUsed.map((token) => token.trim()).filter((token) => TOKEN_NAME.test(token)))].sort(),
    props,
    loc: source.loc,
    weightKb: source.weightKb,
    variantOf: source.variantOf,
    body: scrubBody(source.body, needles).replace(/[ \t]+\n/g, '\n').trim(),
  };
  const leaks = (options.verify ?? assertClean)(artifact, context);
  if (leaks.length > 0) return { ok: false, violations: leaks };
  issued.add(artifact);
  return { ok: true, artifact: artifact as SealedArtifact };
}

/**
 * The second pass. Returns a violation for every check the output still fails. It reports field and check names only,
 * never the matched text, so a violation log cannot leak the thing it found.
 */
export function assertClean(artifact: ScrubbedArtifact, context: ScrubContext): Violation[] {
  const needles = tenantNeedles(context);
  const violations: Violation[] = [];
  const fields: [string, string][] = [
    ['id', artifact.id], ['tree', artifact.tree], ['body', artifact.body],
    ...artifact.tags.map((tag): [string, string] => ['tags', tag]),
    ...artifact.classes.map((cls): [string, string] => ['classes', cls]),
    ...artifact.tokensUsed.map((token): [string, string] => ['tokensUsed', token]),
    ...Object.entries(artifact.props).map(([key, value]): [string, string] => ['props', `${key}=${value}`]),
  ];
  for (const [field, value] of fields) {
    if (containsTenant(value, needles)) violations.push({ field, check: 'tenant-string' });
    for (const detector of DETECTORS) if (detector.find(value).length > 0) violations.push({ field, check: detector.name });
  }
  if (isMarkup(artifact.body)) {
    if (/<(?:img|picture|video|audio|iframe|source|object|embed|svg|style|script)\b/i.test(artifact.body)) violations.push({ field: 'body', check: 'forbidden-element' });
    if (/>[^<]*[A-Za-z0-9][^<]*</.test(artifact.body.replace(/\{[^}]*\}/g, ''))) violations.push({ field: 'body', check: 'text-node' });
    for (const attr of attributeNames(artifact.body)) if (!ALLOWED_ATTRIBUTES.has(attr)) violations.push({ field: 'body', check: 'attribute' });
  }
  for (const literal of artifact.body.matchAll(/"[^"\n]*"|'[^'\n]*'|`[^`\n]*`/g)) {
    const before = artifact.body.slice(Math.max(0, (literal.index ?? 0) - 12), literal.index ?? 0);
    if (!/class(?:Name)?\s*=\s*\{?\s*$/.test(before) && literal[0] !== '""') violations.push({ field: 'body', check: 'string-literal' });
  }
  return violations;
}
