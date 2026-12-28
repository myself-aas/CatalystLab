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

  it('accepts ordinary paths, including one that merely contains __ later', () => {
    expect(publishPath('index.html')).toBe('index.html');
    expect(publishPath('assets/app.abc123.js')).toBe('assets/app.abc123.js');
    expect(publishPath('work/print__final.html')).toBe('work/print__final.html');
  });
});
