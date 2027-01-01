import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { User } from '@supabase/auth-js';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import type { AgentDetail, AgentProfileSummary, ProfileVersionSummary } from '../../agents/apiTypes';
import type { AgentManifest } from '../../agents/manifest';
import type { RunDetail } from '../../agents/apiTypes';
import { WorkspaceApiError, workspaceFetcher, workspaceMutation } from '../../pages/workspaceApi';
import { StudioPage } from '../../pages/studio/StudioPage';
import { toWorkflowGraph } from '../../pages/studio/GraphView';

const authState = vi.hoisted(() => ({
  user: { id: 'owner-a', email: 'owner@example.com' } as User | null,
  ready: true,
}));

vi.mock('../../pages/useSupabaseUser', () => ({
  useSupabaseUser: () => ({ user: authState.user, ready: authState.ready }),
}));
vi.mock('../../pages/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/workspaceApi')>();
  return { ...actual, workspaceFetcher: vi.fn(), workspaceMutation: vi.fn() };
});

type StreamRunEventsFn = typeof import('../../pages/studio/streamClient').streamRunEvents;

// Run-event tail fake (Plan 06): tests install an impl to deliver events,
// then resolve with the terminal status (or null = bounded end, the default).
const streamState = vi.hoisted(() => ({
  impl: null as null | StreamRunEventsFn,
  calls: [] as { agentId: string; runId: string; signal?: AbortSignal }[],
}));

vi.mock('../../pages/studio/streamClient', () => ({
  streamCompile: vi.fn(async () => undefined),
  streamRunEvents: ((agentId: string, runId: string, handlers: Parameters<StreamRunEventsFn>[2], signal?: AbortSignal) => {
    streamState.calls.push({ agentId, runId, signal });
    return streamState.impl
      ? streamState.impl(agentId, runId, handlers, signal)
      : Promise.resolve(null);
  }) satisfies StreamRunEventsFn,
}));

const fetcher = vi.mocked(workspaceFetcher);
const mutation = vi.mocked(workspaceMutation);

type RunEvent = RunDetail['events'][number];

function ev(seq: number, type: RunEvent['type'], nodeId: string | null, at: string, detail: Record<string, unknown> = {}): RunEvent {
  return { seq, type, nodeId, detail, at };
}

function makeRun(overrides: Partial<RunDetail> = {}): RunDetail {
  return {
    id: 'run-1',
    agentId: 'agent-1',
    version: null,
    profileVersionId: null,
    manifestDigest: null,
    mode: 'simulation',
    status: 'succeeded',
    errorCode: null,
    errorMessage: null,
    output: 'Ticket created: T-1',
    startedAt: '2026-12-30T00:00:00.000Z',
    finishedAt: '2026-12-30T00:00:01.000Z',
    events: [
      ev(1, 'step_started', 'start', '2026-12-30T00:00:00.000Z'),
      ev(2, 'step_finished', 'start', '2026-12-30T00:00:00.100Z'),
      ev(3, 'step_started', 'search', '2026-12-30T00:00:00.100Z'),
      ev(4, 'step_finished', 'search', '2026-12-30T00:00:00.300Z'),
      ev(5, 'step_started', 'draft', '2026-12-30T00:00:00.300Z'),
      ev(6, 'step_finished', 'draft', '2026-12-30T00:00:00.600Z'),
      ev(7, 'step_started', 'approve', '2026-12-30T00:00:00.600Z'),
      ev(8, 'approval_requested', 'approve', '2026-12-30T00:00:00.600Z'),
      ev(9, 'approval_decided', 'approve', '2026-12-30T00:00:00.800Z', { decision: 'approved' }),
      ev(10, 'step_finished', 'approve', '2026-12-30T00:00:00.800Z'),
      ev(11, 'step_started', 'ticket', '2026-12-30T00:00:00.800Z'),
      ev(12, 'step_finished', 'ticket', '2026-12-30T00:00:00.900Z'),
      ev(13, 'step_started', 'done', '2026-12-30T00:00:00.900Z'),
      ev(14, 'step_finished', 'done', '2026-12-30T00:00:01.000Z'),
      ev(15, 'run_finished', null, '2026-12-30T00:00:01.000Z'),
    ],
    approval: null,
    ...overrides,
  };
}

interface Server {
  detail: AgentDetail;
  versions: { version: number; manifest: AgentManifest; publishedAt: string }[];
  runs: Map<string, RunDetail>;
  runOrder: string[];
  ops: string[];
  startCalls: { input: Record<string, string>; profileVersionId?: string; idempotencyKey?: string }[];
  profiles: AgentProfileSummary[];
  profileVersions: ProfileVersionSummary[];
  decisionCalls: { approvalId: string; decision: string }[];
  failPuts: boolean;
  decisionGate: Promise<void> | null;
  afterDecision: RunDetail | null;
  detailGetCount: number;
}

function supportManifest(): AgentManifest {
  return structuredClone(AGENT_TEMPLATES[0].manifest);
}

function hotelManifest(): AgentManifest {
  return structuredClone(AGENT_TEMPLATES[1].manifest);
}

function makeDetail(manifest: AgentManifest): AgentDetail {
  return {
    id: 'agent-1',
    name: manifest.name,
    workspaceId: 'ws-1',
    revision: 3,
    latestVersion: 2,
    updatedAt: '2026-12-30T00:00:00.000Z',
    manifest: structuredClone(manifest),
    role: 'owner',
    issues: [],
  };
}

let server: Server;

const SEEDED_VERSION_ID = 'pv-1';
const SEEDED_DIGEST = 'a'.repeat(64);

function installServer(
  manifest: AgentManifest,
  runs: RunDetail[],
  options: { withProfileVersion?: boolean } = {},
) {
  server = {
    detail: makeDetail(manifest),
    versions: [{ version: 2, manifest: structuredClone(manifest), publishedAt: '2026-12-29T00:00:00.000Z' }],
    runs: new Map(runs.map((run) => [run.id, run])),
    runOrder: runs.map((run) => run.id),
    ops: [],
    startCalls: [],
    profiles: options.withProfileVersion ? [{
      id: 'profile-1',
      agentId: 'agent-1',
      name: 'Booking flow',
      description: '',
      latestVersionId: SEEDED_VERSION_ID,
      createdAt: '2026-12-30T01:30:00.000Z',
    }] : [],
    profileVersions: options.withProfileVersion ? [{
      id: SEEDED_VERSION_ID,
      profileId: 'profile-1',
      version: 1,
      workerType: 'in-process-simulation',
      modelProvider: 'deterministic',
      modelId: 'deterministic',
      agentVersion: 2,
      manifestDigest: SEEDED_DIGEST,
      configSha256: 'b'.repeat(64),
      config: {
        workerType: 'in-process-simulation',
        model: { provider: 'deterministic', modelId: 'deterministic' },
        agentVersion: 2,
        grants: [],
        mcpPins: [],
        skillPins: [],
      },
      createdAt: '2026-12-30T02:00:00.000Z',
    }] : [],
    decisionCalls: [],
    failPuts: false,
    decisionGate: null,
    afterDecision: null,
    detailGetCount: 0,
  };

  fetcher.mockImplementation((async (url: string) => {
    if (url === '/api/agents/capabilities') return { ok: true, mode: 'simulation' };
    if (url === '/api/agents/agent-1') return { ok: true, agent: server.detail };
    if (url === '/api/agents/agent-1/versions') return { ok: true, versions: server.versions };
    if (url === '/api/agents/agent-1/profiles') return { ok: true, profiles: server.profiles };
    if (/^\/api\/agents\/agent-1\/profiles\/[^/]+\/versions$/.test(url)) return { ok: true, versions: server.profileVersions };
    if (/^\/api\/agents\/agent-1\/profiles\/[^/]+\/pins$/.test(url)) return { ok: true, pins: [] };
    if (url === '/api/agents/agent-1/runs') {
      return {
        ok: true,
        runs: server.runOrder.map((id) => {
          const { events: _events, ...summary } = server.runs.get(id) as RunDetail;
          return summary;
        }),
      };
    }
    const detailMatch = /^\/api\/agents\/agent-1\/runs\/([^/]+)$/.exec(url);
    if (detailMatch) {
      server.detailGetCount += 1;
      const run = server.runs.get(detailMatch[1]);
      if (!run) throw new WorkspaceApiError('Run not found.', 404);
      return { ok: true, run: structuredClone(run) };
    }
    throw new WorkspaceApiError('Unexpected GET in test.', 404);
  }) as typeof workspaceFetcher);

  mutation.mockImplementation((async (url: string, method: string, body?: unknown) => {
    if (method === 'PUT' && url === '/api/agents/agent-1') {
      const payload = body as { manifest: AgentManifest; revision: number };
      server.ops.push('PUT');
      if (server.failPuts) throw new WorkspaceApiError('Save failed in test.', 500);
      if (payload.revision !== server.detail.revision) throw new WorkspaceApiError('This agent was changed elsewhere.', 409);
      server.detail = { ...server.detail, manifest: structuredClone(payload.manifest), revision: payload.revision + 1 };
      return { ok: true, agent: server.detail };
    }
    if (method === 'POST' && url === '/api/agents/agent-1/runs') {
      const payload = body as { input: Record<string, string>; profileVersionId?: string };
      server.ops.push('POST runs');
      server.startCalls.push(payload);
      const run = makeRun({
        id: `run-new-${server.startCalls.length}`,
        profileVersionId: payload.profileVersionId ?? null,
        manifestDigest: payload.profileVersionId ? SEEDED_DIGEST : null,
      });
      server.runs.set(run.id, run);
      server.runOrder.unshift(run.id);
      return { ok: true, run: structuredClone(run) };
    }
    const approvalMatch = /^\/api\/agents\/agent-1\/runs\/([^/]+)\/approvals\/([^/]+)$/.exec(url);
    if (method === 'POST' && approvalMatch) {
      const payload = body as { decision: string };
      server.ops.push('POST approval');
      if (server.decisionGate) await server.decisionGate;
      server.decisionCalls.push({ approvalId: approvalMatch[2], decision: payload.decision });
      const decided = server.afterDecision ?? makeRun({ id: approvalMatch[1], output: 'Booked: BOOKING-1001' });
      server.runs.set(approvalMatch[1], decided);
      return { ok: true, run: structuredClone(decided) };
    }
    const cancelMatch = /^\/api\/agents\/agent-1\/runs\/([^/]+)\/cancel$/.exec(url);
    if (method === 'POST' && cancelMatch) {
      server.ops.push('POST cancel');
      const run = server.runs.get(cancelMatch[1]) as RunDetail;
      const cancelled = { ...run, status: 'cancelled' as const, approval: null };
      server.runs.set(run.id, cancelled);
      return { ok: true, run: structuredClone(cancelled) };
    }
    throw new WorkspaceApiError('Unexpected mutation in test.', 404);
  }) as typeof workspaceMutation);
}

function renderEditor() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={['/studio/agent-1']}>
        <Routes>
          <Route path="/studio" element={<StudioPage />} />
          <Route path="/studio/:agentId" element={<StudioPage />} />
        </Routes>
      </MemoryRouter>
    </SWRConfig>,
  );
}

async function runPanel(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: /run/i });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  authState.user = { id: 'owner-a', email: 'owner@example.com' } as User;
  authState.ready = true;
  streamState.impl = null;
  streamState.calls = [];
  installServer(supportManifest(), []);
});

afterEach(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

describe('toWorkflowGraph', () => {
  it('maps a null run to pending nodes and labels condition edges with their port', () => {
    const manifest = structuredClone(AGENT_TEMPLATES[2].manifest);
    const graph = toWorkflowGraph(manifest, null);
    expect(graph.nodes.every((node) => node.status === 'pending')).toBe(true);
    expect(graph.edges).toContainEqual(expect.objectContaining({ from: 'check', to: 'advice', label: 'true' }));
    expect(graph.edges).toContainEqual(expect.objectContaining({ from: 'check', to: 'done-ok', label: 'false' }));
  });

  it('carries stored node positions through and omits them when unset', () => {
    const manifest = supportManifest();
    const graph = toWorkflowGraph(manifest, null);
    expect(graph.nodes.find((node) => node.id === 'approve')).toMatchObject({ x: 660, y: 160 });

    const unpositioned = structuredClone(AGENT_TEMPLATES[1].manifest);
    const book = unpositioned.workflow.nodes.find((node) => node.id === 'book');
    if (!book) throw new Error('book node missing');
    delete book.position;
    const unpositionedGraph = toWorkflowGraph(unpositioned, null);
    const bookGraphNode = unpositionedGraph.nodes.find((node) => node.id === 'book');
    expect(bookGraphNode?.x).toBeUndefined();
    expect(bookGraphNode?.y).toBeUndefined();
  });

  it('maps finished, current, waiting and failed nodes to the matching TaskStatus', () => {
    const manifest = supportManifest();
    const waiting = makeRun({
      status: 'waiting_approval',
      output: null,
      finishedAt: null,
      approval: { id: 'ap-1', nodeId: 'approve', summary: 'Approve creating a ticket?', expiresAt: new Date(Date.now() + 86_400_000).toISOString() },
      events: [
        ev(1, 'step_started', 'start', '2026-12-30T00:00:00.000Z'),
        ev(2, 'step_finished', 'start', '2026-12-30T00:00:00.100Z'),
        ev(3, 'step_started', 'search', '2026-12-30T00:00:00.100Z'),
        ev(4, 'step_finished', 'search', '2026-12-30T00:00:00.300Z'),
        ev(5, 'step_started', 'draft', '2026-12-30T00:00:00.300Z'),
        ev(6, 'step_finished', 'draft', '2026-12-30T00:00:00.600Z'),
        ev(7, 'step_started', 'approve', '2026-12-30T00:00:00.600Z'),
        ev(8, 'approval_requested', 'approve', '2026-12-30T00:00:00.600Z'),
      ],
    });
    const waitingGraph = toWorkflowGraph(manifest, waiting);
    const statusOf = (id: string) => waitingGraph.nodes.find((node) => node.id === id)?.status;
    expect(statusOf('start')).toBe('done');
    expect(statusOf('draft')).toBe('done');
    expect(statusOf('approve')).toBe('blocked');
    expect(statusOf('ticket')).toBe('pending');

    const running = makeRun({
      status: 'running',
      output: null,
      finishedAt: null,
      events: [
        ev(1, 'step_started', 'start', '2026-12-30T00:00:00.000Z'),
        ev(2, 'step_finished', 'start', '2026-12-30T00:00:00.100Z'),
        ev(3, 'step_started', 'search', '2026-12-30T00:00:00.100Z'),
      ],
    });
    const runningGraph = toWorkflowGraph(manifest, running);
    expect(runningGraph.nodes.find((node) => node.id === 'search')?.status).toBe('in-progress');

    const failed = makeRun({
      status: 'failed',
      errorCode: 'tool_failed',
      output: null,
      events: [
        ev(1, 'step_started', 'start', '2026-12-30T00:00:00.000Z'),
        ev(2, 'step_finished', 'start', '2026-12-30T00:00:00.100Z'),
        ev(3, 'step_started', 'search', '2026-12-30T00:00:00.100Z'),
        ev(4, 'run_finished', null, '2026-12-30T00:00:00.900Z'),
      ],
    });
    const failedGraph = toWorkflowGraph(manifest, failed);
    expect(failedGraph.nodes.find((node) => node.id === 'search')?.status).toBe('failed');
  });
});

describe('graph and outline selection', () => {
  it('selecting a graph node selects its outline row, and the reverse', async () => {
    installServer(supportManifest(), [makeRun()]);
    renderEditor();

    const graph = await screen.findByRole('group', { name: /workflow graph/i });
    const draftGraphNode = within(graph).getAllByRole('button', { name: /Draft reply/ }).find((button) => !button.getAttribute('aria-label')?.startsWith('Connect from'));
    if (!draftGraphNode) throw new Error('canvas draft node missing');
    fireEvent.click(draftGraphNode);
    await waitFor(() => expect(outlineRow('draft')).toHaveAttribute('aria-pressed', 'true'));
    expect(await screen.findByLabelText('Prompt')).toBeInTheDocument();

    fireEvent.click(outlineRow('search'));
    await waitFor(() => {
      const searchNode = within(graph).getAllByRole('button', { name: /Search knowledge base/ }).find((button) => !button.getAttribute('aria-label')?.startsWith('Connect from'));
      if (!searchNode) throw new Error('canvas search node missing');
      expect(searchNode).toHaveAttribute('data-selected', '');
    });
  });

  it('exposes interactive canvas zoom controls', async () => {
    installServer(supportManifest(), [makeRun()]);
    renderEditor();

    const graph = await screen.findByRole('group', { name: /workflow graph/i });
    expect(graph).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Zoom in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fit to view' })).toBeInTheDocument();
  });
});

function outlineRow(id: string): HTMLButtonElement {
  const row = document.getElementById(`studio-node-row-${id}`);
  if (!row) throw new Error(`outline row ${id} missing`);
  return row as HTMLButtonElement;
}

describe('run panel', () => {
  it('shows the simulation notice and prefilled template inputs, then starts a run', async () => {
    renderEditor();
    expect(await screen.findByText('Simulation: no model or live service is connected.')).toBeInTheDocument();
    const question = screen.getByLabelText('Question');
    expect((question as HTMLInputElement).value).toBe('How do I reset my password?');

    fireEvent.click(await screen.findByRole('button', { name: 'Start run' }));
    await waitFor(() => expect(server.startCalls).toHaveLength(1));
    expect(server.startCalls[0]).toMatchObject({ input: { question: 'How do I reset my password?' } });
    // Slice B: every Start click carries a fresh idempotency key.
    expect(typeof server.startCalls[0].idempotencyKey).toBe('string');
    expect(server.startCalls[0]?.idempotencyKey?.length).toBeGreaterThan(0);
    expect(await screen.findByText('Ticket created: T-1')).toBeInTheDocument();
  });

  it('starting a run flushes autosave first', async () => {
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Draft reply Model step' }));
    fireEvent.change(await screen.findByLabelText('Prompt'), { target: { value: 'Flush me first.' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Start run' }));

    await waitFor(() => expect(server.startCalls).toHaveLength(1));
    expect(server.ops.indexOf('PUT')).toBeGreaterThanOrEqual(0);
    expect(server.ops.indexOf('PUT')).toBeLessThan(server.ops.indexOf('POST runs'));
    expect(server.detail.manifest.workflow.nodes.find((node) => node.id === 'draft')?.config).toMatchObject({ prompt: 'Flush me first.' });
  });

  it('does not start a run when the autosave flush fails', async () => {
    server.failPuts = true;
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Draft reply Model step' }));
    fireEvent.change(await screen.findByLabelText('Prompt'), { target: { value: 'Doomed edit.' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Start run' }));

    expect(await screen.findByText(/could not be saved/i)).toBeInTheDocument();
    expect(server.startCalls).toHaveLength(0);
  });

  it('polls a running run each second and stops when it ends', async () => {
    const running = makeRun({ status: 'running', output: null, finishedAt: null, events: [ev(1, 'step_started', 'start', '2026-12-30T00:00:00.000Z')] });
    installServer(supportManifest(), [running]);
    renderEditor();

    await waitFor(() => expect(screen.getByRole('status', { name: /run status/i })).toHaveTextContent(/running/i), { timeout: 3000 });
    await waitFor(() => expect(server.detailGetCount).toBeGreaterThanOrEqual(2), { timeout: 4000 });

    server.runs.set('run-1', makeRun());
    await waitFor(() => expect(screen.getByRole('status', { name: /run status/i })).toHaveTextContent(/succeeded/i), { timeout: 4000 });
    const settledCount = server.detailGetCount;
    await new Promise((resolve) => { setTimeout(resolve, 1300); });
    expect(server.detailGetCount).toBe(settledCount);
  });

  it('stops polling while the tab is hidden and resumes when visible', async () => {
    const running = makeRun({ status: 'running', output: null, finishedAt: null, events: [ev(1, 'step_started', 'start', '2026-12-30T00:00:00.000Z')] });
    installServer(supportManifest(), [running]);
    renderEditor();

    await waitFor(() => expect(screen.getByRole('status', { name: /run status/i })).toHaveTextContent(/running/i), { timeout: 3000 });
    await waitFor(() => expect(server.detailGetCount).toBeGreaterThanOrEqual(2), { timeout: 4000 });

    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((resolve) => { setTimeout(resolve, 300); });
    const hiddenCount = server.detailGetCount;
    await new Promise((resolve) => { setTimeout(resolve, 1300); });
    expect(server.detailGetCount).toBe(hiddenCount);

    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(server.detailGetCount).toBeGreaterThan(hiddenCount), { timeout: 4000 });
  });

  it('renders run output as text, never markup', async () => {
    installServer(supportManifest(), [makeRun({ output: '<img src=x onerror=alert(1)>' })]);
    renderEditor();

    const panel = await runPanel();
    expect(await within(panel).findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(panel.querySelector('img')).toBeNull();
  });

  it('outcome_unknown explains the action may have happened and must be checked by hand', async () => {
    installServer(supportManifest(), [makeRun({
      status: 'failed',
      errorCode: 'outcome_unknown',
      errorMessage: 'The tool call outcome is unknown.',
      output: null,
    })]);
    renderEditor();

    expect(await screen.findByText(/may have happened/i)).toBeInTheDocument();
    expect(screen.getByText(/checked by hand/i)).toBeInTheDocument();
  });
});

describe('approval card', () => {
  it('shows tool title, summary and expiry; both buttons disable after the first click', async () => {
    const waiting = makeRun({
      id: 'run-hotel',
      status: 'waiting_approval',
      output: null,
      finishedAt: null,
      approval: {
        id: 'ap-9',
        nodeId: 'book',
        summary: 'Book Kyoto Inn for Ashif Ahmed?',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      events: [
        ev(1, 'step_started', 'start', '2026-12-30T00:00:00.000Z'),
        ev(2, 'step_finished', 'start', '2026-12-30T00:00:00.100Z'),
        ev(3, 'step_started', 'search', '2026-12-30T00:00:00.100Z'),
        ev(4, 'step_finished', 'search', '2026-12-30T00:00:00.300Z'),
        ev(5, 'step_started', 'book', '2026-12-30T00:00:00.300Z'),
        ev(6, 'approval_requested', 'book', '2026-12-30T00:00:00.300Z'),
      ],
    });
    installServer(hotelManifest(), [waiting]);
    let releaseDecision: () => void = () => undefined;
    server.decisionGate = new Promise<void>((resolve) => { releaseDecision = resolve; });
    server.afterDecision = makeRun({ id: 'run-hotel', output: 'Booked: BOOKING-1001' });
    renderEditor();

    const panel = await runPanel();
    expect(await within(panel).findByRole('heading', { name: 'Book hotel' })).toBeInTheDocument();
    expect(within(panel).getByText('Book Kyoto Inn for Ashif Ahmed?')).toBeInTheDocument();
    expect(within(panel).getByText(/expir/i)).toBeInTheDocument();

    const approveButton = within(panel).getByRole('button', { name: 'Approve' });
    const rejectButton = within(panel).getByRole('button', { name: 'Reject' });
    fireEvent.click(approveButton);
    await waitFor(() => {
      expect(approveButton).toBeDisabled();
      expect(rejectButton).toBeDisabled();
    });

    releaseDecision();
    await waitFor(() => expect(server.decisionCalls).toEqual([{ approvalId: 'ap-9', decision: 'approved' }]));
    expect(await within(panel).findByText('Booked: BOOKING-1001')).toBeInTheDocument();
  });
});

describe('run panel profile pinning', () => {
  it('shows no profile-version select when no profile versions exist', async () => {
    renderEditor();
    expect(await screen.findByText('Simulation: no model or live service is connected.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Profile version')).not.toBeInTheDocument();
  });

  it('sends the chosen profileVersionId when starting a pinned run', async () => {
    installServer(supportManifest(), [], { withProfileVersion: true });
    renderEditor();
    const select = await screen.findByLabelText('Profile version');
    fireEvent.change(select, { target: { value: SEEDED_VERSION_ID } });
    fireEvent.click(await screen.findByRole('button', { name: 'Start run' }));
    await waitFor(() => expect(server.startCalls).toHaveLength(1));
    expect(server.startCalls[0]).toMatchObject({ profileVersionId: SEEDED_VERSION_ID });
  });

  it('shows the pinned badge and digest note for a pinned run (D2)', async () => {
    const pinned = makeRun({ profileVersionId: SEEDED_VERSION_ID, manifestDigest: SEEDED_DIGEST });
    installServer(supportManifest(), [pinned]);
    renderEditor();
    expect(await screen.findByText(/Pinned to an immutable profile version/)).toBeInTheDocument();
    expect(screen.getByText(/manifest digest/)).toBeInTheDocument();
    // Recent-runs list carries the pinned marker too.
    expect(screen.getAllByText(/pinned/i).length).toBeGreaterThanOrEqual(2);
  });

  it('omits profileVersionId from the body when the default option is chosen', async () => {
    installServer(supportManifest(), [], { withProfileVersion: true });
    renderEditor();
    await screen.findByLabelText('Profile version');
    fireEvent.click(await screen.findByRole('button', { name: 'Start run' }));
    await waitFor(() => expect(server.startCalls).toHaveLength(1));
    const { idempotencyKey, ...rest } = server.startCalls[0];
    expect(rest).toEqual({ input: { question: 'How do I reset my password?' } });
    expect(typeof idempotencyKey).toBe('string');
  });
});

describe('run event tail (Plan 06)', () => {
  const AT = '2026-12-30T00:00:00.000Z';

  function waitingRun(): RunDetail {
    return makeRun({
      id: 'run-wait',
      status: 'waiting_approval',
      output: null,
      finishedAt: null,
      events: [
        ev(1, 'step_started', 'start', AT),
        ev(2, 'step_finished', 'start', AT),
      ],
      approval: {
        id: 'appr-1',
        nodeId: 'approve',
        summary: 'Create the ticket?',
        expiresAt: '2026-12-31T00:00:00.000Z',
      },
    });
  }

  it('appends streamed events (seq-deduped) and revalidates the detail on complete', async () => {
    installServer(supportManifest(), [waitingRun()]);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    streamState.impl = async (_agentId, _runId, handlers) => {
      handlers.onEvent({ type: 'event', event: { seq: 3, type: 'step_started', nodeId: 'search', detail: {}, at: AT } });
      // Duplicate replay of seq 2 must not append a second row.
      handlers.onEvent({ type: 'event', event: { seq: 2, type: 'step_finished', nodeId: 'start', detail: {}, at: AT } });
      await gate;
      handlers.onEvent({ type: 'event', event: { seq: 4, type: 'step_finished', nodeId: 'search', detail: {}, at: AT } });
      handlers.onEvent({ type: 'complete', status: 'succeeded' });
      return 'succeeded';
    };

    renderEditor();
    const panel = await runPanel();
    await within(panel).findByText(/waiting for approval/i);
    await within(panel).findByText('Search knowledge base');
    // Exactly one streamed step_started row for the search node so far.
    expect(within(panel).getAllByText('Search knowledge base')).toHaveLength(1);

    const getsBeforeComplete = server.detailGetCount;
    server.runs.set('run-wait', makeRun({
      id: 'run-wait',
      status: 'succeeded',
      output: 'Booked: BOOKING-1001',
      approval: null,
      events: [
        ev(1, 'step_started', 'start', AT),
        ev(2, 'step_finished', 'start', AT),
        ev(3, 'step_started', 'search', AT),
        ev(4, 'step_finished', 'search', AT),
        ev(5, 'run_finished', null, AT),
      ],
    }));
    release();

    expect(await within(panel).findByText('Booked: BOOKING-1001')).toBeInTheDocument();
    expect(server.detailGetCount).toBeGreaterThan(getsBeforeComplete);
    expect(streamState.calls).toHaveLength(1);
    expect(streamState.calls[0]).toMatchObject({ agentId: 'agent-1', runId: 'run-wait' });
  });

  it('aborts the tail when the panel unmounts', async () => {
    installServer(supportManifest(), [waitingRun()]);
    streamState.impl = async (_agentId, _runId, handlers) => {
      handlers.onEvent({ type: 'event', event: { seq: 3, type: 'step_started', nodeId: 'search', detail: {}, at: AT } });
      return new Promise<string | null>(() => undefined); // held open, like a live tail
    };

    const rendered = renderEditor();
    const panel = await runPanel();
    await within(panel).findByText('Search knowledge base');
    expect(streamState.calls[0]?.signal?.aborted).toBe(false);

    rendered.unmount();
    expect(streamState.calls[0]?.signal?.aborted).toBe(true);
  });

  it('does not open a tail for a settled run', async () => {
    installServer(supportManifest(), [makeRun({ id: 'run-done', status: 'succeeded' })]);
    renderEditor();
    const panel = await runPanel();
    await within(panel).findByText(/succeeded/i);
    expect(streamState.calls).toHaveLength(0);
  });
});
