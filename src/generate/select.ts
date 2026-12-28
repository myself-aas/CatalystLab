/**
 * Stage 2 — select template (registry lookup, zero tokens).
 *
 * Selection is by subcategory. The template's category is derived from its capabilities (category.ts), and the
 * pipeline refuses when the classifier's category differs from the template's. A test checks that every manifest
 * agrees with its capabilities, so the two can only differ through a real change, which the pipeline then refuses.
 */
import blog from '../../templates/static.blog.v1/manifest.json';
import landing from '../../templates/static.landing.v1/manifest.json';
import portfolio from '../../templates/static.portfolio.v1/manifest.json';

export interface CatalogueEntry { id: string; category: string; subcategory: string }

export const MANIFESTS: Record<string, { id: string; category: string; subcategory: string; sections: string[]; optionalSections: string[]; capabilities: Record<string, boolean | number> }> = {
  [blog.id]: blog,
  [landing.id]: landing,
  [portfolio.id]: portfolio,
};

export const CATALOGUE: readonly CatalogueEntry[] = Object.values(MANIFESTS).map((m) => ({ id: m.id, category: m.category, subcategory: m.subcategory }));

export type Selection =
  | { kind: 'selected'; templateId: string; templateCategory: string }
  | { kind: 'refused'; reason: string };

export function selectTemplate(subcategory: string, catalogue: readonly CatalogueEntry[] = CATALOGUE): Selection {
  const matches = catalogue.filter((entry) => entry.subcategory === subcategory);
  if (matches.length === 0) return { kind: 'refused', reason: `no template for subcategory "${subcategory}"` };
  if (matches.length > 1) return { kind: 'refused', reason: `more than one template for subcategory "${subcategory}"` };
  return { kind: 'selected', templateId: matches[0].id, templateCategory: matches[0].category };
}
