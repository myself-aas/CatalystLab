import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspacePanel } from '../../pages/studio/WorkspacePanel';
import { workspaceFetcher, workspaceMutation } from '../../pages/workspaceApi';

vi.mock('../../pages/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/workspaceApi')>();
  return { ...actual, workspaceFetcher: vi.fn(), workspaceMutation: vi.fn() };
});

const fetcher = vi.mocked(workspaceFetcher);
const mutation = vi.mocked(workspaceMutation);

interface FakeMember { userId: string; role: string; joinedAt: string }

const state = {
  members: [
    { userId: 'supabase:owner', role: 'owner', joinedAt: '2026-12-31T10:00:00.000Z' },
    { userId: 'supabase:viewer', role: 'viewer', joinedAt: '2026-12-31T11:00:00.000Z' },
  ] as FakeMember[],
  added: [] as { userId: string; role: string }[],
};

const SUMMARY = {
  ok: true,
  summary: {
    workspaceId: 'ws-1', generatedAt: '2026-12-31T12:00:00.000Z', windowHours: 24,
    agents: 2, members: 2,
    runs: { started: 3, sampled: 3, failed: 2, errorRate: 2 / 3 },
    tokens: { total: 200 },
    tools: { calls: 2, failed: 1, failureRate: 0.5 },
    deployments: { jobs: 1, failed: 0 },
    perAgent: [],
  },
};

const METERS = {
  ok: true,
  meters: {
    workspaceId: 'ws-1', generatedAt: '2026-12-31T12:00:00.000Z', windowDays: 30,
    windowStart: '2026-12-01T12:00:00.000Z',
    totals: { runs: 5, finishedRuns: 5, tokens: 350, toolCalls: 4, toolFailures: 1, deployments: 1, evaluationRuns: 2 },
    perAgent: [
      {
        agentId: 'a1', agentName: 'Triage', runs: 5, finishedRuns: 5, failedRuns: 2,
        tokens: 350, toolCalls: 4, toolFailures: 1, deployments: 1, failedDeployments: 0, evaluationRuns: 2,
      },
    ],
  },
};

function fakeFetch(url: string): unknown {
  if (url === '/api/agents/workspaces/ws-1/observability') return SUMMARY;
  if (url === '/api/agents/workspaces/ws-1/usage-meters') return METERS;
  if (url === '/api/agents/workspaces/ws-1/members') return { ok: true, members: state.members };
  throw new Error(`unexpected GET ${url}`);
}

function fakeMutation(url: string, method: string, body?: unknown): unknown {
  if (url === '/api/agents/workspaces/ws-1/members' && method === 'POST') {
    const input = body as { userId: string; role: string };
    state.added.push(input);
    const member = { userId: input.userId, role: input.role, joinedAt: '2026-12-31T12:00:00.000Z' };
    state.members = [...state.members, member];
    return { ok: true, member };
  }
  throw new Error(`unexpected mutation ${method} ${url}`);
}

function renderPanel(role: 'owner' | 'viewer') {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <WorkspacePanel workspaceId="ws-1" owner="supabase:owner" role={role} />
    </SWRConfig>,
  );
}

beforeEach(() => {
  state.members = [
    { userId: 'supabase:owner', role: 'owner', joinedAt: '2026-12-31T10:00:00.000Z' },
    { userId: 'supabase:viewer', role: 'viewer', joinedAt: '2026-12-31T11:00:00.000Z' },
  ];
  state.added = [];
  fetcher.mockImplementation(async (url: string) => fakeFetch(url) as never);
  mutation.mockImplementation(async (url: string, method: string, body?: unknown) => fakeMutation(url, method, body) as never);
});

describe('WorkspacePanel', () => {
  it('renders the cross-agent summary and meter totals with the no-currency note', async () => {
    renderPanel('owner');
    expect(await screen.findByText(/no rate card is configured/i)).toBeTruthy();
    expect(screen.getByText('200')).toBeTruthy();
    expect(screen.getByText(/67%/)).toBeTruthy();
    expect(await screen.findByText(/Triage/)).toBeTruthy();
  });

  it('owners can add a member by user id', async () => {
    renderPanel('owner');
    const input = await screen.findByLabelText(/member user id/i);
    fireEvent.change(input, { target: { value: 'supabase:new' } });
    fireEvent.click(screen.getByRole('button', { name: /add member/i }));
    await waitFor(() => expect(state.added).toEqual([{ userId: 'supabase:new', role: 'viewer' }]));
    expect(await screen.findByText(/Member added/)).toBeTruthy();
  });

  it('viewers see members read-only with no add form or CSV export', async () => {
    renderPanel('viewer');
    expect(await screen.findByText('supabase:viewer')).toBeTruthy();
    expect(screen.queryByLabelText(/member user id/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /add member/i })).toBeNull();
    expect(screen.getByText(/Only workspace owners can change membership/)).toBeTruthy();
    expect(await screen.findByText(/Meter CSV export requires an editor or owner role/)).toBeTruthy();
  });
});
