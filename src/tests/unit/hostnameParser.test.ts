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
