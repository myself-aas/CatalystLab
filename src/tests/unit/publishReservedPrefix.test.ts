// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { publishEntry, publishPath } from '../../storage/publishManifest';

describe('upload validator: the __ prefix is reserved', () => {
  it.each(['__forms/contact', '__forms', '__clab-rate/1', '__anything.js'])('refuses %s at upload', (path) => {
    expect(publishPath(path)).toBeNull();
  });

  it('refuses a reserved entry point too', () => {
    expect(() => publishEntry('__forms/index.html')).toThrow();
  });

  it('caps path length at 512 chars — the portable path-length probe (D24)', () => {
    // publishPath is host-OS independent, so the Windows MAX_PATH concern
    // (Plan 01) is covered by this unit probe on every platform; the owed
    // item is only the live Windows run, recorded in the checklist.
    expect(publishPath('a'.repeat(512))).toBe('a'.repeat(512));
    expect(publishPath('a'.repeat(513))).toBeNull();
    expect(publishPath(`${'a/'.repeat(300)}index.html`)).toBeNull();
  });

  it('accepts ordinary paths, including one that merely contains __ later', () => {
    expect(publishPath('index.html')).toBe('index.html');
    expect(publishPath('assets/app.abc123.js')).toBe('assets/app.abc123.js');
    expect(publishPath('work/print__final.html')).toBe('work/print__final.html');
  });
});
