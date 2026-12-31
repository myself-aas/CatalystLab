import { type ArtifactKind, type ArtifactSource, validateSource } from './indexer';

/** Minimal file access so this module stays free of Node imports and can be exercised by tests and scripts alike. */
export interface TemplateFs {
  /** Directory paths (not bare names) directly under `dir`. */
  list(dir: string): string[];
  read(path: string): string;
}

export interface TemplateManifest {
  id: string;
  category: string;
  subcategory: string;
  variants: string[];
  capabilities: Record<string, boolean>;
  sections: string[];
  optionalSections: string[];
  components: string[];
  budgets: Record<string, number>;
  a11y: { wcag: string; focusVisible: boolean; contrastMin: number };
  opsProfile: string;
  cspProfile: string;
}

export interface TemplateTokens {
  base: Record<string, string>;
  variants: Record<string, Record<string, string>>;
}

interface SectionIndexEntry {
  file: string;
  kind: ArtifactKind;
  tags: string[];
  tree: string;
  props: Record<string, string>;
  variantOf: string | null;
}

export interface LoadedTemplate {
  directory: string;
  manifest: TemplateManifest;
  tokens: TemplateTokens;
  sources: ArtifactSource[];
}

const SECTION_ID = /^section\.[a-z0-9]+(\.[a-z0-9-]+)+$/;

/** Derives the class and token lists from the section body itself, so the skeleton cannot drift from the markup. */
function classesIn(body: string): string[] {
  const found = new Set<string>();
  for (const match of body.matchAll(/class="([^"]*)"/g)) for (const name of match[1].split(/\s+/)) if (name) found.add(name);
  return [...found].sort();
}

function tokensIn(body: string): string[] {
  const found = new Set<string>();
  for (const match of body.matchAll(/var\((--[a-z0-9-]+)\)/g)) found.add(match[1]);
  return [...found].sort();
}

/** Loads one template directory. Every manifest section must resolve to a section entry with a file on disk. */
export function loadTemplate(directory: string, fs: TemplateFs): LoadedTemplate {
  const manifest = JSON.parse(fs.read(`${directory}/manifest.json`)) as TemplateManifest;
  const tokens = JSON.parse(fs.read(`${directory}/tokens.json`)) as TemplateTokens;
  const index = JSON.parse(fs.read(`${directory}/sections/index.json`)) as Record<string, SectionIndexEntry>;
  if (!manifest.id || manifest.id !== directory.split(/[\\/]/).at(-1)) throw new Error(`${directory}: manifest id "${manifest.id}" must match the directory name.`);
  if (!Array.isArray(manifest.variants) || manifest.variants.length < 3) throw new Error(`${manifest.id}: at least three variants are required.`);
  const sources: ArtifactSource[] = [];
  for (const id of manifest.sections) {
    if (!SECTION_ID.test(id)) throw new Error(`${manifest.id}: section id "${id}" is not a valid artifact id.`);
    const entry = index[id];
    if (!entry) throw new Error(`${manifest.id}: manifest section "${id}" has no entry in sections/index.json.`);
    const body = fs.read(`${directory}/sections/${entry.file}`);
    const source: ArtifactSource = {
      id,
      kind: entry.kind,
      tags: entry.tags,
      tree: entry.tree,
      classes: classesIn(body),
      tokensUsed: tokensIn(body),
      props: entry.props,
      loc: body.split('\n').length,
      weightKb: Math.round((new TextEncoder().encode(body).byteLength / 1024) * 10) / 10,
      variantOf: entry.variantOf,
      body,
      status: 'active',
    };
    validateSource(source);
    sources.push(source);
  }
  return { directory, manifest, tokens, sources };
}

/** Loads every template under `root`, in name order. `list` must return the directory paths themselves. */
export function loadTemplates(root: string, fs: TemplateFs): LoadedTemplate[] {
  return fs.list(root).map((directory) => loadTemplate(directory, fs));
}

/** Resolved tokens for one variant: base values overridden by the variant's own values. */
export function resolveTokens(tokens: TemplateTokens, variant: string): Record<string, string> {
  const overrides = tokens.variants[variant];
  if (!overrides) throw new Error(`Unknown variant "${variant}".`);
  return { ...tokens.base, ...overrides };
}
