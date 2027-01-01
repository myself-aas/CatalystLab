// @ts-nocheck — operational harness, intentionally loose-typed like other scripts.
/**
 * Local in-process load smoke (checklist item 316, executable subset).
 *
 * Boots the agents router on an ephemeral port against an in-memory
 * PGlite database (the same harness the server test suites use) and
 * drives read load, revision-chasing edits, run submissions, fault
 * probes, a small spike ramp, and a short soak — printing one JSON
 * summary to stdout.
 *
 * Honest scope: this is NOT the hosted staging program in
 * docs/quality/load-test-plan.md. PGlite is single-connection in-process
 * Postgres; durations are seconds, not hours; there is no autoscaling,
 * network, or real provider. Hosted scenarios stay Blocked there.
 *
 * Run: npm run load:smoke
 */
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createAgentRouter } from '../server/agents/routes';
import { AGENT_TEMPLATES } from '../src/agents/templates';
import { createAgentTestDb } from '../src/tests/helpers/agentDb';

interface Sample { ms: number; status: number }

function percentiles(samples: Sample[]) {
  const ms = samples.map((s) => s.ms).sort((a, b) => a - b);
  const at = (p: number) => (ms.length ? ms[Math.min(ms.length - 1, Math.floor(p * ms.length))] : 0);
  return {
    count: ms.length,
    errors: samples.filter((s) => s.status >= 500).length,
    statuses: samples.reduce<Record<string, number>>((acc, s) => {
      acc[String(s.status)] = (acc[String(s.status)] ?? 0) + 1;
      return acc;
    }, {}),
    p50: round(at(0.5)), p95: round(at(0.95)), p99: round(at(0.99)), max: round(at(1)),
  };
}
const round = (n: number) => Math.round(n * 10) / 10;

async function timed(fn: () => Promise<Response>): Promise<Sample> {
  const start = performance.now();
  try {
    const response = await fn();
    await response.arrayBuffer().catch(() => undefined);
    return { ms: performance.now() - start, status: response.status };
  } catch {
    return { ms: performance.now() - start, status: 0 };
  }
}

async function workerPool<T>(count: number, fn: (worker: number) => Promise<T>): Promise<T[]> {
  return Promise.all(Array.from({ length: count }, (_, i) => fn(i)));
}

let baseUrl = '';

async function call(pathname: string, init: RequestInit = {}, user: string | null = 'load-1'): Promise<Response> {
  const headers = new Headers(init.headers as HeadersInit | undefined);
  if (user) headers.set('x-test-user', user);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`${baseUrl}${pathname}`, { ...init, headers });
}
const get = (): RequestInit => ({ method: 'GET' });
const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
const put = (body: unknown): RequestInit => ({ method: 'PUT', body: JSON.stringify(body) });

async function main() {
  const startedAt = new Date().toISOString();
  const testDb = await createAgentTestDb();
  await testDb.exec("INSERT INTO organizations (id, name) VALUES ('org-load', 'Load Org')");
  await testDb.exec("INSERT INTO workspaces (id, organization_id, name) VALUES ('ws-load', 'org-load', 'Load WS'), ('ws-other', 'org-load', 'Other WS')");
  await testDb.exec(
    `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES
     ('mem-load-1', 'ws-load', 'supabase:load-1', 'owner'),
     ('mem-load-2', 'ws-other', 'supabase:load-2', 'owner')`,
  );
  const app = express();
  app.use('/api/agents', createAgentRouter({
    enabled: () => true,
    getDb: () => testDb.db,
    resolveUser: async (req, res) => {
      const user = req.get('x-test-user');
      if (!user) {
        res.status(401).json({ ok: false, error: 'Sign in to access your workspace.' });
        return null;
      }
      return `supabase:${user}`;
    },
  }));
  const server: Server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const report: Record<string, unknown> = { startedAt, scope: 'local in-process PGlite; see docs/quality/load-test-plan.md for hosted scenarios' };

  try {
    // Seed: one agent per tenant.
    const created = (await (await call('/api/agents', json({ templateId: 'support-triage' }))).json()) as {
      agent: { id: string; revision: number; manifest: Record<string, unknown> & { description: string } };
    };
    const agentId = created.agent.id;
    const other = (await (await call('/api/agents', json({ templateId: 'support-triage' }), 'load-2')).json()) as {
      agent: { id: string };
    };

    // 1) Read load: 20 workers × 25 list+detail rounds.
    const readStart = performance.now();
    const readSamples = (
      await workerPool(20, async () => {
        const mine: Sample[] = [];
        for (let i = 0; i < 25; i++) {
          mine.push(await timed(() => call('/api/agents', get())));
          mine.push(await timed(() => call(`/api/agents/${agentId}`, get())));
        }
        return mine;
      })
    ).flat();
    report.readLoad = { ...percentiles(readSamples), wallMs: Math.round(performance.now() - readStart) };

    // 2) Edit load with revision chasing: successes must equal revision advance (no lost writes).
    let successes = 0;
    let conflicts = 0;
    let otherErrors = 0;
    const winnerDescriptions = new Set<string>();
    await workerPool(10, async (worker) => {
      for (let i = 0; i < 10; i++) {
        const detail = (await (await call(`/api/agents/${agentId}`, get())).json()) as {
          agent: { revision: number; manifest: Record<string, unknown> };
        };
        const marker = `load-writer-${worker}-${i}`;
        const manifest = { ...detail.agent.manifest, description: marker };
        const response = await call(`/api/agents/${agentId}`, put({ manifest, revision: detail.agent.revision }));
        if (response.status === 200) {
          successes += 1;
          winnerDescriptions.add(marker);
        } else if (response.status === 409) {
          conflicts += 1;
        } else {
          otherErrors += 1;
        }
        await response.arrayBuffer().catch(() => undefined);
      }
    });
    const finalDetail = (await (await call(`/api/agents/${agentId}`, get())).json()) as {
      agent: { revision: number; manifest: { description: string } };
    };
    report.editLoad = {
      attempts: successes + conflicts + otherErrors,
      successes,
      conflicts409: conflicts,
      otherErrors,
      revisionAdvance: finalDetail.agent.revision - created.agent.revision,
      noLostWrites: finalDetail.agent.revision - created.agent.revision === successes,
      finalWriterIsASuccess: winnerDescriptions.has(finalDetail.agent.manifest.description),
    };

    // 3) Run submissions: 30 concurrent, then completion spot-check.
    const sampleInput = AGENT_TEMPLATES.find((t) => t.id === 'support-triage')?.sampleInput ?? { question: 'hi' };
    const runSamples: Sample[] = [];
    const runIds: string[] = [];
    await workerPool(10, async () => {
      for (let i = 0; i < 3; i++) {
        const start = performance.now();
        const response = await call(`/api/agents/${agentId}/runs`, json({ input: sampleInput }));
        runSamples.push({ ms: performance.now() - start, status: response.status });
        if (response.status === 201) {
          const body = (await response.json()) as { run?: { id: string; status: string } };
          if (body.run?.id) runIds.push(body.run.id);
        } else {
          await response.arrayBuffer().catch(() => undefined);
        }
      }
    });
    let settled = 0;
    for (const runId of runIds.slice(0, 10)) {
      const response = await call(`/api/agents/${agentId}/runs/${runId}`, get());
      if (response.status === 200) settled += 1;
      await response.arrayBuffer().catch(() => undefined);
    }
    report.runSubmissions = { ...percentiles(runSamples), fetchedDetails: settled };

    // 4) Fault probes (deterministic expectations).
    const probes: Record<string, { status: number; expected: string; pass: boolean }> = {};
    const probe = async (name: string, expected: string, test: (status: number) => boolean, fn: () => Promise<Response>) => {
      const response = await fn();
      await response.arrayBuffer().catch(() => undefined);
      probes[name] = { status: response.status, expected, pass: test(response.status) };
    };
    await probe('unauthenticated', '401', (s) => s === 401, () => call('/api/agents', get(), null));
    await probe('cross-tenant agent', '404', (s) => s === 404, () => call(`/api/agents/${agentId}`, get(), 'load-2'));
    await probe('cross-tenant runs list', '404', (s) => s === 404, () => call(`/api/agents/${agentId}/runs`, get(), 'load-2'));
    await probe('invalid manifest PUT', '4xx', (s) => s >= 400 && s < 500, () =>
      call(`/api/agents/${agentId}`, put({ manifest: { nope: true }, revision: finalDetail.agent.revision })));
    await probe('missing agent', '404', (s) => s === 404, () => call('/api/agents/does-not-exist', get()));
    await probe('unknown route', '404', (s) => s === 404, () => call('/api/agents/nope/nada', get()));
    const afterFaults = (await (await call(`/api/agents/${agentId}`, get())).json()) as {
      agent: { revision: number };
    };
    probes.agentUnchangedAfterFaults = {
      status: afterFaults.agent.revision === finalDetail.agent.revision ? 200 : 409,
      expected: 'revision unchanged',
      pass: afterFaults.agent.revision === finalDetail.agent.revision,
    };
    void other;
    report.faultProbes = probes;

    // 5) Spike-lite: ramp 1→50 concurrent readers in steps; error rate per step.
    const spike: Record<string, unknown>[] = [];
    for (const concurrency of [1, 5, 15, 30, 50]) {
      const samples = (
        await workerPool(concurrency, async () => {
          const mine: Sample[] = [];
          for (let i = 0; i < 6; i++) mine.push(await timed(() => call('/api/agents', get())));
          return mine;
        })
      ).flat();
      spike.push({ concurrency, ...percentiles(samples) });
    }
    report.spikeRamp = spike;

    // 6) Soak-lite: 45 s of mixed reads; heap sampled every 5 s.
    const heapSamples: number[] = [];
    const soakSampler = setInterval(() => {
      heapSamples.push(Math.round(process.memoryUsage().heapUsed / 1048576));
    }, 5000);
    const soakStart = Date.now();
    let soakReads = 0;
    let soakErrors = 0;
    while (Date.now() - soakStart < 45000) {
      const batch = await Promise.all(
        Array.from({ length: 10 }, async () => {
          const sample = await timed(() => call('/api/agents', get()));
          soakReads += 1;
          if (sample.status >= 500 || sample.status === 0) soakErrors += 1;
        }),
      );
      void batch;
    }
    clearInterval(soakSampler);
    heapSamples.push(Math.round(process.memoryUsage().heapUsed / 1048576));
    report.soak45s = {
      reads: soakReads,
      serverErrors: soakErrors,
      heapMbSamples: heapSamples,
      heapGrowthMb: heapSamples.length > 1 ? heapSamples[heapSamples.length - 1] - heapSamples[0] : 0,
    };

    report.finishedAt = new Date().toISOString();
    console.log(JSON.stringify(report, null, 2));
  } finally {
    server.close();
    await testDb.close();
  }
}

main().catch((error) => {
  console.error(JSON.stringify({ fatal: error instanceof Error ? error.message : String(error) }));
  process.exit(1);
});
