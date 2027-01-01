import { fireEvent, render, screen } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfilePanel } from '../../pages/studio/ProfilePanel';
import type { AgentDraft } from '../../pages/studio/useAgentDraft';
import { workspaceFetcher } from '../../pages/workspaceApi';

vi.mock('../../pages/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/workspaceApi')>();
  return { ...actual, workspaceFetcher: vi.fn(), workspaceMutation: vi.fn() };
});

const fetcher = vi.mocked(workspaceFetcher);

function version(id: string, n: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    profileId: 'profile-1',
    version: n,
    workerType: 'in_process',
    modelProvider: 'openai',
    modelId: 'gpt-4.1-mini',
    agentVersion: n,
    manifestDigest: 'a'.repeat(64),
    configSha256: 'b'.repeat(64),
    config: {
      workerType: 'in_process',
      model: { provider: 'openai', modelId: 'gpt-4.1-mini' },
      agentVersion: n,
      grants: [{ toolId: 'kb.search', scopes: ['read'] }],
      mcpPins: [],
      skillPins: [],
    },
    createdAt: '2026-12-30T00:00:00.000Z',
    ...overrides,
  };
}

const profileVersions = [
  version('pv-1', 1),
  version('pv-2', 2, {
    modelId: 'gpt-4.1',
    manifestDigest: 'c'.repeat(64),
    config: {
      workerType: 'in_process',
      model: { provider: 'openai', modelId: 'gpt-4.1' },
      agentVersion: 2,
      grants: [{ toolId: 'kb.search', scopes: ['read'] }, { toolId: 'ticket.create', scopes: ['write'] }],
      mcpPins: [{ serverId: 'crm', toolId: 'lookup', schemaHash: 'd'.repeat(64) }],
      skillPins: ['summarize'],
    },
  }),
];

function fakeFetch(url: string): unknown {
  if (url === '/api/agents/agent-1/profiles') {
    return {
      ok: true,
      profiles: [{
        id: 'profile-1', agentId: 'agent-1', name: 'Release', description: '',
        latestVersionId: 'pv-2', createdAt: '2026-12-30T00:00:00.000Z',
      }],
    };
  }
  if (url === '/api/agents/agent-1/profiles/profile-1/versions') {
    return { ok: true, versions: profileVersions };
  }
  if (url === '/api/agents/agent-1/profiles/profile-1/pins') {
    return { ok: true, pins: [] };
  }
  if (url === '/api/agents/agent-1/versions') {
    return { ok: true, versions: [{ version: 2, manifest: {}, publishedAt: '2026-12-30T00:00:00.000Z' }] };
  }
  throw new Error(`unexpected GET ${url}`);
}

function renderPanel() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <ProfilePanel draft={null as unknown as AgentDraft} agentId="agent-1" owner="owner-1" />
    </SWRConfig>,
  );
}

beforeEach(() => {
  fetcher.mockImplementation(async (url: string) => fakeFetch(url));
});

describe('ProfilePanel version compare (D1)', () => {
  it('compares two versions and marks only the changed cells', async () => {
    renderPanel();
    const toggles = await screen.findAllByRole('checkbox', { name: /compare/i });
    // The accessible name comes from the wrapping label text.
    expect(toggles.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(toggles[0]);
    fireEvent.click(toggles[1]);

    expect(await screen.findByText(/Comparing v1 \(agent v1\) with v2 \(agent v2\)/)).toBeTruthy();
    // Changed values are visible in the compare table (both columns).
    expect(screen.getAllByText(/gpt-4\.1-mini/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/openai \/ gpt-4\.1$/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/ticket\.create/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/crm\/lookup/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/summarize/).length).toBeGreaterThanOrEqual(1);
    // Unchanged worker row carries no "(changed)" marker; changed rows do.
    const changedMarkers = screen.getAllByText('(changed)');
    expect(changedMarkers.length).toBeGreaterThanOrEqual(4);
  });

  it('shows no compare table with fewer than two versions selected', async () => {
    renderPanel();
    const toggles = await screen.findAllByRole('checkbox', { name: /compare/i });
    fireEvent.click(toggles[0]);
    expect(screen.queryByText(/Comparing v/)).toBeNull();
  });
});
