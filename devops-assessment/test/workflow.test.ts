import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const workflowPath = fileURLToPath(new URL('../../.github/workflows/devops-assessment.yml', import.meta.url));
const workflowSource = existsSync(workflowPath) ? readFileSync(workflowPath, 'utf8') : '';
const trivyGatePath = fileURLToPath(new URL('../../scripts/check-trivy-results.mjs', import.meta.url));

type Workflow = {
  on?: Record<string, unknown>;
  permissions?: Record<string, string>;
  jobs?: Record<string, { steps?: Array<{ run?: string; uses?: string; with?: Record<string, unknown> }>; if?: string }>;
};

describe('assessment delivery workflow', () => {
  it('runs PR verification, coverage, Dockerfile/shell lint and critical image scan', () => {
    expect(workflowSource.length).toBeGreaterThan(0);
    const workflow = parse(workflowSource) as Workflow;
    expect(workflow.on).toHaveProperty('pull_request');
    expect(workflow.permissions?.contents).toBe('read');
    const prSteps = workflow.jobs?.verify?.steps ?? [];
    const commands = prSteps.map((step) => step.run ?? '').join('\n');
    expect(commands).toContain('npm run test:coverage');
    expect(commands).toContain('hadolint');
    expect(commands).toContain('shellcheck');
    expect(prSteps.some((step) => step.uses?.includes('trivy-action'))).toBe(true);
    expect(prSteps.some((step) => JSON.stringify(step.with ?? {}).includes('CRITICAL'))).toBe(true);
    const trivy = prSteps.find((step) => step.uses?.includes('trivy-action'));
    expect(trivy?.with?.format).toBe('json');
    expect(trivy?.with?.['exit-code']).toBe('0');
    expect(commands).toContain('node scripts/check-trivy-results.mjs');
  });

  it('reports actionable critical image findings and passes clean reports', () => {
    const directory = mkdtempSync(join(tmpdir(), 'trivy-gate-'));
    const reportPath = join(directory, 'report.json');
    try {
      writeFileSync(reportPath, JSON.stringify({ Results: [{ Target: 'node:runtime', Vulnerabilities: [] }] }));
      const clean = spawnSync(process.execPath, [trivyGatePath, reportPath], { encoding: 'utf8' });
      expect(clean.status).toBe(0);
      expect(clean.stdout).toContain('gate passed');

      writeFileSync(reportPath, JSON.stringify({ Results: [{ Target: 'node:runtime', Vulnerabilities: [{ Severity: 'CRITICAL', VulnerabilityID: 'CVE-TEST', PkgName: 'example', InstalledVersion: '1.0.0', FixedVersion: '1.0.1' }] }] }));
      const critical = spawnSync(process.execPath, [trivyGatePath, reportPath], { encoding: 'utf8' });
      expect(critical.status).toBe(1);
      expect(critical.stdout).toContain('CVE-TEST');
      expect(critical.stdout).toContain('fixed in 1.0.1');

      writeFileSync(reportPath, JSON.stringify({ Results: [{ Target: 'usr/src/app/config', Secrets: [{ Severity: 'CRITICAL', Category: 'GitHub', RuleID: 'github-pat', Match: 'ghp_example_secret_value', StartLine: 12 }] }] }));
      const secret = spawnSync(process.execPath, [trivyGatePath, reportPath], { encoding: 'utf8' });
      expect(secret.status).toBe(1);
      expect(secret.stdout).toContain('github-pat');
      expect(secret.stdout).toContain('line 12');
      expect(secret.stdout).toContain('value redacted');
      expect(secret.stdout).not.toContain('ghp_example_secret_value');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('supports multi-architecture cache and gates registry publication behind explicit opt-in', () => {
    const workflow = parse(workflowSource) as Workflow;
    expect(workflow.on).toHaveProperty('push');
    const buildSteps = workflow.jobs?.['multiarch-build']?.steps ?? [];
    const build = buildSteps.find((step) => step.uses?.includes('build-push-action'));
    expect(JSON.stringify(build?.with)).toContain('linux/amd64,linux/arm64');
    expect(JSON.stringify(build?.with)).toContain('cache-from');
    expect(JSON.stringify(build?.with)).toContain('cache-to');
    const publishJob = workflow.jobs?.publish;
    expect(publishJob?.if).toContain('publish_image');
    const publishBuild = publishJob?.steps?.find((step) => step.uses?.includes('build-push-action'));
    expect(JSON.stringify(publishBuild?.with)).toContain('sha-');
    expect(JSON.stringify(publishBuild?.with)).toContain('v${{ steps.version.outputs.version }}');
  });
});
