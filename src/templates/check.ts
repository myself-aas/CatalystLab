/**
 * The template contract, as one function. The build runs it over every template before bundling, so an invalid
 * template cannot ship; the consistency test runs the same function in CI. It returns problems, not throws, so a build
 * can name every failing rule at once.
 *
 * A TemplateSource is everything a template is: files already read into memory. Nothing here touches disk.
 */
import { compileTokenPatch } from '../design/compile';
import { categoryFromCapabilities } from '../generate/category';
import { LIST_SCHEMAS, NON_MODEL_PLACEHOLDERS, SLOT_SCHEMAS } from '../generate/slots';
import { type RenderTemplate } from '../render/render';

export interface TemplateSource {
  id: string;
  manifest: Record<string, any>;
  index: Record<string, { file: string; [key: string]: unknown }>;
  base: Record<string, string>;
  variants: Record<string, Record<string, string>>;
  sectionHtml: Record<string, string>;
  wireframe: { root?: Record<string, unknown>; children: { id: string; component: string; [key: string]: unknown }[] };
}

const compiledOwned = new Set(
  [...compileTokenPatch({ preset: 'minimal', color: {}, type: {} }).css.matchAll(/(--[a-z0-9-]+):/g)].map((match) => match[1]),
);

function placeholdersOf(html: string): string[] {
  return [...html.matchAll(/\{\{#each ([A-Za-z]+)\}\}|\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g)].map((match) => match[2]).filter(Boolean);
}

/** Every rule the template must satisfy. An empty array means the template is valid. */
export function checkTemplate(template: TemplateSource): string[] {
  const problems: string[] = [];
  const { manifest, id } = template;
  const sections = [...manifest.sections, ...manifest.optionalSections] as string[];

  if (manifest.category !== categoryFromCapabilities(manifest.capabilities)) {
    problems.push(`category ${manifest.category} does not match its capabilities (${categoryFromCapabilities(manifest.capabilities)})`);
  }

  const endpoints = sections.filter((section) => template.sectionHtml[section]?.includes('{{endpoint}}'));
  if (manifest.capabilities.needsApi === true) {
    if (endpoints.length === 0) problems.push('declares needsApi but no section renders {{endpoint}}');
    for (const section of endpoints) {
      if (!/data-form="[a-z][a-z0-9-]{0,31}"/.test(template.sectionHtml[section] ?? '')) problems.push(`${section} renders {{endpoint}} without a valid data-form name`);
    }
  } else if (endpoints.length > 0) {
    problems.push(`renders {{endpoint}} without declaring needsApi: ${endpoints.join(', ')}`);
  }

  for (const section of sections) {
    if (!template.index[section]) problems.push(`${section} is missing from the section index`);
    if (template.sectionHtml[section] === undefined) problems.push(`${section} has no section file`);
  }

  for (const child of template.wireframe.children) {
    if (!manifest.sections.includes(`section.${child.component}`)) problems.push(`wireframe names ${child.component}, which is not a manifest section`);
  }

  const covered = new Set([
    ...Object.keys(SLOT_SCHEMAS[id] ?? {}),
    ...(NON_MODEL_PLACEHOLDERS[id] ?? []),
    ...Object.values(LIST_SCHEMAS[id] ?? {}).flatMap((list) => Object.keys(list.fields)),
  ]);
  for (const section of sections) {
    for (const name of placeholdersOf(template.sectionHtml[section] ?? '')) {
      if (!covered.has(name)) problems.push(`${section} uses {{${name}}} with no slot schema, non-model placeholder or list field`);
    }
  }

  const defined = new Set([...Object.keys(template.base), ...compiledOwned]);
  for (const section of manifest.sections as string[]) {
    for (const match of (template.sectionHtml[section] ?? '').matchAll(/var\((--[a-z0-9-]+)\)/g)) {
      if (!defined.has(match[1])) problems.push(`${section} uses ${match[1]}, which is neither in the template nor the compiler`);
    }
  }

  for (const [variant, overrides] of Object.entries(template.variants)) {
    for (const name of Object.keys(overrides)) {
      if (!compiledOwned.has(name)) problems.push(`variant ${variant} overrides ${name}, which the compiler does not own`);
    }
  }

  return problems;
}

/** The shape the renderer takes. Built from the same source the check passed, so the two cannot disagree. */
export function toRenderTemplate(template: TemplateSource): RenderTemplate {
  const { manifest } = template;
  return {
    id: template.id,
    sections: manifest.sections,
    optionalSections: manifest.optionalSections,
    capabilities: manifest.capabilities,
    cspProfile: manifest.cspProfile,
    layoutTokens: template.base,
    sectionHtml: template.sectionHtml,
  };
}
