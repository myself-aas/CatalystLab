import { describe, expect, it, vi } from 'vitest';
import { exportDnsBaseline, validateBudget, validateDnsBaseline } from '../../../scripts/phase0-baseline';

const budgetRows = [
  'Workers requests', 'Workers CPU', 'Workers subrequests', 'D1', 'KV', 'R2', 'Queues',
  'Durable Objects', 'Cron Triggers', 'GitHub Actions', 'Supabase',
];

function budgetFixture() {
  const rows = budgetRows.map((name) => `| ${name} | limit | ${name === 'R2' ? 'unavailable — no billing profile' : 'verified'} | ${name === 'R2' ? 'Use Supabase Storage' : 'Fallback'} | evidence | ${name === 'R2' ? '—' : '2026-12-24'} |`);
  return ['- Decision: `ASSET_STORE=supabase`', '', '## Part 2 ceiling table', '', '| Resource | Ceiling | Status | Fallback | Evidence | Checked |', '|---|---|---|---|---|---|', ...rows, '', '## Later phases', '', '| D1 | future | assumed | another fallback |'].join('\n');
}

describe('Phase 0 baseline', () => {
  it('accepts every budget resource with an explicit asset-store fallback', () => {
    expect(validateBudget(budgetFixture())).toEqual({ assetStore: 'supabase', issues: [] });
  });

  it('requires a dated source for every verified budget row', () => {
    expect(validateBudget(budgetFixture().replace('| 2026-12-24 |', '| — |')).issues).toContain('Workers requests is verified and needs an ISO verification date.');
  });

  it('exports every DNS page and reserves existing and control-plane labels', async () => {
    const records = [
      { id: 'rec-1', type: 'A', name: 'catalystlab.tech', content: '192.0.2.1', ttl: 1, proxied: true },
      { id: 'rec-2', type: 'CNAME', name: 'www.catalystlab.tech', content: 'catalystlab.tech', ttl: 1, proxied: true },
      { id: 'rec-3', type: 'TXT', name: '_acme-challenge.catalystlab.tech', content: 'public-verification', ttl: 300, proxied: false },
      { id: 'rec-4', type: 'MX', name: 'mail.internal.catalystlab.tech', content: 'mail.example.test', ttl: 300, proxied: false, priority: 10 },
    ];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === '/client/v4/zones') return Response.json({ success: true, result: [{ id: '0123456789abcdef0123456789abcdef', name: 'catalystlab.tech' }] });
      const page = Number(url.searchParams.get('page'));
      return Response.json({ success: true, result: page === 1 ? records.slice(0, 2) : records.slice(2), result_info: { page, total_pages: 2, total_count: 4 } });
    });

    const baseline = await exportDnsBaseline({ token: 'fixture-token', fetchImpl });

    expect(baseline).toMatchObject({ schemaVersion: 1, zone: 'catalystlab.tech', status: 'complete', recordCount: 4 });
    expect(baseline.records).toEqual(expect.arrayContaining(records));
    expect(baseline.reservedLabels).toEqual(['@', '_acme-challenge', 'api', 'auth', 'hooks', 'mail', 'mail.internal', 'staging', 'www']);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(new Headers(fetchImpl.mock.calls[0][1]?.headers).get('Authorization')).toBe('Bearer fixture-token');
  });

  it('rejects a DNS record with neither content nor structured data', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ success: true, result: [
      { id: 'rec-1', type: 'SRV', name: '_service.catalystlab.tech', content: null, ttl: 300, proxied: false },
    ], result_info: { page: 1, total_pages: 1, total_count: 1 } }));
    await expect(exportDnsBaseline({ token: 'fixture-token', zoneId: '0123456789abcdef0123456789abcdef', fetchImpl })).rejects.toThrow('Cloudflare returned a DNS record without content or data.');
  });

  it('does not expose the Cloudflare token when the DNS transport fails', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('transport echoed fixture-token'); });
    await expect(exportDnsBaseline({ token: 'fixture-token', zoneId: '0123456789abcdef0123456789abcdef', fetchImpl })).rejects.toThrow('Cloudflare DNS API request failed before a response was received.');
  });

  it('does not present a blocked or inconsistent DNS snapshot as complete', () => {
    const blocked = {
      schemaVersion: 1, zone: 'catalystlab.tech', source: 'workspace-placeholder', status: 'blocked',
      recordCount: null, records: [], reservedLabels: ['@', 'api', 'auth', 'hooks', 'staging', 'www'], reason: 'Cloudflare authentication unavailable',
    };
    expect(validateDnsBaseline(blocked)).toEqual({ complete: false, issues: [] });
    expect(validateDnsBaseline({ ...blocked, source: 'cloudflare-api', status: 'complete', recordCount: 1 })).toEqual({
      complete: false, issues: ['DNS record count does not match the exported records.'],
    });
  });
});
