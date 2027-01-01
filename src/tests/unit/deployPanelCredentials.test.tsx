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

/**
 * D9 panel coverage: stored credentials are listed, can be attached to
 * a plan (sent as credentialRefs ids only), and creating a credential
 * posts the secret once — it never rides along in plan bodies.
 */

const TS = '2026-12-31T00:00:00.000Z';
const credential = {
  id: 'cred-1', workspaceId: 'ws-1', label: 'widget-token', kind: 'api_key',
  createdBy: 'supabase:owner-1', createdAt: TS, updatedAt: TS,
};

function fakeFetch(url: string): unknown {
  if (url === '/api/agents/agent-1/versions') {
    return { ok: true, versions: [{ version: 1, manifest: {}, publishedAt: TS }] };
  }
  if (url === '/api/agents/agent-1/profiles') {
    return { ok: true, profiles: [] };
  }
  if (url === '/api/agents/agent-1/deployments') {
    return { ok: true, deployments: [] };
  }
  if (url === '/api/agents/deployment-credentials') {
    return { ok: true, credentials: [credential] };
  }
  if (url.startsWith('/api/agents/agent-1/deployments/')) {
    return {
      ok: true,
      deployment: {
        job: { id: 'job-1', state: 'planned' },
        steps: [], approvals: [], installation: null,
      },
    };
  }
  throw new Error(`unexpected GET ${url}`);
}

function renderPanel() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <DeployPanel agentId="agent-1" owner="owner-1" />
    </SWRConfig>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  fetcher.mockImplementation((async (url: string) => fakeFetch(url)) as never);
  mutation.mockImplementation((async (url: string, method: string, body?: unknown) => {
    if (url === '/api/agents/deployment-credentials' && method === 'POST') {
      return { ok: true, credential: { ...credential, id: 'cred-new', label: (body as { label: string }).label } };
    }
    if (url.startsWith('/api/agents/deployment-credentials/') && method === 'DELETE') {
      return { ok: true };
    }
    if (url === '/api/agents/agent-1/deployments' && method === 'POST') {
      return { ok: true, deployment: { id: 'job-1', state: 'planned' } };
    }
    throw new Error(`unexpected mutation ${method} ${url}`);
  }) as never);
});

describe('DeployPanel credentials (D9)', () => {
  it('attaches checked credentials as credentialRefs ids on plan creation', async () => {
    renderPanel();
    expect(await screen.findByText(/widget-token · api_key/)).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Attach widget-token'));
    fireEvent.click(screen.getByRole('button', { name: 'Create deployment plan' }));

    await waitFor(() => {
      const planCall = mutation.mock.calls.find(
        ([url, method]) => String(url) === '/api/agents/agent-1/deployments' && method === 'POST',
      );
      expect(planCall?.[2]).toMatchObject({
        targetConfig: { credentialRefs: { credential1: 'cred-1' } },
      });
    });
  });

  it('stores a new credential via the form; the secret never enters plan bodies', async () => {
    renderPanel();
    expect(await screen.findByText(/widget-token · api_key/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Credential label'), { target: { value: 'docker-hub' } });
    fireEvent.change(screen.getByLabelText('Credential secret'), { target: { value: 's3cr3t-value' } });
    fireEvent.click(screen.getByRole('button', { name: 'Store credential' }));

    await waitFor(() => {
      const createCall = mutation.mock.calls.find(
        ([url, method]) => String(url) === '/api/agents/deployment-credentials' && method === 'POST',
      );
      expect(createCall?.[2]).toMatchObject({ label: 'docker-hub', kind: 'api_key', secret: 's3cr3t-value' });
    });

    // No attach checkbox ticked → plan body carries no credential material at all.
    fireEvent.click(screen.getByRole('button', { name: 'Create deployment plan' }));
    await waitFor(() => {
      const planCall = mutation.mock.calls.find(
        ([url, method]) => String(url) === '/api/agents/agent-1/deployments' && method === 'POST',
      );
      expect(planCall).toBeTruthy();
      expect(JSON.stringify(planCall?.[2])).not.toContain('s3cr3t-value');
      expect(JSON.stringify(planCall?.[2])).not.toContain('credentialRefs');
    });
  });
});
