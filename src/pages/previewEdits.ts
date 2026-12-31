import type { ProjectFiles } from './workspaceTemplates';
import { cssWithVariable } from './workspaceTemplates';

export type VisualEditProperty = 'text' | 'surface' | 'padding' | 'radius';
export interface VisualEditInput { nodeId: string; property: VisualEditProperty; value: string }

const NODE_IDS = new Set(['hero', 'feature-card', 'call-to-action']);
const TEXT_TARGETS: Record<string, string> = { 'hero-title': 'h1', 'feature-title': 'h3' };
const SURFACES = new Set(['rgb(19 36 44)', 'rgb(255 255 255)', 'rgb(245 179 1)', 'rgb(234 240 254)']);

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

export function applyVisualEdit(files: ProjectFiles, input: VisualEditInput): ProjectFiles {
  if (input.property === 'text') {
    const tag = TEXT_TARGETS[input.nodeId];
    const source = files['/App.js'];
    if (!tag || typeof source !== 'string' || !input.value.trim() || input.value.length > 160 || /[<>]/.test(input.value)) {
      throw new Error('Text edit is not supported or contains unsafe content.');
    }
    const target = new RegExp(`(<${tag}\\b[^>]*data-workspace-text=["']${input.nodeId}["'][^>]*>)[\\s\\S]*?(<\\/${tag}>)`);
    if (!target.test(source)) throw new Error('Editable text target was not found.');
    return { ...files, '/App.js': source.replace(target, (_match, opening: string, closing: string) => `${opening}${escapeHtml(input.value.trim())}${closing}`) };
  }

  if (!NODE_IDS.has(input.nodeId)) throw new Error('Visual node is not supported.');
  const source = files['/styles.css'];
  if (typeof source !== 'string') throw new Error('Project stylesheet was not found.');
  let value: string;
  if (input.property === 'surface') {
    if (!SURFACES.has(input.value)) throw new Error('Surface value is not an approved design token.');
    value = input.value;
  } else if (input.property === 'padding' || input.property === 'radius') {
    if (!/^\d{1,3}$/.test(input.value)) throw new Error('Size must be a whole number.');
    const number = Number(input.value);
    const maximum = input.property === 'radius' ? 999 : 128;
    if (number < 0 || number > maximum) throw new Error('Size is outside the supported range.');
    value = `${number}px`;
  } else {
    throw new Error('Visual property is not supported.');
  }
  const tokenNode = input.nodeId === 'call-to-action' ? 'call-to-action' : input.nodeId;
  const variable = `--workspace-${tokenNode}-${input.property}`;
  const nextCss = cssWithVariable(source, variable, value);
  if (nextCss === source && !source.includes(`${variable}: ${value};`)) throw new Error('Design token could not be updated.');
  return { ...files, '/styles.css': nextCss };
}

export function isTrustedPreviewSelectionMessage(
  event: Pick<MessageEvent, 'source' | 'origin' | 'data'>,
  expectedSource: MessageEventSource | null,
  iframeUrl: string,
): boolean {
  if (!expectedSource || event.source !== expectedSource) return false;
  let expectedOrigin: string;
  try { expectedOrigin = new URL(iframeUrl).origin; } catch { return false; }
  const data = event.data as { channel?: unknown; type?: unknown; id?: unknown } | null;
  return event.origin === expectedOrigin
    && data?.channel === 'catalystlab-inspector'
    && data.type === 'selection'
    && typeof data.id === 'string'
    && NODE_IDS.has(data.id);
}
