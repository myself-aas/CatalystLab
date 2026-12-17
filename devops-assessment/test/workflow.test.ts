import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const workflowPath = fileURLToPath(new URL('../../.github/workflows/devops-assessment.yml', import.meta.url));
const workflowSource = existsSync(workflowPath) ? readFileSync(workflowPath, 'utf8') : '';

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
