import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectionsPanel } from '../../pages/studio/ConnectionsPanel';
import { workspaceFetcher, workspaceMutation } from '../../pages/workspaceApi';

vi.mock('../../pages/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/workspaceApi')>();
  return { ...actual, workspaceFetcher: vi.fn(), workspaceMutation: vi.fn() };
});

const fetcher = vi.mocked(workspaceFetcher);
const mutation = vi.mocked(workspaceMutation);

interface FakeConnection {
  id: string; kind: string; provider: string; label: string; status: string;
  scopes: string[]; externalAccount: string | null; hasSecret: boolean; createdAt: string;
}
interface FakeServer {
  id: string; name: string; endpoint: string; transport: string; status: string; createdAt: string;
}
interface FakeTool {
  id: string; serverId: string; name: string; description: string; schemaHash: string; status: string;
}

const state = {
  connections: [] as FakeConnection[],
  servers: [] as FakeServer[],
  tools: {} as Record<string, FakeTool[]>,
  agents: [{ id: 'agent-1', name: 'Support triage', revision: 1, latestVersion: 1, updatedAt: '2026-12-30T00:00:00.000Z' }],
  grants: [] as { id: string; agentId: string; connectionId: string; toolIds: string[] | null; createdAt: string }[],
};

const baseConnection: FakeConnection = {
  id: 'conn-1', kind: 'oauth', provider: 'mock', label: 'Mock OAuth',
  status: 'pending', scopes: [], externalAccount: null, hasSecret: false,
  createdAt: '2026-12-30T00:00:00.000Z',
};

function resetState() {
  state.connections = [{ ...baseConnection }];
  state.servers = [{
    id: 'srv-1', name: 'Docs MCP', endpoint: 'https://docs.example.com/mcp',
    transport: 'http', status: 'trusted', createdAt: '2026-12-30T00:00:00.000Z',
  }];
  state.tools = {
    'srv-1': [
      { id: 'tool-1', serverId: 'srv-1', name: 'search', description: 'Search', schemaHash: 'a'.repeat(64), status: 'active' },
      { id: 'tool-2', serverId: 'srv-1', name: 'fetch', description: 'Fetch', schemaHash: 'b'.repeat(64), status: 'quarantined' },
    ],
  };
  state.agents = [{ id: 'agent-1', name: 'Support triage', revision: 1, latestVersion: 1, updatedAt: '2026-12-30T00:00:00.000Z' }];
  state.grants = [];
}

function fakeFetch(url: string): unknown {
  if (url === '/api/agents/connections') return { ok: true, connections: state.connections };
  if (url === '/api/agents/mcp-servers') return { ok: true, servers: state.servers };
  if (url === '/api/agents') return { ok: true, agents: state.agents };
  const toolsMatch = /^\/api\/agents\/mcp-servers\/([^/]+)\/tools$/.exec(url);
  if (toolsMatch) return { ok: true, tools: state.tools[toolsMatch[1]] ?? [] };
  const grantsMatch = /^\/api\/agents\/([^/]+)\/connection-grants$/.exec(url);
  if (grantsMatch) {
    return { ok: true, grants: state.grants.filter((g) => g.agentId === grantsMatch[1]) };
  }
  throw new Error(`unexpected GET ${url}`);
}

function fakeMutate(url: string, _method: string, body?: unknown): unknown {
  const payload = (body ?? {}) as Record<string, unknown>;
  if (url === '/api/agents/connections') {
    const created: FakeConnection = {
      id: `conn-${state.connections.length + 1}`, kind: String(payload.kind), provider: 'mock',
      label: String(payload.label), status: 'pending', scopes: [], externalAccount: null,
      hasSecret: typeof payload.secret === 'string' && payload.secret.length > 0,
      createdAt: '2026-12-30T00:01:00.000Z',
    };
    state.connections = [...state.connections, created];
    return { ok: true, connection: created };
  }
  if (url.endsWith('/oauth/begin')) {
    return { ok: true, authorizeUrl: 'https://mock.invalid/authorize?state=state-1&code_challenge_method=S256' };
  }
  if (url.endsWith('/oauth/mock-redirect')) {
    return { ok: true, code: 'code-1', state: 'state-1' };
  }
  if (url.endsWith('/oauth/callback')) {
    const id = url.split('/')[4];
    state.connections = state.connections.map((c) => (c.id === id
      ? { ...c, status: 'connected', hasSecret: true, externalAccount: 'mock-user@example.invalid' }
      : c));
    return { ok: true, connection: state.connections.find((c) => c.id === id) };
  }
  if (url.endsWith('/disconnect')) {
    const id = url.split('/')[4];
    state.connections = state.connections.map((c) => (c.id === id
      ? { ...c, status: 'disconnected', hasSecret: false, externalAccount: null }
      : c));
    return undefined;
  }
  if (url === '/api/agents/mcp-servers') {
    const created: FakeServer = {
      id: `srv-${state.servers.length + 1}`, name: String(payload.name), endpoint: String(payload.endpoint),
      transport: 'http', status: 'pending', createdAt: '2026-12-30T00:01:00.000Z',
    };
    state.servers = [...state.servers, created];
    state.tools[created.id] = [];
    return { ok: true, server: created };
  }
  if (url.endsWith('/discover')) {
    const id = url.split('/')[4];
    state.servers = state.servers.map((s) => (s.id === id ? { ...s, status: 'trusted' } : s));
    const server = state.servers.find((s) => s.id === id);
    const tools = state.tools[id] ?? [];
    return { ok: true, server, tools, quarantined: tools.filter((t) => t.status === 'quarantined').length };
  }
  if (url.endsWith('/reaccept')) {
    const toolId = url.split('/')[6];
    for (const list of Object.values(state.tools)) {
      for (const tool of list) if (tool.id === toolId) tool.status = 'active';
    }
    const all = Object.values(state.tools).flat();
    return { ok: true, tool: all.find((t) => t.id === toolId) };
  }
  const grantCreate = /^\/api\/agents\/([^/]+)\/connection-grants$/.exec(url);
  if (grantCreate && _method === 'POST') {
    const grant = {
      id: `grant-${state.grants.length + 1}`, agentId: grantCreate[1],
      connectionId: String(payload.connectionId), toolIds: null, createdAt: '2026-12-30T00:02:00.000Z',
    };
    state.grants = [...state.grants, grant];
    return { ok: true, grant };
  }
  const grantDelete = /^\/api\/agents\/([^/]+)\/connection-grants\/([^/]+)$/.exec(url);
  if (grantDelete && _method === 'DELETE') {
    state.grants = state.grants.filter((g) => g.id !== grantDelete[2]);
    return { ok: true, grant: { id: grantDelete[2] } };
  }
  throw new Error(`unexpected mutation ${_method} ${url}`);
}

function renderPanel() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <ConnectionsPanel />
    </SWRConfig>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  resetState();
  fetcher.mockImplementation((url: string) => Promise.resolve(fakeFetch(url)));
  mutation.mockImplementation(((url: string, method: string, body?: unknown) =>
    Promise.resolve(fakeMutate(url, method, body))) as typeof workspaceMutation);
});

describe('ConnectionsPanel', () => {
  it('lists connections and MCP servers with honest mock labelling', async () => {
    renderPanel();
    expect(await screen.findByText('Mock provider — no live connection.')).toBeTruthy();
    expect(await screen.findByText('Mock OAuth')).toBeTruthy();
    expect(screen.getByText('Pending')).toBeTruthy();
    expect(screen.getByText('Mock provider')).toBeTruthy();
    expect(screen.getByText('No secret stored')).toBeTruthy();
    expect(screen.getByText('Docs MCP')).toBeTruthy();
    expect(screen.getByText('Trusted')).toBeTruthy();
    expect(screen.getByText('2 tools')).toBeTruthy();
    expect(screen.getByText('1 quarantined')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Re-accept fetch'})).toBeTruthy();
  });

  it('adds a mock connection from the form', async () => {
    renderPanel();
    await screen.findByText('Mock OAuth');
    fireEvent.change(screen.getByLabelText('Connection label', { exact: true }), { target: { value: 'Panel Added' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add connection'}));
    expect(await screen.findByText('Panel Added')).toBeTruthy();
    expect(mutation).toHaveBeenCalledWith('/api/agents/connections', 'POST', {
      kind: 'oauth', provider: 'mock', label: 'Panel Added',
    });
  });

  it('never renders a typed API secret back', async () => {
    renderPanel();
    await screen.findByText('Mock OAuth');
    fireEvent.change(screen.getByLabelText('Connection kind', { exact: true }), { target: { value: 'api_key' } });
    fireEvent.change(screen.getByLabelText('Connection label', { exact: true }), { target: { value: 'Key Conn' } });
    fireEvent.change(screen.getByLabelText('API secret (stored sealed)', { exact: true }), { target: { value: 'sk-panel-secret-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add connection'}));
    expect(await screen.findByText('Key Conn')).toBeTruthy();
    expect(document.body.textContent).not.toContain('sk-panel-secret-123');
    expect(screen.getByText('Secret stored')).toBeTruthy();
  });

  it('connects via begin → mock-redirect → callback and shows Connected', async () => {
    renderPanel();
    await screen.findByText('Mock OAuth');
    fireEvent.click(screen.getByRole('button', { name: 'Connect Mock OAuth'}));
    expect(await screen.findByText('Connected')).toBeTruthy();
    const calls = mutation.mock.calls.map(([url, method]) => `${method} ${url}`);
    expect(calls).toEqual([
      'POST /api/agents/connections/conn-1/oauth/begin',
      'POST /api/agents/connections/conn-1/oauth/mock-redirect',
      'POST /api/agents/connections/conn-1/oauth/callback',
    ]);
    expect(screen.getByText('mock-user@example.invalid')).toBeTruthy();
  });

  it('disconnects and shows Disconnected with no secret stored', async () => {
    state.connections = [{ ...baseConnection, status: 'connected', hasSecret: true }];
    renderPanel();
    await screen.findByText('Mock OAuth');
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect Mock OAuth'}));
    await waitFor(() => expect(screen.getByText('Disconnected')).toBeTruthy());
    expect(screen.getByText('No secret stored')).toBeTruthy();
    expect(mutation).toHaveBeenCalledWith('/api/agents/connections/conn-1/disconnect', 'POST', {});
  });

  it('re-accepts a quarantined tool from the server row', async () => {
    renderPanel();
    await screen.findByText('Docs MCP');
    fireEvent.click(await screen.findByRole('button', { name: 'Re-accept fetch'}));
    await waitFor(() => expect(screen.queryByText('1 quarantined')).toBeNull());
    expect(mutation).toHaveBeenCalledWith('/api/agents/mcp-servers/srv-1/tools/tool-2/reaccept', 'POST', {});
  });

  it('toggles an agent grant on and off', async () => {
    renderPanel();
    await screen.findByText('Mock OAuth');
    const checkbox = await screen.findByRole('checkbox', { name: 'Grant Mock OAuth'});
    fireEvent.click(checkbox);
    await waitFor(() => expect(mutation).toHaveBeenCalledWith(
      '/api/agents/agent-1/connection-grants', 'POST', { connectionId: 'conn-1' },
    ));
    await waitFor(() => expect((screen.getByRole('checkbox', { name: 'Grant Mock OAuth'}) as HTMLInputElement).checked).toBe(true));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Grant Mock OAuth'}));
    await waitFor(() => expect(mutation).toHaveBeenCalledWith(
      '/api/agents/agent-1/connection-grants/grant-1', 'DELETE', {},
    ));
  });
});
