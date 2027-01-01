import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ObservabilityPanel } from '../../pages/studio/ObservabilityPanel';
import { workspaceFetcher, workspaceMutation } from '../../pages/workspaceApi';

vi.mock('../../pages/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/workspaceApi')>();
  return { ...actual, workspaceFetcher: vi.fn(), workspaceMutation: vi.fn() };
});

const fetcher = vi.mocked(workspaceFetcher);
const mutation = vi.mocked(workspaceMutation);

interface FakeAlert {
  id: string;
  ruleId: string;
  severity: string;
  state: string;
  value: number;
  threshold: number;
  evidence: Record<string, unknown>;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const state = {
  alerts: [] as FakeAlert[],
  routes: [] as AlertRouteFake[],
  purged: false,
  erased: false,
};

interface AlertRouteFake {
  id: string;
  workspaceId: string;
  label: string;
  channel: 'audit' | 'webhook';
  destination: string;
  minSeverity: string;
  enabled: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

const METRICS = {
  ok: true,
  metrics: {
    generatedAt: '2026-12-31T12:00:00.000Z',
    windowHours: 24,
    runs: { started: 5, sampled: 5, succeeded: 1, failed: 4, cancelled: 0, errorRate: 0.8, byStatus: { failed: 4 } },
    durationMs: { sampledFinished: 5, p50: 1000, p95: 1000 },
    tools: { calls: 0, failed: 0, failureRate: 0 },
    tokens: { total: 50, perFinishedRun: 10 },
    saturation: { queued: 0, running: 0, waitingApproval: 0, stuck: 0, queuedStale: 0, oldestApprovalWaitMs: null },
    deployments: { jobs: 0, byState: {}, failed: 0, successRate: null },
    evaluations: { runs: 0, completed: 0, latestPassRate: null },
  },
};

function fakeFetch(url: string): unknown {
  if (url === '/api/agents/agent-1/observability/metrics') return METRICS;
  if (url === '/api/agents/agent-1/observability/alerts') return { ok: true, alerts: state.alerts };
  if (url === '/api/agents/agent-1/observability/alert-routes') return { ok: true, routes: state.routes };
  if (url === '/api/agents/agent-1/observability/audit') {
    return {
      ok: true,
      audit: [
        { id: 'a1', action: 'agent.created', targetType: 'agent', targetId: 'agent-1', actorId: 'supabase:a', detail: {}, createdAt: '2026-12-31T11:00:00.000Z' },
      ],
    };
  }
  if (url === '/api/agents/agent-1/observability/traces/run-42') {
    return {
      ok: true,
      trace: {
        resourceSpans: [{
          resource: { attributes: [] },
          scopeSpans: [{
            scope: { name: 'catalystlab.observability', version: '1' },
            spans: [
              { traceId: 't', spanId: 's1', name: 'agent.run', startTimeUnixNano: '0', endTimeUnixNano: '1000', attributes: [], status: { code: 2 } },
              { traceId: 't', spanId: 's2', parentSpanId: 's1', name: 'tool.web_search', startTimeUnixNano: '0', endTimeUnixNano: '500', attributes: [], status: { code: 1 } },
            ],
          }],
        }],
        run: { id: 'run-42', agentId: 'agent-1', status: 'failed', mode: 'simulation', startedAt: '2026-12-31T11:00:00.000Z', finishedAt: null },
      },
    };
  }
  if (url === '/api/agents/agent-1/observability/export') {
    return { ok: true, bundle: { exportedAt: '2026-12-31T12:00:00.000Z', agent: { id: 'agent-1' } } };
  }
  throw new Error(`unexpected GET ${url}`);
}

function fakeMutation(url: string, body?: unknown): unknown {
  if (url.endsWith('/observability/alert-routes')) {
    const input = (body ?? {}) as { label?: string; channel?: string; destination?: string; minSeverity?: string };
    const route: AlertRouteFake = {
      id: `route-${state.routes.length + 1}`,
      workspaceId: 'ws-1',
      label: input.label ?? 'Pager',
      channel: input.channel === 'webhook' ? 'webhook' : 'audit',
      destination: input.destination ?? '',
      minSeverity: input.minSeverity ?? 'warning',
      enabled: true,
      createdBy: 'supabase:a',
      createdAt: '2026-12-31T12:00:00.000Z',
      updatedAt: '2026-12-31T12:00:00.000Z',
    };
    state.routes = [...state.routes, route];
    return { ok: true, route };
  }
  if (url.includes('/observability/alert-routes/')) {
    const routeId = url.split('/alert-routes/')[1];
    state.routes = state.routes.filter((route) => route.id !== routeId);
    return { ok: true };
  }
  if (url.endsWith('/observability/alerts/evaluate')) {
    const alert: FakeAlert = {
      id: 'occ-1', ruleId: 'run_error_rate_high', severity: 'critical', state: 'firing',
      value: 0.8, threshold: 0.25, evidence: { errorRate: 0.8, sampled: 5 },
      acknowledgedBy: null, acknowledgedAt: null, resolvedAt: null,
      createdAt: '2026-12-31T12:00:00.000Z', updatedAt: '2026-12-31T12:00:00.000Z',
    };
    if (!state.alerts.some((a) => a.id === alert.id)) state.alerts = [alert];
    return { ok: true, evaluation: { evaluatedAt: '2026-12-31T12:00:00.000Z', rules: [], created: [alert], resolved: [] } };
  }
  if (url.endsWith('/observability/alerts/occ-1/ack')) {
    state.alerts = state.alerts.map((a) => (a.id === 'occ-1' ? { ...a, state: 'acknowledged', acknowledgedBy: 'supabase:a' } : a));
    return { ok: true, alert: state.alerts[0] };
  }
  if (url.endsWith('/observability/retention/purge')) {
    state.purged = true;
    return { ok: true, retention: { cutoff: '2026-10-02T12:00:00.000Z', runEvents: 3, runToolCalls: 1, approvals: 0 } };
  }
  if (url.endsWith('/observability/erase')) {
    state.erased = true;
    return { ok: true, erasure: { archived: true, counts: { executionRuns: 5 } } };
  }
  throw new Error(`unexpected mutation ${url}`);
}

function renderPanel() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <ObservabilityPanel agentId="agent-1" owner="supabase:a" />
    </SWRConfig>,
  );
}

beforeEach(() => {
  state.alerts = [];
  state.routes = [];
  state.purged = false;
  state.erased = false;
  fetcher.mockImplementation(async (url: string) => fakeFetch(url) as never);
  mutation.mockImplementation(async (url: string, _method: string, body?: unknown) => fakeMutation(url, body) as never);
});

describe('ObservabilityPanel', () => {
  it('renders ledger metrics with sampled counts and simulation labelling', async () => {
    renderPanel();
    expect(await screen.findByText(/Simulation runs/)).toBeTruthy();
    expect(await screen.findByText(/80%/)).toBeTruthy();
    expect(screen.getByText(/sampled/i)).toBeTruthy();
  });

  it('evaluates alerts and acknowledges a firing occurrence', async () => {
    renderPanel();
    const evaluate = await screen.findByRole('button', { name: /evaluate alerts/i });
    fireEvent.click(evaluate);
    expect(await screen.findByText(/run_error_rate_high/)).toBeTruthy();
    const ack = await screen.findByRole('button', { name: /acknowledge/i });
    fireEvent.click(ack);
    await waitFor(() => expect(state.alerts[0]?.state).toBe('acknowledged'));
  });

  it('loads a trace by run id and lists its spans', async () => {
    renderPanel();
    const input = await screen.findByLabelText(/run id/i);
    fireEvent.change(input, { target: { value: 'run-42' } });
    fireEvent.click(screen.getByRole('button', { name: /load trace/i }));
    expect(await screen.findByText(/tool\.web_search/)).toBeTruthy();
    expect(screen.getByText(/agent\.run/)).toBeTruthy();
  });

  it('purges retention and reports the deleted counts', async () => {
    renderPanel();
    const purge = await screen.findByRole('button', { name: /purge/i });
    fireEvent.click(purge);
    await waitFor(() => expect(state.purged).toBe(true));
    expect(await screen.findByText(/3 run events/)).toBeTruthy();
  });

  it('creates and deletes an audit alert route', async () => {
    renderPanel();
    const label = await screen.findByLabelText(/alert route label/i);
    fireEvent.change(label, { target: { value: 'Ledger' } });
    fireEvent.click(screen.getByRole('button', { name: /add alert route/i }));
    expect(await screen.findByText(/Ledger/)).toBeTruthy();
    expect(state.routes).toHaveLength(1);
    expect(state.routes[0]?.channel).toBe('audit');
    const remove = await screen.findByRole('button', { name: /delete route/i });
    fireEvent.click(remove);
    await waitFor(() => expect(state.routes).toHaveLength(0));
  });

  it('keeps erasure disabled until ERASE is typed, then erases', async () => {
    renderPanel();
    const confirmInput = await screen.findByLabelText(/type ERASE/i);
    const eraseButton = screen.getByRole('button', { name: /erase operational data/i });
    expect((eraseButton as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(confirmInput, { target: { value: 'ERASE' } });
    expect((eraseButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(eraseButton);
    await waitFor(() => expect(state.erased).toBe(true));
  });
});
