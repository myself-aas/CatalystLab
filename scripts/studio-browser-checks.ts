#!/usr/bin/env node
/**
 * Studio browser evidence (Plan 01 Task 15).
 *
 * Boots the real agents API (`createAgentRouter`) on PGlite with a fixed
 * test user injected through `resolveUser` (inside this script only — no
 * authentication bypass exists in `server/`), serves the built client, and
 * runs the hotel-booking journey — create → edit a label → publish → run →
 * approve → succeeded — with a pointer, with the keyboard only, and once
 * more in forced-colors mode. It also rehearses flag rollback over a
 * persistent PGlite data directory (flag on → off → on).
 *
 * Usage: npm run build && npm run audit:studio
 * Env: STUDIO_AUDIT_OUTPUT (default coverage/studio-browser),
 *      BROWSER_AUDIT_EXECUTABLE (custom Chromium path, as in the other audits).
 * Exit 1 when any check fails or a phase is blocked (no Chromium / no build).
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { chromium, firefox, webkit, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { drizzle } from 'drizzle-orm/pglite';
import express from 'express';
import helmet from 'helmet';
import type { AgentDb } from '../server/agents/db';
import { createAgentRouter } from '../server/agents/routes';
import { createMockProviderAdapter } from '../server/agents/providerAdapters';
import { createSecretStore } from '../server/agents/secrets';
import { keyringFromEntries } from '../src/crypto/keys';
import { publicConfigScript } from '../src/lib/supabaseShared';

const root = path.resolve(import.meta.dirname, '..');
const output = path.resolve(root, process.env.STUDIO_AUDIT_OUTPUT || 'coverage/studio-browser');
const clientRoot = path.resolve(root, 'dist/client');
const AUDIT_USER_ID = 'studio-audit-user';
const AUDIT_SUPABASE_URL = 'https://studio-audit.supabase.co';
const AUDIT_SUPABASE_KEY = 'sb_publishable_studio_audit';

interface JourneyReport {
  name: string;
  ok: boolean;
  steps: string[];
  screenshot?: string;
  runId?: string;
  hotelBookRows?: number;
  consoleErrors: string[];
  cspViolations: string[];
  pageErrors: string[];
  agentsApiWriteFailures?: number;
  error?: string;
}

const failures: string[] = [];
const blocked: string[] = [];

function fail(message: string) {
  failures.push(message);
  console.error(`  [FAIL] ${message}`);
  console.log(`::error::${message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
}

function pass(message: string) {
  console.log(`  [PASS] ${message}`);
}

// ---------------------------------------------------------------------------
// Test database (PGlite + every server/db migration, as in the test helper)
// ---------------------------------------------------------------------------

interface TestDb {
  db: AgentDb;
  client: PGlite;
  close(): Promise<void>;
}

async function migrationSql(): Promise<string[]> {
  const directory = path.resolve(root, 'server/db');
  const files = (await readdir(directory)).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
  return Promise.all(files.map((file) => readFile(path.join(directory, file), 'utf8')));
}

async function createTestDb(dataDir?: string): Promise<TestDb> {
  const client = dataDir ? new PGlite({ dataDir }) : new PGlite();
  for (const sql of await migrationSql()) await client.exec(sql);
  return {
    db: drizzle(client) as unknown as AgentDb,
    client,
    close: () => client.close(),
  };
}

async function hotelBookRows(client: PGlite, runId: string): Promise<number> {
  const result = await client.query<{ count: number }>(
    "select count(*)::int as count from run_tool_calls where run_id = $1 and tool_id = 'hotel.book'",
    [runId],
  );
  return Number(result.rows[0]?.count ?? 0);
}

// ---------------------------------------------------------------------------
// Express harness: real router + built client + runtime public config
// ---------------------------------------------------------------------------

interface Harness {
  baseUrl: string;
  close(): Promise<void>;
  /** Slice C offline leg: fail agent PUTs with 503 while enabled. */
  setAgentPutFailures(enabled: boolean): void;
}

async function startHarness(db: AgentDb, enabled: boolean): Promise<Harness> {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'"],
        'style-src-attr': ["'unsafe-inline'"],
        'img-src': ["'self'", 'data:'],
        'font-src': ["'self'"],
        'connect-src': ["'self'", 'https://*.supabase.co', AUDIT_SUPABASE_URL],
        'object-src': ["'none'"],
        'frame-ancestors': ["'self'"],
        'base-uri': ["'self'"],
        'form-action': ["'self'"],
        'frame-src': ["'self'", 'https://sandpack.codesandbox.io'],
        // No upgrade-insecure-requests here (production keeps it): this
        // harness is plain HTTP on loopback, and WebKit honors UIR there
        // by upgrading subresources to HTTPS against the HTTP server —
        // the entry module never loads and React never mounts (probe-
        // verified). Chromium/Firefox exempt loopback; WebKit does not.
      },
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    strictTransportSecurity: { maxAge: 63072000, includeSubDomains: true, preload: true },
  }));
  app.get('/__clab/config.js', (_req, res) => {
    res.type('application/javascript').send(publicConfigScript({
      supabaseUrl: AUDIT_SUPABASE_URL,
      supabasePublishableKey: AUDIT_SUPABASE_KEY,
    }));
  });
  app.get('/favicon.ico', (_req, res) => { res.status(204).end(); });
  // Script-local test credentials + mock provider (same harness-only pattern
  // as resolveUser): the connections leg needs sealed-secret storage and the
  // deterministic mock OAuth adapter. No production bypass is introduced.
  const auditSecrets = createSecretStore(
    await keyringFromEntries({ 1: Buffer.from(new Uint8Array(32).fill(7)).toString('base64') }, 1),
  );
  const auditAdapter = createMockProviderAdapter();
  // Slice C offline-leg failure injection, server-side (same lesson as
  // the Supabase stub below): fulfilling PUTs through page.route made
  // WebKit disturb asset loads across the leg's page.reload — the
  // fire-and-forget MaterialWebLoader import rejected with "Importing
  // a module script failed" while every step passed. The harness fails
  // the writes itself; no interception anywhere in the audit.
  let failAgentPuts = false;
  app.use((req, res, next) => {
    if (failAgentPuts && req.method === 'PUT' && req.path.startsWith('/api/agents/')) {
      return res.status(503).json({ ok: false, error: 'Service unavailable.' });
    }
    return next();
  });
  app.use('/api/agents', createAgentRouter({
    resolveUser: async () => AUDIT_USER_ID,
    getDb: () => db,
    enabled: () => enabled,
    secrets: async () => auditSecrets,
    providerAdapter: () => auditAdapter,
  }));
  // The Supabase chunk is replaced with the audit stub at serve time,
  // identified by content. Route interception proved engine-fragile:
  // WebKit HTTPS-upgrades route.fetch() re-requests (EPROTO against this
  // plain-HTTP server), never resolves dynamically-imported chunks
  // fulfilled through interception, and never executes continued module
  // scripts — server-side replacement has none of those failure modes.
  app.use('/assets', async (req, res, next) => {
    if (req.method !== 'GET' || !req.path.endsWith('.js')) return next();
    const filePath = path.join(clientRoot, 'assets', req.path);
    if (!filePath.startsWith(clientRoot + path.sep)) return next();
    let body: string;
    try {
      body = await readFile(filePath, 'utf8');
    } catch {
      return next();
    }
    if (!body.includes('onAuthStateChange')) return next();
    res.type('application/javascript').send(SUPABASE_STUB);
  });
  app.use(express.static(clientRoot, { index: false }));
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    if (req.path.startsWith('/api/')) return res.status(404).json({ ok: false, error: 'Not found.' });
    if (req.path.includes('.')) return next();
    return res.sendFile(path.join(clientRoot, 'index.html'));
  });

  const server: Server = app.listen(0);
  await new Promise<void>((resolve) => { server.once('listening', resolve); });
  const { port } = server.address() as AddressInfo;
  // `localhost`, not 127.0.0.1: WebKit applies the harness CSP's
  // upgrade-insecure-requests to numeric loopback (mutating navigations
  // and subresources toward HTTPS against this plain-HTTP server), while
  // the named loopback host is treated as potentially trustworthy.
  return {
    baseUrl: `http://localhost:${port}`,
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); }),
    setAgentPutFailures: (enabled: boolean) => { failAgentPuts = enabled; },
  };
}

// ---------------------------------------------------------------------------
// API journey (runs everywhere; mirrors the browser journey step for step)
// ---------------------------------------------------------------------------

async function apiJourney(baseUrl: string, client: PGlite): Promise<{ runId: string }> {
  const created = await fetch(`${baseUrl}/api/agents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ templateId: 'hotel-booking' }),
  });
  assert.equal(created.status, 201, `create agent: HTTP ${created.status}`);
  const createdBody = await created.json() as { agent: { id: string; revision: number; manifest: Record<string, unknown> } };
  const agentId = createdBody.agent.id;
  assert.ok(agentId, 'create agent returned an id');

  const manifest = structuredClone(createdBody.agent.manifest) as {
    workflow: { nodes: { id: string; label: string }[] };
  };
  const book = manifest.workflow.nodes.find((node) => node.id === 'book');
  assert.ok(book, 'hotel manifest has a book node');
  book.label = 'Book Kyoto hotel';

  const saved = await fetch(`${baseUrl}/api/agents/${agentId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ manifest, revision: createdBody.agent.revision }),
  });
  assert.equal(saved.status, 200, `save label edit: HTTP ${saved.status}`);
  const savedBody = await saved.json() as { agent: { revision: number } };

  const published = await fetch(`${baseUrl}/api/agents/${agentId}/publish`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ revision: savedBody.agent.revision }),
  });
  assert.equal(published.status, 201, `publish: HTTP ${published.status}`);

  const started = await fetch(`${baseUrl}/api/agents/${agentId}/runs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ input: { city: 'Kyoto', checkIn: '2027-01-15', guest: 'Ashif Ahmed' } }),
  });
  assert.equal(started.status, 201, `start run: HTTP ${started.status}`);
  const startedBody = await started.json() as { run: { id: string; status: string; approval: { id: string } | null } };
  assert.equal(startedBody.run.status, 'waiting_approval', 'consequential hotel.book pauses for approval');
  assert.ok(startedBody.run.approval, 'run carries an approval');

  const decided = await fetch(`${baseUrl}/api/agents/${agentId}/runs/${startedBody.run.id}/approvals/${startedBody.run.approval.id}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ decision: 'approved' }),
  });
  assert.equal(decided.status, 200, `approve: HTTP ${decided.status}`);
  const decidedBody = await decided.json() as { run: { status: string; output: string | null } };
  assert.equal(decidedBody.run.status, 'succeeded', 'run succeeds after approval');
  assert.match(decidedBody.run.output ?? '', /^Booked:/, 'run output reports the booking');

  const rows = await hotelBookRows(client, startedBody.run.id);
  assert.equal(rows, 1, `exactly one hotel.book row for run ${startedBody.run.id} (got ${rows})`);
  return { runId: startedBody.run.id };
}

// ---------------------------------------------------------------------------
// Plan 05 evaluation seed: a minimal question/answer agent, published and
// snapshotted over the harness API so the Evaluation panel leg can run a
// deterministic case against a pinned profile version through the UI.
// ---------------------------------------------------------------------------

async function seedEvaluationAgent(baseUrl: string, agentName: string): Promise<void> {
  const manifest = {
    schemaVersion: 1,
    name: agentName,
    description: 'Browser evaluation seed agent.',
    instructions: 'Answer questions.',
    model: { provider: 'stub', modelId: 'stub-1', maxOutputTokens: 1024 },
    tools: [],
    workflow: {
      nodes: [
        { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: ['question'] } },
        { id: 'draft', kind: 'llm', label: 'Draft', config: { prompt: 'Answer {{question}}', outputKey: 'answer' } },
        { id: 'done', kind: 'output', label: 'Done', config: { text: 'A: {{answer}}' } },
      ],
      edges: [
        { id: 'e1', from: 'start', fromPort: 'next', to: 'draft' },
        { id: 'e2', from: 'draft', fromPort: 'next', to: 'done' },
      ],
    },
    memory: { mode: 'none' },
    knowledge: { sourceIds: [] },
    channels: ['studio'],
    evaluation: { minPassRate: null },
    deploymentTargets: [],
    permissions: { approverRoles: ['owner'] },
    limits: { maxSteps: 10, maxTokens: 10000 },
  };
  const created = await fetch(`${baseUrl}/api/agents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ manifest }),
  });
  assert.equal(created.status, 201, `seed evaluation agent: HTTP ${created.status}`);
  const createdBody = await created.json() as { agent: { id: string; revision: number } };
  const agentId = createdBody.agent.id;

  const published = await fetch(`${baseUrl}/api/agents/${agentId}/publish`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ revision: createdBody.agent.revision }),
  });
  assert.equal(published.status, 201, `seed publish: HTTP ${published.status}`);

  const profile = await fetch(`${baseUrl}/api/agents/${agentId}/profiles`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Browser eval profile', description: '' }),
  });
  assert.equal(profile.status, 201, `seed profile: HTTP ${profile.status}`);
  const profileBody = await profile.json() as { profile: { id: string } };

  const snapshot = await fetch(`${baseUrl}/api/agents/${agentId}/profiles/${profileBody.profile.id}/versions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(snapshot.status, 201, `seed snapshot: HTTP ${snapshot.status}`);
}

// ---------------------------------------------------------------------------
// Rollback rehearsal: flag on -> off -> on over one persistent data directory
// ---------------------------------------------------------------------------

async function rollbackRehearsal(): Promise<{ elapsedMs: number; agentId: string }> {
  const startedAt = Date.now();
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'clab-studio-rollback-'));
  try {
    let agentId = '';
    let snapshot: unknown = null;

    const firstDb = await createTestDb(dataDir);
    const first = await startHarness(firstDb.db, true);
    try {
      const created = await fetch(`${first.baseUrl}/api/agents`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ templateId: 'support-triage' }),
      });
      assert.equal(created.status, 201, `rollback setup create: HTTP ${created.status}`);
      const body = await created.json() as { agent: { id: string } };
      agentId = body.agent.id;
      const loaded = await fetch(`${first.baseUrl}/api/agents/${agentId}`);
      snapshot = await loaded.json();
    } finally {
      await first.close();
      await firstDb.close();
    }

    const secondDb = await createTestDb(dataDir);
    const second = await startHarness(secondDb.db, false);
    try {
      const list = await fetch(`${second.baseUrl}/api/agents`);
      assert.equal(list.status, 404, `flag off: GET /api/agents is 404 (got ${list.status})`);
      const detail = await fetch(`${second.baseUrl}/api/agents/${agentId}`);
      assert.equal(detail.status, 404, `flag off: GET agent is 404 (got ${detail.status})`);
      const workspace = await fetch(`${second.baseUrl}/workspace`);
      assert.equal(workspace.status, 200, `flag off: /workspace shell still serves (got ${workspace.status})`);
      const workspaceHtml = await workspace.text();
      assert.ok(workspaceHtml.includes('client') || workspaceHtml.includes('<html'), '/workspace serves the application shell');
    } finally {
      await second.close();
      await secondDb.close();
    }

    const thirdDb = await createTestDb(dataDir);
    const third = await startHarness(thirdDb.db, true);
    try {
      const restored = await fetch(`${third.baseUrl}/api/agents/${agentId}`);
      assert.equal(restored.status, 200, `flag on again: agent loads (got ${restored.status})`);
      const restoredBody = await restored.json() as { agent: { revision: number; manifest: unknown } };
      const snapshotAgent = (snapshot as { agent: { revision: number; manifest: unknown } }).agent;
      assert.equal(restoredBody.agent.revision, snapshotAgent.revision, 'agent revision unchanged across rollback');
      assert.deepEqual(restoredBody.agent.manifest, snapshotAgent.manifest, 'agent manifest unchanged across rollback');
    } finally {
      await third.close();
      await thirdDb.close();
    }
    return { elapsedMs: Date.now() - startedAt, agentId };
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Browser journey
// ---------------------------------------------------------------------------

const SUPABASE_STUB = [
  "const auditUser = { id: 'studio-audit-user', aud: 'authenticated', role: 'authenticated', email: 'studio-audit@example.test', user_metadata: { full_name: 'Studio Audit' }, created_at: new Date().toISOString() };",
  'export function subscribeSupabaseAuth(listener) { listener(auditUser); return () => undefined; }',
  "export async function getSupabaseAccessToken() { return 'studio-audit-token'; }",
  'export async function signOutSupabase() {}',
  'export function authCallbackUrl() { return "/"; }',
  'export async function completeAuthRedirect() { return auditUser; }',
  'export function hasAuthCallback() { return false; }',
  'export function popupFlowId() { return null; }',
  'export function notifyAuthPopup() {}',
  'export async function signInWithEmail() {}',
  "export async function signUpWithEmail() { return 'signed-in'; }",
  'export async function resendSignupConfirmation() {}',
  'export async function sendEmailOtp() {}',
  'export async function verifyEmailOtp() {}',
  'export async function requestPasswordReset() {}',
  'export async function updatePassword() {}',
  'export async function redirectToOAuthProvider() {}',
  'export async function redirectToGoogle() {}',
  'export async function redirectToGitHub() {}',
  'export async function signInWithOAuthProvider() {}',
  'export async function signInWithGoogle() {}',
  'export async function signInWithGitHub() {}',
  'export function shouldRedirectOAuthSignIn() { return false; }',
  'export function shouldRedirectGoogleSignIn() { return false; }',
  'export function describeSupabaseAuthError(error) { return String(error && error.message ? error.message : error); }',
  '',
].join('\n');

interface Recorder {
  consoleErrors: string[];
  cspViolations: string[];
  pageErrors: string[];
  /** Designed 503/409 resource failures from the Slice C offline leg. */
  agentsApiWriteFailures: string[];
  /** Failed/HTTP-error asset loads (diagnostic: names the chunk behind a
   * WebKit "Importing a module script failed" that carries no URL). */
  failedAssets: string[];
  /** Stacks of `<style>` element creations (init-script patched), used to
   * identify the injector behind a WebKit-only CSP stylesheet refusal. */
  styleCreations: string[];
}

function attachRecorder(page: Page): Recorder {
  const recorder: Recorder = { consoleErrors: [], cspViolations: [], pageErrors: [], agentsApiWriteFailures: [], failedAssets: [], styleCreations: [] };
  page.on('console', (message) => {
    const text = message.text();
    if (text.startsWith('__STYLE_') || text.startsWith('__PATCHED__') || text.startsWith('__PATCH_FAIL__')) {
      recorder.styleCreations.push(text);
      return;
    }
    if (message.type() !== 'error') return;
    // The Slice C offline leg deliberately makes agent writes fail
    // (503 while unreachable, 409 on the revision collision); browsers
    // log those as resource console errors. They are bucketed by URL +
    // status so the zero-console-errors gate remains exact for
    // everything else, and the journey asserts the bucket is populated
    // exactly when the leg ran (no vacuous pass, no silent masking).
    const url = message.location().url ?? '';
    const isAgentsWriteFailure =
      (url.includes('/api/agents/') && /(503|409|Failed to load resource)/.test(text))
      || /Failed to load resource: .*status of (503|409) \(/.test(text);
    if (isAgentsWriteFailure) {
      recorder.agentsApiWriteFailures.push(text);
      return;
    }
    recorder.consoleErrors.push(text);
    if (/content security policy/i.test(text)) recorder.cspViolations.push(text);
  });
  page.on('pageerror', (error) => { recorder.pageErrors.push(String(error)); });
  page.on('requestfailed', (request) => {
    if (request.url().includes('/assets/')) {
      recorder.failedAssets.push(`requestfailed ${request.url().split('/').pop()} :: ${request.failure()?.errorText ?? 'unknown'}`);
    }
  });
  page.on('response', (response) => {
    const url = response.url();
    if (!url.includes('/assets/')) return;
    const type = response.headers()['content-type'] ?? '';
    if (response.status() >= 400) {
      recorder.failedAssets.push(`http-${response.status()} ${url.split('/').pop()}`);
    } else if (url.split('?')[0].endsWith('.js') && !/javascript|ecmascript/.test(type)) {
      recorder.failedAssets.push(`bad-mime ${url.split('/').pop()} :: ${type}`);
    }
  });
  return recorder;
}

// The Supabase-chunk stub is served by the harness itself (see
// startHarness) — route interception is not used anywhere in this audit.

type Variant = 'pointer' | 'keyboard';

async function browserJourney(
  page: Page,
  baseUrl: string,
  variant: Variant,
  client: PGlite,
  includeOffline: boolean,
  recorder: Recorder,
  setAgentPutFailures: (enabled: boolean) => void,
): Promise<{ steps: string[]; agentId: string }> {
  const steps: string[] = [];
  const act = async (locator: ReturnType<Page['getByRole']>, name: string) => {
    steps.push(name);
    if (variant === 'pointer') {
      await locator.click();
    } else {
      await locator.focus();
      await page.keyboard.press('Enter');
    }
  };

  // Buttons stay disabled while their mutation is in flight. A pointer
  // click auto-waits for actionability, but keyboard focus+Enter on a
  // disabled button silently no-ops, so legs acting on async buttons
  // must wait for the enabled state before `act`.
  const waitEnabled = async (locator: ReturnType<Page['getByRole']>, name: string) => {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      if (await locator.isEnabled().catch(() => false)) return;
      await page.waitForTimeout(100);
    }
    throw new Error(`${name} never became enabled`);
  };

  const fillText = async (
    locator: ReturnType<Page['getByLabel']>,
    text: string,
    step: string,
  ) => {
    await locator.waitFor({ timeout: 20000 });
    if (variant === 'pointer') {
      await locator.fill(text);
    } else {
      await locator.focus();
      await page.keyboard.press('Control+a');
      await page.keyboard.type(text);
    }
    steps.push(step);
  };

  await page.goto(`${baseUrl}/studio`, { waitUntil: 'domcontentloaded', timeout: 30000 });

  // Plan 05: seed a dedicated evaluation agent (unique name per variant —
  // journeys share one harness database) before any panel mounts.
  const journeyStamp = Date.now().toString(36);
  const evalAgentName = `Browser evaluation agent ${variant}-${journeyStamp}`;
  await seedEvaluationAgent(baseUrl, evalAgentName);
  steps.push('evaluation-agent-seeded');

  // Plan 07: generative-UI PoC panel on studio home — hotel reference
  // interface renders through the allowlisted schema; a mutating submit
  // needs inline confirmation before it reaches the action log, and the
  // malformed-schema simulation degrades to the accessible fallback.
  const genuiPanel = page.getByRole('region', { name: 'Generated interface preview', exact: true });
  // ENGINE DIAGNOSTIC (temporary): a timed JS probe before the first
  // fragile wait, emitted as an annotation line. Discriminates
  // "app never mounted" from "mounted but panel absent/hidden" from
  // "renderer hung" (probe timeout) on engines where logs are unreachable.
  try {
    const probe = await Promise.race([
      page.evaluate(() => {
        const region = document.querySelector('[aria-label="Generated interface preview"]');
        const rect = region?.getBoundingClientRect();
        const nav = performance.getEntriesByType('navigation')[0];
        const root = document.getElementById('root');
        return {
          ready: document.readyState,
          ua: navigator.userAgent,
          adoptSupport: {
            doc: 'adoptedStyleSheets' in Document.prototype,
            replace: 'replace' in CSSStyleSheet.prototype,
            shadowRootCtor: !!window.ShadowRoot,
            shady: typeof (window as unknown as { ShadyCSS?: unknown }).ShadyCSS,
          },
          url: location.href,
          navName: nav?.name ?? null,
          navRedirects: nav?.redirectCount ?? null,
          rootChildren: root?.childElementCount ?? -1,
          reactKeys: root ? Object.getOwnPropertyNames(root).filter((k) => k.includes('react')) : [],
          entryResources: performance.getEntriesByType('resource')
            .filter((r) => r.name.includes('/assets/'))
            .map((r) => ({ name: r.name.split('/').pop(), size: r.decodedBodySize, transfer: r.transferSize })),
          headStyles: [...document.querySelectorAll('style')].slice(0, 5).map((s) => (s.textContent ?? '').replace(/\s+/g, ' ').slice(0, 80)),
          regions: document.querySelectorAll('[aria-label="Generated interface preview"]').length,
          rect: rect ? { w: Math.round(rect.width), h: Math.round(rect.height) } : null,
          bodyTextStart: (document.body?.innerText ?? '').replace(/\\s+/g, ' ').slice(0, 200),
        };
      }),
      new Promise((_resolve, reject) => setTimeout(() => reject(new Error('probe-timeout-10s')), 10_000)),
    ]);
    const consoleHead = recorder.consoleErrors.slice(0, 3).join(' ; ').slice(0, 300);
    const pageErrorsHead = recorder.pageErrors.slice(0, 3).join(' ; ').slice(0, 300);
    const failedAssetsHead = recorder.failedAssets.slice(0, 6).join(' ; ').slice(0, 400);
    console.log(`::error::probe-before-genui ${JSON.stringify(probe)} console=[${consoleHead}] pageErrors=[${pageErrorsHead}] failedAssets=[${failedAssetsHead}]`);
  } catch (probeError) {
    console.log(`::error::probe-before-genui FAILED ${probeError instanceof Error ? probeError.message : String(probeError)}`);
  }
  await genuiPanel.scrollIntoViewIfNeeded();
  await genuiPanel.waitFor({ timeout: 20000 });
  await genuiPanel.getByRole('heading', { name: 'Available hotels in Kyoto', exact: true })
    .waitFor({ timeout: 20000 });
  steps.push('genui-hotel-visible');
  await fillText(
    genuiPanel.getByLabel('Check-in', { exact: true }),
    '2027-01-15',
    'genui-checkin-filled',
  );
  await fillText(
    genuiPanel.getByLabel('Check-out', { exact: true }),
    '2027-01-18',
    'genui-checkout-filled',
  );
  await act(
    genuiPanel.getByRole('button', { name: 'Check availability', exact: true }),
    'genui-submit',
  );
  await genuiPanel.getByRole('group', { name: 'Confirm submission', exact: true })
    .waitFor({ timeout: 15000 });
  await act(genuiPanel.getByRole('button', { name: 'Confirm', exact: true }), 'genui-confirm');
  const genuiLog = genuiPanel.getByRole('region', { name: 'Action log', exact: true });
  await genuiLog.waitFor({ timeout: 15000 });
  // Date segment entry differs by input variant; assert the typed year flows through.
  assert.match(await genuiLog.innerText(), /submit.*booking.*checkIn=\d{4}/s, 'action log records the confirmed submit');
  steps.push('genui-action-logged');
  const malformedToggle = genuiPanel.getByLabel(/malformed/i).first();
  if (variant === 'pointer') {
    await malformedToggle.click();
  } else {
    await malformedToggle.focus();
    await page.keyboard.press('Space');
  }
  steps.push('genui-malformed-enabled');
  await genuiPanel.getByText(/Generated interface unavailable/).waitFor({ timeout: 15000 });
  await genuiPanel.getByRole('heading', { name: 'Available hotels in Kyoto', exact: true })
    .waitFor({ state: 'detached', timeout: 15000 });
  steps.push('genui-malformed-fallback');
  if (variant === 'pointer') {
    await malformedToggle.click();
  } else {
    await malformedToggle.focus();
    await page.keyboard.press('Space');
  }
  await genuiPanel.getByRole('heading', { name: 'Available hotels in Kyoto', exact: true })
    .waitFor({ timeout: 15000 });
  steps.push('genui-restored');

  // Plan 03: prompt-to-agent creation + conversational edit, on a throwaway
  // hotel agent, before the template-create main journey below.
  const promptPanel = page.getByRole('region', { name: 'Start from a description', exact: true });
  await promptPanel.waitFor({ timeout: 20000 });
  // WS-03: a suggestion chip populates the composer without submitting.
  await act(promptPanel.getByRole('button', { name: 'Hotel Reservations', exact: true }), 'composer-suggestion-chip');
  const promptInput = page.getByLabel('Describe the agent you want', { exact: true });
  assert.match(await promptInput.inputValue(), /hotel/i, 'chip populated the composer prompt');
  steps.push('composer-chip-populated');
  if (variant === 'keyboard') {
    await promptInput.focus();
    await page.keyboard.press('Control+Enter');
    steps.push('composer-ctrl-enter-submit');
  } else {
    await act(promptPanel.getByRole('button', { name: 'Create agent', exact: true }), 'prompt-build-draft');
  }
  const promptPreview = page.getByRole('region', { name: 'Compiled draft preview', exact: true });
  await promptPreview.waitFor({ timeout: 20000 });
  await promptPreview.getByRole('heading', { name: 'Hotel booking', exact: true })
    .waitFor({ timeout: 20000 });
  await act(
    page.getByRole('button', { name: 'Create agent from this description' }),
    'prompt-create-agent',
  );
  await page.waitForURL(/\/studio\/[^/]+$/, { timeout: 20000 });
  const promptAgentId = page.url().split('/').pop() ?? '';
  assert.ok(promptAgentId, 'prompt-created editor URL carries the agent id');
  await page.getByRole('button', { name: 'Book hotel Tool step' }).waitFor({ timeout: 20000 });

  // Plan 06: record API requests so the streaming legs can assert the real
  // wire paths (compile stream + run-events tail) were used end to end.
  const apiRequests: string[] = [];
  page.on('request', (req) => {
    const pathname = new URL(req.url()).pathname;
    if (pathname.startsWith('/api/agents/')) apiRequests.push(`${req.method()} ${pathname}`);
  });

  await act(page.getByRole('button', { name: 'Describe a change' }), 'conversation-open');
  await fillText(
    page.getByLabel('Describe the change you want', { exact: true }),
    'add an approval step before Book hotel',
    'conversation-describe-change',
  );
  await act(page.getByRole('button', { name: 'Propose change' }), 'conversation-propose');
  const proposal = page.getByRole('region', { name: 'Proposed change preview', exact: true });
  await proposal.waitFor({ timeout: 20000 });
  assert.ok(
    apiRequests.includes('POST /api/agents/compile/stream'),
    'conversation compile streamed over POST /compile/stream',
  );
  steps.push('conversation-streamed');
  await act(page.getByRole('button', { name: 'Apply proposed change' }), 'conversation-apply');
  await page.getByRole('list', { name: 'Workflow outline' })
    .locator('.studio-node-label', { hasText: 'Approval' })
    .waitFor({ timeout: 20000 });
  steps.push('conversation-approval-visible');

  // Plan 03b (master annex A3): publish, create a profile, snapshot the
  // published version, pin it as release, then start a pinned run.
  await act(page.getByRole('button', { name: 'Publish version' }), 'profile-leg-open-publish');
  await page.getByRole('group', { name: 'Confirm publishing' }).waitFor({ timeout: 15000 });
  await act(page.getByRole('button', { name: 'Publish', exact: true }), 'profile-leg-publish');
  await page.getByText(/Version 1 published/).waitFor({ timeout: 15000 });

  const profiles = page.getByRole('region', { name: 'Profiles', exact: true });
  await profiles.waitFor({ timeout: 20000 });
  await fillText(
    profiles.getByLabel('New profile name', { exact: true }),
    'Booking flow',
    'profile-create-name',
  );
  await act(profiles.getByRole('button', { name: 'Create profile' }), 'profile-create');
  await profiles.getByText('Booking flow', { exact: true }).first().waitFor({ timeout: 20000 });

  const snapshotButton = profiles.getByRole('button', { name: 'Snapshot Booking flow' });
  await snapshotButton.waitFor({ timeout: 20000 });
  await act(snapshotButton, 'profile-snapshot');
  await profiles.locator('.studio-version-list li').first().waitFor({ timeout: 20000 });
  assert.match(
    await profiles.locator('.studio-version-list li').first().innerText(),
    /v1 · agent v1/,
    'profile version 1 binds published agent version 1',
  );
  steps.push('profile-version-visible');

  await profiles.getByLabel('Pin purpose', { exact: true }).selectOption('release');
  await act(profiles.getByRole('button', { name: 'Pin version' }), 'profile-pin-release');
  await profiles.getByText(/release · v1/).waitFor({ timeout: 20000 });

  const pinnedRunRegion = page.getByRole('region', { name: 'Run', exact: true });
  const profileVersionSelect = pinnedRunRegion.getByLabel('Profile version', { exact: true });
  await profileVersionSelect.waitFor({ timeout: 20000 });
  await profileVersionSelect.selectOption({ index: 1 });
  steps.push('profile-run-select-version');
  await act(page.getByRole('button', { name: 'Start run' }), 'profile-pinned-run-start');
  await page.getByRole('status', { name: /run status/i })
    .filter({ hasText: 'Waiting for approval' }).waitFor({ timeout: 25000 });
  steps.push('profile-pinned-run-waiting');
  assert.match(
    await profiles.locator('.studio-version-list li').first().innerText(),
    /digest [0-9a-f]{12}…/,
    'profile version row still shows its digest after the pinned run',
  );

  await act(page.getByRole('link', { name: 'Back to agents' }), 'prompt-leg-back-to-list');
  await page.waitForURL(/\/studio$/, { timeout: 20000 });

  // WS-03: creating the agent consumed the composer draft — no resume banner.
  const resumeBanner = page.getByText(/Continue creating this agent/);
  assert.equal(await resumeBanner.isVisible().catch(() => false), false, 'draft cleared after creation');
  steps.push('composer-draft-cleared-on-create');

  if (variant === 'keyboard') {
    // WS-03 continuity: type a draft, leave to an editor, come back, restore.
    await fillText(
      page.getByLabel('Describe the agent you want', { exact: true }),
      'Draft to restore after navigation, please conform',
      'composer-draft-type',
    );
    await page.waitForTimeout(600); // let the debounced autosave land
    await page.goto(`${baseUrl}/studio/${promptAgentId}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.goto(`${baseUrl}/studio`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.getByText(/Continue creating this agent/).waitFor({ timeout: 20000 });
    await act(page.getByRole('button', { name: 'Restore my description' }), 'composer-draft-restore');
    assert.match(
      await page.getByLabel('Describe the agent you want', { exact: true }).inputValue(),
      /Draft to restore after navigation/,
      'restored draft text after navigation',
    );
    steps.push('composer-draft-restored');
  }

  // Plan 04 connections leg (pointer + keyboard variants via act/fillText):
  // add a mock OAuth connection on studio home, connect it through the mock
  // provider bridge, then disconnect. Labels are variant-scoped because both
  // journeys share one harness database.
  const connectionsRegion = page.getByRole('region', { name: 'Connections', exact: true });
  await connectionsRegion.waitFor({ timeout: 20000 });
  // Run-unique suffix: pointer/keyboard/forced-colors journeys share one
  // harness DB, and forced-colors reuses the pointer variant label.
  const connLabel = `Browser Mock OAuth ${variant}-${Date.now().toString(36)}`;
  const connRow = connectionsRegion
    .locator('li')
    .filter({ has: page.getByText(connLabel, { exact: true }) });
  await fillText(
    connectionsRegion.getByLabel('Connection label', { exact: true }),
    connLabel,
    'connections-label',
  );
  await act(
    connectionsRegion.getByRole('button', { name: 'Add connection', exact: true }),
    'connections-add',
  );
  await connRow.waitFor({ timeout: 20000 });
  steps.push('connections-added');
  await connRow.getByText('Pending', { exact: true }).waitFor({ timeout: 20000 });
  steps.push('connections-pending');
  await act(
    connRow.getByRole('button', { name: `Connect ${connLabel}`, exact: true }),
    'connections-connect',
  );
  await connRow.getByText('Connected', { exact: true }).waitFor({ timeout: 20000 });
  steps.push('connections-connected');
  await act(
    connRow.getByRole('button', { name: `Disconnect ${connLabel}`, exact: true }),
    'connections-disconnect',
  );
  await connRow.getByText('Disconnected', { exact: true }).waitFor({ timeout: 20000 });
  steps.push('connections-disconnected');

  // Plan 05 knowledge leg: add + ingest a source from the studio-home
  // panel; the row must come back Ready (lexical chunks stored).
  const knowledgeRegion = page.getByRole('region', { name: 'Knowledge and memory', exact: true });
  await knowledgeRegion.waitFor({ timeout: 20000 });
  const sourceName = `Browser Handbook ${variant}-${journeyStamp}`;
  const sourceRow = knowledgeRegion
    .locator('li')
    .filter({ has: page.getByText(sourceName, { exact: true }) });
  await fillText(
    knowledgeRegion.getByLabel('Knowledge source name', { exact: true }),
    sourceName,
    'knowledge-source-name',
  );
  await fillText(
    knowledgeRegion.getByLabel('Document text', { exact: true }),
    'Passwords reset in account settings under Security. Refunds arrive within five days.',
    'knowledge-document-text',
  );
  await act(
    knowledgeRegion.getByRole('button', { name: 'Add knowledge source', exact: true }),
    'knowledge-add-ingest',
  );
  await sourceRow.waitFor({ timeout: 20000 });
  await sourceRow.getByText('Ready', { exact: true }).waitFor({ timeout: 20000 });
  steps.push('knowledge-source-ready');

  // Plan 05 evaluation leg: dataset + case + run against the seeded
  // pinned profile version; the computed pass rate renders in the panel.
  const evaluationRegion = page.getByRole('region', { name: 'Evaluation', exact: true });
  await evaluationRegion.waitFor({ timeout: 20000 });
  const agentSelect = evaluationRegion.getByLabel('Agent for evaluation', { exact: true });
  // Options are never "visible" to Playwright — attached is the right state.
  // The seeded agent landed after first mount; SWR revalidates on focus.
  await agentSelect.locator('option', { hasText: evalAgentName }).waitFor({ state: 'attached', timeout: 20000 }).catch(async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await agentSelect.locator('option', { hasText: evalAgentName }).waitFor({ state: 'attached', timeout: 20000 });
  });
  await agentSelect.selectOption({ label: evalAgentName });
  steps.push('evaluation-agent-selected');
  const datasetName = `Browser suite ${variant}-${journeyStamp}`;
  await fillText(
    evaluationRegion.getByLabel('Dataset name', { exact: true }),
    datasetName,
    'evaluation-dataset-name',
  );
  await act(
    evaluationRegion.getByRole('button', { name: 'Create dataset', exact: true }),
    'evaluation-create-dataset',
  );
  const caseNameInput = evaluationRegion.getByLabel('Case name', { exact: true });
  await caseNameInput.waitFor({ timeout: 20000 });
  steps.push('evaluation-dataset-created');
  await fillText(caseNameInput, 'password-reset', 'evaluation-case-name');
  await fillText(
    evaluationRegion.getByLabel('Case question', { exact: true }),
    'How do passwords reset?',
    'evaluation-case-question',
  );
  await act(
    evaluationRegion.getByRole('button', { name: 'Add case', exact: true }),
    'evaluation-add-case',
  );
  await evaluationRegion.getByText('password-reset', { exact: true }).waitFor({ timeout: 20000 });
  steps.push('evaluation-case-visible');
  await act(
    evaluationRegion.getByRole('button', { name: 'Run evaluation', exact: true }),
    'evaluation-run',
  );
  await evaluationRegion.getByText(/Pass rate: 100%/).waitFor({ timeout: 25000 });
  steps.push('evaluation-pass-rate');

  // WS-04 marketplace leg: debounced search, preview sheet, Esc close, clear.
  const templatesRegion = page.getByRole('region', { name: 'Agent templates', exact: true });
  await fillText(
    templatesRegion.getByLabel('Search templates', { exact: true }),
    'telemetry',
    'marketplace-search-telemetry',
  );
  // Wait until the debounced filter has actually removed the hotel card
  // (the telemetry card is visible both before and after filtering).
  await templatesRegion
    .getByRole('button', { name: 'Create agent from template Hotel booking', exact: true })
    .waitFor({ state: 'hidden', timeout: 20000 });
  await templatesRegion
    .getByRole('button', { name: 'Create agent from template Device telemetry', exact: true })
    .waitFor({ timeout: 20000 });
  steps.push('marketplace-debounced-filter');
  await act(
    templatesRegion.getByRole('button', { name: 'Preview Device telemetry template', exact: true }),
    'marketplace-open-preview',
  );
  const previewDialog = page.getByRole('dialog', { name: 'Device telemetry', exact: true });
  await previewDialog.waitFor({ timeout: 20000 });
  await previewDialog.getByText(/Mock tool — simulation only/).first().waitFor({ timeout: 20000 });
  steps.push('marketplace-preview-visible');
  await page.keyboard.press('Escape');
  await previewDialog.waitFor({ state: 'hidden', timeout: 20000 });
  steps.push('marketplace-preview-esc-close');
  // Clear via keyboard: typing an empty string would never fire input events
  // on the controlled search field (keyboard variant).
  const searchInput = templatesRegion.getByLabel('Search templates', { exact: true });
  await searchInput.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  steps.push('marketplace-clear-search');
  await templatesRegion
    .getByRole('button', { name: 'Create agent from template Hotel booking', exact: true })
    .waitFor({ timeout: 20000 });
  steps.push('marketplace-search-cleared');

  const create = page.getByRole('button', { name: 'Create agent from template Hotel booking' });
  await create.waitFor({ timeout: 20000 });
  await act(create, 'create-from-template');

  await page.waitForURL(/\/studio\/[^/]+$/, { timeout: 20000 });
  const agentId = page.url().split('/').pop() ?? '';
  assert.ok(agentId, 'editor URL carries the agent id');

  const row = page.getByRole('button', { name: 'Book hotel Tool step' });
  await row.waitFor({ timeout: 20000 });
  await act(row, 'select-book-node');

  const label = page.getByLabel('Label', { exact: true });
  await label.waitFor({ timeout: 20000 });
  if (variant === 'pointer') {
    await label.fill('Book Kyoto hotel');
  } else {
    await label.focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Book Kyoto hotel');
  }
  steps.push('edit-label');
  const saveStatus = page.getByRole('status', { name: /save status/i });
  await saveStatus.filter({ hasText: 'Saving' }).waitFor({ timeout: 15000 });
  await saveStatus.filter({ hasText: 'Saved' }).waitFor({ timeout: 15000 });

  // Slice C (OFFLINE gate): full offline reconciliation journey. The API is
  // made unreachable for writes (the harness fails PUTs with 503 — a
  // socket-level offline context would also block the document reload this
  // leg needs, and exercises no additional client logic beyond this).
  // Edit → autosave fails with a Retry affordance → full page reload → the
  // local draft is reapplied and the failure re-surfaces → connectivity
  // returns but the server revision moved meanwhile → Retry collides (409)
  // → the conflict UI resolves onto the server with the offline edit intact.
  if (includeOffline) {
    setAgentPutFailures(true);
    steps.push('offline-engaged');

    await fillText(label, 'Book Kyoto hotel (offline edit)', 'offline-edit');
    await page.getByRole('button', { name: 'Retry save', exact: true }).waitFor({ timeout: 20000 });
    steps.push('offline-save-failed');

    const draftRetained = await page.evaluate(() => {
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (key?.includes('agentDraft') && (localStorage.getItem(key) ?? '').includes('offline edit')) {
          return true;
        }
      }
      return false;
    });
    assert.ok(draftRetained, 'offline draft persisted in localStorage');
    steps.push('offline-draft-stored');

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    // The remounted editor reapplies the stored draft (visible in the
    // outline) and its save re-fails against the still-unreachable API.
    await page.getByRole('button', { name: /offline edit\) Tool step/ }).waitFor({ timeout: 20000 });
    await page.getByRole('button', { name: 'Retry save', exact: true }).waitFor({ timeout: 20000 });
    steps.push('offline-reload-retained');

    setAgentPutFailures(false);
    await client.query('UPDATE agents SET revision = revision + 1 WHERE id = $1', [agentId]);
    steps.push('online-server-revision-bumped');

    await act(page.getByRole('button', { name: 'Retry save', exact: true }), 'offline-retry');
    const saveMine = page.getByRole('button', { name: 'Save my version', exact: true });
    await saveMine.waitFor({ timeout: 20000 });
    steps.push('offline-conflict-surfaced');

    await act(saveMine, 'offline-overwrite');
    await saveStatus.filter({ hasText: 'Saved' }).waitFor({ timeout: 20000 });
    steps.push('offline-overwritten-saved');

    const serverAgent = await (await fetch(`${baseUrl}/api/agents/${agentId}`)).json() as {
      agent?: { manifest?: { workflow?: { nodes?: Array<{ label?: string }> } } };
    };
    const bookNode = serverAgent.agent?.manifest?.workflow?.nodes
      ?.find((node) => node.label?.startsWith('Book Kyoto hotel'));
    assert.equal(bookNode?.label, 'Book Kyoto hotel (offline edit)', 'server carries the offline edit after reconciliation');
    steps.push('offline-server-verified');
  }

  // Plan 02: direct canvas editing. Drag the renamed step on the canvas,
  // connect Search -> Book by port (already connected in the template, so
  // publish stays valid), switch views, and drive the palette by keyboard.
  const graph = page.getByRole('group', { name: /workflow graph/i });
  const canvasBook = graph.locator('.studio-canvas-node-button').filter({ hasText: 'Book Kyoto hotel' });
  await canvasBook.waitFor({ timeout: 20000 });
  const bookBox = await canvasBook.boundingBox();
  assert.ok(bookBox, 'canvas book node has a bounding box');
  await page.mouse.move(bookBox.x + bookBox.width / 2, bookBox.y + bookBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(bookBox.x + bookBox.width / 2 + 32, bookBox.y + bookBox.height / 2 + 16, { steps: 8 });
  await page.mouse.up();
  steps.push('drag-canvas-node');

  const searchPort = page.getByRole('button', { name: 'Connect from Search hotels next port' });
  await searchPort.waitFor({ timeout: 20000 });
  if (variant === 'pointer') {
    const portBox = await searchPort.boundingBox();
    const targetBox = await canvasBook.boundingBox();
    assert.ok(portBox && targetBox, 'port and target have bounding boxes');
    await page.mouse.move(portBox.x + portBox.width / 2, portBox.y + portBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 10 });
    await page.mouse.up();
    steps.push('drag-port-connect');
  } else {
    await act(searchPort, 'focus-search-port');
    await act(canvasBook, 'connect-search-to-book-by-keyboard');
  }

  // Assert the drags' autosave now, while its 700 ms debounce is still
  // open. After the palette detour below, the save may already have
  // completed and 'Saving' would be unobservable — WebKit lost that
  // race twice (15 s timeouts with the journey otherwise healthy).
  await saveStatus.filter({ hasText: 'Saving' }).waitFor({ timeout: 15000 });
  await saveStatus.filter({ hasText: 'Saved' }).waitFor({ timeout: 15000 });

  await act(page.getByRole('button', { name: 'Mind map', exact: true }), 'show-mind-map');
  await page.getByRole('region', { name: 'Mind map', exact: true }).waitFor({ timeout: 15000 });
  await page.keyboard.press('Control+k');
  const paletteInput = page.getByLabel('Search commands');
  await paletteInput.waitFor({ timeout: 15000 });
  await paletteInput.fill('show tree view');
  await page.keyboard.press('Enter');
  await page.getByRole('region', { name: 'Workflow tree', exact: true }).waitFor({ timeout: 15000 });
  steps.push('palette-switch-to-tree');
  await act(page.getByRole('button', { name: 'Canvas', exact: true }), 'show-canvas');

  const runRegion = page.getByRole('region', { name: 'Run', exact: true });
  assert.equal(await runRegion.getByLabel('City').inputValue(), 'Kyoto', 'city prefilled from template sample');
  assert.equal(await runRegion.getByLabel('Guest').inputValue(), 'Ashif Ahmed', 'guest prefilled from template sample');
  steps.push('template-inputs-prefilled');

  await act(page.getByRole('button', { name: 'Publish version' }), 'open-publish');
  await page.getByRole('group', { name: 'Confirm publishing' }).waitFor({ timeout: 15000 });
  await act(page.getByRole('button', { name: 'Publish', exact: true }), 'confirm-publish');
  await page.getByText(/Version 1 published/).waitFor({ timeout: 15000 });

  // Plan 08: deployment leg — create a simulated widget plan, approve it,
  // apply it, and assert the release becomes Active (VERIFY gate: never
  // Active without its own verification step succeeding).
  const deployPanel = page.getByRole('region', { name: 'Deployments' });
  const createPlanButton = deployPanel.getByRole('button', { name: 'Create deployment plan' });
  await createPlanButton.waitFor({ timeout: 15000 });
  await waitEnabled(createPlanButton, 'Create deployment plan');
  await act(createPlanButton, 'deploy-create-plan');
  const approvePlanButton = deployPanel.getByRole('button', { name: 'Approve plan' });
  await approvePlanButton.waitFor({ timeout: 15000 });
  await waitEnabled(approvePlanButton, 'Approve plan');
  steps.push('deploy-plan-created');
  await act(approvePlanButton, 'deploy-approve');
  const applyDeploymentButton = deployPanel.getByRole('button', { name: 'Apply deployment' });
  await applyDeploymentButton.waitFor({ timeout: 15000 });
  await waitEnabled(applyDeploymentButton, 'Apply deployment');
  await act(applyDeploymentButton, 'deploy-apply');
  await deployPanel.getByText('Active', { exact: true }).waitFor({ timeout: 15000 });
  steps.push('deploy-active');

  // Plan 09: observability leg — the panel renders ledger-derived
  // metrics and alert evaluation runs without error.
  const observabilityPanel = page.getByRole('region', { name: 'Observability' });
  await observabilityPanel.getByText('Runs sampled').waitFor({ timeout: 15000 });
  steps.push('observability-metrics-visible');
  const evaluateAlertsButton = observabilityPanel.getByRole('button', { name: 'Evaluate alerts' });
  await evaluateAlertsButton.waitFor({ timeout: 15000 });
  await act(evaluateAlertsButton, 'observability-evaluate-alerts');
  await observabilityPanel.getByText(/Alert evaluation/).waitFor({ timeout: 15000 });
  steps.push('observability-alerts-evaluated');

  // Plan 06: arm the tail expectation before starting the run so the
  // events/stream request is caught whenever the active-run effect fires.
  const tailRequest = page.waitForRequest(
    (req) => new URL(req.url()).pathname.endsWith('/events/stream'),
    { timeout: 25000 },
  );
  await act(page.getByRole('button', { name: 'Start run' }), 'start-run');
  const runStatus = page.getByRole('status', { name: /run status/i });
  await runStatus.filter({ hasText: 'Waiting for approval' }).waitFor({ timeout: 25000 });
  await tailRequest;
  steps.push('run-tail-streamed');
  await page.getByRole('heading', { name: 'Book hotel' }).waitFor({ timeout: 15000 });

  await act(page.getByRole('button', { name: 'Approve' }), 'approve-booking');
  await runStatus.filter({ hasText: 'Succeeded' }).waitFor({ timeout: 25000 });
  await page.getByText(/Booked:/).first().waitFor({ timeout: 15000 });


  // Plan 02 themes: dark applies token remapping on the editor root, then
  // back to light so screenshots render in the default appearance.
  const themeSelect = page.getByLabel('Studio theme');
  await themeSelect.waitFor({ timeout: 20000 });
  await themeSelect.selectOption('dark');
  await page.waitForFunction(
    () => document.querySelector('.studio-editor')?.getAttribute('data-studio-theme') === 'dark',
    undefined,
    { timeout: 15000 },
  );
  steps.push('dark-theme');
  await themeSelect.selectOption('light');
  await page.waitForFunction(
    () => document.querySelector('.studio-editor')?.getAttribute('data-studio-theme') === 'light',
    undefined,
    { timeout: 15000 },
  );
  steps.push('light-theme');

  return { steps, agentId };
}

async function runBrowserVariant(
  browser: Browser,
  baseUrl: string,
  client: PGlite,
  name: string,
  variant: Variant,
  forcedColors: boolean,
  setAgentPutFailures: (enabled: boolean) => void,
): Promise<JourneyReport> {
  const report: JourneyReport = {
    name, ok: false, steps: [], consoleErrors: [], cspViolations: [], pageErrors: [],
  };
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    ...(forcedColors ? { forcedColors: 'active' as const } : {}),
  });
  // Hoisted so the failure diagnostic in catch can snapshot state; the
  // previous try-scoped declarations made every catch-time recorder
  // access a ReferenceError, silently swallowed by the inner catch.
  let page: Page | undefined;
  let recorder: Recorder | undefined;
  try {
    page = await context.newPage();
    // Diagnostic: name whoever creates <style> elements (WebKit CSP
    // refusal carries no source). Runs before page scripts on every
    // navigation, including the offline leg's reload. createElement
    // patch alone captured nothing — the element arrives via parsing
    // (innerHTML/SVG) and may be transient — so also observe DOM
    // insertions, including future shadow roots, and log content.
    // String payload, not a function: esbuild keepNames wraps named
    // function expressions in a __name helper that does not exist in
    // the page realm (ReferenceError: Can't find variable: __name).
    await page.addInitScript(`
      (() => {
        const describe = (style, where) => {
          const text = (style.textContent || '').replace(/\\s+/g, ' ').slice(0, 160);
          const cls = typeof style.className === 'string' ? style.className : '';
          console.log('__STYLE_ADDED__ where=' + where + ' ns=' + style.namespaceURI + ' tag=' + style.tagName + ' id=' + style.id + ' class=' + cls + ' :: ' + text);
        };
        const parentDesc = (target) => {
          if (!target) return 'none';
          if (target.nodeName === '#document-fragment') return 'SHADOW host=' + (target.host ? target.host.tagName + '.' + (typeof target.host.className === 'string' ? target.host.className : '') : '?');
          const el = target;
          return (el.tagName || '?') + '.' + (typeof el.className === 'string' ? el.className : '');
        };
        const stackHead = () => ((new Error()).stack || '').split('\\n').slice(3, 8).join(' <- ');
        const observer = new MutationObserver((mutations) => {
          for (const mutation of mutations) {
            if (mutation.type === 'characterData') {
              const parent = mutation.target.parentNode;
              if (parent && parent.tagName && parent.tagName.toLowerCase() === 'style') {
                console.log('__STYLE_TEXT__ ' + (parent.textContent || '').replace(/\\s+/g, ' ').slice(0, 160));
              }
              continue;
            }
            if (mutation.target && mutation.target.tagName && mutation.target.tagName.toLowerCase() === 'style' && mutation.addedNodes.length > 0) {
              console.log('__STYLE_TEXT__ ' + (mutation.target.textContent || '').replace(/\\s+/g, ' ').slice(0, 160));
            }
            for (const node of mutation.addedNodes) {
              if (node.nodeType !== 1) continue;
              const element = node;
              const where = parentDesc(mutation.target);
              if (element.tagName.toLowerCase() === 'style') describe(element, where);
              if (element.querySelectorAll) element.querySelectorAll('style').forEach((s) => describe(s, where));
            }
          }
        });
        observer.observe(document, { childList: true, subtree: true, characterData: true });
        const originalAttach = Element.prototype.attachShadow;
        Element.prototype.attachShadow = function (options) {
          const root = originalAttach.call(this, options);
          observer.observe(root, { childList: true, subtree: true, characterData: true });
          return root;
        };
        const originalAppend = Node.prototype.appendChild;
        Node.prototype.appendChild = function (node) {
          if (node && node.nodeType === 1 && node.tagName && node.tagName.toLowerCase() === 'style') {
            console.log('__STYLE_APPEND__ ' + stackHead());
          }
          return originalAppend.call(this, node);
        };
        const originalInsert = Node.prototype.insertBefore;
        Node.prototype.insertBefore = function (node, child) {
          if (node && node.nodeType === 1 && node.tagName && node.tagName.toLowerCase() === 'style') {
            console.log('__STYLE_APPEND__ insertBefore ' + stackHead());
          }
          return originalInsert.call(this, node, child);
        };
        const mentionsStyle = (node) => node && node.nodeType === 1 && node.tagName && node.tagName.toLowerCase() === 'style';
        // WebKit does not expose ParentNode/ChildNode globals; its
        // append/prepend/before/after/replaceWith live on Element
        // (and DocumentFragment/Document). Patch per-prototype with
        // existence guards instead of referencing those globals.
        const patchParentMethods = (proto, label) => {
          if (!proto) return;
          if (typeof proto.append === 'function') {
            const originalAppendAll = proto.append;
            proto.append = function (...nodes) {
              if (nodes.some(mentionsStyle)) console.log('__STYLE_APPEND__ ' + label + '.append ' + stackHead());
              return originalAppendAll.apply(this, nodes);
            };
          }
          if (typeof proto.prepend === 'function') {
            const originalPrepend = proto.prepend;
            proto.prepend = function (...nodes) {
              if (nodes.some(mentionsStyle)) console.log('__STYLE_APPEND__ ' + label + '.prepend ' + stackHead());
              return originalPrepend.apply(this, nodes);
            };
          }
          if (typeof proto.replaceChildren === 'function') {
            const originalReplaceChildren = proto.replaceChildren;
            proto.replaceChildren = function (...nodes) {
              if (nodes.some(mentionsStyle)) console.log('__STYLE_APPEND__ ' + label + '.replaceChildren ' + stackHead());
              return originalReplaceChildren.apply(this, nodes);
            };
          }
        };
        patchParentMethods(Element.prototype, 'Element');
        patchParentMethods(Document.prototype, 'Document');
        if (typeof DocumentFragment !== 'undefined') patchParentMethods(DocumentFragment.prototype, 'DocumentFragment');
        const patchChildMethods = (proto, label) => {
          if (!proto) return;
          if (typeof proto.before === 'function') {
            const originalBefore = proto.before;
            proto.before = function (...nodes) {
              if (nodes.some(mentionsStyle)) console.log('__STYLE_APPEND__ ' + label + '.before ' + stackHead());
              return originalBefore.apply(this, nodes);
            };
          }
          if (typeof proto.after === 'function') {
            const originalAfter = proto.after;
            proto.after = function (...nodes) {
              if (nodes.some(mentionsStyle)) console.log('__STYLE_APPEND__ ' + label + '.after ' + stackHead());
              return originalAfter.apply(this, nodes);
            };
          }
          if (typeof proto.replaceWith === 'function') {
            const originalReplaceWith = proto.replaceWith;
            proto.replaceWith = function (...nodes) {
              if (nodes.some(mentionsStyle)) console.log('__STYLE_APPEND__ ' + label + '.replaceWith ' + stackHead());
              return originalReplaceWith.apply(this, nodes);
            };
          }
        };
        patchChildMethods(Element.prototype, 'Element');
        patchChildMethods(CharacterData.prototype, 'CharacterData');
        const originalInsertHTML = Element.prototype.insertAdjacentHTML;
        Element.prototype.insertAdjacentHTML = function (position, html) {
          if (typeof html === 'string' && html.toLowerCase().includes('<style')) {
            console.log('__STYLE_APPEND__ insertAdjacentHTML ' + html.replace(/\s+/g, ' ').slice(0, 120) + ' :: ' + stackHead());
          }
          return originalInsertHTML.call(this, position, html);
        };
        const htmlDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
        if (htmlDescriptor && htmlDescriptor.set) {
          const originalSet = htmlDescriptor.set;
          Object.defineProperty(Element.prototype, 'innerHTML', {
            configurable: true,
            enumerable: htmlDescriptor.enumerable,
            get: htmlDescriptor.get,
            set(value) {
              if (typeof value === 'string' && value.toLowerCase().includes('<style')) {
                console.log('__STYLE_APPEND__ innerHTML ' + value.replace(/\s+/g, ' ').slice(0, 120) + ' :: ' + stackHead());
              }
              return originalSet.call(this, value);
            },
          });
        }
        const originalCreateNS = Document.prototype.createElementNS;
        Document.prototype.createElementNS = function (ns, tagName, options) {
          const element = originalCreateNS.call(this, ns, tagName, options);
          if (typeof tagName === 'string' && tagName.toLowerCase() === 'style') {
            console.log('__STYLE_CREATED__ NS ' + stackHead());
          }
          return element;
        };
        const patch = (label, fn) => { try { fn(); } catch (e) { console.log('__PATCH_FAIL__ ' + label + ' ' + e); } };
        patch('replaceChild', () => {
          const originalReplace = Node.prototype.replaceChild;
          Node.prototype.replaceChild = function (node, child) {
            if (mentionsStyle(node)) console.log('__STYLE_APPEND__ replaceChild ' + stackHead());
            return originalReplace.call(this, node, child);
          };
        });
        patch('replaceChildren', () => {}); // superseded by per-prototype patches above

        patch('childnode', () => {}); // superseded by per-prototype patches above

        patch('contextualFragment', () => {
          const originalFragment = Range.prototype.createContextualFragment;
          Range.prototype.createContextualFragment = function (html) {
            if (typeof html === 'string' && html.toLowerCase().includes('<style')) {
              console.log('__STYLE_APPEND__ createContextualFragment ' + html.replace(/\s+/g, ' ').slice(0, 120) + ' :: ' + stackHead());
            }
            return originalFragment.call(this, html);
          };
        });
        patch('domparser', () => {
          const originalParse = DOMParser.prototype.parseFromString;
          DOMParser.prototype.parseFromString = function (source, type) {
            if (typeof source === 'string' && source.toLowerCase().includes('<style')) {
              console.log('__STYLE_APPEND__ DOMParser ' + source.replace(/\s+/g, ' ').slice(0, 120) + ' :: ' + stackHead());
            }
            return originalParse.call(this, source, type);
          };
        });
        patch('document.write', () => {
          const originalWrite = Document.prototype.write;
          Document.prototype.write = function (...args) {
            const joined = args.join('');
            if (joined.toLowerCase().includes('<style')) {
              console.log('__STYLE_APPEND__ document.write ' + joined.replace(/\s+/g, ' ').slice(0, 120) + ' :: ' + stackHead());
            }
            return originalWrite.apply(this, args);
          };
        });
        patch('insertAdjacentElement', () => {
          const original = Element.prototype.insertAdjacentElement;
          Element.prototype.insertAdjacentElement = function (position, element) {
            if (mentionsStyle(element)) console.log('__STYLE_APPEND__ insertAdjacentElement ' + stackHead());
            return original.call(this, position, element);
          };
        });
        patch('insertNode', () => {
          const original = Range.prototype.insertNode;
          Range.prototype.insertNode = function (node) {
            if (mentionsStyle(node)) console.log('__STYLE_APPEND__ Range.insertNode ' + stackHead());
            return original.call(this, node);
          };
        });
        patch('outerHTML', () => {
          const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'outerHTML');
          if (descriptor && descriptor.set) {
            const originalSet = descriptor.set;
            Object.defineProperty(Element.prototype, 'outerHTML', {
              configurable: true,
              enumerable: descriptor.enumerable,
              get: descriptor.get,
              set(value) {
                if (typeof value === 'string' && value.toLowerCase().includes('<style')) {
                  console.log('__STYLE_APPEND__ outerHTML ' + value.replace(/\s+/g, ' ').slice(0, 120) + ' :: ' + stackHead());
                }
                return originalSet.call(this, value);
              },
            });
          }
        });
        console.log('__PATCHED__ all insertion APIs patched');
        const original = Document.prototype.createElement;
        Document.prototype.createElement = function (tagName, options) {
          const element = original.call(this, tagName, options);
          if (typeof tagName === 'string' && tagName.toLowerCase() === 'style') {
            console.log('__STYLE_CREATED__ ' + stackHead());
          }
          return element;
        };
      })();
    `);
    recorder = attachRecorder(page);
    report.consoleErrors = recorder.consoleErrors;
    report.cspViolations = recorder.cspViolations;
    report.pageErrors = recorder.pageErrors;
    const { steps, agentId } = await browserJourney(page, baseUrl, variant, client, !forcedColors, recorder, setAgentPutFailures);
    report.steps = steps;

    const runsResponse = await fetch(`${baseUrl}/api/agents/${agentId}/runs`);
    const runsBody = await runsResponse.json() as { runs: { id: string; startedAt: string }[] };
    const latest = runsBody.runs.reduce((best, entry) => (entry.startedAt > best.startedAt ? entry : best));
    report.runId = latest.id;
    report.hotelBookRows = await hotelBookRows(client, latest.id);
    assert.equal(report.hotelBookRows, 1, `exactly one hotel.book row for run ${latest.id}`);

    const shotName = `${name}.png`;
    await page.screenshot({ path: path.join(output, shotName), fullPage: true, animations: 'disabled', timeout: 20000 });
    report.screenshot = shotName;

    report.agentsApiWriteFailures = recorder.agentsApiWriteFailures.length;
    if (steps.includes('offline-engaged')) {
      // Chromium logs the designed 503/503/409 resource failures (bucketed
      // above); Firefox/WebKit do not surface fulfilled HTTP errors as
      // console messages, so there the leg's own UI steps (Retry banner,
      // draft retention, conflict surface — all asserted in-leg) are the
      // proof and the zero-console-errors assert below stays exact.
      if (browser.browserType().name() === 'chromium') {
        assert.ok(
          recorder.agentsApiWriteFailures.length >= 3,
          `offline leg should visibly fail its writes (503/503/409), saw ${recorder.agentsApiWriteFailures.length}`,
        );
      }
    } else {
      assert.deepEqual(
        recorder.agentsApiWriteFailures, [],
        'unexpected agents API write failures logged to console',
      );
    }
    assert.deepEqual(recorder.pageErrors, [], `page errors: ${recorder.pageErrors.join(' | ')}`);
    assert.deepEqual(recorder.cspViolations, [], `CSP violations: ${recorder.cspViolations.join(' | ')}`);
    assert.deepEqual(recorder.consoleErrors, [], `console errors: ${recorder.consoleErrors.join(' | ')}`);
    report.ok = true;
    pass(`${name} journey (${steps.join(' → ')})`);
  } catch (error) {
    report.error = error instanceof Error ? error.message : String(error);
    // Browser-specific divergences (e.g. WebKit) are diagnosable only from
    // CI annotations in this environment, so snapshot the page state and
    // the recorder into the failure message itself.
    const styleCreationsHead = (recorder?.styleCreations ?? []).slice(0, 14).join(' ; ').slice(0, 2400);
    let diagnostic = ` | url=${page?.url() ?? 'no-page'} styleCreations=[${styleCreationsHead}]`;
    try {
      const html = await Promise.race([
        page.evaluate(() => document.documentElement.outerHTML.slice(0, 500)),
        new Promise((_resolve, reject) => setTimeout(() => reject(new Error('content-probe-timeout-10s')), 10_000)),
      ]) as string;
      const styleInfo = await Promise.race([
        page.evaluate(() => {
          const heads = [...document.querySelectorAll('style')].slice(0, 5)
            .map((s) => (s.textContent ?? '').replace(/\\s+/g, ' ').slice(0, 80));
          // Depth-1 only (Material hosts live in the document tree): a
          // recursive shadow walk busy-looped this page on WebKit and
          // hung context.close() — the race above cannot cancel page JS.
          let shadowStyles = 0;
          const shadowHeads: string[] = [];
          document.querySelectorAll('*').forEach((el) => {
            const sr = (el as Element).shadowRoot;
            if (!sr) return;
            sr.querySelectorAll('style').forEach((s) => {
              shadowStyles += 1;
              if (shadowHeads.length < 3) shadowHeads.push((s.textContent ?? '').replace(/\\s+/g, ' ').slice(0, 80));
            });
          });
          return { heads, shadowStyles, shadowHeads };
        }),
        new Promise((_resolve, reject) => setTimeout(() => reject(new Error('style-probe-timeout-10s')), 10_000)),
      ]) as { heads: string[]; shadowStyles: number; shadowHeads: string[] };
      const consoleHead = recorder.consoleErrors.slice(0, 3).join(' ; ').slice(0, 300);
      const pageErrorsHead = recorder.pageErrors.slice(0, 3).join(' ; ').slice(0, 300);
      const failedAssetsHead = recorder.failedAssets.slice(0, 6).join(' ; ').slice(0, 400);
      diagnostic = ` | url=${page.url()} console=[${consoleHead}] pageErrors=[${pageErrorsHead}] failedAssets=[${failedAssetsHead}] styleCreations=[${styleCreationsHead}] styles=${JSON.stringify(styleInfo)} html=${html.replace(/\\s+/g, ' ')}`;
    } catch {
      // Page availability is best-effort in a failure already being reported.
    }
    fail(`${name} journey: ${report.error}${diagnostic}`);
  } finally {
    await context.close();
  }
  return report;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  await mkdir(output, { recursive: true });
  const report: Record<string, unknown> = {
    generatedAt: new Date().toISOString(),
    journeys: [] as JourneyReport[],
    apiJourney: null,
    rollback: null,
  };

  const builtClient = existsSync(path.join(clientRoot, 'index.html'));
  if (!builtClient) {
    blocked.push(`Built client missing at ${clientRoot} — run \`npm run build\` first.`);
  }

  // API journey against a fresh in-memory database.
  const apiDb = await createTestDb();
  const apiHarness = await startHarness(apiDb.db, true);
  try {
    const { runId } = await apiJourney(apiHarness.baseUrl, apiDb.client);
    report.apiJourney = { ok: true, runId };
    pass(`API journey create → edit → publish → run → approve → succeeded (run ${runId}, one hotel.book row)`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.apiJourney = { ok: false, error: message };
    fail(`API journey: ${message}`);
  } finally {
    await apiHarness.close();
    await apiDb.close();
  }

  // Rollback rehearsal over a persistent data directory.
  try {
    const rollback = await rollbackRehearsal();
    report.rollback = { ok: true, ...rollback };
    pass(`rollback rehearsal over persistent data (agent ${rollback.agentId}, ${rollback.elapsedMs} ms)`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.rollback = { ok: false, error: message };
    fail(`rollback rehearsal: ${message}`);
  }

  // Browser journeys (pointer, keyboard, forced-colors).
  if (!builtClient) {
    blocked.push('Browser journeys skipped: built client missing.');
  } else {
    // Slice D (BROWSER gate): STUDIO_BROWSER picks the engine; unset keeps
    // the historical Chromium behavior of the existing CI job. Unknown
    // values fall back to Chromium with a visible blocked note.
    const launchers = { chromium, firefox, webkit };
    const requestedEngine = process.env.STUDIO_BROWSER ?? '';
    const engine = (requestedEngine in launchers ? requestedEngine : 'chromium') as keyof typeof launchers;
    if (requestedEngine && requestedEngine !== engine) {
      blocked.push(`Unknown STUDIO_BROWSER "${requestedEngine}"; falling back to chromium.`);
    }
    let browser: Browser | null = null;
    try {
      const executablePath = process.env.BROWSER_AUDIT_EXECUTABLE || process.env.STUDIO_AUDIT_EXECUTABLE;
      browser = await launchers[engine].launch({
        ...(executablePath ? { executablePath } : {}),
        headless: true,
        args: executablePath ? ['--no-sandbox', '--disable-dev-shm-usage'] : [],
      });
    } catch (error) {
      blocked.push(`${engine} unavailable: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (browser) {
      try {
        console.log(`Studio browser audit ${engine}: ${browser.version()}`);
        const browserDb = await createTestDb();
        const harness = await startHarness(browserDb.db, true);
        const journeys: JourneyReport[] = [];
        try {
          journeys.push(await runBrowserVariant(browser, harness.baseUrl, browserDb.client, 'journey-pointer', 'pointer', false, harness.setAgentPutFailures));
          journeys.push(await runBrowserVariant(browser, harness.baseUrl, browserDb.client, 'journey-keyboard', 'keyboard', false, harness.setAgentPutFailures));
          // Forced-colors emulation is unsupported in WebKit — skip that one
          // variant there, visibly (blocked), rather than failing the leg.
          if (engine === 'webkit') {
            blocked.push('Forced-colors variant skipped on WebKit (emulation unsupported).');
          } else {
            journeys.push(await runBrowserVariant(browser, harness.baseUrl, browserDb.client, 'journey-forced-colors', 'pointer', true, harness.setAgentPutFailures));
          }
        } finally {
          await harness.close();
          await browserDb.close();
        }
        report.journeys = journeys;
        for (const journey of journeys) {
          if (!journey.ok && !failures.some((entry) => entry.startsWith(`${journey.name} journey:`))) {
            fail(`${journey.name} journey did not complete.`);
          }
        }
      } catch (error) {
        // An unexpected throw here (harness/DB/browser infra) must surface
        // as evidence — a blocked note plus a failure — not as a silent
        // process death that skips the report write entirely.
        const message = error instanceof Error ? error.message : String(error);
        blocked.push(`${engine} journeys crashed before completing: ${message}`);
        fail(`${engine} journeys crashed: ${message}`);
      } finally {
        await browser.close();
      }
    }
  }

  report.generatedAt = new Date().toISOString();
  report.failures = failures;
  report.blocked = blocked;
  report.ok = failures.length === 0 && blocked.length === 0;
  await writeFile(path.join(output, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nStudio browser audit: ${failures.length} failure(s), ${blocked.length} blocked phase(s). Report: ${path.relative(root, path.join(output, 'report.json'))}`);
  for (const entry of blocked) {
    console.log(`  [BLOCKED] ${entry}`);
    console.log(`::error::Blocked: ${entry.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
  }
  if (failures.length || blocked.length) process.exitCode = 1;
}

// Async escapes (unhandled EventEmitter 'error', floating rejections)
// bypass every try/catch in main() and kill the process with neither a
// report nor an annotation — the observed WebKit CI death. Convert them
// to the same crash evidence synchronously before exiting.
function crashEvidence(kind: string, error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error && error.stack ? error.stack.split('\\n').slice(0, 6).join('\n') : message;
  console.error(`[audit ${kind}]`, error);
  try {
    mkdirSync(output, { recursive: true });
    writeFileSync(
      path.join(output, 'report.json'),
      `${JSON.stringify({ crashed: true, kind, error: message, stack, generatedAt: new Date().toISOString() }, null, 2)}\n`,
    );
  } catch {
    // Best-effort evidence write; the failure annotation below still lands.
  }
  fail(`audit crashed (${kind}): ${message}`);
  process.exit(1);
}
process.on('uncaughtException', (error) => crashEvidence('uncaughtException', error));
process.on('unhandledRejection', (reason) => crashEvidence('unhandledRejection', reason));

try {
  await main();
} catch (error) {
  // Last-resort evidence: an unexpected throw outside the guarded sections
  // (harness/DB setup) must still leave a report artifact and a failure
  // annotation — never a silent death with neither (observed on the
  // WebKit CI job: exit 1, no annotations, no artifact).
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error && error.stack ? error.stack.split('\\n').slice(0, 6).join('\n') : message;
  try {
    await mkdir(output, { recursive: true });
    await writeFile(
      path.join(output, 'report.json'),
      `${JSON.stringify({ crashed: true, error: message, stack, generatedAt: new Date().toISOString() }, null, 2)}\n`,
    );
  } catch {
    // Best-effort evidence write; the failure annotation below still lands.
  }
  fail(`audit crashed before completing: ${message}`);
  console.error(error);
  process.exitCode = 1;
}
