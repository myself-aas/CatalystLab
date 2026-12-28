// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { CATALOGUE, selectTemplate } from '../../generate/select';

describe('stage 2: select template', () => {
  it.each([['portfolio', 'static.portfolio.v1'], ['blog', 'static.blog.v1'], ['landing', 'static.landing.v1']])('%s -> %s', (sub, id) => {
    expect(selectTemplate(sub)).toMatchObject({ kind: 'selected', templateId: id });
  });

  it('refuses a subcategory with no template instead of picking a close one', () => {
    expect(selectTemplate('crm')).toMatchObject({ kind: 'refused' });
  });

  it('refuses when two templates claim one subcategory', () => {
    const dup = [...CATALOGUE, { id: 'static.portfolio.v2', category: 'static', subcategory: 'portfolio' }];
    expect(selectTemplate('portfolio', dup)).toMatchObject({ kind: 'refused' });
  });

  it('pins the landing mismatch: the classifier says static_form, the manifest says static, selection still succeeds', () => {
    const selected = selectTemplate('landing');
    expect(selected).toMatchObject({ kind: 'selected', templateCategory: 'static' });
  });
});
