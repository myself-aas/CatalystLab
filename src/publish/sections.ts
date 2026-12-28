/**
 * Splits a rendered page into one capture source per section, identified by its data-section marker. The fields are
 * structural (tag sequence, class names, token references, size). Copy is never a field: the body is the section's HTML,
 * which the scrubber strips of copy before anything is sealed.
 *
 * Ids carry a short hash of the generation id, because artifact ids are unique and the scrubber refuses a raw UUID in an
 * id. Sections sharing a template name therefore stay distinct rows, and the similarity rule decides whether they are
 * variants.
 *
 * render() moves every section's <style> block into the page stylesheet, so the body holds no style element (the scrubber
 * refuses one). Class names and token references are kept as structural fields.
 */
import { type ArtifactSource } from '../library/indexer';

// Any element can carry data-section (the portfolio footer is a <footer>). Lazy match, closed by the same tag name:
// a same-name element nested inside a section would end the match early. The test checks every template section.
const SECTION = /<([a-z][a-z0-9]*)\b[^>]*\bdata-section="([^"]+)"[^>]*>[\s\S]*?<\/\1>/g;

/** 16 hex characters from two FNV-1a passes with different offsets. Not a UUID, so the scrubber does not refuse it. */
export function shortHash(value: string): string {
  const fnv = (seed: number) => {
    let hash = seed >>> 0;
    for (let i = 0; i < value.length; i += 1) hash = Math.imul(hash ^ value.charCodeAt(i), 0x01000193) >>> 0;
    return hash.toString(16).padStart(8, '0');
  };
  return fnv(0x811c9dc5) + fnv(0x9e3779b9);
}

export function sectionsFromHtml(html: string, generationId: string): ArtifactSource[] {
  const out: ArtifactSource[] = [];
  for (const match of html.matchAll(SECTION)) {
    const sectionName = match[2];
    const body = match[0];
    const tree = [...body.matchAll(/<([a-z][a-z0-9]*)\b/g)].map((m) => m[1]).join(' > ');
    const classes = new Set<string>();
    for (const attr of body.matchAll(/\bclass="([^"]*)"/g)) for (const token of attr[1].split(/\s+/)) if (token) classes.add(token);
    const tokensUsed = new Set<string>();
    for (const ref of body.matchAll(/var\((--[a-z0-9-]+)\)/g)) tokensUsed.add(ref[1]);
    out.push({
      id: `${sectionName}.g${shortHash(generationId)}`,
      kind: 'section',
      tags: sectionName.split('.').filter((part) => part !== 'section'),
      tree,
      classes: [...classes].sort(),
      tokensUsed: [...tokensUsed].sort(),
      props: {},
      loc: body.split('\n').length,
      weightKb: Math.round((new TextEncoder().encode(body).byteLength / 1024) * 100) / 100,
      variantOf: null,
      body,
    });
  }
  return out;
}
