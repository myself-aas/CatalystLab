import { describe, expect, it } from 'vitest';
import { parseHost, tenantLabel } from '../../workers/routes';

describe('tenant hostname parser', () => {
  it('rejects multi-label hostnames and accepts a single tenant label', () => {
    expect(parseHost('a.b.catalystlab.tech')).toEqual({ ok: false, reason: 'multi-label' });
    expect(parseHost('alice.catalystlab.tech')).toEqual({ ok: true, label: 'alice' });
    expect(tenantLabel('a.b.catalystlab.tech')).toBeNull();
    expect(tenantLabel('alice.catalystlab.tech')).toBe('alice');
  });

  it('retains reserved, invalid and outside-zone rejection', () => {
    expect(parseHost('www.catalystlab.tech')).toEqual({ ok: false, reason: 'reserved' });
    expect(parseHost('-bad.catalystlab.tech')).toEqual({ ok: false, reason: 'invalid-label' });
    expect(parseHost('catalystlab.tech')).toEqual({ ok: false, reason: 'outside-zone' });
    expect(parseHost('catalystlab.tech.evil.example')).toEqual({ ok: false, reason: 'outside-zone' });
    expect(parseHost('ALICE.CATALYSTLAB.TECH.')).toEqual({ ok: true, label: 'alice' });
  });
});

describe('tenant hostname parser hostile inputs', () => {
  it('normalizes case and a single trailing dot, and rejects a second trailing dot', () => {
    expect(parseHost('AlIcE.CatalystLab.Tech')).toEqual({ ok: true, label: 'alice' });
    expect(parseHost('alice.catalystlab.tech.')).toEqual({ ok: true, label: 'alice' });
    expect(parseHost('alice.catalystlab.tech..')).toEqual({ ok: false, reason: 'outside-zone' });
  });

  it('rejects multi-label names with a trailing dot', () => {
    expect(parseHost('a.b.catalystlab.tech.')).toEqual({ ok: false, reason: 'multi-label' });
    expect(parseHost('a..catalystlab.tech')).toEqual({ ok: false, reason: 'multi-label' });
  });

  it('rejects empty labels', () => {
    expect(parseHost('.catalystlab.tech')).toEqual({ ok: false, reason: 'missing-label' });
    expect(tenantLabel('.catalystlab.tech')).toBeNull();
  });

  it('rejects percent-encoded NUL and other encoded bytes', () => {
    expect(parseHost('alice%00.catalystlab.tech')).toEqual({ ok: false, reason: 'invalid-label' });
    expect(parseHost('ali%2Fce.catalystlab.tech')).toEqual({ ok: false, reason: 'invalid-label' });
  });

  it('rejects overlong UTF-8 and non-ASCII look-alikes', () => {
    expect(parseHost(`${'é'.repeat(40)}.catalystlab.tech`)).toEqual({ ok: false, reason: 'invalid-label' });
    expect(parseHost('\uFF41lice.catalystlab.tech')).toEqual({ ok: false, reason: 'invalid-label' });
  });

  it('rejects punycode (xn--) labels so homoglyph names cannot become tenants', () => {
    // "xn--pple-43d" is punycode for "аpple" with a Cyrillic а.
    expect(parseHost('xn--pple-43d.catalystlab.tech')).toEqual({ ok: false, reason: 'invalid-label' });
    expect(tenantLabel('xn--pple-43d.catalystlab.tech')).toBeNull();
  });

  it('accepts exactly 63 characters and rejects 64', () => {
    const sixtyThree = 'a'.repeat(63);
    expect(parseHost(`${sixtyThree}.catalystlab.tech`)).toEqual({ ok: true, label: sixtyThree });
    expect(parseHost(`${'a'.repeat(64)}.catalystlab.tech`)).toEqual({ ok: false, reason: 'invalid-label' });
  });
});
