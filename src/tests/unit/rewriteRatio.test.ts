// @vitest-environment node
import { describe, expect, it } from 'vitest';
import recordings from '../fixtures/model-recordings.json';
import { normalizePrompt, generate, type ModelStages } from '../../generate/pipeline';
import { rewriteRatio } from '../../generate/rewriteRatio';
import { slotsBySection } from '../../render/render';
import { readTemplate } from '../helpers/templates';

const MAP = { hero: ['headline', 'sub'], about: ['aboutHeadline', 'body'], footer: ['legal'] };

describe('rewrite_ratio over sections', () => {
  it('counts a section as touched when any of its slots was replaced, and rewritten only when all were', () => {
    expect(rewriteRatio(MAP, ['headline'])).toEqual({ touched: 1, rewritten: 0, ratio: 0 });
    expect(rewriteRatio(MAP, ['headline', 'sub'])).toEqual({ touched: 1, rewritten: 1, ratio: 1 });
    expect(rewriteRatio(MAP, ['headline', 'body'])).toEqual({ touched: 2, rewritten: 0, ratio: 0 });
    expect(rewriteRatio(MAP, ['headline', 'sub', 'body'])).toEqual({ touched: 2, rewritten: 1, ratio: 0.5 });
  });

  it('is zero when polish changed nothing, and never divides by zero', () => {
    expect(rewriteRatio(MAP, [])).toEqual({ touched: 0, rewritten: 0, ratio: 0 });
    expect(rewriteRatio(MAP, ['unknown'])).toEqual({ touched: 0, rewritten: 0, ratio: 0 });
  });

  it('ignores replaced names that no section holds, so polish cannot inflate the ratio', () => {
    expect(rewriteRatio(MAP, ['nonexistent', 'nonexistent2'])).toEqual({ touched: 0, rewritten: 0, ratio: 0 });
  });

  it('is measurable from the recorded fixtures: the portfolio polish is a targeted edit to one slot', async () => {
    const rec = (recordings as any)[normalizePrompt('portfolio for a photographer')];
    const models: ModelStages = {
      intent: async () => ({ raw: rec.intent.raw, tokensIn: 1, tokensOut: 1 }),
      content: async () => ({ slots: rec.content.slots, lists: rec.content.lists, tokensIn: 1, tokensOut: 1 }),
      polish: async () => ({ replacements: rec.polish.replacements, tokensIn: 1, tokensOut: 1 }),
    };
    const result = await generate('portfolio for a photographer', models);
    if (result.status !== 'generated') throw new Error('expected a generation');
    const sectionSlots = slotsBySection(readTemplate('static.portfolio.v1').render);
    expect(result.generation.polished).toEqual(['body']);
    expect(rewriteRatio(sectionSlots, result.generation.polished)).toEqual({ touched: 1, rewritten: 0, ratio: 0 });
  });

  it('maps each section to the text slots the renderer fills, excluding URLs and lists', () => {
    const map = slotsBySection(readTemplate('static.portfolio.v1').render);
    const sorted = (names: string[] | undefined) => [...(names ?? [])].sort();
    expect(sorted(map['section.about.portrait'])).toEqual(['aboutHeadline', 'body', 'portraitAlt']);
    expect(sorted(map['section.gallery.grid'])).toEqual(['title']);
    expect(sorted(map['section.hero.split'])).toEqual(['cta', 'eyebrow', 'headline', 'imageAlt', 'sub']);
  });
});
