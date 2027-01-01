import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EvaluationPanel } from '../../pages/studio/EvaluationPanel';
import { workspaceFetcher, workspaceMutation } from '../../pages/workspaceApi';

vi.mock('../../pages/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/workspaceApi')>();
  return { ...actual, workspaceFetcher: vi.fn(), workspaceMutation: vi.fn() };
});

const fetcher = vi.mocked(workspaceFetcher);
const mutation = vi.mocked(workspaceMutation);

/**
 * D10/D11 panel coverage: suite selection rides along on evaluation runs
 * and the threshold outcome is shown; comparisons render verdict +
 * threshold, and a human review can be recorded and is then displayed
 * beside (not instead of) the machine verdict.
 */

const suite = {
  id: 'suite-1', workspaceId: 'ws-1', agentId: 'agent-1', name: 'Release gate',
  description: '', passThreshold: 0.5, datasetIds: ['ds-1'],
  createdAt: '2026-12-31T00:00:00.000Z', updatedAt: '2026-12-31T00:00:00.000Z',
};

const comparison = {
  id: 'cmp-1', workspaceId: 'ws-1', datasetId: 'ds-1',
  baselineProfileVersionId: 'pv-1', candidateProfileVersionId: 'pv-2',
  suiteId: 'suite-1', criteriaVersion: 'plan05-v1',
  metrics: {
    baselinePassRate: 0, candidatePassRate: 1, delta: 1, total: 2,
    improvedCaseIds: ['case-1'], regressedCaseIds: [], unchangedCaseIds: [],
    baselineRunId: 'run-1', candidateRunId: 'run-2',
    suiteId: 'suite-1', threshold: 0.5, candidateMeetsThreshold: true,
  },
  verdict: 'improved',
  reviewerId: null, reviewDecision: null, reviewNote: '', reviewedAt: null,
  mode: 'simulation', createdAt: '2026-12-31T00:00:00.000Z',
};

function fakeFetch(url: string): unknown {
  if (url === '/api/agents') {
    return { ok: true, agents: [{ id: 'agent-1', name: 'Support Triage' }] };
  }
  if (url === '/api/agents/agent-1/profiles') {
    return { ok: true, profiles: [{ id: 'profile-1', name: 'Release' }] };
  }
  if (url === '/api/agents/agent-1/profiles/profile-1/versions') {
    return {
      ok: true,
      versions: [
        { id: 'pv-1', version: 1, manifestDigest: 'a'.repeat(64) },
        { id: 'pv-2', version: 2, manifestDigest: 'c'.repeat(64) },
      ],
    };
  }
  if (url === '/api/agents/agent-1/evaluation-datasets') {
    return { ok: true, datasets: [{ id: 'ds-1', name: 'Regression' }] };
  }
  if (url === '/api/agents/agent-1/evaluation-datasets/ds-1/cases') {
    return { ok: true, cases: [{ id: 'case-1', name: 'passes', input: { question: 'hi' } }] };
  }
  if (url === '/api/agents/agent-1/evaluation-suites') {
    return { ok: true, suites: [suite] };
  }
  if (url.endsWith('/results')) {
    return { ok: true, results: [] };
  }
  throw new Error(`unexpected GET ${url}`);
}

function renderPanel() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <EvaluationPanel />
    </SWRConfig>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  fetcher.mockImplementation((async (url: string) => fakeFetch(url)) as never);
  mutation.mockImplementation((async (url: string, _method: string, body?: unknown) => {
    if (url.endsWith('/evaluation-runs')) {
      return {
        ok: true,
        run: {
          id: 'run-9', suiteId: (body as { suiteId?: string }).suiteId ?? null,
          threshold: 0.5, thresholdMet: true, passRate: 0.5, passed: 1, total: 2,
        },
      };
    }
    if (url.endsWith('/evaluation-comparisons')) {
      return { ok: true, comparison };
    }
    if (url.includes('/evaluation-comparisons/') && url.endsWith('/review')) {
      return {
        ok: true,
        comparison: {
          ...comparison,
          reviewerId: 'supabase:owner-1',
          reviewDecision: (body as { decision: string }).decision,
          reviewNote: (body as { note?: string }).note ?? '',
          reviewedAt: '2026-12-31T01:00:00.000Z',
        },
      };
    }
    throw new Error(`unexpected mutation ${url}`);
  }) as never);
});

describe('EvaluationPanel suites (D10)', () => {
  it('lists suites and runs bind the selected suite with its threshold outcome', async () => {
    renderPanel();
    expect(await screen.findByText('Release gate')).toBeTruthy();
    expect(screen.getByText(/Threshold 50% · 1 dataset/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Active suite (optional)'), {
      target: { value: 'suite-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Run evaluation' }));

    await waitFor(() => {
      expect(screen.getByText(/Suite threshold: 50%/)).toBeTruthy();
    });
    expect(screen.getByText(/met/)).toBeTruthy();
    const runCall = mutation.mock.calls.find(([url]) => String(url).endsWith('/evaluation-runs'));
    expect(runCall?.[2]).toMatchObject({ suiteId: 'suite-1', datasetId: 'ds-1' });
  });
});

describe('EvaluationPanel comparison review (D11)', () => {
  it('shows the machine verdict, then records and displays a human decision', async () => {
    renderPanel();
    expect(await screen.findByText('Release gate')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Active suite (optional)'), {
      target: { value: 'suite-1' },
    });
    expect(await screen.findByRole('button', { name: 'Compare versions' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Compare versions' }));

    expect(await screen.findByText(/Verdict: improved/)).toBeTruthy();
    expect(screen.getByText(/Suite threshold: 50%/)).toBeTruthy();
    expect(screen.getByText('Not yet reviewed by a human.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Review decision'), { target: { value: 'rejected' } });
    fireEvent.change(screen.getByLabelText('Review note (optional)'), {
      target: { value: 'Needs more cases.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Record review' }));

    await waitFor(() => {
      expect(screen.getByText(/Reviewed: rejected/)).toBeTruthy();
    });
    expect(screen.getByText(/Needs more cases\./)).toBeTruthy();
    // The machine verdict is still displayed beside the human decision.
    expect(screen.getByText(/Verdict: improved/)).toBeTruthy();
    const reviewCall = mutation.mock.calls.find(([url]) => String(url).endsWith('/review'));
    expect(reviewCall?.[2]).toMatchObject({ decision: 'rejected', note: 'Needs more cases.' });
  });
});
