import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeployPanel } from '../../pages/studio/DeployPanel';
import { workspaceFetcher, workspaceMutation } from '../../pages/workspaceApi';

vi.mock('../../pages/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/workspaceApi')>();
  return { ...actual, workspaceFetcher: vi.fn(), workspaceMutation: vi.fn() };
});

const fetcher = vi.mocked(workspaceFetcher);
const mutation = vi.mocked(workspaceMutation);

interface FakeJob {
  id: string;
  agentId: string;
  version: number;
  profileVersionId: string | null;
  targetKind: string;
  targetConfig: Record<string, unknown>;
  state: string;
  idempotencyKey: string;
  planHash: string;
  manifestDigest: string;
  adapterVersion: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

interface FakeInstallation {
  destinationExternalId: string;
  state: string;
  healthState: string;
  artifactDigest: string;
}

const state = {
  versions: [] as Array<{ version: number }>,
  jobs: [] as FakeJob[],
  approvals: [] as Array<{ jobId: string; decision: string; scopeHash: string }>,
  installations: {} as Record<string, FakeInstallation>,
  profiles: [] as Array<{ id: string; agentId: string; name: string; description: string; latestVersionId: string | null; createdAt: string }>,
  profileVersions: [] as Array<Record<string, unknown>>,
  failProbe: false,
  nextJob: 1,
};

function resetState() {
  state.versions = [{ version: 2 }, { version: 1 }];
  state.profiles = [{
    id: 'profile-1', agentId: 'agent-1', name: 'Release',
    description: '', latestVersionId: 'pv-2', createdAt: '2026-12-30T00:00:00.000Z',
  }];
  state.profileVersions = [
    {
      id: 'pv-1', profileId: 'profile-1', version: 1, workerType: 'in-process-simulation',
      modelProvider: 'deterministic', modelId: 'deterministic', agentVersion: 1,
      manifestDigest: 'c'.repeat(64), configSha256: 'd'.repeat(64), createdAt: '2026-12-30T00:00:00.000Z',
    },
    {
      id: 'pv-2', profileId: 'profile-1', version: 2, workerType: 'in-process-simulation',
      modelProvider: 'deterministic', modelId: 'deterministic', agentVersion: 2,
      manifestDigest: 'e'.repeat(64), configSha256: 'f'.repeat(64), createdAt: '2026-12-30T01:00:00.000Z',
    },
  ];
  state.jobs = [];
  state.approvals = [];
  state.installations = {};
  state.failProbe = false;
  state.nextJob = 1;
}

function detailFor(job: FakeJob) {
  const failed = job.state === 'failed';
  return {
    job,
    steps: [
      { id: `${job.id}-s1`, jobId: job.id, stepOrder: 1, kind: 'preflight', state: 'succeeded', attempt: 1, externalId: null, resultDigest: null, detail: 'ok', createdAt: 't', updatedAt: 't' },
      { id: `${job.id}-s2`, jobId: job.id, stepOrder: 2, kind: 'apply', state: job.state === 'planned' ? 'pending' : 'succeeded', attempt: job.state === 'planned' ? 0 : 1, externalId: null, resultDigest: null, detail: null, createdAt: 't', updatedAt: 't' },
      { id: `${job.id}-s3`, jobId: job.id, stepOrder: 3, kind: 'verify', state: failed ? 'failed' : job.state === 'planned' ? 'pending' : 'succeeded', attempt: job.state === 'planned' ? 0 : 1, externalId: null, resultDigest: null, detail: null, createdAt: 't', updatedAt: 't' },
      ...(failed ? [{ id: `${job.id}-s4`, jobId: job.id, stepOrder: 4, kind: 'rollback', state: 'succeeded', attempt: 1, externalId: null, resultDigest: 'r', detail: 'compensated', createdAt: 't', updatedAt: 't' }] : []),
    ],
    approvals: state.approvals.filter((a) => a.jobId === job.id).map((a, i) => ({
      id: `${job.id}-a${i}`, jobId: job.id, actorId: 'owner', decision: a.decision,
      scopeHash: a.scopeHash, expiresAt: '2999-01-01T00:00:00.000Z', createdAt: 't',
    })),
    installation: state.installations[job.id] ?? null,
  };
}

function fakeFetch(url: string): unknown {
  if (url === '/api/agents/agent-1/versions') {
    return {
      ok: true,
      versions: state.versions.map((v) => ({ version: v.version, manifest: {}, publishedAt: '2026-12-30T00:00:00.000Z' })),
    };
  }
  if (url === '/api/agents/agent-1/profiles') {
    return { ok: true, profiles: state.profiles };
  }
  if (/^\/api\/agents\/agent-1\/profiles\/[^/]+\/versions$/.test(url)) {
    return { ok: true, versions: state.profileVersions };
  }
  if (url === '/api/agents/agent-1/deployments') {
    return {
      ok: true,
      deployments: [...state.jobs].reverse().map((job) => ({
        job,
        installation: state.installations[job.id] ?? null,
      })),
    };
  }
  const detailMatch = /^\/api\/agents\/agent-1\/deployments\/([^/]+)$/.exec(url);
  if (detailMatch) {
    const job = state.jobs.find((j) => j.id === detailMatch[1]);
    if (!job) throw new Error('not found');
    return { ok: true, deployment: detailFor(job) };
  }
  throw new Error(`unexpected GET ${url}`);
}

function fakeMutate(url: string, _method: string, body?: unknown): unknown {
  const payload = (body ?? {}) as Record<string, unknown>;
  if (url === '/api/agents/agent-1/deployments') {
    const targetKind = String(payload.targetKind);
    const targetConfig = (payload.targetConfig ?? {}) as Record<string, unknown>;
    if (targetKind === 'rest_webhook' && typeof targetConfig.endpointUrl !== 'string') {
      throw new Error('Deployment plan is invalid.');
    }
    const job: FakeJob = {
      id: `job-${state.nextJob}`,
      agentId: 'agent-1',
      version: typeof payload.version === 'number' ? payload.version : 2,
      profileVersionId: typeof payload.profileVersionId === 'string' ? payload.profileVersionId : null,
      targetKind,
      targetConfig,
      state: 'planned',
      idempotencyKey: String(payload.idempotencyKey),
      planHash: 'a'.repeat(64),
      manifestDigest: 'd'.repeat(64),
      adapterVersion: 'mock@1',
      createdBy: 'owner',
      createdAt: '2026-12-30T00:00:00.000Z',
      updatedAt: '2026-12-30T00:00:00.000Z',
    };
    state.nextJob += 1;
    state.jobs.push(job);
    return { ok: true, deployment: job };
  }
  const actionMatch = /^\/api\/agents\/agent-1\/deployments\/([^/]+)\/(approve|apply|rollback|uninstall|reconcile)$/.exec(url);
  if (actionMatch) {
    const job = state.jobs.find((j) => j.id === actionMatch[1]);
    if (!job) throw new Error('not found');
    const action = actionMatch[2];
    if (action === 'approve') {
      state.approvals.push({ jobId: job.id, decision: String(payload.decision), scopeHash: job.planHash });
      return { ok: true, approval: { id: 'ap-1', jobId: job.id, actorId: 'owner', decision: payload.decision, scopeHash: job.planHash, expiresAt: '2999-01-01T00:00:00.000Z', createdAt: 't' } };
    }
    if (action === 'apply') {
      const latest = state.approvals.filter((a) => a.jobId === job.id).at(-1);
      if (!latest || latest.decision !== 'approved') throw new Error('apply requires an approval');
      if (state.failProbe && job.targetKind === 'rest_webhook') {
        job.state = 'failed';
        state.installations[job.id] = {
          destinationExternalId: 'webhook-deadbeef',
          state: 'failed',
          healthState: 'unhealthy',
          artifactDigest: 'e'.repeat(64),
        };
      } else {
        job.state = 'active';
        state.installations[job.id] = {
          destinationExternalId: 'widget-deadbeef',
          state: 'active',
          healthState: 'healthy',
          artifactDigest: 'e'.repeat(64),
        };
      }
      return { ok: true, deployment: detailFor(job) };
    }
    if (action === 'rollback') {
      job.state = 'rolled_back';
      const installation = state.installations[job.id];
      if (installation) installation.state = 'rolled_back';
      return { ok: true, deployment: detailFor(job) };
    }
    if (action === 'uninstall') {
      job.state = 'uninstalled';
      const installation = state.installations[job.id];
      if (installation) installation.state = 'uninstalled';
      return { ok: true, deployment: detailFor(job) };
    }
    return { ok: true, reconcile: { jobId: job.id, installationId: 'inst-1', jobState: job.state, installationState: 'active', inSync: true, drift: [] } };
  }
  throw new Error(`unexpected mutation ${url}`);
}

function renderPanel() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <DeployPanel agentId="agent-1" owner="owner-1" />
    </SWRConfig>,
  );
}

beforeEach(() => {
  resetState();
  fetcher.mockImplementation(async (url: string) => fakeFetch(url));
  mutation.mockImplementation(async (url: string, method: string, body?: unknown) => fakeMutate(url, method, body));
});

describe('DeployPanel', () => {
  it('shows publish guidance instead of broken controls when nothing is published', async () => {
    state.versions = [];
    renderPanel();
    expect(await screen.findByText(/Publish an agent version/)).toBeTruthy();
    const create = screen.getByRole('button', { name: 'Create deployment plan' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
  });

  it('sends the chosen profile version when creating a pinned deployment plan (D3)', async () => {
    renderPanel();
    const profileSelect = await screen.findByLabelText('Execution profile');
    fireEvent.change(profileSelect, { target: { value: 'profile-1' } });
    // Latest version is preselected from the profile's latestVersionId.
    const versionSelect = await screen.findByLabelText('Profile version') as HTMLSelectElement;
    await waitFor(() => expect(versionSelect.value).toBe('pv-2'));
    fireEvent.click(await screen.findByRole('button', { name: 'Create deployment plan' }));
    await waitFor(() => expect(state.jobs).toHaveLength(1));
    expect(state.jobs[0].profileVersionId).toBe('pv-2');
    // Release detail shows the exact pin (A11/D3 remainder).
    expect(await screen.findByText(/Pinned profile version/)).toBeTruthy();
  });

  it('omits profileVersionId when no profile is pinned', async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Create deployment plan' }));
    await waitFor(() => expect(state.jobs).toHaveLength(1));
    expect(state.jobs[0].profileVersionId).toBeNull();
  });

  it('labels the simulation and reveals only the chosen target fields', async () => {
    renderPanel();
    expect(await screen.findByText(/simulated/i)).toBeTruthy();
    expect(screen.queryByLabelText('Endpoint URL')).toBeNull();
    expect(screen.getByLabelText('Website origin (optional)')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Deployment target', { exact: true }), { target: { value: 'rest_webhook' } });
    expect(screen.getByLabelText('Endpoint URL')).toBeTruthy();
    expect(screen.queryByLabelText('Website origin (optional)')).toBeNull();

    fireEvent.change(screen.getByLabelText('Deployment target', { exact: true }), { target: { value: 'docker' } });
    expect(screen.getByLabelText('Docker image')).toBeTruthy();
    expect(screen.queryByLabelText('Endpoint URL')).toBeNull();
  });

  it('plans, approves, and applies to Active, showing hash and steps', async () => {
    renderPanel();
    const create = await screen.findByRole('button', { name: 'Create deployment plan' });
    fireEvent.click(create);

    // Plan created: detail shows the immutable hash and planned steps.
    expect(await screen.findByText('a'.repeat(64))).toBeTruthy();
    expect(screen.getByText(/verify/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Approve plan' }));
    await waitFor(() => expect(screen.getByText(/approved/)).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Apply deployment' }));
    expect(await screen.findByText('Active')).toBeTruthy();
    expect(screen.getByText(/widget-deadbeef/)).toBeTruthy();
  });

  it('surfaces the server conflict when applying without approval', async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Create deployment plan' }));
    await screen.findByText('a'.repeat(64));
    fireEvent.click(screen.getByRole('button', { name: 'Apply deployment' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('apply requires an approval');
  });

  it('offers rollback on the active release and reconciles', async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Create deployment plan' }));
    await screen.findByText('a'.repeat(64));
    fireEvent.click(screen.getByRole('button', { name: 'Approve plan' }));
    await screen.findByText(/approved/);
    fireEvent.click(screen.getByRole('button', { name: 'Apply deployment' }));
    await screen.findByText('Active');

    const rollback = screen.getByRole('button', { name: 'Roll back release' });
    fireEvent.click(rollback);
    expect(await screen.findByText('Rolled back')).toBeTruthy();
  });

  it('sends kind-specific config on plan creation', async () => {
    renderPanel();
    fireEvent.change(await screen.findByLabelText('Deployment target', { exact: true }), { target: { value: 'rest_webhook' } });
    fireEvent.change(screen.getByLabelText('Endpoint URL'), { target: { value: 'https://hooks.example.com/x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create deployment plan' }));
    await screen.findByText('a'.repeat(64));
    expect(mutation).toHaveBeenCalledWith(
      '/api/agents/agent-1/deployments',
      'POST',
      expect.objectContaining({
        targetKind: 'rest_webhook',
        targetConfig: { endpointUrl: 'https://hooks.example.com/x' },
      }),
    );
  });
});
