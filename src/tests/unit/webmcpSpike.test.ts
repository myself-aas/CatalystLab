import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  detectWebmcp, enableWebmcpSpike, isWebmcpSpikeFlagEnabled, webmcpSpikeTool,
  type WebmcpToolDefinition,
} from '../../lib/webmcpSpike';

/**
 * D19 ratchet: WebMCP is experimental-only. The spike module is the
 * sole place `modelContext` may appear under src/, nothing production
 * may import it, and registration needs flag + API + explicit call.
 */

function fakeNavigator(withApi: boolean) {
  const registered: WebmcpToolDefinition[] = [];
  const nav = withApi
    ? { modelContext: { registerTool: (tool: WebmcpToolDefinition) => { registered.push(tool); } } }
    : {};
  return { nav, registered };
}

function walkSrc(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'tests') continue;
      out.push(...walkSrc(full));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name) && !/\.d\.ts$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('WebMCP spike detection', () => {
  it('detects only a controller exposing registerTool', () => {
    expect(detectWebmcp(undefined)).toBeNull();
    expect(detectWebmcp({})).toBeNull();
    expect(detectWebmcp({ modelContext: {} })).toBeNull();
    expect(detectWebmcp({ modelContext: { registerTool: 'nope' as never } })).toBeNull();
    const controller = { registerTool: () => undefined };
    expect(detectWebmcp({ modelContext: controller })).toBe(controller);
  });

  it('flag parsing accepts only the literal 1', () => {
    expect(isWebmcpSpikeFlagEnabled('1')).toBe(true);
    expect(isWebmcpSpikeFlagEnabled('true')).toBe(false);
    expect(isWebmcpSpikeFlagEnabled('')).toBe(false);
    expect(isWebmcpSpikeFlagEnabled(undefined)).toBe(false);
  });
});

describe('enableWebmcpSpike consent gates', () => {
  it('registers nothing when the flag is off, even with the API present', () => {
    const { nav, registered } = fakeNavigator(true);
    expect(enableWebmcpSpike(nav, undefined)).toEqual({ registered: false, reason: 'flag-off' });
    expect(enableWebmcpSpike(nav, '0')).toEqual({ registered: false, reason: 'flag-off' });
    expect(registered).toHaveLength(0);
  });

  it('registers nothing without the preview API, even with the flag on', () => {
    const { nav, registered } = fakeNavigator(false);
    expect(enableWebmcpSpike(nav, '1')).toEqual({ registered: false, reason: 'unsupported' });
    expect(enableWebmcpSpike(undefined, '1')).toEqual({ registered: false, reason: 'unsupported' });
    expect(registered).toHaveLength(0);
  });

  it('registers the read-only capabilities tool only with flag + API + explicit call', async () => {
    const { nav, registered } = fakeNavigator(true);
    const controller = nav.modelContext;
    if (!controller?.registerTool) throw new Error('fake navigator lost its controller');
    const registerSpy = vi.fn(controller.registerTool);
    controller.registerTool = registerSpy;
    const result = enableWebmcpSpike(nav, '1');
    expect(result).toEqual({ registered: true, toolName: 'catalystlab.capabilities' });
    expect(registerSpy).toHaveBeenCalledTimes(1);
    expect(registered[0].name).toBe('catalystlab.capabilities');
    await expect(registered[0].execute({ anything: true })).resolves.toEqual({
      mode: 'simulation',
      compiler: 'deterministic',
      webmcp: 'experimental-spike',
    });
    expect(webmcpSpikeTool.name).toBe(registered[0].name);
  });
});

describe('experimental-only ratchet', () => {
  it('modelContext and the spike module appear nowhere else under src/', () => {
    const srcDir = path.resolve(process.cwd(), 'src');
    const offenders: string[] = [];
    for (const file of walkSrc(srcDir)) {
      const rel = path.relative(srcDir, file);
      if (rel === path.join('lib', 'webmcpSpike.ts')) continue;
      const text = readFileSync(file, 'utf8');
      if (text.includes('modelContext') || text.includes('webmcpSpike')) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
    // Sanity: the spike module itself is inside the walked tree.
    expect(statSync(path.join(srcDir, 'lib', 'webmcpSpike.ts')).isFile()).toBe(true);
  });
});
