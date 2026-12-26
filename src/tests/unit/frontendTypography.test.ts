import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function authoredFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'tests' || entry.name === 'chatcn') return [];
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? authoredFiles(file) : /\.(tsx|css)$/.test(file) ? [file] : [];
  });
}

const source = path.resolve('src');
const heightClass = /(?:^|\s)h-[123](?=\s|$)/;

describe('semantic heading typography', () => {
  it('never applies Tailwind height utility names to authored headings', () => {
    const offenders: string[] = [];
    for (const file of authoredFiles(source)) {
      const text = readFileSync(file, 'utf8');
      if (file.endsWith('.css')) {
        if (/\.h-[123](?=\s|[.{:#,])/g.test(text)) offenders.push(path.relative(source, file));
        continue;
      }
      for (const match of text.matchAll(/<h[1-6]\b[^>]*\bclassName\s*=\s*(?:"([^"]*)"|'([^']*)'|\{["']([^"']*)["']\})/g)) {
        if (heightClass.test(match[1] || match[2] || match[3] || '')) offenders.push(path.relative(source, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it('defines collision-free typography names with explicit line heights', () => {
    const css = readFileSync(path.join(source, 'index.css'), 'utf8');
    for (const level of [1, 2, 3]) expect(css).toMatch(new RegExp(`\\.type-heading-${level}\\s*\\{[^}]*line-height:`));
  });
});
