// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkTemplate, type TemplateSource } from '../../templates/check';
import { readTemplate } from '../helpers/templates';

/** A real, valid template, copied so each case breaks exactly one rule. */
function valid(): TemplateSource {
  const t = readTemplate('static.portfolio.v1');
  return { id: t.id, manifest: structuredClone(t.manifest), index: structuredClone(t.index), base: { ...t.base }, variants: structuredClone(t.variants), sectionHtml: { ...t.sectionHtml }, wireframe: structuredClone(t.wireframe) };
}

describe('checkTemplate: a valid template passes', () => {
  it('the shipped portfolio has no problems', () => {
    expect(checkTemplate(valid())).toEqual([]);
  });
});

describe('checkTemplate: each rule fails on its own breakage', () => {
  it('category must match the capabilities', () => {
    const t = valid(); t.manifest.category = 'static';
    expect(checkTemplate(t).join('\n')).toMatch(/category static does not match/);
  });

  it('needsApi without a {{endpoint}} section is refused, and so is an endpoint without needsApi', () => {
    const missing = valid(); missing.manifest.capabilities.needsApi = true; missing.sectionHtml['section.contact.form'] = '<section></section>';
    expect(checkTemplate(missing).join('\n')).toMatch(/declares needsApi but no section renders/);
    const extra = valid(); extra.manifest.capabilities.needsApi = false;
    expect(checkTemplate(extra).join('\n')).toMatch(/renders \{\{endpoint\}\} without declaring needsApi/);
  });

  it('a section missing from the index or with no file is refused', () => {
    const noIndex = valid(); delete noIndex.index['section.hero.split'];
    expect(checkTemplate(noIndex).join('\n')).toMatch(/section.hero.split is missing from the section index/);
    const noFile = valid(); delete noFile.sectionHtml['section.hero.split'];
    expect(checkTemplate(noFile).join('\n')).toMatch(/section.hero.split has no section file/);
  });

  it('a wireframe component that is not a manifest section is refused', () => {
    const t = valid(); t.wireframe.children.push({ id: 'x', component: 'nonexistent.thing' });
    expect(checkTemplate(t).join('\n')).toMatch(/wireframe names nonexistent.thing/);
  });

  it('a placeholder with no schema, non-model entry or list field is refused', () => {
    const t = valid(); t.sectionHtml['section.hero.split'] = t.sectionHtml['section.hero.split'].replace('{{headline}}', '{{headline}} {{unschemaedName}}');
    expect(checkTemplate(t).join('\n')).toMatch(/uses \{\{unschemaedName\}\} with no slot schema/);
  });

  it('a layout token used but defined nowhere is refused', () => {
    const t = valid(); t.sectionHtml['section.hero.split'] += '<i style="gap:var(--made-up-token)"></i>';
    expect(checkTemplate(t).join('\n')).toMatch(/uses --made-up-token, which is neither/);
  });

  it('a variant that overrides a name the compiler does not own is refused', () => {
    const t = valid(); const [variant] = Object.keys(t.variants); t.variants[variant]['--not-owned'] = '1px';
    expect(checkTemplate(t).join('\n')).toMatch(/overrides --not-owned, which the compiler does not own/);
  });
});

describe('registryFrom: the registry refuses an invalid source even if the generated file were edited by hand', () => {
  it('throws naming the template and the rule, and a valid source is served by id', async () => {
    const { registryFrom } = await import('../../templates/registry');
    const bad = valid(); bad.manifest.category = 'static';
    expect(() => registryFrom([bad])).toThrow(/static.portfolio.v1 is invalid: category static/);
    const good = registryFrom([valid()]);
    expect(good.ids).toEqual(['static.portfolio.v1']);
    expect(good.get('static.portfolio.v1')?.sections.length).toBeGreaterThan(0);
    expect(good.get('nothing')).toBeNull();
  });
});
