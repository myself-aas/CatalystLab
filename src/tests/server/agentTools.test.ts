// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { TOOL_CATALOG, toolMeta } from '../../agents/toolCatalog';
import { mockTools } from '../../../server/agents/tools';

const NEW_TOOLS = ['calendar.list', 'crm.lookup', 'inventory.check', 'weather.lookup', 'translate.text', 'docs.create'];

describe('WS-04 mock tool catalog', () => {
  it('registers each new tool as a non-consequential mock with scopes and input keys', () => {
    for (const id of NEW_TOOLS) {
      const meta = toolMeta(id);
      expect(meta, id).toBeDefined();
      expect(meta?.mode).toBe('mock');
      expect(meta?.consequential).toBe(false);
      expect(meta?.scopes.length).toBeGreaterThan(0);
      expect(meta?.inputKeys.length).toBeGreaterThan(0);
    }
  });

  it('mock implementations are deterministic for identical inputs', async () => {
    const ctx = { idempotencyKey: 'k-1' };
    for (const id of NEW_TOOLS) {
      const input = Object.fromEntries((toolMeta(id)?.inputKeys ?? []).map((key) => [key, 'sample']));
      const first = await mockTools.call(id, input, ctx);
      const second = await mockTools.call(id, { ...input }, { idempotencyKey: 'k-2' });
      expect(first, id).toBe(second);
      expect(first.length).toBeGreaterThan(0);
    }
  });

  it('weather and inventory mocks react to their inputs', async () => {
    const ctx = { idempotencyKey: 'k' };
    expect(await mockTools.call('weather.lookup', { city: 'Kyoto' }, ctx))
      .toBe(await mockTools.call('weather.lookup', { city: 'Kyoto' }, ctx));
    expect(await mockTools.call('weather.lookup', { city: 'Kyoto' }, ctx)).not.toBe(
      await mockTools.call('weather.lookup', { city: 'Osaka' }, ctx),
    );
    expect(await mockTools.call('inventory.check', { sku: 'widget-low' }, ctx)).toMatch(/low|reorder/i);
    expect(await mockTools.call('inventory.check', { sku: 'widget-ok' }, ctx)).toMatch(/in stock/i);
  });

  it('translate mock returns the source text marked with its target language', async () => {
    const out = await mockTools.call('translate.text', { text: 'Hello', targetLanguage: 'Spanish' }, { idempotencyKey: 'k' });
    expect(out).toContain('Hello');
    expect(out).toMatch(/Spanish/i);
  });

  it('unknown tools still throw', async () => {
    await expect(mockTools.call('nope.tool', {}, { idempotencyKey: 'k' })).rejects.toThrow(/Unknown mock tool/);
  });

  it('every catalog tool has a mock implementation (no unknown-tool surprises)', async () => {
    const ctx = { idempotencyKey: 'k' };
    for (const tool of TOOL_CATALOG) {
      const input = Object.fromEntries(tool.inputKeys.map((key) => [key, 'sample']));
      await expect(mockTools.call(tool.id, input, ctx), tool.id).resolves.toBeTypeOf('string');
    }
  });
});
