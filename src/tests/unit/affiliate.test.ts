import { describe, expect, it } from 'vitest';
import { amazonAssociateTag, amazonLink, AFFILIATE_REL } from '../../lib/affiliate';
import {
  CATALYST_SCORE_VERSION,
  computeCatalystScore,
  PRODUCTS,
  PRODUCT_BY_ID,
  SCORE_WEIGHTS,
} from '../../data/catalog';

describe('amazonLink', () => {
  it('builds a tagged search URL', () => {
    const url = amazonLink('anker 555 usbc hub');
    expect(url).toBe(`https://www.amazon.com/s?k=anker%20555%20usbc%20hub&tag=${amazonAssociateTag()}`);
  });

  it('encodes query characters that would otherwise break the URL', () => {
    const url = amazonLink('a&b=?');
    expect(url).toContain('k=a%26b%3D%3F');
  });

  it('throws on an empty query instead of emitting a broken link', () => {
    expect(() => amazonLink('   ')).toThrow();
  });
});

describe('AFFILIATE_REL', () => {
  it('marks links as sponsored and nofollow', () => {
    expect(AFFILIATE_REL).toContain('sponsored');
    expect(AFFILIATE_REL).toContain('nofollow');
    expect(AFFILIATE_REL).toContain('noopener');
  });
});

describe('Catalyst Score', () => {
  it('weights sum to 1.0', () => {
    const sum = SCORE_WEIGHTS.reduce((acc, axis) => acc + axis.weight, 0);
    expect(sum).toBeCloseTo(1.0, 10);
  });

  it('computes a weighted average out of 10', () => {
    const perfect = computeCatalystScore({
      performance: 10,
      value: 10,
      build: 10,
      easeOfUse: 10,
      efficiency: 10,
      upgradeability: 10,
      beginnerFriendliness: 10,
    });
    expect(perfect).toBeCloseTo(10, 10);

    const mixed = computeCatalystScore({
      performance: 8,
      value: 8,
      build: 8,
      easeOfUse: 8,
      efficiency: 8,
      upgradeability: 8,
      beginnerFriendliness: 8,
    });
    expect(mixed).toBeCloseTo(8, 10);
  });

  it('every catalog product’s score equals its weighted breakdown', () => {
    for (const product of PRODUCTS) {
      expect(product.score, product.id).toBeCloseTo(computeCatalystScore(product.breakdown), 5);
    }
  });

  it('every product id in the index map matches', () => {
    for (const [id, product] of PRODUCT_BY_ID) {
      expect(product.id).toBe(id);
    }
  });

  it('publishes a versioned rubric', () => {
    expect(CATALYST_SCORE_VERSION).toMatch(/Catalyst Score v\d+\.\d+/);
  });
});
