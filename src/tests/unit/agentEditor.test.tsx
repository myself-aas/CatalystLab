import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { User } from '@supabase/auth-js';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { deterministicCompiler } from '../../agents/compiler';
import type {
  AgentDetail, AgentProfileSummary, AgentSummary, CompileRequest, ProfilePinSummary,
  ProfilePinPurpose, ProfileVersionSummary, RunDetail,
} from '../../agents/apiTypes';
import type { AgentManifest } from '../../agents/manifest';
import { WorkspaceApiError, workspaceFetcher, workspaceMutation } from '../../pages/workspaceApi';
import { StudioPage } from '../../pages/studio/StudioPage';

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

type StreamCompileFn = typeof import('../../pages/studio/streamClient').streamCompile;

// The conversation panel streams through streamClient (Plan 06); the fake
// server installs the implementation each test, mirroring the real envelope.
const streamFakes = vi.hoisted(() => ({
  compileImpl: null as null | StreamCompileFn,
}));

vi.mock('../../pages/studio/streamClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/studio/streamClient')>();
  return {
    ...actual,
    streamCompile: ((input, handlers, signal) => {
      if (!streamFakes.compileImpl) {
        return Promise.reject(new Error('Compile stream was not installed by the fake server.'));
      }
      return streamFakes.compileImpl(input, handlers, signal);
    }) satisfies StreamCompileFn,
    streamRunEvents: vi.fn(async () => null),
  };
});

const fetcher = vi.mocked(workspaceFetcher);
const mutation = vi.mocked(workspaceMutation);

interface PutCall { manifest: AgentManifest; revision: number }
interface FakeServer {
  detail: AgentDetail;
  versions: { version: number; manifest: AgentManifest; publishedAt: string }[];
  putCalls: PutCall[];
  publishCalls: { revision: number }[];
  failNextPutWithConflict: boolean;
  compilerEnabled: boolean;
  compileCalls: CompileRequest[];
  compileGate: Promise<void> | null;
  compileSignals: (AbortSignal | undefined)[];
  createdManifests: AgentManifest[];
  createdDetail: AgentDetail | null;
  failNextCompile: boolean;
  agents: AgentSummary[];
  profiles: AgentProfileSummary[];
  profileVersions: Map<string, ProfileVersionSummary[]>;
  pins: Map<string, ProfilePinSummary[]>;
  runBodies: Record<string, unknown>[];
  createdRun: RunDetail | null;
}

interface ProfileSeed {
  name: string;
  description: string;
  versions?: number;
}

function seedDigest(n: number): string {
  return n.toString(16).padStart(64, '0');
}

function supportManifest(): AgentManifest {
  return structuredClone(AGENT_TEMPLATES[0].manifest);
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

let server: FakeServer;

function conflictError(): WorkspaceApiError {
  return new WorkspaceApiError('This agent was changed elsewhere.', 409);
}

function installFakeServer(
  detail: AgentDetail,
  versions: FakeServer['versions'],
  options: { compiler?: boolean; profiles?: ProfileSeed[] } = {},
) {
  server = {
    detail,
    versions,
    putCalls: [],
    publishCalls: [],
    failNextPutWithConflict: false,
    compilerEnabled: options.compiler ?? false,
    compileCalls: [],
    compileGate: null,
    compileSignals: [],
    createdManifests: [],
    createdDetail: null,
    failNextCompile: false,
    agents: [],
    profiles: [],
    profileVersions: new Map(),
    pins: new Map(),
    runBodies: [],
    createdRun: null,
  };
  let digestCounter = 0;
  const nextDigest = () => seedDigest(++digestCounter);
  for (const [index, seed] of (options.profiles ?? []).entries()) {
    const profileId = `profile-${index + 1}`;
    const versionRows: ProfileVersionSummary[] = [];
    let latestVersionId: string | null = null;
    for (let v = 1; v <= (seed.versions ?? 0); v++) {
      const id = `pv-${profileId}-${v}`;
      latestVersionId = id;
      versionRows.push({
        id,
        profileId,
        version: v,
        workerType: 'in-process-simulation',
        modelProvider: 'deterministic',
        modelId: 'deterministic',
        agentVersion: Math.max(1, ...versions.map((entry) => entry.version)),
        manifestDigest: nextDigest(),
        configSha256: nextDigest(),
        config: {
          workerType: 'in-process-simulation',
          model: { provider: 'deterministic', modelId: 'deterministic' },
          agentVersion: Math.max(1, ...versions.map((entry) => entry.version)),
          grants: [],
          mcpPins: [],
          skillPins: [],
        },
        createdAt: '2026-12-30T02:00:00.000Z',
      });
    }
    server.profiles.push({
      id: profileId,
      agentId: 'agent-1',
      name: seed.name,
      description: seed.description,
      latestVersionId,
      createdAt: '2026-12-30T01:30:00.000Z',
    });
    server.profileVersions.set(profileId, versionRows);
    server.pins.set(profileId, []);
  }

  fetcher.mockImplementation((async (url: string) => {
    if (url === '/api/agents/capabilities') {
      return server.compilerEnabled
        ? { ok: true, mode: 'simulation', compiler: 'deterministic' }
        : { ok: true, mode: 'simulation' };
    }
    if (url === '/api/agents') return { ok: true, agents: server.agents };
    if (url === '/api/agents/agent-1') return { ok: true, agent: server.detail };
    if (url === '/api/agents/agent-1/versions') return { ok: true, versions: server.versions };
    if (url === '/api/agents/agent-1/profiles') return { ok: true, profiles: server.profiles };
    const profileVersionsMatch = /^\/api\/agents\/agent-1\/profiles\/([^/]+)\/versions$/.exec(url);
    if (profileVersionsMatch) return { ok: true, versions: server.profileVersions.get(profileVersionsMatch[1]) ?? [] };
    const profilePinsMatch = /^\/api\/agents\/agent-1\/profiles\/([^/]+)\/pins$/.exec(url);
    if (profilePinsMatch) return { ok: true, pins: server.pins.get(profilePinsMatch[1]) ?? [] };
    if (url === '/api/agents/agent-1/runs') {
      return { ok: true, runs: server.createdRun ? [{ ...server.createdRun, events: undefined }] : [] };
    }
    const runDetailMatch = /^\/api\/agents\/agent-1\/runs\/([^/]+)$/.exec(url);
    if (runDetailMatch && server.createdRun) return { ok: true, run: server.createdRun };
    if (server.createdDetail && url === `/api/agents/${server.createdDetail.id}`) {
      return { ok: true, agent: server.createdDetail };
    }
    if (server.createdDetail && url === `/api/agents/${server.createdDetail.id}/versions`) {
      return { ok: true, versions: [] };
    }
    throw new WorkspaceApiError('Unexpected GET in test.', 404);
  }) as typeof workspaceFetcher);

  mutation.mockImplementation((async (url: string, method: string, body?: unknown) => {
    if (method === 'PUT' && url === '/api/agents/agent-1') {
      const payload = body as PutCall;
      server.putCalls.push(payload);
      if (server.failNextPutWithConflict) {
        server.failNextPutWithConflict = false;
        throw conflictError();
      }
      if (payload.revision !== server.detail.revision) throw conflictError();
      server.detail = { ...server.detail, manifest: structuredClone(payload.manifest), revision: payload.revision + 1 };
      return { ok: true, agent: server.detail };
    }
    if (method === 'POST' && url === '/api/agents/agent-1/publish') {
      const payload = body as { revision: number };
      server.publishCalls.push(payload);
      if (payload.revision !== server.detail.revision) throw conflictError();
      const version = Math.max(0, ...server.versions.map((entry) => entry.version)) + 1;
      server.versions = [...server.versions, { version, manifest: structuredClone(server.detail.manifest), publishedAt: '2026-12-30T01:00:00.000Z' }];
      server.detail = { ...server.detail, latestVersion: version };
      return { ok: true, version };
    }
    if (method === 'POST' && url.startsWith('/api/agents/agent-1/versions/')) {
      const payload = body as { expectedRevision: number };
      if (payload.expectedRevision !== server.detail.revision) throw conflictError();
      const version = Number(url.split('/')[4]);
      const found = server.versions.find((entry) => entry.version === version);
      if (!found) throw new WorkspaceApiError('Version not found.', 404);
      server.detail = { ...server.detail, manifest: structuredClone(found.manifest), revision: payload.expectedRevision + 1 };
      return { ok: true, agent: server.detail };
    }
    if (method === 'POST' && url === '/api/agents/agent-1/profiles') {
      const payload = body as { name: string; description: string };
      const clash = server.profiles.some((p) => p.name.toLowerCase() === payload.name.toLowerCase());
      if (clash) throw new WorkspaceApiError('A profile with this name already exists.', 409);
      const profile: AgentProfileSummary = {
        id: `profile-${server.profiles.length + 1}`,
        agentId: 'agent-1',
        name: payload.name,
        description: payload.description,
        latestVersionId: null,
        createdAt: '2026-12-30T03:00:00.000Z',
      };
      server.profiles = [...server.profiles, profile];
      server.profileVersions.set(profile.id, []);
      server.pins.set(profile.id, []);
      return { ok: true, profile };
    }
    const profileMatch = /^\/api\/agents\/agent-1\/profiles\/([^/]+)$/.exec(url);
    if (profileMatch && method === 'PUT') {
      const payload = body as { name: string; description: string };
      const profile = server.profiles.find((p) => p.id === profileMatch[1]);
      if (!profile) throw new WorkspaceApiError('Profile not found.', 404);
      const clash = server.profiles.some((p) => p.id !== profile.id && p.name.toLowerCase() === payload.name.toLowerCase());
      if (clash) throw new WorkspaceApiError('A profile with this name already exists.', 409);
      profile.name = payload.name;
      profile.description = payload.description;
      return { ok: true, profile: { ...profile } };
    }
    if (profileMatch && method === 'DELETE') {
      server.profiles = server.profiles.filter((p) => p.id !== profileMatch[1]);
      return { ok: true };
    }
    const profileVersionsPost = /^\/api\/agents\/agent-1\/profiles\/([^/]+)\/versions$/.exec(url);
    if (profileVersionsPost && method === 'POST') {
      if (server.versions.length === 0) throw new WorkspaceApiError('Publish the agent before snapshotting a profile.', 422);
      const profileId = profileVersionsPost[1];
      const existing = server.profileVersions.get(profileId) ?? [];
      const version: ProfileVersionSummary = {
        id: `pv-${profileId}-${existing.length + 1}`,
        profileId,
        version: existing.length + 1,
        workerType: 'in-process-simulation',
        modelProvider: 'deterministic',
        modelId: 'deterministic',
        agentVersion: Math.max(...server.versions.map((entry) => entry.version)),
        manifestDigest: nextDigest(),
        configSha256: nextDigest(),
        config: {
          workerType: 'in-process-simulation',
          model: { provider: 'deterministic', modelId: 'deterministic' },
          agentVersion: Math.max(...server.versions.map((entry) => entry.version)),
          grants: [],
          mcpPins: [],
          skillPins: [],
        },
        createdAt: '2026-12-30T03:00:00.000Z',
      };
      server.profileVersions.set(profileId, [...existing, version]);
      const profile = server.profiles.find((p) => p.id === profileId);
      if (profile) profile.latestVersionId = version.id;
      return { ok: true, profileVersion: version };
    }
    const profilePinsPost = /^\/api\/agents\/agent-1\/profiles\/([^/]+)\/pins$/.exec(url);
    if (profilePinsPost && method === 'POST') {
      const payload = body as { versionId: string; purpose: ProfilePinPurpose };
      const profileId = profilePinsPost[1];
      const pin: ProfilePinSummary = {
        id: `pin-${[...server.pins.values()].flat().length + 1}`,
        profileId,
        versionId: payload.versionId,
        purpose: payload.purpose,
        createdAt: '2026-12-30T03:00:00.000Z',
      };
      server.pins.set(profileId, [...(server.pins.get(profileId) ?? []), pin]);
      return { ok: true, pin };
    }
    const profilePinDelete = /^\/api\/agents\/agent-1\/profiles\/([^/]+)\/pins\/([^/]+)$/.exec(url);
    if (profilePinDelete && method === 'DELETE') {
      const profileId = profilePinDelete[1];
      server.pins.set(profileId, (server.pins.get(profileId) ?? []).filter((p) => p.id !== profilePinDelete[2]));
      return { ok: true };
    }
    if (method === 'POST' && url === '/api/agents/agent-1/runs') {
      const payload = (body ?? {}) as Record<string, unknown>;
      server.runBodies.push(payload);
      const allVersions = [...server.profileVersions.values()].flat();
      const pinned = allVersions.find((v) => v.id === payload.profileVersionId);
      server.createdRun = {
        id: 'run-1',
        agentId: 'agent-1',
        version: null,
        profileVersionId: (payload.profileVersionId as string | undefined) ?? null,
        manifestDigest: pinned?.manifestDigest ?? null,
        mode: 'simulation',
        status: 'queued',
        errorCode: null,
        errorMessage: null,
        output: null,
        startedAt: '2026-12-30T04:00:00.000Z',
        finishedAt: null,
        events: [],
        approval: null,
      };
      return { ok: true, run: server.createdRun };
    }
    if (method === 'POST' && url === '/api/agents/compile') {
      const payload = body as CompileRequest;
      server.compileCalls.push(payload);
      if (server.failNextCompile) {
        server.failNextCompile = false;
        throw new WorkspaceApiError('Compile request details are invalid.', 400);
      }
      return { ok: true, result: deterministicCompiler.compile(payload) };
    }
    if (method === 'POST' && url === '/api/agents') {
      const payload = body as { manifest: AgentManifest };
      server.createdManifests.push(structuredClone(payload.manifest));
      server.createdDetail = {
        ...makeDetail(payload.manifest),
        id: 'agent-created',
        revision: 1,
        latestVersion: null,
      };
      return { ok: true, agent: { id: 'agent-created' } };
    }
    throw new WorkspaceApiError('Unexpected mutation in test.', 404);
  }) as typeof workspaceMutation);

  // Streaming compile fake: same envelope as the real route (started →
  // segment → result → completed), honoring the gate and abort signal.
  streamFakes.compileImpl = async (input, handlers, signal) => {
    server.compileCalls.push(input as CompileRequest);
    server.compileSignals.push(signal);
    if (server.failNextCompile) {
      server.failNextCompile = false;
      throw new WorkspaceApiError('Compile request details are invalid.', 400);
    }
    handlers.onEvent({ type: 'started', provider: 'deterministic' });
    handlers.onEvent({ type: 'segment', text: 'Reading your request…' });
    if (server.compileGate) await server.compileGate;
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    handlers.onEvent({ type: 'result', result: deterministicCompiler.compile(input) });
    handlers.onEvent({ type: 'completed' });
  };
}

function defaultServer() {
  const manifest = supportManifest();
  installFakeServer(makeDetail(manifest), [
    { version: 2, manifest: structuredClone(manifest), publishedAt: '2026-12-29T00:00:00.000Z' },
  ]);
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

function outlineRow(id: string): HTMLButtonElement {
  const row = document.getElementById(`studio-node-row-${id}`);
  if (!row) throw new Error(`outline row ${id} missing`);
  return row as HTMLButtonElement;
}

function outlineLabels(): string[] {
  const list = screen.getByRole('list', { name: 'Workflow outline' });
  return within(list).getAllByRole('listitem').map((item) => item.querySelector('.studio-node-label')?.textContent ?? '');
}

async function selectDraftRow() {
  fireEvent.click(await screen.findByRole('button', { name: 'Draft reply Model step' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  authState.user = { id: 'owner-a', email: 'owner@example.com' } as User;
  authState.ready = true;
  defaultServer();
});

describe('outline editor', () => {
  it('adds a step after the draft node with the keyboard alone', async () => {
    renderEditor();
    const menuButton = await screen.findByRole('button', { name: 'Actions for Draft reply' });
    menuButton.focus();
    expect(document.activeElement).toBe(menuButton);

    fireEvent.click(menuButton);
    const addItem = await screen.findByRole('menuitem', { name: 'Add step after' });
    expect(document.activeElement).toBe(addItem);
    fireEvent.keyDown(addItem, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Connect to…' }));

    fireEvent.click(screen.getByRole('menuitem', { name: 'Add step after' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Model step' }));

    await waitFor(() => expect(document.getElementById('studio-node-row-llm-1')).toBeTruthy());
    const labels = outlineLabels();
    const at = (text: string) => labels.findIndex((entry) => entry.includes(text));
    expect(at('Draft reply')).toBeGreaterThanOrEqual(0);
    expect(at('Model step')).toBe(at('Draft reply') + 1);
    expect(at('Approve ticket')).toBe(at('Model step') + 1);
    expect(await screen.findByLabelText('Prompt')).toBeInTheDocument();
  });

  it('delete moves focus to the next row and Undo restores the node and its edges', async () => {
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Search knowledge base' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));

    await waitFor(() => expect(document.activeElement).toBe(outlineRow('draft')));
    const notice = await screen.findByText(/removed/i);
    expect(notice).toHaveTextContent(/Undo/i);
    expect(notice.closest('[role="status"]')).toBeTruthy();
    expect(document.getElementById('studio-node-row-search')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByRole('button', { name: 'Search knowledge base Tool step' })).toBeTruthy();
    await waitFor(() => expect(server.putCalls.length).toBeGreaterThan(0), { timeout: 4000 });
    const saved = server.putCalls[server.putCalls.length - 1].manifest;
    expect(saved.workflow.nodes.some((node) => node.id === 'search')).toBe(true);
    expect(saved.workflow.edges.some((edge) => edge.id === 'e-search-draft')).toBe(true);
    expect(saved.workflow.edges.some((edge) => edge.id === 'e-start-search')).toBe(true);
  });

  it('the trigger has no Delete item', async () => {
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Support question' }));
    expect(await screen.findByRole('menuitem', { name: 'Add step after' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('disconnects an incoming edge from the row menu', async () => {
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Create ticket' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Disconnect' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Approve ticket/ }));
    const issues = await screen.findAllByText(/not reachable from trigger/);
    expect(issues.length).toBeGreaterThan(0);
    expect(screen.getByText(/"ticket" is not reachable/)).toBeInTheDocument();
  });
});

describe('draft autosave', () => {
  it('typing a prompt sends one PUT with the new manifest after the debounce', async () => {
    renderEditor();
    await selectDraftRow();
    const prompt = await screen.findByLabelText('Prompt');
    fireEvent.change(prompt, { target: { value: 'Be extra helpful.' } });
    expect(server.putCalls).toHaveLength(0);

    await waitFor(() => expect(server.putCalls).toHaveLength(1), { timeout: 4000 });
    expect(server.putCalls[0].revision).toBe(3);
    const draftNode = server.putCalls[0].manifest.workflow.nodes.find((node) => node.id === 'draft');
    if (!draftNode || draftNode.kind !== 'llm') throw new Error('draft node missing from PUT');
    expect(draftNode.config.prompt).toBe('Be extra helpful.');
    await waitFor(() => expect(screen.getByRole('status', { name: /save/i })).toHaveTextContent(/saved/i), { timeout: 4000 });
    expect(server.putCalls).toHaveLength(1);
  });

  it('a 409 shows the conflict choices and keeps the text', async () => {
    server.failNextPutWithConflict = true;
    renderEditor();
    await selectDraftRow();
    const prompt = await screen.findByLabelText('Prompt');
    fireEvent.change(prompt, { target: { value: 'Conflicting edit.' } });

    expect(await screen.findByText(/changed elsewhere/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save my version' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discard local changes' })).toBeInTheDocument();
    expect((screen.getByLabelText('Prompt') as HTMLTextAreaElement).value).toBe('Conflicting edit.');
  });

  it('the saved manifest never contains selectedId', async () => {
    renderEditor();
    await selectDraftRow();
    fireEvent.change(await screen.findByLabelText('Prompt'), { target: { value: 'No selection leak.' } });
    await waitFor(() => expect(server.putCalls).toHaveLength(1), { timeout: 4000 });
    expect(JSON.stringify(server.putCalls[0].manifest)).not.toContain('selectedId');
    const stored = window.localStorage.getItem('clab.agentDraft:owner-a:agent-1');
    if (stored) expect(stored).not.toContain('selectedId');
  });
});

describe('inspector and issues', () => {
  it('selecting an issue selects its node and links the error to its field', async () => {
    const manifest = supportManifest();
    manifest.tools = manifest.tools.filter((grant) => grant.toolId !== 'kb.search');
    installFakeServer(makeDetail(manifest), [{ version: 2, manifest: structuredClone(manifest), publishedAt: '2026-12-29T00:00:00.000Z' }]);
    renderEditor();

    fireEvent.click(await screen.findByRole('button', { name: /not granted/ }));
    const toolField = await screen.findByLabelText('Tool');
    expect((toolField as HTMLSelectElement).value).toBe('');
    const describedBy = toolField.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy ?? '')).toHaveTextContent(/not granted/);
  });

  it('grant access clears the tool issue', async () => {
    const manifest = supportManifest();
    manifest.tools = manifest.tools.filter((grant) => grant.toolId !== 'kb.search');
    installFakeServer(makeDetail(manifest), [{ version: 2, manifest: structuredClone(manifest), publishedAt: '2026-12-29T00:00:00.000Z' }]);
    renderEditor();

    fireEvent.click(await screen.findByRole('button', { name: /not granted/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Grant access' }));
    expect(await screen.findByText('No issues. This agent can be published.')).toBeInTheDocument();
    await waitFor(() => expect(server.putCalls.length).toBeGreaterThan(0), { timeout: 4000 });
    const saved = server.putCalls[server.putCalls.length - 1].manifest;
    expect(saved.tools).toContainEqual({ toolId: 'kb.search', scopes: ['kb:read'] });
  });
});

describe('version panel', () => {
  it('Publish lists one change and posts the current revision', async () => {
    renderEditor();
    await selectDraftRow();
    fireEvent.change(await screen.findByLabelText('Prompt'), { target: { value: 'Publish me.' } });
    await waitFor(() => expect(server.detail.revision).toBe(4), { timeout: 4000 });

    fireEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    const group = await screen.findByRole('group', { name: 'Confirm publishing' });
    expect(within(group).getAllByRole('listitem')).toHaveLength(1);
    expect(within(group).getByText(/workflow\.nodes\.draft\.config\.prompt/)).toBeInTheDocument();

    fireEvent.click(within(group).getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(server.publishCalls).toEqual([{ revision: 4 }]));
    expect(await screen.findByText(/Version 3 published/)).toBeInTheDocument();
  });

  it('Publish is disabled for a manifest with an unreachable node', async () => {
    const manifest = supportManifest();
    manifest.workflow.edges = manifest.workflow.edges.filter((edge) => edge.id !== 'e-draft-approve');
    installFakeServer(makeDetail(manifest), [{ version: 2, manifest: structuredClone(manifest), publishedAt: '2026-12-29T00:00:00.000Z' }]);
    renderEditor();

    expect(await screen.findByText(/"approve" is not reachable/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish version' })).toBeDisabled();
  });
});

describe('studio canvas editing', () => {
  async function canvasNode(name: RegExp): Promise<HTMLButtonElement> {
    const graph = await screen.findByRole('group', { name: /workflow graph/i });
    const buttons = within(graph).getAllByRole('button', { name });
    const nodeButton = buttons.find((button) => !button.getAttribute('aria-label')?.startsWith('Connect from'));
    if (!nodeButton) throw new Error(`canvas node button matching ${name} missing`);
    return nodeButton as HTMLButtonElement;
  }

  function savedDraftPosition(): { x: number; y: number } | undefined {
    const saved = server.putCalls[server.putCalls.length - 1]?.manifest;
    return saved?.workflow.nodes.find((node) => node.id === 'draft')?.position;
  }

  it('dragging a node dispatches one snapped moveNode on drop, none before', async () => {
    renderEditor();
    const draftButton = await canvasNode(/Draft reply/);

    fireEvent.pointerDown(draftButton, { clientX: 100, clientY: 100, button: 0, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 124, clientY: 108, pointerId: 1 });
    expect(server.putCalls).toHaveLength(0);

    fireEvent.pointerUp(window, { clientX: 124, clientY: 108, pointerId: 1 });
    await waitFor(() => expect(server.putCalls.length).toBeGreaterThan(0), { timeout: 4000 });
    expect(savedDraftPosition()).toEqual({ x: 464, y: 168 });
    expect(await screen.findByText(/Moved “Draft reply” to 464, 168/)).toBeInTheDocument();
  });

  it('Escape mid-drag cancels the move and leaves the position unchanged', async () => {
    renderEditor();
    const draftButton = await canvasNode(/Draft reply/);

    fireEvent.pointerDown(draftButton, { clientX: 100, clientY: 100, button: 0, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 160, clientY: 140, pointerId: 1 });
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(window, { clientX: 160, clientY: 140, pointerId: 1 });

    expect(await screen.findByText('Move cancelled.')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(server.putCalls).toHaveLength(0);
    const nodeEl = document.querySelector('[data-canvas-node-id="draft"]') as HTMLElement | null;
    expect(nodeEl?.style.left).toBe('440px');
  });

  it('Alt+arrow keys move the selected canvas node without a pointer', async () => {
    renderEditor();
    const draftButton = await canvasNode(/Draft reply/);
    draftButton.focus();
    fireEvent.keyDown(draftButton, { key: 'ArrowDown', altKey: true });

    await waitFor(() => expect(server.putCalls.length).toBeGreaterThan(0), { timeout: 4000 });
    expect(savedDraftPosition()).toEqual({ x: 440, y: 168 });
    expect(await screen.findByText(/Moved “Draft reply” to 440, 168/)).toBeInTheDocument();
  });
});

describe('studio canvas port connections', () => {
  async function canvasNode(name: RegExp): Promise<HTMLButtonElement> {
    const graph = await screen.findByRole('group', { name: /workflow graph/i });
    const buttons = within(graph).getAllByRole('button', { name });
    const nodeButton = buttons.find((button) => !button.getAttribute('aria-label')?.startsWith('Connect from'));
    if (!nodeButton) throw new Error(`canvas node button matching ${name} missing`);
    return nodeButton as HTMLButtonElement;
  }

  function savedEdges() {
    return server.putCalls[server.putCalls.length - 1]?.manifest.workflow.edges ?? [];
  }

  it('connects by keyboard: port button, then target step', async () => {
    renderEditor();
    const port = await screen.findByRole('button', { name: 'Connect from Approve ticket approved port' });
    fireEvent.click(port);
    expect(await screen.findByText(/Choose a target step for the approved port/)).toBeInTheDocument();

    fireEvent.click(await canvasNode(/No ticket/));
    await waitFor(() => expect(server.putCalls.length).toBeGreaterThan(0), { timeout: 4000 });
    const edges = savedEdges();
    expect(edges).toContainEqual(expect.objectContaining({ from: 'approve', fromPort: 'approved', to: 'no-ticket' }));
    expect(edges).not.toContainEqual(expect.objectContaining({ from: 'approve', fromPort: 'approved', to: 'ticket' }));
  });

  it('connects by dragging a port onto a target step', async () => {
    renderEditor();
    const port = await screen.findByRole('button', { name: 'Connect from Approve ticket rejected port' });
    fireEvent.pointerDown(port, { clientX: 10, clientY: 10, button: 0, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 18, clientY: 16, pointerId: 1 });
    const ticketEl = document.querySelector('[data-canvas-node-id="ticket"]');
    if (!ticketEl) throw new Error('ticket canvas node missing');
    fireEvent.pointerOver(ticketEl, { clientX: 20, clientY: 20 });
    fireEvent.pointerUp(window, { clientX: 20, clientY: 20, pointerId: 1 });

    await waitFor(() => expect(server.putCalls.length).toBeGreaterThan(0), { timeout: 4000 });
    expect(savedEdges()).toContainEqual(expect.objectContaining({ from: 'approve', fromPort: 'rejected', to: 'ticket' }));
    expect(await screen.findByText(/Connected “Approve ticket” \(rejected\) to “Create ticket”/)).toBeInTheDocument();
  });

  it('refuses to connect into the trigger and leaves the manifest unchanged', async () => {
    renderEditor();
    const port = await screen.findByRole('button', { name: 'Connect from Approve ticket approved port' });
    fireEvent.click(port);
    fireEvent.click(await canvasNode(/Support question/));

    expect(await screen.findByText(/Cannot connect into the trigger step/)).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(server.putCalls).toHaveLength(0);
  });
});

describe('studio views', () => {
  it('tree view selects the same node as the outline', async () => {
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Tree' }));

    const tree = await screen.findByRole('region', { name: 'Workflow tree' });
    const ticket = within(tree).getByRole('button', { name: /Create ticket Tool step If approved/ });
    fireEvent.click(ticket);
    await waitFor(() => expect(outlineRow('ticket')).toHaveAttribute('aria-pressed', 'true'));
  });

  it('dependency view lists upstream and downstream steps and selects on click', async () => {
    renderEditor();
    await selectDraftRow();
    fireEvent.click(await screen.findByRole('button', { name: 'Dependencies' }));

    const dependencies = await screen.findByRole('region', { name: 'Dependencies' });
    const downstream = within(dependencies).getByRole('button', { name: /Approve ticket/ });
    expect(within(dependencies).getByRole('button', { name: /Search knowledge base/ })).toBeInTheDocument();
    fireEvent.click(downstream);
    await waitFor(() => expect(outlineRow('approve')).toHaveAttribute('aria-pressed', 'true'));
  });

  it('mind map shows the trigger branch with every reachable step', async () => {
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Mind map' }));

    const mindMap = await screen.findByRole('region', { name: 'Mind map' });
    expect(within(mindMap).getByText('Support question')).toBeInTheDocument();
    expect(within(mindMap).queryByText('Unconnected')).toBeNull();
    fireEvent.click(within(mindMap).getByRole('button', { name: 'No ticket' }));
    await waitFor(() => expect(outlineRow('no-ticket')).toHaveAttribute('aria-pressed', 'true'));
  });
});

describe('studio command palette and split pane', () => {
  it('runs a command by keyboard: search, Enter adds and selects the step', async () => {
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Commands' }));
    const input = await screen.findByLabelText('Search commands');
    fireEvent.change(input, { target: { value: 'add model' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(document.getElementById('studio-node-row-llm-1')).toBeTruthy());
    expect(screen.queryByLabelText('Search commands')).toBeNull();
  });

  it('opens with Ctrl+K', async () => {
    renderEditor();
    await screen.findByRole('button', { name: 'Commands' });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(await screen.findByLabelText('Search commands')).toBeInTheDocument();
  });

  it('resizes the inspector with the separator keyboard path', async () => {
    renderEditor();
    const separator = await screen.findByRole('separator', { name: 'Resize inspector panel' });
    expect(separator).toHaveAttribute('aria-valuenow', '340');
    fireEvent.keyDown(separator, { key: 'ArrowLeft' });
    expect(separator).toHaveAttribute('aria-valuenow', '356');
    fireEvent.keyDown(separator, { key: 'ArrowRight' });
    expect(separator).toHaveAttribute('aria-valuenow', '340');
  });

  it('canvas groups toggle outlines branches and the minimap shows every node', async () => {
    renderEditor();
    const graph = await screen.findByRole('group', { name: /workflow graph/i });
    expect(graph.querySelector('.studio-canvas-group-label')).toBeNull();
    expect(within(graph).getByRole('button', { name: 'Recenter canvas from minimap' })).toBeInTheDocument();
    expect(graph.querySelectorAll('[data-minimap-node]')).toHaveLength(7);

    fireEvent.click(screen.getByRole('button', { name: 'Groups' }));
    await waitFor(() => expect(graph.querySelector('.studio-canvas-group-label')?.textContent).toBe('Search knowledge base'));
  });
});

describe('studio themes', () => {
  function editorRoot(): HTMLElement {
    const root = document.querySelector('.studio-editor');
    if (!root) throw new Error('studio editor root missing');
    return root as HTMLElement;
  }

  it('defaults to system (light in this environment) and persists Dark without touching the manifest', async () => {
    renderEditor();
    const themeSelect = await screen.findByLabelText('Studio theme');
    expect((themeSelect as HTMLSelectElement).value).toBe('system');
    expect(editorRoot()).toHaveAttribute('data-studio-theme', 'light');

    fireEvent.change(themeSelect, { target: { value: 'dark' } });
    await waitFor(() => expect(editorRoot()).toHaveAttribute('data-studio-theme', 'dark'));
    expect(editorRoot()).toHaveClass('dark');
    expect(window.localStorage.getItem('clab.studioTheme:owner-a')).toBe('dark');
    expect(server.putCalls).toHaveLength(0);
  });

  it('restores the persisted theme preference on reload', async () => {
    window.localStorage.setItem('clab.studioTheme:owner-a', 'dark');
    renderEditor();
    const themeSelect = await screen.findByLabelText('Studio theme');
    expect((themeSelect as HTMLSelectElement).value).toBe('dark');
    expect(editorRoot()).toHaveAttribute('data-studio-theme', 'dark');
  });

  it('system mode follows prefers-color-scheme changes', async () => {
    const listeners: ((event: MediaQueryListEvent) => void)[] = [];
    const mql = {
      matches: false,
      media: '(prefers-color-scheme: dark)',
      onchange: null,
      addEventListener: (_type: string, callback: (event: MediaQueryListEvent) => void) => { listeners.push(callback); },
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    } as unknown as MediaQueryList;
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => (query.includes('prefers-color-scheme') ? mql : original(query));
    try {
      renderEditor();
      await screen.findByLabelText('Studio theme');
      expect(editorRoot()).toHaveAttribute('data-studio-theme', 'light');
      (mql as { matches: boolean }).matches = true;
      act(() => { listeners.forEach((listener) => listener({ matches: true } as MediaQueryListEvent)); });
      await waitFor(() => expect(editorRoot()).toHaveAttribute('data-studio-theme', 'dark'));
    } finally {
      window.matchMedia = original;
    }
  });
});

function compilerServer() {
  const manifest = supportManifest();
  installFakeServer(makeDetail(manifest), [
    { version: 2, manifest: structuredClone(manifest), publishedAt: '2026-12-29T00:00:00.000Z' },
  ], { compiler: true });
}

function renderStudioHome() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={['/studio']}>
        <Routes>
          <Route path="/studio" element={<StudioPage />} />
          <Route path="/studio/:agentId" element={<StudioPage />} />
        </Routes>
      </MemoryRouter>
    </SWRConfig>,
  );
}

describe('prompt creation panel', () => {
  it('is absent when capabilities do not advertise the compiler', async () => {
    renderStudioHome();
    await screen.findByRole('button', { name: 'Create agent from template Hotel booking' });
    expect(screen.queryByLabelText('Describe the agent you want')).not.toBeInTheDocument();
  });

  it('previews a compiled draft, labelled deterministic, with steps and scopes', async () => {
    compilerServer();
    renderStudioHome();
    const prompt = await screen.findByLabelText('Describe the agent you want');
    fireEvent.change(prompt, {
      target: { value: 'Create an agent that searches hotels for a city and books one for a guest, called Kyoto concierge' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));

    const preview = await screen.findByRole('region', { name: 'Compiled draft preview' });
    expect(within(preview).getByText(/deterministic compiler/i)).toBeInTheDocument();
    expect(within(preview).getByText('Hotel booking')).toBeInTheDocument();
    expect(within(preview).getByRole('heading', { name: 'Kyoto concierge' })).toBeInTheDocument();
    expect(within(preview).getByText('Book hotel')).toBeInTheDocument();
    expect(within(preview).getByText(/hotel:book/)).toBeInTheDocument();
    expect(server.compileCalls).toHaveLength(1);
    expect(server.compileCalls[0].base).toBeUndefined();
  });

  it('round-trips a clarification question before previewing', async () => {
    compilerServer();
    renderStudioHome();
    const prompt = await screen.findByLabelText('Describe the agent you want');
    fireEvent.change(prompt, { target: { value: 'make an agent please' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));

    const choose = await screen.findByLabelText('Which kind of agent should I create?');
    fireEvent.change(choose, { target: { value: 'device-telemetry' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    const preview = await screen.findByRole('region', { name: 'Compiled draft preview' });
    expect(within(preview).getByRole('heading', { name: 'Device telemetry' })).toBeInTheDocument();
    expect(server.compileCalls).toHaveLength(2);
    expect(server.compileCalls[1].answers).toEqual({ template: 'device-telemetry' });
  });

  it('creates the agent from the compiled manifest and opens the editor', async () => {
    compilerServer();
    renderStudioHome();
    const prompt = await screen.findByLabelText('Describe the agent you want');
    fireEvent.change(prompt, {
      target: { value: 'Create an agent that searches hotels for a city and books one for a guest, called Kyoto concierge' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));
    await screen.findByRole('region', { name: 'Compiled draft preview' });

    fireEvent.click(screen.getByRole('button', { name: 'Create agent from this description' }));

    await screen.findByRole('button', { name: 'Book hotel Tool step' });
    expect(server.createdManifests).toHaveLength(1);
    expect(server.createdManifests[0].name).toBe('Kyoto concierge');
    expect(server.createdManifests[0].workflow.nodes.map((node) => node.id)).toEqual(
      expect.arrayContaining(['start', 'search', 'book', 'done']),
    );
  });

  it('surfaces a compile failure without previewing or navigating', async () => {
    compilerServer();
    server.failNextCompile = true;
    renderStudioHome();
    const prompt = await screen.findByLabelText('Describe the agent you want');
    fireEvent.change(prompt, { target: { value: 'searches hotels and books a hotel' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Compile request details are invalid.');
    expect(screen.queryByRole('region', { name: 'Compiled draft preview' })).not.toBeInTheDocument();
    expect(server.createdManifests).toHaveLength(0);
  });
});

describe('conversational edit panel', () => {
  it('does not render the toggle without the compiler capability', async () => {
    renderEditor();
    await screen.findByRole('button', { name: 'Actions for Draft reply' });
    expect(screen.queryByRole('button', { name: 'Describe a change' })).not.toBeInTheDocument();
  });

  it('opens with focus in the prompt and returns focus to the toggle on close', async () => {
    compilerServer();
    renderEditor();
    const toggle = await screen.findByRole('button', { name: 'Describe a change' });
    fireEvent.click(toggle);
    const input = await screen.findByLabelText('Describe the change you want');
    expect(document.activeElement).toBe(input);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(toggle);
    expect(screen.queryByLabelText('Describe the change you want')).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(toggle));
  });

  it('names the selected step when one is selected', async () => {
    compilerServer();
    renderEditor();
    await selectDraftRow();
    fireEvent.click(screen.getByRole('button', { name: 'Describe a change' }));
    expect(await screen.findByText(/applies to/i)).toHaveTextContent('Draft reply');
  });

  it('proposes an approval splice, reviews it, and applies it through dispatch', async () => {
    compilerServer();
    renderEditor();
    await screen.findByRole('button', { name: 'Actions for Draft reply' });
    fireEvent.click(screen.getByRole('button', { name: 'Describe a change' }));
    const input = await screen.findByLabelText('Describe the change you want');
    fireEvent.change(input, { target: { value: 'add an approval step before Create ticket' } });
    fireEvent.click(screen.getByRole('button', { name: 'Propose change' }));

    const preview = await screen.findByRole('region', { name: 'Proposed change preview' });
    expect(within(preview).getByText(/deterministic compiler/i)).toBeInTheDocument();
    expect(within(preview).getByText(/Add.*Approval/)).toBeInTheDocument();
    expect(within(preview).getByText(/workflow\.nodes\.approval-1/)).toBeInTheDocument();
    expect(server.compileCalls).toHaveLength(1);
    expect(server.compileCalls[0].prompt).toBe('add an approval step before Create ticket');
    expect(server.compileCalls[0].base?.workflow.nodes).toHaveLength(7);
    expect(server.compileCalls[0].selectionNodeId).toBeUndefined();

    fireEvent.click(within(preview).getByRole('button', { name: 'Apply proposed change' }));
    await waitFor(() => {
      expect(outlineLabels().some((label) => label.includes('Approval'))).toBe(true);
    });
    // Panel closed after apply; reopening starts clean (no stale proposal).
    expect(screen.queryByLabelText('Describe the change you want')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Describe a change' }));
    await screen.findByLabelText('Describe the change you want');
    expect(screen.queryByRole('region', { name: 'Proposed change preview' })).not.toBeInTheDocument();
  });

  it('blocks Apply and lists issues when the proposal would break the workflow', async () => {
    compilerServer();
    renderEditor();
    await screen.findByRole('button', { name: 'Actions for Draft reply' });
    fireEvent.click(screen.getByRole('button', { name: 'Describe a change' }));
    const input = await screen.findByLabelText('Describe the change you want');
    fireEvent.change(input, { target: { value: 'remove the approval step' } });
    fireEvent.click(screen.getByRole('button', { name: 'Propose change' }));

    const preview = await screen.findByRole('region', { name: 'Proposed change preview' });
    expect(within(preview).getAllByText(/not reachable/i).length).toBeGreaterThan(0);
    expect(within(preview).getByRole('button', { name: 'Apply proposed change' })).toBeDisabled();
  });

  it('shows a refusal and leaves the draft untouched', async () => {
    compilerServer();
    renderEditor();
    await screen.findByRole('button', { name: 'Actions for Draft reply' });
    const before = outlineLabels();
    fireEvent.click(screen.getByRole('button', { name: 'Describe a change' }));
    const input = await screen.findByLabelText('Describe the change you want');
    fireEvent.change(input, { target: { value: 'make the workflow much faster' } });
    fireEvent.click(screen.getByRole('button', { name: 'Propose change' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/safe edit/i);
    expect(outlineLabels()).toEqual(before);
    expect(server.putCalls).toHaveLength(0);
  });

  it('dismisses a proposal, closes the panel, and returns focus to the toggle', async () => {
    compilerServer();
    renderEditor();
    await screen.findByRole('button', { name: 'Actions for Draft reply' });
    const toggle = screen.getByRole('button', { name: 'Describe a change' });
    fireEvent.click(toggle);
    const input = await screen.findByLabelText('Describe the change you want');
    fireEvent.change(input, { target: { value: 'rename the agent to Support helper' } });
    fireEvent.click(screen.getByRole('button', { name: 'Propose change' }));
    const preview = await screen.findByRole('region', { name: 'Proposed change preview' });

    fireEvent.click(within(preview).getByRole('button', { name: 'Dismiss proposal' }));
    expect(screen.queryByLabelText('Describe the change you want')).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(toggle));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('round-trips a tool clarification into a proposal', async () => {
    compilerServer();
    renderEditor();
    await screen.findByRole('button', { name: 'Actions for Draft reply' });
    fireEvent.click(screen.getByRole('button', { name: 'Describe a change' }));
    const input = await screen.findByLabelText('Describe the change you want');
    fireEvent.change(input, { target: { value: 'add a send email step' } });
    fireEvent.click(screen.getByRole('button', { name: 'Propose change' }));

    const choose = await screen.findByLabelText('Which tool should the new step use?');
    fireEvent.change(choose, { target: { value: 'kb.search' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    const preview = await screen.findByRole('region', { name: 'Proposed change preview' });
    expect(within(preview).getByText(/Search knowledge base/)).toBeInTheDocument();
    expect(server.compileCalls).toHaveLength(2);
    expect(server.compileCalls[1].answers).toEqual({ tool: 'kb.search' });
    expect(server.compileCalls[1].selectionNodeId).toBeUndefined();
  });

  it('shows streamed segments in a polite live region without moving focus from the prompt', async () => {
    compilerServer();
    let releaseGate!: () => void;
    server.compileGate = new Promise<void>((resolve) => { releaseGate = resolve; });
    renderEditor();
    await screen.findByRole('button', { name: 'Actions for Draft reply' });
    fireEvent.click(screen.getByRole('button', { name: 'Describe a change' }));
    const input = await screen.findByLabelText('Describe the change you want');
    fireEvent.change(input, { target: { value: 'add an approval step before Create ticket' } });
    fireEvent.click(screen.getByRole('button', { name: 'Propose change' }));

    const progress = await screen.findByRole('status', { name: 'Compiler progress' });
    expect(within(progress).getByText('Reading your request…')).toBeInTheDocument();
    expect(progress).toHaveAttribute('aria-live', 'polite');
    // Still mid-stream (gate held): no preview yet, and focus never left the prompt.
    expect(screen.queryByRole('region', { name: 'Proposed change preview' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(input);

    releaseGate();
    const preview = await screen.findByRole('region', { name: 'Proposed change preview' });
    expect(within(preview).getByText(/Add.*Approval/)).toBeInTheDocument();
  });

  it('cancels an in-flight stream without showing an error', async () => {
    compilerServer();
    let releaseGate!: () => void;
    server.compileGate = new Promise<void>((resolve) => { releaseGate = resolve; });
    renderEditor();
    await screen.findByRole('button', { name: 'Actions for Draft reply' });
    fireEvent.click(screen.getByRole('button', { name: 'Describe a change' }));
    const input = await screen.findByLabelText('Describe the change you want');
    fireEvent.change(input, { target: { value: 'add an approval step before Create ticket' } });
    fireEvent.click(screen.getByRole('button', { name: 'Propose change' }));
    await screen.findByRole('status', { name: 'Compiler progress' });

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    releaseGate();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Propose change' })).not.toBeDisabled();
    });
    expect(server.compileSignals[0]?.aborted).toBe(true);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Proposed change preview' })).not.toBeInTheDocument();
  });

  it('retries after a stream failure and then previews the proposal', async () => {
    compilerServer();
    server.failNextCompile = true;
    renderEditor();
    await screen.findByRole('button', { name: 'Actions for Draft reply' });
    fireEvent.click(screen.getByRole('button', { name: 'Describe a change' }));
    const input = await screen.findByLabelText('Describe the change you want');
    fireEvent.change(input, { target: { value: 'add an approval step before Create ticket' } });
    fireEvent.click(screen.getByRole('button', { name: 'Propose change' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid/i);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    const preview = await screen.findByRole('region', { name: 'Proposed change preview' });
    expect(within(preview).getByText(/Add.*Approval/)).toBeInTheDocument();
    expect(server.compileCalls).toHaveLength(2);
    expect(server.compileCalls[1].prompt).toBe('add an approval step before Create ticket');
  });
});

describe('execution profiles panel', () => {
  async function profilesRegion(): Promise<HTMLElement> {
    return screen.findByRole('region', { name: 'Profiles' });
  }

  it('creates a profile and snapshots the published version with its digest', async () => {
    renderEditor();
    const region = await profilesRegion();
    fireEvent.change(within(region).getByLabelText('New profile name'), { target: { value: 'Booking flow' } });
    fireEvent.click(within(region).getByRole('button', { name: 'Create profile' }));
    expect(await within(region).findByText('Booking flow')).toBeInTheDocument();

    fireEvent.click(within(region).getByRole('button', { name: 'Snapshot Booking flow' }));
    expect(await within(region).findByText(/v1 · agent v2/)).toBeInTheDocument();
    expect(server.profileVersions.get('profile-1')).toHaveLength(1);
    expect(server.profileVersions.get('profile-1')?.[0]).toMatchObject({ version: 1, agentVersion: 2 });
  });

  it('surfaces a duplicate-name conflict from the server', async () => {
    renderEditor();
    const region = await profilesRegion();
    const nameInput = within(region).getByLabelText('New profile name');
    fireEvent.change(nameInput, { target: { value: 'Booking flow' } });
    fireEvent.click(within(region).getByRole('button', { name: 'Create profile' }));
    expect(await within(region).findByText('Booking flow')).toBeInTheDocument();
    fireEvent.change(nameInput, { target: { value: 'booking FLOW' } });
    fireEvent.click(within(region).getByRole('button', { name: 'Create profile' }));
    expect(await within(region).findByRole('alert')).toHaveTextContent(/already exists/i);
  });

  it('disables snapshotting until a version is published', async () => {
    const manifest = supportManifest();
    installFakeServer(makeDetail(manifest), [], { profiles: [{ name: 'Booking flow', description: '', versions: 0 }] });
    server.detail = { ...server.detail, latestVersion: null };
    renderEditor();
    const region = await profilesRegion();
    expect(await within(region).findByText('Booking flow')).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: 'Snapshot Booking flow' })).toBeDisabled();
    expect(within(region).getByText(/Publish a version before snapshotting/i)).toBeInTheDocument();
  });

  it('pins a version as release and unpins it without touching the version', async () => {
    const manifest = supportManifest();
    installFakeServer(makeDetail(manifest), [
      { version: 2, manifest: structuredClone(manifest), publishedAt: '2026-12-29T00:00:00.000Z' },
    ], { profiles: [{ name: 'Booking flow', description: '', versions: 1 }] });
    renderEditor();
    const region = await profilesRegion();
    expect(await within(region).findByText(/v1 · agent v2/)).toBeInTheDocument();

    fireEvent.change(within(region).getByLabelText('Pin purpose'), { target: { value: 'release' } });
    fireEvent.click(within(region).getByRole('button', { name: 'Pin version' }));
    expect(await within(region).findByText(/release · v1/)).toBeInTheDocument();

    fireEvent.click(within(region).getByRole('button', { name: 'Unpin release v1' }));
    await waitFor(() => expect(within(region).queryByText(/release · v1/)).not.toBeInTheDocument());
    expect(within(region).getByText(/v1 · agent v2/)).toBeInTheDocument();
    expect(server.profileVersions.get('profile-1')).toHaveLength(1);
  });

  it('renames a profile inline and deletes it only after confirmation', async () => {
    const manifest = supportManifest();
    installFakeServer(makeDetail(manifest), [
      { version: 2, manifest: structuredClone(manifest), publishedAt: '2026-12-29T00:00:00.000Z' },
    ], { profiles: [{ name: 'Booking flow', description: '', versions: 0 }] });
    renderEditor();
    const region = await profilesRegion();
    expect(await within(region).findByText('Booking flow')).toBeInTheDocument();

    fireEvent.click(within(region).getByRole('button', { name: 'Rename Booking flow' }));
    fireEvent.change(within(region).getByLabelText('Profile name'), { target: { value: 'Renamed flow' } });
    fireEvent.click(within(region).getByRole('button', { name: 'Save name' }));
    expect(await within(region).findByText('Renamed flow')).toBeInTheDocument();

    fireEvent.click(within(region).getByRole('button', { name: 'Delete Renamed flow' }));
    const confirm = within(region).getByRole('group', { name: 'Confirm deleting Renamed flow' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete profile' }));
    await waitFor(() => expect(within(region).queryByText('Renamed flow')).not.toBeInTheDocument());
    expect(server.profiles).toEqual([]);
  });
});

describe('selection-aware commands (item 174)', () => {
  it('shift-selects steps, groups them as data, duplicates the selection, and deletes it by keyboard', async () => {
    renderEditor();
    await screen.findByRole('button', { name: 'Draft reply Model step' });
    const searchRow = outlineRow('search');
    const draftRow = outlineRow('draft');

    fireEvent.click(searchRow);
    expect(await screen.findByText('1 selected')).toBeInTheDocument();
    fireEvent.click(draftRow, { shiftKey: true });
    expect(await screen.findByText('2 selected')).toBeInTheDocument();
    expect(searchRow).toHaveAttribute('aria-pressed', 'true');
    expect(draftRow).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Group' }));
    await waitFor(() => expect(server.putCalls.length).toBeGreaterThan(0), { timeout: 4000 });
    let saved = server.putCalls[server.putCalls.length - 1].manifest;
    expect(saved.workflow.nodes.find((node) => node.id === 'search')?.groupId).toBe('g-1');
    expect(saved.workflow.nodes.find((node) => node.id === 'draft')?.groupId).toBe('g-1');
    expect(await screen.findAllByText(/Group g-1/)).toHaveLength(2);

    const putsBeforeDuplicate = server.putCalls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    await waitFor(() => expect(server.putCalls.length).toBeGreaterThan(putsBeforeDuplicate), { timeout: 4000 });
    saved = server.putCalls[server.putCalls.length - 1].manifest;
    expect(saved.workflow.nodes.some((node) => node.id === 'search-copy')).toBe(true);
    expect(saved.workflow.nodes.some((node) => node.id === 'draft-copy')).toBe(true);
    expect(screen.getByText('2 selected')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Delete' });
    await waitFor(() => expect(document.getElementById('studio-node-row-search-copy')).toBeNull());
    expect(screen.queryByText('2 selected')).not.toBeInTheDocument();
  });

  it('disables Duplicate and Delete when the selection includes the trigger', async () => {
    renderEditor();
    await screen.findByRole('button', { name: 'Draft reply Model step' });
    fireEvent.click(outlineRow('start'));
    fireEvent.click(outlineRow('search'), { shiftKey: true });
    expect(await screen.findByText('2 selected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Duplicate' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Group' })).toBeEnabled();
  });
});
