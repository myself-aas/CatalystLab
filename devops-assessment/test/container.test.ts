import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const dockerAvailable = spawnSync('docker', ['info'], { cwd: repositoryRoot, encoding: 'utf8' }).status === 0;
const dockerfilePath = new URL('../Dockerfile', import.meta.url);
const composePath = new URL('../../docker-compose.yml', import.meta.url);
const dockerfile = existsSync(dockerfilePath) ? readFileSync(dockerfilePath, 'utf8') : '';
const compose = existsSync(composePath) ? readFileSync(composePath, 'utf8') : '';
const dockerignorePath = new URL('../.dockerignore', import.meta.url);
const dockerignore = existsSync(dockerignorePath) ? readFileSync(dockerignorePath, 'utf8') : '';

function waitForHealth(): { body: string; containerId: string } {
  const deadline = Date.now() + 45_000;
  const containerResult = spawnSync('docker', ['compose', 'ps', '-q', 'assessment-app'], { cwd: repositoryRoot, encoding: 'utf8' });
  const containerId = containerResult.stdout.trim();
  let lastError = containerId ? 'container has not reported healthy yet' : containerResult.stderr || 'Compose returned no app container ID';
  while (containerId && Date.now() < deadline) {
    const result = spawnSync('curl', ['-fsS', 'http://127.0.0.1:8080/health'], { encoding: 'utf8' });
    const inspect = spawnSync('docker', ['inspect', '--format={{.State.Health.Status}}', containerId], { encoding: 'utf8' });
    const dockerHealth = inspect.status === 0 ? inspect.stdout.trim() : inspect.stderr || `docker inspect exited ${inspect.status}`;
    if (result.status === 0 && result.stdout && dockerHealth === 'healthy') return { body: result.stdout, containerId };
    lastError = `HTTP: ${result.stderr || result.error?.message || `curl exited ${result.status}`}; Docker health: ${dockerHealth}`;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
  const composeDiagnostics = (args: string[]) => {
    const result = spawnSync('docker', ['compose', ...args], { cwd: repositoryRoot, encoding: 'utf8' });
    return result.stdout || result.stderr || result.error?.message || '(no output)';
  };
  const details = [
    'Assessment app did not become healthy within 45s.',
    `Last status: ${lastError}`,
    `Compose status:\n${composeDiagnostics(['ps'])}`,
    `App logs:\n${composeDiagnostics(['logs', '--no-color', 'assessment-app'])}`,
  ];
  throw new Error(details.join('\n'));
}

describe('container contract', () => {
  it('defines a pinned two-stage non-root image with health and OCI metadata', () => {
    expect(dockerfile).toMatch(/^FROM node:24\.24\.0-bookworm-slim AS build/m);
    expect(dockerfile).toMatch(/^FROM node:24\.24\.0-bookworm-slim AS runtime/m);
    expect(dockerfile).toContain('apt-get upgrade -y --no-install-recommends');
    expect(dockerfile).toContain('rm -rf /usr/local/lib/node_modules/npm');
    expect(dockerfile).toContain('USER node');
    expect(dockerfile).toContain('HEALTHCHECK');
    expect(dockerfile).toContain('org.opencontainers.image.title');
    expect(dockerfile).toContain('org.opencontainers.image.source');
    expect(dockerfile).toContain('org.opencontainers.image.revision');
    expect(dockerfile).toContain('org.opencontainers.image.version');
    expect(dockerfile).toContain('CMD ["node", "dist/main.js"]');
    expect(dockerignore).toContain('node_modules');
    expect(dockerignore).toContain('.env.*');
  });

  it('defines valid Compose YAML and app port, healthcheck, restart policy and resources', () => {
    const document = parse(compose) as {
      services?: {
        'assessment-app'?: {
          ports?: string[];
          restart?: string;
          deploy?: { resources?: { limits?: { memory?: string } } };
        };
      };
    };
    const service = document.services?.['assessment-app'];
    expect(service?.ports).toContain('8080:3000');
    expect(service?.restart).toBe('unless-stopped');
    expect(service?.deploy?.resources?.limits?.memory).toBe('256M');
    expect(compose).toContain('assessment-app:');
    expect(compose).toContain('"8080:3000"');
    expect(compose).toContain('unless-stopped');
    expect(compose).toContain('healthcheck:');
    expect(compose).toContain('limits:');
    expect(compose).toContain('memory:');
  });

  it.skipIf(!dockerAvailable)('builds, starts healthy and serves all endpoints as non-root', () => {
    try {
      execFileSync('docker', ['compose', 'up', '--build', '-d'], { cwd: repositoryRoot, stdio: 'pipe' });
      const { body: health, containerId } = waitForHealth();
      const root = JSON.parse(execFileSync('curl', ['-fsS', 'http://localhost:8080/'], { encoding: 'utf8' })) as Record<string, string>;
      const metrics = execFileSync('curl', ['-fsS', 'http://localhost:8080/metrics'], { encoding: 'utf8' });
      const inspect = JSON.parse(execFileSync('docker', ['inspect', containerId], { cwd: repositoryRoot, encoding: 'utf8' })) as Array<{ Config: { User: string }; State: { Health: { Status: string } } }>;
      expect(JSON.parse(health)).toMatchObject({ status: 'ok' });
      expect(root).toMatchObject({ message: 'Hello from DevOps Task!', status: 'running', version: '1.0.0' });
      expect(metrics).toContain('http_request_duration_seconds_bucket');
      expect(inspect[0]?.Config.User).toBe('node');
      expect(inspect[0]?.State.Health.Status).toBe('healthy');
    } finally {
      execFileSync('docker', ['compose', 'down'], { cwd: repositoryRoot, stdio: 'pipe' });
    }
  }, 120_000);
});
