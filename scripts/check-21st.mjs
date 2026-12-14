#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

const apiKey = process.env.API_KEY_21ST?.trim();
if (!apiKey) {
  console.log('[check:21st] Skipping; API_KEY_21ST is not set. CI never runs interactive login.');
  process.exit(0);
}

const executable = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const result = spawnSync(executable, ['--yes', '@21st-dev/cli@1.19.0', 'check', 'src'], {
  stdio: 'inherit',
  env: process.env,
});

if (result.error) {
  console.error(`[check:21st] Could not start the CLI: ${result.error.message}`);
  process.exit(1);
}
if (result.signal) {
  console.error(`[check:21st] CLI stopped by signal ${result.signal}.`);
  process.exit(1);
}
process.exit(result.status ?? 1);
