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

describe('container contract', () => {
  it('defines a pinned two-stage non-root image with health and OCI metadata', () => {
    expect(dockerfile).toMatch(/^FROM node:24\.12\.0-bookworm-slim AS build/m);
    expect(dockerfile).toMatch(/^FROM node:24\.12\.0-bookworm-slim AS runtime/m);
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
      const health = execFileSync('curl', ['-fsS', 'http://localhost:8080/health'], { encoding: 'utf8' });
      const root = JSON.parse(execFileSync('curl', ['-fsS', 'http://localhost:8080/'], { encoding: 'utf8' })) as Record<string, string>;
      const metrics = execFileSync('curl', ['-fsS', 'http://localhost:8080/metrics'], { encoding: 'utf8' });
      const inspect = JSON.parse(execFileSync('docker', ['inspect', 'devops-assessment:local'], { cwd: repositoryRoot, encoding: 'utf8' })) as Array<{ Config: { User: string }; State: { Health: { Status: string } } }>;
      expect(JSON.parse(health)).toMatchObject({ status: 'ok' });
      expect(root).toMatchObject({ message: 'Hello from DevOps Task!', status: 'running', version: '1.0.0' });
      expect(metrics).toContain('http_request_duration_seconds_bucket');
      expect(inspect[0]?.Config.User).toBe('node');
      expect(inspect[0]?.State.Health.Status).toBe('healthy');
    } finally {
      execFileSync('docker', ['compose', 'down'], { cwd: repositoryRoot, stdio: 'pipe' });
    }
  });
});
