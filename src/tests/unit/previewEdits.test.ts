import { describe, expect, it } from 'vitest';
import { applyVisualEdit, isTrustedPreviewSelectionMessage } from '@/pages/previewEdits';
import type { ProjectFiles } from '@/pages/workspaceTemplates';

const starter: ProjectFiles = {
  '/App.js': '<section data-workspace-node="hero"><h1 data-workspace-text="hero-title">Hello there</h1></section>',
  '/styles.css': ':root { --workspace-hero-surface: rgb(19 36 44); --workspace-hero-padding: 24px; --workspace-hero-radius: 12px; }',
};

describe('applyVisualEdit', () => {
  it('updates inline text only on a registered text target', () => {
    expect(applyVisualEdit(starter, { nodeId: 'hero-title', property: 'text', value: 'A new heading' })['/App.js']).toContain('A new heading');
    expect(applyVisualEdit(starter, { nodeId: 'hero-title', property: 'text', value: 'Cost & value $1' })['/App.js']).toContain('Cost &amp; value $1');
  });
  it('allows supported design-token CSS edits', () => {
    expect(applyVisualEdit(starter, { nodeId: 'hero', property: 'padding', value: '36' })['/styles.css']).toContain('--workspace-hero-padding: 36px;');
    expect(applyVisualEdit(starter, { nodeId: 'hero', property: 'surface', value: 'rgb(255 255 255)' })['/styles.css']).toContain('--workspace-hero-surface: rgb(255 255 255);');
    expect(applyVisualEdit(starter, { nodeId: 'hero', property: 'radius', value: '24' })['/styles.css']).toContain('--workspace-hero-radius: 24px;');
    expect(applyVisualEdit(starter, { nodeId: 'hero', property: 'radius', value: '999' })['/styles.css']).toContain('--workspace-hero-radius: 999px;');
  });
  it('accepts selection messages only from the expected iframe source and origin', () => {
    const source = {} as MessageEventSource;
    const data = { channel: 'catalystlab-inspector', type: 'selection', id: 'hero' };
    expect(isTrustedPreviewSelectionMessage({ source, origin: 'https://preview.test', data }, source, 'https://preview.test/frame')).toBe(true);
    expect(isTrustedPreviewSelectionMessage({ source: {} as MessageEventSource, origin: 'https://preview.test', data }, source, 'https://preview.test/frame')).toBe(false);
    expect(isTrustedPreviewSelectionMessage({ source, origin: 'https://attacker.test', data }, source, 'https://preview.test/frame')).toBe(false);
    expect(isTrustedPreviewSelectionMessage({ source, origin: 'https://preview.test', data: { ...data, id: 'untrusted' } }, source, 'https://preview.test/frame')).toBe(false);
  });
  it('rejects unknown nodes, unsafe values, and unsupported properties', () => {
    expect(() => applyVisualEdit(starter, { nodeId: 'hero', property: 'surface', value: 'url(https://evil.test)' })).toThrow();
    expect(() => applyVisualEdit(starter, { nodeId: 'hero', property: 'text', value: '<script>alert(1)</script>' })).toThrow();
    expect(() => applyVisualEdit(starter, { nodeId: 'untrusted', property: 'padding', value: '22' })).toThrow();
    expect(() => applyVisualEdit(starter, { nodeId: 'hero', property: 'onclick', value: 'alert(1)' } as never)).toThrow();
  });
});
