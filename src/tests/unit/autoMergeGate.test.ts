// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * Runs the real auto-merge script against a stub `gh`. Every check, run and artifact is green, so the only
 * thing that can stop the merge is the 'automerge' label. Removing the label check must make these tests fail.
 */
/** The script requires `jq`; skip locally (not in CI) when it is unavailable, e.g. a fresh Windows machine. */
const jqUnavailable = !process.env.CI && spawnSync('jq', ['--version'], { encoding: 'utf8' }).status !== 0;

const SCRIPT = path.resolve('.github/scripts/auto-merge-eligible-pr.sh');
const SHA = 'a'.repeat(40);
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function run(labels: string[]): { merged: boolean; output: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'automerge-'));
  dirs.push(dir);
  const log = path.join(dir, 'calls.log');
  const green = (name: string) => ({ __typename: 'CheckRun', name, status: 'COMPLETED', conclusion: 'SUCCESS' });
  const prJson = {
    state: 'OPEN', isDraft: false, baseRefName: 'main', headRefOid: SHA, mergeable: 'MERGEABLE', reviewDecision: '',
    statusCheckRollup: ['Gates (Node 24)', 'Tests, linters and image scan', 'Build multi-platform image (no publish)'].map(green),
    labels: labels.map((name) => ({ name })),
  };
  const runs = [
    { id: 1, name: 'CI', event: 'pull_request', head_sha: SHA, status: 'completed', conclusion: 'success', created_at: '2026-12-28T00:00:00Z' },
    { id: 2, name: 'DevOps assessment gates', event: 'pull_request', head_sha: SHA, status: 'completed', conclusion: 'success', created_at: '2026-12-28T00:00:00Z' },
  ];
  const artifacts = {
    artifacts: ['dist', 'devops-assessment-coverage', `catalystlab-devops-assessment-oci-${SHA}`, 'x.dockerbuild'].map((name) => ({ name, expired: false, size_in_bytes: 1 })),
  };
  const stub = path.join(dir, 'gh');
  writeFileSync(stub, `#!/usr/bin/env bash
echo "$*" >> "${log}"
case "$1 $2" in
  "api /repos/"*"/commits/"*) echo '[{"number":7,"state":"open","base":{"ref":"main"},"head":{"sha":"${SHA}"}}]' ;;
  "api /repos/"*"/artifacts") echo '${JSON.stringify(artifacts)}' ;;
  "api /repos/"*"/actions/runs"*) echo '${JSON.stringify({ workflow_runs: runs })}' ;;
  "pr view") echo '${JSON.stringify(prJson)}' ;;
  "pr merge") echo merged ;;
  *) echo "unexpected: $*" >&2; exit 1 ;;
esac
`);
  chmodSync(stub, 0o755);
  const output = execFileSync('bash', [SCRIPT], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, HEAD_SHA: SHA, REPOSITORY: 'myself-aas/CatalystLab', GH_TOKEN: 'test' },
    encoding: 'utf8',
  });
  const calls = existsSync(log) ? readFileSync(log, 'utf8') : '';
  return { merged: calls.includes('pr merge'), output };
}

describe('auto-merge is opt-in by label', () => {
  it('does not merge a green PR without the automerge label', () => {
    const result = run(['enhancement']);
    expect(result.merged).toBe(false);
    expect(result.output).toContain("no 'automerge' label");
  });

  it('does not merge a PR with no labels at all', () => {
    expect(run([]).merged).toBe(false);
  });

  it.skipIf(jqUnavailable)('merges a green PR that carries the automerge label', () => {
    expect(run(['automerge']).merged).toBe(true);
  });
});
