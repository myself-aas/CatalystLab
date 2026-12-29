import { describe, expect, it } from 'vitest';
import { frameAncestorsFromEnv } from '../../../server/core/frameAncestors';

describe('frame-ancestors policy from PREVIEW_FRAME_ANCESTORS', () => {
  it('defaults to none, and an empty or blank value keeps that default', () => {
    expect(frameAncestorsFromEnv(undefined)).toEqual({ sources: ["'none'"], embeddable: false });
    expect(frameAncestorsFromEnv('   ')).toEqual({ sources: ["'none'"], embeddable: false });
  });

  it('accepts exact https origins, separated by spaces or commas, and de-duplicates them', () => {
    expect(frameAncestorsFromEnv('https://parent.example https://parent.example, https://other.example:8443'))
      .toEqual({ sources: ['https://parent.example', 'https://other.example:8443'], embeddable: true });
  });

  it.each([
    ['https://*.example.com', 'wildcard'],
    ['*', 'wildcard'],
    ['http://parent.example', 'https'],
    ['https://parent.example/embed', 'origin only'],
    ['https://parent.example?x=1', 'origin only'],
    ["'self'", 'not a URL'],
    ['not a url', 'not a URL'],
  ])('rejects %s (%s) at startup rather than widening the policy', (value) => {
    expect(() => frameAncestorsFromEnv(value)).toThrow(/PREVIEW_FRAME_ANCESTORS/);
  });
});
