// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parseDatabaseArgs } from '../../../scripts/d1';

const temporary = mkdtempSync(path.join(os.tmpdir(), 'clab-d1-test-'));
const environment = { ...process.env, WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' };

function run(file: string, args: string[] = []) {
  const result = spawnSync(process.execPath, ['--import', 'tsx', file, ...args], { cwd: process.cwd(), encoding: 'utf8', env: environment, timeout: 45_000 });
  if (result.status !== 0) throw new Error(`${result.stdout}\n${result.stderr}`);
  return `${result.stdout}\n${result.stderr}`;
}

function query(sql: string) {
  const result = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', 'execute', 'clab-control-plane', '--config', 'wrangler.d1.jsonc', '--local', '--persist-to', temporary, '--json', '--command', sql], { cwd: process.cwd(), encoding: 'utf8', env: environment, timeout: 45_000 });
  if (result.status !== 0) throw new Error(`${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout) as Array<{ results: Array<Record<string, unknown>> }>;
}

afterAll(() => rmSync(temporary, { recursive: true, force: true }));

describe('Phase 2 local D1 control plane', () => {
  it('defaults to local and rejects an ambiguous or unrecognized remote reset', () => {
    expect(parseDatabaseArgs([])).toEqual({ remote: false, persistTo: undefined });
    expect(parseDatabaseArgs(['--remote'])).toEqual({ remote: true, persistTo: undefined });
    expect(parseDatabaseArgs(['--persist-to', '/tmp/example'])).toEqual({ remote: false, persistTo: '/tmp/example' });
    expect(() => parseDatabaseArgs(['--local', '--remote'])).toThrow('Choose either --local or --remote, not both.');
    expect(() => parseDatabaseArgs(['--production'])).toThrow('Unknown database argument: --production');
  });

  it('applies migrations repeatedly, seeds an indexed demo route and resets without touching remote', () => {
    const reset = () => run('scripts/control-plane-db.ts', ['reset', '--persist-to', temporary]);
    expect(reset()).toContain('route:demo');
    expect(run('scripts/control-plane-db.ts', ['migrate', '--persist-to', temporary])).toContain('No migrations to apply');
    query("INSERT INTO reservations(subdomain, owner_id, expires_at) VALUES ('demo', 'old-owner', 1) ON CONFLICT(subdomain) DO UPDATE SET owner_id='old-owner';");
    expect(run('scripts/seed.ts', ['--persist-to', temporary])).toContain('route:demo');
    expect(run('scripts/seed.ts', ['--persist-to', temporary])).toContain('route:demo');
    expect(query('SELECT COUNT(*) AS count FROM apps WHERE subdomain = \'demo\';')[0].results).toEqual([{ count: 1 }]);
    expect(query('SELECT COUNT(*) AS count FROM versions WHERE id = \'demo-v1\';')[0].results).toEqual([{ count: 1 }]);
    expect(query('SELECT COUNT(*) AS count FROM reservations WHERE subdomain = \'demo\';')[0].results).toEqual([{ count: 0 }]);
    expect(query('SELECT apps.id, versions.id AS version_id FROM apps JOIN versions ON versions.id = apps.current_version WHERE apps.subdomain = \'demo\';')[0].results).toEqual([{ id: 'demo-app', version_id: 'demo-v1' }]);
    expect(query("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%' ORDER BY name;")[0].results).toEqual([
      { name: 'idx_apps_subdomain' }, { name: 'idx_artifacts_retrieve' }, { name: 'idx_connections_expiry' },
      { name: 'idx_connections_owner' }, { name: 'idx_form_submissions_app_time' }, { name: 'idx_generations_prompt' }, { name: 'idx_targets_app' },
    ]);
    const plans = run('scripts/control-plane-db.ts', ['plans', '--persist-to', temporary]);
    const exactRouting = "EXPLAIN QUERY PLAN SELECT id, current_version FROM apps WHERE subdomain='x' AND status='live'";
    expect(plans).toContain(`[routing] ${exactRouting}`);
    expect(query(exactRouting)[0].results).toEqual([
      expect.objectContaining({ detail: 'SEARCH apps USING INDEX idx_apps_subdomain (subdomain=?)' }),
    ]);
    expect(query("SELECT id, current_version FROM apps WHERE subdomain='demo' AND status='live'")[0].results).toEqual([
      { id: 'demo-app', current_version: 'demo-v1' },
    ]);
    expect(query("SELECT id, current_version FROM apps WHERE subdomain='x' AND status='live'")[0].results).toEqual([]);
    expect(plans).toContain('SEARCH apps USING INDEX idx_apps_subdomain (subdomain=?)');
    expect(plans).toContain('USING INDEX idx_connections_expiry');
    expect(plans).toContain('USING INDEX idx_artifacts_retrieve');
    expect(plans).not.toContain('SCAN apps');
    expect(reset()).toContain('route:demo');
  }, 180_000);
});
