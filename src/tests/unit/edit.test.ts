// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyOps, commitGeneration, countMatches, EditRejected, type DiskWriter } from '../../edit/apply';
import { OP_NAMES, pathProblem, validateOps } from '../../edit/validate';
import { estimateTokens } from '../../library/tokens';

const enc = (text: string) => new TextEncoder().encode(text);
const dec = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
function tree(files: Record<string, string | Uint8Array>): Map<string, Uint8Array> {
  return new Map(Object.entries(files).map(([file, value]) => [file, typeof value === 'string' ? enc(value) : value]));
}
function snapshot(map: ReadonlyMap<string, Uint8Array>): string {
  return JSON.stringify([...map].map(([file, bytes]) => [file, Buffer.from(bytes).toString('hex')]));
}
const patch = (file: string, find: string, replace: string) => ({ op: 'patch', file, hunks: [{ find, replace }] });

describe('byte-exact matching: no normalization', () => {
  it('rejects an LF hunk against a CRLF file instead of coercing it', () => {
    const before = tree({ 'a.css': 'a {\r\n  color: red;\r\n}\r\n' });
    const frozen = snapshot(before);
    expect(() => applyOps(before, [patch('a.css', 'a {\n  color: red;', 'a {\n  color: blue;')])).toThrow(/matched 0 times/);
    expect(snapshot(before)).toBe(frozen);
  });

  it('matches a CRLF hunk against a CRLF file and keeps the CRLF bytes', () => {
    const before = tree({ 'a.css': 'a {\r\n  color: red;\r\n}\r\n' });
    const after = applyOps(before, [patch('a.css', 'color: red;\r\n', 'color: blue;\r\n')]).tree;
    expect(dec(after.get('a.css')!)).toBe('a {\r\n  color: blue;\r\n}\r\n');
  });

  it('does not match NFD bytes in an NFC file, or NFC bytes in an NFD file', () => {
    const nfc = 'caf\u00e9 menu'; // precomposed é
    const nfd = 'cafe\u0301 menu'; // e + combining acute
    expect(nfc).not.toBe(nfd);
    expect(() => applyOps(tree({ 'm.txt': nfc }), [patch('m.txt', nfd, 'x')])).toThrow(/matched 0 times/);
    expect(() => applyOps(tree({ 'm.txt': nfd }), [patch('m.txt', nfc, 'x')])).toThrow(/matched 0 times/);
    expect(dec(applyOps(tree({ 'm.txt': nfd }), [patch('m.txt', nfd, 'coffee')]).tree.get('m.txt')!)).toBe('coffee');
  });

  it('leaves bytes outside the hunk untouched, including a BOM and an invalid UTF-8 byte', () => {
    const bom = Uint8Array.from([0xef, 0xbb, 0xbf]);
    const bad = Uint8Array.from([0xff, 0x0a]);
    const file = new Uint8Array([...bom, ...enc('title: old\n'), ...bad, ...enc('end\n')]);
    const out = applyOps(tree({ 'f.txt': file }), [patch('f.txt', 'old', 'new')]).tree.get('f.txt')!;
    expect(Buffer.from(out).toString('hex')).toBe(Buffer.from(new Uint8Array([...bom, ...enc('title: new\n'), ...bad, ...enc('end\n')])).toString('hex'));
  });
});

describe('find must match exactly once', () => {
  it('rejects a find that matches twice', () => {
    expect(() => applyOps(tree({ 'a.css': 'x; x;' }), [patch('a.css', 'x;', 'y;')])).toThrow(/matched 2 times/);
  });

  it('counts overlapping matches, so "aa" in "aaa" is ambiguous', () => {
    expect(countMatches(enc('aaa'), enc('aa'))).toBe(2);
    expect(() => applyOps(tree({ 'a.txt': 'aaa' }), [patch('a.txt', 'aa', 'b')])).toThrow(/matched 2 times/);
  });

  it('rejects a find that matches zero times', () => {
    expect(() => applyOps(tree({ 'a.txt': 'abc' }), [patch('a.txt', 'zzz', 'b')])).toThrow(EditRejected);
  });

  it('applies hunks in order, so a later hunk sees the earlier replacement', () => {
    const out = applyOps(tree({ 'a.txt': 'alpha' }), [{ op: 'patch', file: 'a.txt', hunks: [{ find: 'alpha', replace: 'beta' }, { find: 'beta', replace: 'gamma' }] }]);
    expect(dec(out.tree.get('a.txt')!)).toBe('gamma');
  });
});

describe('atomic application', () => {
  it('a failed hunk in a later file leaves the input tree byte-identical', () => {
    const before = tree({ 'a.css': 'color: red;', 'b.css': 'margin: 0;', 'c.css': 'one two' });
    const frozen = snapshot(before);
    const ops = [patch('a.css', 'red', 'blue'), patch('b.css', 'margin: 0;', 'margin: 4px;'), patch('c.css', 'zzz', 'y')];
    expect(() => applyOps(before, ops)).toThrow(EditRejected);
    expect(snapshot(before)).toBe(frozen);
  });

  it('rejects add over an existing file and rewrite of a missing file', () => {
    expect(() => applyOps(tree({ 'a.css': 'x' }), [{ op: 'add', file: 'a.css', content: 'y' }])).toThrow(/already exists/);
    expect(() => applyOps(tree({}), [{ op: 'rewrite', file: 'a.css', content: 'y' }])).toThrow(/does not exist/);
  });

  it('rolls back every written file when a disk write fails mid-commit', () => {
    const before = tree({ 'a.css': 'old-a', 'b.css': 'old-b' });
    const after = applyOps(before, [patch('a.css', 'old-a', 'new-a'), patch('b.css', 'old-b', 'new-b')]).tree;
    const disk = new Map<string, Uint8Array>(before);
    let writes = 0;
    const writer: DiskWriter = {
      read: (file) => disk.get(file),
      write: (file, bytes) => {
        writes += 1;
        if (writes === 2) throw new Error('disk full');
        disk.set(file, bytes);
      },
      remove: (file) => disk.delete(file),
    };
    expect(() => commitGeneration(writer, before, after)).toThrow(/disk full/);
    expect(snapshot(disk)).toBe(snapshot(before));
  });

  it('commits every changed file when no write fails', () => {
    const before = tree({ 'a.css': 'old-a', 'b.css': 'old-b' });
    const after = applyOps(before, [patch('a.css', 'old-a', 'new-a'), { op: 'add', file: 'c.css', content: 'c' }]).tree;
    const disk = new Map<string, Uint8Array>(before);
    commitGeneration({ read: (f) => disk.get(f), write: (f, b) => void disk.set(f, b), remove: (f) => void disk.delete(f) }, before, after);
    expect(snapshot(disk)).toBe(snapshot(after));
  });
});

describe('rewrite_ratio', () => {
  it('is rewritten files over touched files, and records both counts', () => {
    const before = tree({ 'a.css': 'x', 'b.css': 'y', 'c.css': 'z' });
    const out = applyOps(before, [
      patch('a.css', 'x', 'x2'),
      { op: 'rewrite', file: 'b.css', content: 'fresh' },
      { op: 'add', file: 'd.css', content: 'new' },
    ]);
    expect(out.touchedFiles).toBe(3);
    expect(out.rewrittenFiles).toBe(1);
    expect(out.rewriteRatio).toBeCloseTo(1 / 3);
  });

  it('is zero for a patch-only generation', () => {
    const out = applyOps(tree({ 'a.css': 'x', 'b.css': 'y' }), [patch('a.css', 'x', 'x2'), patch('b.css', 'y', 'y2')]);
    expect(out.rewriteRatio).toBe(0);
    expect(out.touchedFiles).toBe(2);
  });
});

describe('validation', () => {
  it('rejects unsafe paths', () => {
    for (const file of ['../x', '/abs', 'a\\b', 'a//b', './a', 'a/', '', 'a\0b']) expect(pathProblem(file), file).not.toBeNull();
    expect(pathProblem('sections/hero.css')).toBeNull();
  });

  it('rejects malformed ops before any tree is read', () => {
    const result = validateOps([{ op: 'patch', file: 'a.css', hunks: [{ find: '', replace: 'x' }] }, { op: 'nope' }]);
    expect(result.ok).toBe(false);
  });

  it('refuses variant ops at apply time rather than silently dropping them', () => {
    const variant = { op: 'variant', component: 'button', name: 'ghost', extends: 'base', css: '.btn--ghost{}' };
    expect(() => applyOps(tree({}), [variant])).toThrow(/not implemented/);
  });

  it('keeps the schema file in step with the validator op names', () => {
    const schema = JSON.parse(readFileSync(path.resolve('src/edit/ops.schema.json'), 'utf8')) as { items: { oneOf: { properties: { op: { const?: string } } }[] } };
    const names = schema.items.oneOf.map((branch) => branch.properties.op.const).sort();
    expect(names).toEqual([...OP_NAMES].sort());
  });
});

describe('token cost of a 6-file edit', () => {
  it('stays under 1,000 output tokens (estimator, 4 characters per token)', () => {
    const ops = Array.from({ length: 6 }, (_, i) => ({
      op: 'patch',
      file: `sections/section-${i}.css`,
      hunks: [{ find: '--radius-md: 8px;', replace: '--radius-md: 20px;' }, { find: '.hero__media {', replace: '.hero__media--bleed, .hero__media {' }],
    }));
    expect(estimateTokens(JSON.stringify(ops))).toBeLessThan(1000);
  });
});
