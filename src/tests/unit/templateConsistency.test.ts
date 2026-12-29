// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkTemplate, type TemplateSource } from '../../templates/check';
import { readTemplate, templateIds } from '../helpers/templates';

/** The same rules the build runs (scripts/build-registry.ts). Failures name the rule and the template. */
describe.each(templateIds().map((id) => [id] as const))('template consistency: %s', (id) => {
  it('passes every rule the build enforces', () => {
    const { id: _id, manifest, index, base, variants, sectionHtml, wireframe } = readTemplate(id);
    const source: TemplateSource = { id, manifest, index, base, variants, sectionHtml, wireframe };
    expect(checkTemplate(source)).toEqual([]);
  });
});
