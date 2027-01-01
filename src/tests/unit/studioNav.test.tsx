import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { User } from '@supabase/auth-js';
import useSWR from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeploymentCenterPage } from '../../pages/studio/DeploymentCenterPage';
import { IntegrationHubPage } from '../../pages/studio/IntegrationHubPage';
import { StudioPage } from '../../pages/studio/StudioPage';
import { workspaceFetcher } from '../../pages/workspaceApi';
import type { AgentSummary } from '../../agents/apiTypes';

const authState = vi.hoisted(() => ({
  user: { id: 'owner-a', email: 'owner@example.com' } as User | null,
  ready: true,
}));

vi.mock('../../pages/useSupabaseUser', () => ({
  useSupabaseUser: () => ({ user: authState.user, ready: authState.ready }),
}));
vi.mock('../../pages/WorkspaceAuthPanel', () => ({
  WorkspaceAuthPanel: ({ returnTo }: { returnTo?: string }) => <p>Sign-in panel for {returnTo}</p>,
}));
vi.mock('../../pages/studio/ConnectionsPanel', () => ({
  ConnectionsPanel: () => <div data-testid="connections-panel">Connections panel</div>,
}));
vi.mock('../../pages/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/workspaceApi')>();
  return { ...actual, workspaceFetcher: vi.fn() };
});
vi.mock('swr', () => ({ default: vi.fn(), useSWRConfig: () => ({ mutate: vi.fn() }) }));

const swr = vi.mocked(useSWR);
const fetcher = vi.mocked(workspaceFetcher);

const agent = (overrides: Partial<AgentSummary>): AgentSummary => ({
  id: 'agent-1',
  name: 'Support triage',
  workspaceId: 'ws-1',
  revision: 2,
  latestVersion: 2,
  updatedAt: '2026-12-30T00:00:00.000Z',
  ...overrides,
});

let agentsData: unknown;
let workspacesData: unknown;
let deploymentsData: unknown;
let detailData: unknown;

function renderStudio(path = '/studio') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/studio" element={<StudioPage />} />
        <Route path="/studio/integrations" element={<IntegrationHubPage />} />
        <Route path="/studio/deployments" element={<DeploymentCenterPage />} />
        <Route path="/studio/:agentId" element={<StudioPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.user = { id: 'owner-a', email: 'owner@example.com' } as User;
  authState.ready = true;
  agentsData = {
    ok: true,
    agents: [
      agent({ id: 'agent-1', name: 'Support triage', workspaceId: 'ws-1' }),
      agent({ id: 'agent-2', name: 'Research bot', workspaceId: 'ws-2' }),
    ],
  };
  workspacesData = {
    ok: true,
    workspaces: [
      { id: 'ws-1', name: 'Alpha Team', organizationId: 'org-1', organizationName: 'Org One', role: 'owner' },
      { id: 'ws-2', name: 'Beta Team', organizationId: 'org-1', organizationName: 'Org One', role: 'member' },
    ],
  };
  deploymentsData = {
    ok: true,
    deployments: [
      {
        job: {
          id: 'job-1', agentId: 'agent-2', version: 3, targetKind: 'docker',
          targetConfig: {}, state: 'applied', attempt: 1, rollbackOfJobId: null,
          createdAt: '2026-12-30T00:00:00.000Z', updatedAt: '2026-12-30T00:00:00.000Z',
        },
        installation: { id: 'inst-1', jobId: 'job-1', state: 'active', health: 'healthy', createdAt: '2026-12-30T00:00:00.000Z', updatedAt: '2026-12-30T00:00:00.000Z' },
        agentId: 'agent-2',
        agentName: 'Research bot',
      },
    ],
  };
  detailData = {
    ok: true,
    agent: {
      id: 'agent-1', name: 'Support triage', description: 'Triages support tickets.',
      workspaceId: 'ws-1', revision: 2, manifest: { nodes: [], edges: [] },
      createdAt: '2026-12-30T00:00:00.000Z', updatedAt: '2026-12-30T00:00:00.000Z',
    },
  };
  swr.mockImplementation(((key: unknown) => {
    const url = Array.isArray(key) ? key[0] : key;
    const base = { error: undefined, isLoading: false, isValidating: false, mutate: vi.fn() };
    if (url === '/api/agents/capabilities') return { ...base, data: { ok: true, mode: 'simulation', compiler: 'deterministic' } };
    if (url === '/api/agents') return { ...base, data: agentsData };
    if (url === '/api/agents/workspaces') return { ...base, data: workspacesData };
    if (url === '/api/agents/deployments') return { ...base, data: deploymentsData };
    if (typeof url === 'string' && url.startsWith('/api/agents/agent-')) return { ...base, data: detailData };
    return { ...base, data: undefined };
  }) as never);
  fetcher.mockImplementation((async (url: string) => {
    if (url === '/api/agents') return agentsData;
    if (url.endsWith('/observability/alerts')) {
      return {
        ok: true,
        alerts: url.includes('agent-1')
          ? [{ id: 'occ-1', ruleId: 'error-rate', severity: 'critical', state: 'firing', openedAt: '2026-12-30T00:00:00.000Z', lastFiredAt: '2026-12-30T00:00:00.000Z', silenceUntil: null }]
          : [],
      };
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as never);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('studio hub navigation (item 111)', () => {
  it('shows header links to Integrations and Deployments plus the status footer', async () => {
    renderStudio('/studio');
    expect(await screen.findByRole('link', { name: 'Integrations' })).toHaveAttribute('href', '/studio/integrations');
    expect(screen.getByRole('link', { name: 'Deployments' })).toHaveAttribute('href', '/studio/deployments');
    expect(screen.getByText('Agent Studio · Simulation mode')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
  });

  it('filters agents by workspace selector and name search', async () => {
    renderStudio('/studio');
    await screen.findByRole('link', { name: 'Support triage' });
    expect(screen.getByRole('link', { name: 'Research bot' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Workspace'), { target: { value: 'ws-2' } });
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Support triage' })).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Research bot' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Workspace'), { target: { value: 'all' } });
    fireEvent.change(screen.getByPlaceholderText('Filter by name'), { target: { value: 'research' } });
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Support triage' })).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Research bot' })).toBeInTheDocument();
  });

  it('loads firing alerts lazily behind the notifications button', async () => {
    renderStudio('/studio');
    await screen.findByRole('link', { name: 'Support triage' });
    expect(fetcher).not.toHaveBeenCalledWith(expect.stringContaining('/observability/alerts'));

    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    const panel = await screen.findByRole('dialog', { name: 'Notifications' });
    expect(await within(panel).findByText(/error-rate/)).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Support triage' })).toHaveAttribute('href', '/studio/agent-1');
  });

  it('renders the Integration Hub with breadcrumb and connections panel', async () => {
    renderStudio('/studio/integrations');
    expect(await screen.findByRole('heading', { name: 'Integration Hub' })).toBeInTheDocument();
    expect(screen.getByTestId('connections-panel')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Studio' })).toHaveAttribute('href', '/studio');
  });

  it('renders the Deployment Center across workspaces', async () => {
    renderStudio('/studio/deployments');
    expect(await screen.findByRole('heading', { name: 'Deployment Center' })).toBeInTheDocument();
    const link = await screen.findByRole('link', { name: 'Research bot' });
    expect(link).toHaveAttribute('href', '/studio/agent-2');
    expect(screen.getByText('Docker')).toBeInTheDocument();
    expect(screen.getByText('applied')).toBeInTheDocument();
  });
});
