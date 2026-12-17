import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../terraform/', import.meta.url));
const files = existsSync(root) ? readdirSync(root, { recursive: true }).filter((entry) => String(entry).endsWith('.tf') || String(entry).endsWith('.tftpl')) : [];
const source = files.map((file) => readFileSync(`${root}/${String(file)}`, 'utf8')).join('\n');
const backendPath = `${root}/backend/README.md`;
const backend = existsSync(backendPath) ? readFileSync(backendPath, 'utf8') : '';

describe('Terraform security and deployment contract', () => {
  it('defines the EC2/VPC, scoped IAM, immutable image bootstrap and log retention', () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
    expect(source).toContain('aws_instance');
    expect(source).toContain('aws_security_group');
    expect(source).toContain('aws_iam_instance_profile');
    expect(source).toContain('aws_iam_role_policy');
    expect(source).toContain('aws_cloudwatch_log_group');
    expect(source).toMatch(/retention_in_days\s*=\s*var\.log_retention_days/);
    expect(source).toContain('aws_region');
    expect(source).toContain('image_uri');
    expect(source).toContain('docker run');
  });

  it('rejects unsafe public SSH and static credentials and documents S3 state locking', () => {
    expect(source).not.toMatch(/(access_key|secret_key)\s*=\s*var\./i);
    expect(source).not.toMatch(/from_port\s*=\s*22/);
    expect(source).toMatch(/allowed_ingress_cidrs[\s\S]{0,180}default\s*=\s*\[\]/);
    expect(backend).toContain('use_lockfile = true');
    expect(backend).toContain('versioning');
    expect(backend).toContain('terraform init');
    expect(existsSync(`${root}/environments/staging.tfvars.example`)).toBe(true);
    expect(existsSync(`${root}/environments/production.tfvars.example`)).toBe(true);
  });
});
