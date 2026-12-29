/**
 * Renderer (Phase 12, deterministic). Turns a compose result, a compiled token set and content into a static site:
 * index.html plus one content-hashed stylesheet. It does no I/O and calls no model.
 *
 * Every placeholder must resolve. Every text value must pass its slot schema, every URL must be a site path, a
 * fragment or https, and every value is escaped. Substitution is a single pass over each section, so a content value
 * is never re-read as a placeholder. A problem is refused with a RenderError that names the section and placeholder;
 * it never echoes a content value.
 */
import { type CompileResult } from '../design/compile';
import { FORM_ROUTE } from '../forms/submit';
import { LIST_SCHEMAS, SLOT_SCHEMAS, slotProblem, type SlotSchema } from '../generate/slots';
import { CSP_PROFILES } from '../security/csp';

export class RenderError extends Error {}

export interface RenderTemplate {
  id: string;
  sections: string[];
  optionalSections: string[];
  capabilities: Record<string, boolean | number>;
  cspProfile: string;
  /** Template layout tokens (tokens.json base). Palette, fonts, radius and scale come from the compiled patch. */
  layoutTokens: Record<string, string>;
  /** Section id to the HTML file's text. */
  sectionHtml: Record<string, string>;
}

export interface RenderContent {
  pageTitle: string;
  slots: Record<string, string>;
  lists: Record<string, Record<string, string>[]>;
}

export interface RenderInput {
  template: RenderTemplate;
  /** Full section order, as produced by compose(). */
  sections: string[];
  tokens: CompileResult;
  content: RenderContent;
}

export interface RenderResult {
  tree: Map<string, Uint8Array>;
  html: string;
  css: string;
  cssPath: string;
  csp: string;
  endpoints: string[];
}

/** The single page this renderer produces. Forms on it redirect back here. */
export const PAGE_PATH = '/';
const FORM_ATTR = /\sdata-form="([^"]+)"/;
const STYLE = /<style>([\s\S]*?)<\/style>\s*/g;
const TOKEN = /\{\{#each ([A-Za-z][A-Za-z0-9]*)\}\}([\s\S]*?)\{\{\/each\}\}|\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g;
const ITEM_TOKEN = /\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g;
const URL_NAMES = new Set(['href', 'src', 'image', 'portrait']);
const LAYOUT_VALUE = /[;{}<>"'\\]/;
const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char]);
}

/** Returns the reason a value is not a safe URL for this site, or null. Never echoes the value. */
export function urlProblem(value: string): string | null {
  if (!value) return 'is empty';
  if (value.length > 300) return 'is too long';
  if (/[\s"'<>\\]/.test(value)) return 'contains characters that are not allowed in a URL';
  if (/^\/(?!\/)/.test(value) || /^#[A-Za-z][\w-]*$/.test(value) || /^https:\/\/[^/]+/.test(value)) return null;
  return 'must be a site path, a fragment, or an https URL';
}

interface SectionContext {
  id: string;
  endpointName: string | null;
  slots: Record<string, string>;
  slotSchemas: Record<string, SlotSchema>;
  listSchemas: typeof LIST_SCHEMAS[string];
  lists: Record<string, Record<string, string>[]>;
  usedSlots: Set<string>;
  usedLists: Set<string>;
  endpoints: string[];
}

function fail(section: string, message: string): never {
  throw new RenderError(`${section}: ${message}`);
}

function textValue(ctx: SectionContext, name: string, value: string | undefined, schema: SlotSchema | 'url' | undefined, where: string): string {
  if (value === undefined) fail(ctx.id, `missing content for ${where}`);
  if (schema === 'url' || (schema === undefined && URL_NAMES.has(name))) {
    const problem = urlProblem(value);
    if (problem) fail(ctx.id, `${where} ${problem}`);
    return escapeHtml(value);
  }
  if (!schema) fail(ctx.id, `${where} has no slot schema`);
  const problem = slotProblem(schema, value);
  if (problem) fail(ctx.id, `${where} ${problem}`);
  return escapeHtml(value);
}

function fillSection(ctx: SectionContext, body: string): string {
  if (body.includes('{{{')) fail(ctx.id, 'uses a raw HTML placeholder, which is not supported');
  const stripped = body.replace(TOKEN, '');
  if (stripped.includes('{{') || stripped.includes('}}')) fail(ctx.id, 'has a malformed placeholder');

  return body.replace(TOKEN, (_match, listName: string | undefined, inner: string | undefined, name: string | undefined) => {
    if (listName !== undefined) return renderList(ctx, listName, inner ?? '');
    return renderSimple(ctx, name ?? '');
  });
}

function renderSimple(ctx: SectionContext, name: string): string {
  if (name === 'pagePath') return escapeHtml(PAGE_PATH);
  if (name === 'endpoint') {
    if (ctx.endpointName === null) fail(ctx.id, 'posts to {{endpoint}} but has no data-form name');
    if (!FORM_ROUTE.test(`/__forms/${ctx.endpointName}`)) fail(ctx.id, 'has a data-form name that is not a valid form route');
    const endpoint = `/__forms/${ctx.endpointName}`;
    ctx.endpoints.push(endpoint);
    return escapeHtml(endpoint);
  }
  ctx.usedSlots.add(name);
  return textValue(ctx, name, ctx.slots[name], ctx.slotSchemas[name], `{{${name}}}`);
}

function renderList(ctx: SectionContext, listName: string, inner: string): string {
  const schema = ctx.listSchemas[listName];
  if (!schema) fail(ctx.id, `repeats an unknown list "${listName}"`);
  if (inner.includes('{{#') || inner.replace(ITEM_TOKEN, '').includes('{{')) fail(ctx.id, `list "${listName}" has a malformed placeholder`);
  const items = ctx.lists[listName];
  if (!items) fail(ctx.id, `missing content for list "${listName}"`);
  if (items.length < schema.min || items.length > schema.max) {
    fail(ctx.id, `list "${listName}" has ${items.length} items; it needs ${schema.min} to ${schema.max}`);
  }
  ctx.usedLists.add(listName);
  return items
    .map((item, index) => {
      const declared = Object.keys(schema.fields);
      for (const key of Object.keys(item)) if (!declared.includes(key)) fail(ctx.id, `list "${listName}" item ${index} has an unknown field "${key}"`);
      return inner.replace(ITEM_TOKEN, (_match, field: string) => {
        if (!declared.includes(field)) fail(ctx.id, `list "${listName}" uses an undeclared field "${field}"`);
        return textValue(ctx, field, item[field], schema.fields[field], `${listName}[${index}].${field}`);
      });
    })
    .join('\n');
}

/**
 * The top-level text slots each section holds: simple placeholders outside repeated lists, minus the computed and URL
 * names. rewrite_ratio is measured against this map, so it must agree with what the renderer fills.
 */
export function slotsBySection(template: RenderTemplate): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const id of [...template.sections, ...template.optionalSections]) {
    const source = template.sectionHtml[id];
    if (source === undefined) continue;
    const outsideLists = source.replace(/\{\{#each [A-Za-z][A-Za-z0-9]*\}\}[\s\S]*?\{\{\/each\}\}/g, '');
    const names = new Set<string>();
    for (const match of outsideLists.matchAll(/\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g)) {
      const name = match[1];
      if (name === 'endpoint' || name === 'pagePath' || URL_NAMES.has(name)) continue;
      names.add(name);
    }
    out[id] = [...names];
  }
  return out;
}

async function digestHex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function render(input: RenderInput): Promise<RenderResult> {
  const { template, sections, tokens, content } = input;
  if (!Object.prototype.hasOwnProperty.call(CSP_PROFILES, template.cspProfile)) fail(template.id, 'declares an unknown CSP profile');
  const slotSchemas = SLOT_SCHEMAS[template.id];
  if (!slotSchemas) fail(template.id, 'has no slot schema');
  if (slotProblem({ kind: 'headline' }, content.pageTitle)) {
    fail(template.id, 'page title is not an acceptable headline');
  }

  const allowed = new Set([...template.sections, ...template.optionalSections]);
  const seen = new Set<string>();
  for (const id of sections) {
    if (!allowed.has(id)) fail(template.id, `section "${id}" is not declared by the template`);
    if (seen.has(id)) fail(template.id, `section "${id}" appears more than once`);
    seen.add(id);
  }
  for (const id of template.sections) if (!seen.has(id)) fail(template.id, `required section "${id}" is missing`);

  for (const id of sections) {
    const source = template.sectionHtml[id];
    if (source !== undefined && source.includes('{{{')) fail(id, 'uses a raw HTML placeholder, which is not supported');
  }

  const usedSlots = new Set<string>();
  const usedLists = new Set<string>();
  const endpoints: string[] = [];
  const styles: string[] = [];
  const parts: string[] = [];

  for (const id of sections) {
    const source = template.sectionHtml[id];
    if (source === undefined) fail(id, 'has no HTML in the template');
    const blocks = [...source.matchAll(STYLE)].map((match) => match[1].trim());
    for (const block of blocks) if (block.includes('{{')) fail(id, 'has a placeholder inside a style block');
    styles.push(...blocks);
    const body = source.replace(STYLE, '').trim();
    const formName = FORM_ATTR.exec(source)?.[1] ?? null;
    const ctx: SectionContext = {
      id,
      endpointName: formName,
      slots: content.slots,
      slotSchemas,
      listSchemas: LIST_SCHEMAS[template.id] ?? {},
      lists: content.lists,
      usedSlots,
      usedLists,
      endpoints,
    };
    parts.push(fillSection(ctx, body));
  }

  for (const name of Object.keys(content.slots)) if (!usedSlots.has(name)) fail(template.id, `content slot "${name}" is not used by any section`);
  for (const name of Object.keys(content.lists)) if (!usedLists.has(name)) fail(template.id, `content list "${name}" is not used by any section`);

  const needsApi = template.capabilities.needsApi === true;
  if (!needsApi && endpoints.length > 0) fail(template.id, 'renders a form endpoint but declares no needsApi capability');
  if (needsApi && endpoints.length === 0) fail(template.id, 'declares needsApi but renders no form endpoint');

  // Compiled tokens own palette, fonts, radius and scale. Template layout tokens fill in only the names the compiler does not declare.
  const owned = new Set([...tokens.css.matchAll(/(--[a-z0-9-]+):/g)].map((match) => match[1]));
  const layout = Object.entries(template.layoutTokens).filter(([name]) => !owned.has(name));
  for (const [name, value] of layout) if (LAYOUT_VALUE.test(value)) fail(template.id, `layout token ${name} has an unsafe value`);
  const layoutBlock = layout.length === 0 ? '' : `:root {\n${layout.map(([name, value]) => `  ${name}: ${value};`).join('\n')}\n}\n`;
  const css = `${tokens.css}${layoutBlock}${styles.join('\n')}\n`;
  const cssPath = `assets/site.${(await digestHex(css)).slice(0, 16)}.css`;

  const title = escapeHtml(content.pageTitle);
  const html = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${title}</title>`,
    `<link rel="stylesheet" href="/${cssPath}">`,
    '</head>',
    '<body>',
    parts.join('\n'),
    '</body>',
    '</html>',
    '',
  ].join('\n');

  const tree = new Map<string, Uint8Array>([
    ['index.html', new TextEncoder().encode(html)],
    [cssPath, new TextEncoder().encode(css)],
  ]);
  return { tree, html, css, cssPath, csp: CSP_PROFILES[template.cspProfile as keyof typeof CSP_PROFILES], endpoints };
}
