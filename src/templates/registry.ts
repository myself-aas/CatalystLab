/**
 * The template registry the generate endpoint reads. registryFrom() refuses an invalid source, so a registry can never
 * hold a template the check would reject, even if the generated file were edited by hand.
 */
import { checkTemplate, toRenderTemplate, type TemplateSource } from './check';
import generated from './registry.generated.json';
import { type RenderTemplate } from '../render/render';

export interface TemplateRegistry {
  readonly ids: readonly string[];
  get(id: string): RenderTemplate | null;
}

export function registryFrom(sources: readonly TemplateSource[]): TemplateRegistry {
  const byId = new Map<string, RenderTemplate>();
  for (const source of sources) {
    const problems = checkTemplate(source);
    if (problems.length > 0) throw new Error(`template ${source.id} is invalid: ${problems.join('; ')}`);
    if (byId.has(source.id)) throw new Error(`template ${source.id} is listed twice`);
    byId.set(source.id, toRenderTemplate(source));
  }
  return {
    ids: [...byId.keys()].sort(),
    get: (id) => byId.get(id) ?? null,
  };
}

/** The bundled templates. Generated: see scripts/build-registry.ts. Do not edit the JSON by hand. */
export const TEMPLATE_SOURCES = (generated as unknown as { templates: TemplateSource[] }).templates;

export const productionRegistry: TemplateRegistry = registryFrom(TEMPLATE_SOURCES);
