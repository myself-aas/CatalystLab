import { AssetManifestError, MAX_ENTRY_ASSETS, MAX_INLINE_PAYLOAD_BYTES } from '../storage/limits';

const ASSET_RELS = new Set(['stylesheet', 'modulepreload', 'preload', 'prefetch', 'icon', 'apple-touch-icon', 'apple-touch-icon-precomposed', 'mask-icon', 'manifest', 'image_src']);
const DATA = /data:(?:image|font|audio|video|application\/javascript|text\/javascript|text\/css)[;/]/i;

function attrs(raw: string): Record<string, string> {
  const result: Record<string, string> = Object.create(null); let index = 0;
  while (index < raw.length) {
    while (index < raw.length && /[\s/]/.test(raw[index])) index++;
    const start = index; while (index < raw.length && !/[\s=/>]/.test(raw[index])) index++;
    if (start === index) { index++; continue; }
    const name = raw.slice(start, index).toLowerCase(); while (index < raw.length && /\s/.test(raw[index])) index++;
    if (raw[index] !== '=') { result[name] = ''; continue; }
    index++; while (index < raw.length && /\s/.test(raw[index])) index++;
    const quote = raw[index] === '"' || raw[index] === "'" ? raw[index++] : '';
    const valueStart = index;
    if (quote) { while (index < raw.length && raw[index] !== quote) index++; }
    else { while (index < raw.length && !/[\s>]/.test(raw[index])) index++; }
    result[name] = raw.slice(valueStart, index); if (quote && index < raw.length) index++;
  }
  return result;
}

function tagEnd(html: string, start: number): number {
  let quote = ''; for (let index = start; index < html.length; index++) { const char = html[index]; if (quote) { if (char === quote) quote = ''; } else if (char === '"' || char === "'") quote = char; else if (char === '>') return index; } return -1;
}

/** Bounded Worker-side HTML gate. The CLI additionally runs the full parse5 gate. */
export function validateEntryHtml(path: string, bytes: ArrayBuffer): void {
  const html = new TextDecoder().decode(bytes); const issues = new Set<string>(); const references = new Set<string>(); const origin = 'https://tenant.example';
  const add = (raw: string | undefined) => {
    if (!raw?.trim() || raw.trim().startsWith('#')) return;
    try { const url = new URL(raw.trim(), `${origin}/${path}`); if (['http:', 'https:'].includes(url.protocol) && url.origin === origin) { url.hash = ''; references.add(url.href); } } catch { /* malformed references are not fetched */ }
  };
  const css = (value: string) => { for (const match of value.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^\s)]+))\s*\)/gi)) add(match[1] ?? match[2] ?? match[3]); };
  let index = 0;
  while (index < html.length) {
    const start = html.indexOf('<', index); if (start < 0) break;
    if (html.startsWith('<!--', start)) { const end = html.indexOf('-->', start + 4); index = end < 0 ? html.length : end + 3; continue; }
    if (html[start + 1] === '/') { const end = tagEnd(html, start + 2); index = end < 0 ? html.length : end + 1; continue; }
    const end = tagEnd(html, start + 1); if (end < 0) break;
    const raw = html.slice(start + 1, end); const match = /^([a-z][\w:-]*)\b/i.exec(raw); if (!match) { index = end + 1; continue; }
    const tag = match[1].toLowerCase(); const values = attrs(raw.slice(match[0].length)); index = end + 1;
    if (tag === 'svg') issues.add('inline bundled image payload');
    if (tag === 'script') add(values.src);
    if (tag === 'link') {
      const rel = (values.rel ?? '').toLowerCase().split(/\s+/);
      if (rel.some((item) => ASSET_RELS.has(item)) && !((rel.includes('preload') || rel.includes('prefetch')) && values.as?.toLowerCase() === 'document')) add(values.href);
    }
    if (['img', 'source', 'video', 'audio', 'track', 'embed'].includes(tag)) add(values.src);
    if (['img', 'source'].includes(tag)) for (const part of (values.srcset ?? '').split(',')) { const url = part.trim().split(/\s+/, 1)[0]; add(url); }
    if (tag === 'video') add(values.poster);
    if (tag === 'input' && values.type?.toLowerCase() === 'image') add(values.src);
    if (tag === 'object') add(values.data);
    if (tag === 'image' || tag === 'use') add(values.href ?? values['xlink:href']);
    if (values.style) { if (new TextEncoder().encode(values.style).byteLength > MAX_INLINE_PAYLOAD_BYTES) issues.add('inline bundled CSS payload'); css(values.style); }
    for (const value of Object.values(values)) if (DATA.test(value)) issues.add(`inline bundled asset payload in ${tag}`);
    if (tag === 'script' || tag === 'style') {
      const closePattern = new RegExp(`</${tag}\\b`, 'gi'); closePattern.lastIndex = index; const close = closePattern.exec(html)?.index ?? -1; const content = html.slice(index, close < 0 ? html.length : close).trim();
      if (tag === 'style') { if (new TextEncoder().encode(content).byteLength > MAX_INLINE_PAYLOAD_BYTES) issues.add('inline bundled CSS payload'); css(content); if (DATA.test(content)) issues.add('inline bundled asset payload in style'); }
      else if (!values.src && !/^(?:application\/(?:json|ld\+json)|importmap)/i.test(values.type ?? '') && (new TextEncoder().encode(content).byteLength > MAX_INLINE_PAYLOAD_BYTES || /sourceMappingURL|webpackChunk|__vite__mapDeps/i.test(content))) issues.add('inline bundled JavaScript payload');
      if (close >= 0) { index = tagEnd(html, close + 2); index = index < 0 ? html.length : index + 1; }
      else index = html.length;
    }
  }
  if (references.size > MAX_ENTRY_ASSETS) issues.add(`entry HTML references ${references.size} same-origin assets (maximum ${MAX_ENTRY_ASSETS})`);
  if (issues.size) throw new AssetManifestError([...issues].map((issue) => `${path}: ${issue}`));
}
