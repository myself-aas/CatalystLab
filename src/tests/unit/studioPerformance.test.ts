import { describe, expect, it } from 'vitest';
import { checkManifest } from '../../agents/checkManifest';
import { parseManifest } from '../../agents/manifest';
import { generateStudioManifest, measureStudioWorkload } from '../../../scripts/studio-performance';

describe('studio performance fixtures', () => {
  it.each([25, 100, 500])('generates a valid %i-node chain manifest', (size) => {
    const manifest = generateStudioManifest(size, 'chain');
    expect(manifest.workflow.nodes).toHaveLength(size);
    expect(parseManifest(manifest).ok).toBe(true);
    expect(checkManifest(manifest)).toEqual([]);
    expect(manifest.workflow.nodes.every((node) => node.position !== undefined)).toBe(true);
  });

  it.each([25, 100, 500])('generates a valid %i-node branching manifest', (size) => {
    const manifest = generateStudioManifest(size, 'branching');
    expect(manifest.workflow.nodes).toHaveLength(size);
    expect(parseManifest(manifest).ok).toBe(true);
    expect(checkManifest(manifest)).toEqual([]);
    expect(manifest.workflow.nodes.every((node) => node.position !== undefined)).toBe(true);
  });

  it('is deterministic', () => {
    expect(generateStudioManifest(100, 'branching')).toEqual(generateStudioManifest(100, 'branching'));
    expect(generateStudioManifest(100, 'chain')).toEqual(generateStudioManifest(100, 'chain'));
  });

  it('measures finite workload timings at 100 nodes', () => {
    const timings = measureStudioWorkload(generateStudioManifest(100, 'branching'));
    for (const value of Object.values(timings)) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
    }
  });
});
