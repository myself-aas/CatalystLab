import type { AssetEgress, AssetEgressLease, AssetKind } from './types';

export const DEFAULT_ASSET_EGRESS_CAPS = { maxOriginMisses: 1000, maxEgressBytes: 10 * 1024 * 1024 } as const;

export interface D1Statement {
  bind(...values: unknown[]): { first<T>(): Promise<T | null>; run(): Promise<unknown> };
}
export interface D1Binding { prepare(query: string): D1Statement }

export interface D1AssetEgressOptions {
  maxOriginMisses?: number;
  maxEgressBytes?: number;
  period?: 'day' | 'month';
  now?: () => Date;
}

function cap(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Asset egress caps must be non-negative integers');
  return value;
}

/** Atomic D1 admission and byte accounting; cache hits never call this class. */
export class D1AssetEgress implements AssetEgress {
  private readonly maxOriginMisses: number;
  private readonly maxEgressBytes: number;
  private readonly period: 'day' | 'month';
  private readonly now: () => Date;
  constructor(private readonly db: D1Binding, options: D1AssetEgressOptions = {}) {
    this.maxOriginMisses = cap(options.maxOriginMisses, DEFAULT_ASSET_EGRESS_CAPS.maxOriginMisses);
    this.maxEgressBytes = cap(options.maxEgressBytes, DEFAULT_ASSET_EGRESS_CAPS.maxEgressBytes);
    this.period = options.period ?? 'day'; this.now = options.now ?? (() => new Date());
  }

  private key(): string { const iso = this.now().toISOString(); return this.period === 'month' ? iso.slice(0, 7) : iso.slice(0, 10); }

  async begin(appId: string, kind: AssetKind, requestedBytes?: number): Promise<AssetEgressLease | null> {
    if (this.maxOriginMisses === 0 || this.maxEgressBytes === 0 || (requestedBytes !== undefined && (!Number.isSafeInteger(requestedBytes) || requestedBytes < 0 || requestedBytes > this.maxEgressBytes))) return null;
    const period = this.key(); const now = this.now().getTime();
    const row = await this.db.prepare(`
      INSERT INTO asset_usage (app_id, period, origin_misses, egress_bytes, html_origin_misses, html_egress_bytes, updated_at)
      VALUES (?, ?, CASE WHEN ? = 'asset' THEN 1 ELSE 0 END, 0, CASE WHEN ? = 'html' THEN 1 ELSE 0 END, 0, ?)
      ON CONFLICT(app_id, period) DO UPDATE SET
        origin_misses = asset_usage.origin_misses + CASE WHEN ? = 'asset' THEN 1 ELSE 0 END,
        html_origin_misses = asset_usage.html_origin_misses + CASE WHEN ? = 'html' THEN 1 ELSE 0 END,
        updated_at = ?
      WHERE asset_usage.origin_misses + asset_usage.html_origin_misses < ?
        AND asset_usage.egress_bytes + asset_usage.html_egress_bytes < ?
        AND (? IS NULL OR ? <= ? - asset_usage.egress_bytes - asset_usage.html_egress_bytes)
      RETURNING (? - asset_usage.egress_bytes - asset_usage.html_egress_bytes) AS remaining_bytes
    `).bind(appId, period, kind, kind, now, kind, kind, now, this.maxOriginMisses, this.maxEgressBytes, requestedBytes ?? null, requestedBytes ?? null, this.maxEgressBytes, this.maxEgressBytes).first<{ remaining_bytes: number }>();
    if (!row) return null;
    let finished = false;
    return {
      remainingBytes: Math.max(0, row.remaining_bytes),
      finish: async (bytes) => {
        if (finished) return; finished = true;
        if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error('Invalid transferred byte count');
        if (bytes === 0) return;
        await this.db.prepare(`
          UPDATE asset_usage SET
            egress_bytes = egress_bytes + CASE WHEN ? = 'asset' THEN ? ELSE 0 END,
            html_egress_bytes = html_egress_bytes + CASE WHEN ? = 'html' THEN ? ELSE 0 END,
            updated_at = ?
          WHERE app_id = ? AND period = ?
        `).bind(kind, bytes, kind, bytes, this.now().getTime(), appId, period).run();
      },
    };
  }
}
