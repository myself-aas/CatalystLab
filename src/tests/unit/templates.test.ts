import { describe, expect, it } from 'vitest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { toolMeta } from '../../agents/toolCatalog';
import { checkManifest } from '../../agents/checkManifest';

describe('WS-04 template registry', () => {
  it('seeds exactly 20 templates with unique ids and 5+ categories', () => {
    expect(AGENT_TEMPLATES).toHaveLength(20);
    expect(new Set(AGENT_TEMPLATES.map((t) => t.id)).size).toBe(20);
    expect(new Set(AGENT_TEMPLATES.map((t) => t.category)).size).toBeGreaterThanOrEqual(5);
    for (const t of AGENT_TEMPLATES) {
      expect(t.summary.length).toBeGreaterThan(10);
      expect(t.sampleInput).toBeTypeOf('object');
    }
  });

  it('every template manifest passes the structural check with no issues', () => {
    for (const t of AGENT_TEMPLATES) {
      expect(checkManifest(t.manifest), t.id).toEqual([]);
    }
  });

  it('every template tool grant uses a catalog tool with its exact scopes', () => {
    for (const t of AGENT_TEMPLATES) {
      for (const tool of t.manifest.tools) {
        const meta = toolMeta(tool.toolId);
        expect(meta, `${t.id}:${tool.toolId}`).toBeDefined();
        expect(tool.scopes, `${t.id}:${tool.toolId}`).toEqual(meta?.scopes);
      }
    }
  });

  it('only hotel-booking binds a consequential tool', () => {
    const consequential = AGENT_TEMPLATES.filter((t) =>
      t.manifest.tools.some((tool) => toolMeta(tool.toolId)?.consequential),
    );
    expect(consequential.map((t) => t.id)).toEqual(['hotel-booking']);
  });

  it('cloning a template never mutates the registry source', () => {
    const source = AGENT_TEMPLATES[0];
    const clone = structuredClone(source.manifest);
    clone.description = 'mutated';
    expect(source.manifest.description).not.toBe('mutated');
  });

  it('every template declares integration needs with availability labels', () => {
    for (const t of AGENT_TEMPLATES) {
      expect(t.integrationNeeds, t.id).toBeDefined();
      expect(Array.isArray(t.integrationNeeds)).toBe(true);
      for (const need of t.integrationNeeds) {
        expect(need.label.length, `${t.id}:${need.toolId}`).toBeGreaterThan(0);
        expect(typeof need.available).toBe('boolean');
      }
    }
  });

  it('keeps the three shipped templates first, in order (journeys depend on them)', () => {
    expect(AGENT_TEMPLATES.slice(0, 3).map((t) => t.id)).toEqual([
      'support-triage',
      'hotel-booking',
      'device-telemetry',
    ]);
  });
});
