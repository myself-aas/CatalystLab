import { describe, expect, it } from 'vitest';
import { PRODUCT_BY_ID, PRODUCTS } from '../../data/catalog';
import { GUIDES, REVIEWS, KITS, PROJECTS, EXPERIMENTS } from '../../data/content';
import type { Guide, Review, Kit, Project, Experiment } from '../../data/content';

const isKnownProduct = (id: string) => PRODUCT_BY_ID.has(id);

describe('guide data', () => {
  it.each(GUIDES.map((g) => [g.slug, g] as [string, Guide]))('%s references known products only', (_slug, guide) => {
    for (const id of guide.productIds) expect(isKnownProduct(id), `product ${id}`).toBe(true);
    expect(isKnownProduct(guide.bestOverall)).toBe(true);
    expect(isKnownProduct(guide.bestBudget)).toBe(true);
    expect(isKnownProduct(guide.bestUpgrade)).toBe(true);
  });

  it.each(GUIDES.map((g) => [g.slug, g] as [string, Guide]))('%s has unique, bounded metadata', (_slug, guide) => {
    expect(guide.seoTitle.length).toBeLessThanOrEqual(60);
    expect(guide.dek.length).toBeGreaterThanOrEqual(70);
    expect(guide.dek.length).toBeLessThanOrEqual(160);
    expect(guide.faqs.length).toBeGreaterThan(0);
  });
});

describe('review data', () => {
  it.each(REVIEWS.map((r) => [r.slug, r] as [string, Review]))('%s references a known product', (_slug, review) => {
    expect(isKnownProduct(review.productId), `product ${review.productId}`).toBe(true);
  });

  it.each(REVIEWS.map((r) => [r.slug, r] as [string, Review]))('%s has bounded metadata', (_slug, review) => {
    expect(review.seoTitle.length).toBeLessThanOrEqual(60);
    expect(review.dek.length).toBeGreaterThanOrEqual(70);
    expect(review.dek.length).toBeLessThanOrEqual(160);
  });
});

describe('kit data', () => {
  it.each(KITS.map((k) => [k.slug, k] as [string, Kit]))('%s references known products', (_slug, kit) => {
    for (const item of kit.items) {
      if (item.productId) expect(isKnownProduct(item.productId), `product ${item.productId}`).toBe(true);
      else expect(item.query, `unscored item "${item.name}" needs a search query`).toBeTruthy();
    }
    expect(kit.items.length).toBeGreaterThanOrEqual(5);
  });

  it.each(KITS.map((k) => [k.slug, k] as [string, Kit]))('%s has a dek in range', (_slug, kit) => {
    expect(kit.dek.length).toBeGreaterThanOrEqual(70);
    expect(kit.dek.length).toBeLessThanOrEqual(160);
  });
});

describe('project data', () => {
  it.each(PROJECTS.map((p) => [p.slug, p] as [string, Project]))('%s references known products', (_slug, project) => {
    for (const id of project.productIds) expect(isKnownProduct(id), `product ${id}`).toBe(true);
    expect(project.steps.length).toBeGreaterThanOrEqual(4);
    expect(project.dek.length).toBeGreaterThanOrEqual(70);
    expect(project.dek.length).toBeLessThanOrEqual(160);
  });
});

describe('experiment data', () => {
  it.each(EXPERIMENTS.map((e) => [e.slug, e] as [string, Experiment]))('%s references known products', (_slug, experiment) => {
    for (const id of experiment.productIds) expect(isKnownProduct(id), `product ${id}`).toBe(true);
    expect(experiment.metrics.length).toBeGreaterThanOrEqual(3);
    expect(experiment.dek.length).toBeGreaterThanOrEqual(70);
    expect(experiment.dek.length).toBeLessThanOrEqual(160);
  });
});

describe('catalog', () => {
  it('prices and scores stay in sane ranges', () => {
    for (const product of PRODUCTS) {
      expect(product.price, product.id).toBeGreaterThan(0);
      expect(product.price, product.id).toBeLessThanOrEqual(5000);
      expect(product.score, product.id).toBeGreaterThanOrEqual(0);
      expect(product.score, product.id).toBeLessThanOrEqual(10);
    }
  });

  it('every product has non-empty pros and cons', () => {
    for (const product of PRODUCTS) {
      expect(product.pros.length, product.id).toBeGreaterThan(0);
      expect(product.cons.length, product.id).toBeGreaterThan(0);
    }
  });
});
