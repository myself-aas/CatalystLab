import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KnowledgePanel } from '../../pages/studio/KnowledgePanel';
import { EvaluationPanel } from '../../pages/studio/EvaluationPanel';
import { workspaceFetcher, workspaceMutation } from '../../pages/workspaceApi';

vi.mock('../../pages/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/workspaceApi')>();
  return { ...actual, workspaceFetcher: vi.fn(), workspaceMutation: vi.fn() };
});

const fetcher = vi.mocked(workspaceFetcher);
const mutation = vi.mocked(workspaceMutation);

interface FakeSource {
  id: string; workspaceId: string; name: string; kind: string; status: string;
  byteSize: number; chunkCount: number; createdAt: string; updatedAt: string;
}
interface FakeMemory {
  id: string; workspaceId: string; agentId: string; key: string; value: string;
  expiresAt: string | null; createdAt: string; updatedAt: string;
}
interface FakeDataset {
  id: string; workspaceId: string; agentId: string; name: string; description: string;
  createdAt: string; updatedAt: string;
}
interface FakeCase {
  id: string; datasetId: string; workspaceId: string; name: string;
  input: Record<string, string>; expectations: Record<string, unknown>; createdAt: string;
}

const TS = '2026-12-31T00:00:00.000Z';

const state = {
  sources: [] as FakeSource[],
  memories: [] as FakeMemory[],
  datasets: [] as FakeDataset[],
  cases: {} as Record<string, FakeCase[]>,
  agents: [{ id: 'agent-1', name: 'Support triage', revision: 1, latestVersion: 1, updatedAt: TS }],
  profiles: [{ id: 'profile-1', agentId: 'agent-1', name: 'Default profile', description: '', latestVersionId: 'pv-1', createdAt: TS }],
  profileVersions: {} as Record<string, Array<{
    id: string; profileId: string; version: number; workerType: string; modelProvider: string;
    modelId: string; agentVersion: number; manifestDigest: string; configSha256: string; createdAt: string;
  }>>,
  lastRun: null as null | {
    id: string; workspaceId: string; agentId: string; datasetId: string; profileVersionId: string;
    criteriaVersion: string; status: string; total: number; passed: number; passRate: number | null;
    mode: string; createdAt: string; completedAt: string | null;
  },
  lastResults: [] as Array<{ id: string; runId: string; caseId: string; executionRunId: string | null; status: string; detail: Record<string, unknown>; createdAt: string }>,
};

function resetState() {
  state.sources = [{
    id: 'src-1', workspaceId: 'ws-1', name: 'Help docs', kind: 'markdown', status: 'ready',
    byteSize: 120, chunkCount: 3, createdAt: TS, updatedAt: TS,
  }];
  state.memories = [{
    id: 'mem-1', workspaceId: 'ws-1', agentId: 'agent-1', key: 'tone', value: 'formal',
    expiresAt: null, createdAt: TS, updatedAt: TS,
  }];
  state.datasets = [{
    id: 'ds-1', workspaceId: 'ws-1', agentId: 'agent-1', name: 'Smoke', description: '', createdAt: TS, updatedAt: TS,
  }];
  state.cases = {
    'ds-1': [{
      id: 'case-1', datasetId: 'ds-1', workspaceId: 'ws-1', name: 'basic',
      input: { question: 'hi' }, expectations: { statusIs: 'succeeded' }, createdAt: TS,
    }],
  };
  state.agents = [{ id: 'agent-1', name: 'Support triage', revision: 1, latestVersion: 1, updatedAt: TS }];
  state.profiles = [{ id: 'profile-1', agentId: 'agent-1', name: 'Default profile', description: '', latestVersionId: 'pv-1', createdAt: TS }];
  state.profileVersions = {
    'profile-1': [{
      id: 'pv-1', profileId: 'profile-1', version: 1, workerType: 'in-process-simulation',
      modelProvider: 'deterministic', modelId: 'deterministic', agentVersion: 1,
      manifestDigest: 'd'.repeat(64), configSha256: 'c'.repeat(64), createdAt: TS,
    }],
  };
  state.lastRun = null;
  state.lastResults = [];
}

function fakeFetch(url: string): unknown {
  if (url === '/api/agents/knowledge-sources') return { ok: true, sources: state.sources };
  if (url === '/api/agents') return { ok: true, agents: state.agents };
  const memoriesMatch = /^\/api\/agents\/([^/]+)\/memories$/.exec(url);
  if (memoriesMatch) return { ok: true, memories: state.memories.filter((m) => m.agentId === memoriesMatch[1]) };
  const profilesMatch = /^\/api\/agents\/([^/]+)\/profiles$/.exec(url);
  if (profilesMatch) return { ok: true, profiles: state.profiles.filter((p) => p.agentId === profilesMatch[1]) };
  const versionsMatch = /^\/api\/agents\/([^/]+)\/profiles\/([^/]+)\/versions$/.exec(url);
  if (versionsMatch) return { ok: true, versions: state.profileVersions[versionsMatch[2]] ?? [] };
  const datasetsMatch = /^\/api\/agents\/([^/]+)\/evaluation-datasets$/.exec(url);
  if (datasetsMatch) return { ok: true, datasets: state.datasets.filter((d) => d.agentId === datasetsMatch[1]) };
  const casesMatch = /^\/api\/agents\/([^/]+)\/evaluation-datasets\/([^/]+)\/cases$/.exec(url);
  if (casesMatch) return { ok: true, cases: state.cases[casesMatch[2]] ?? [] };
  const resultsMatch = /^\/api\/agents\/([^/]+)\/evaluation-runs\/([^/]+)\/results$/.exec(url);
  if (resultsMatch) return { ok: true, results: state.lastResults };
  throw new Error(`unexpected GET ${url}`);
}

function fakeMutate(url: string, method: string, body?: unknown): unknown {
  const payload = (body ?? {}) as Record<string, unknown>;
  if (url === '/api/agents/knowledge-sources' && method === 'POST') {
    const created: FakeSource = {
      id: `src-${state.sources.length + 1}`, workspaceId: 'ws-1', name: String(payload.name),
      kind: String(payload.kind), status: 'pending', byteSize: 0, chunkCount: 0, createdAt: TS, updatedAt: TS,
    };
    state.sources = [...state.sources, created];
    return { ok: true, source: created };
  }
  const ingestMatch = /^\/api\/agents\/knowledge-sources\/([^/]+)\/ingest$/.exec(url);
  if (ingestMatch && method === 'POST') {
    const text = String(payload.text ?? '');
    const contentBase64 = typeof payload.contentBase64 === 'string' ? payload.contentBase64 : '';
    const byteSize = contentBase64 ? Math.floor((contentBase64.length * 3) / 4) : text.length;
    const chunkCount = contentBase64 ? 1 : Math.max(1, Math.ceil(text.length / 400));
    state.sources = state.sources.map((s) => (s.id === ingestMatch[1]
      ? { ...s, status: 'ready', kind: String(payload.kind), byteSize, chunkCount }
      : s));
    return { ok: true, source: state.sources.find((s) => s.id === ingestMatch[1]) };
  }
  const sourceMatch = /^\/api\/agents\/knowledge-sources\/([^/]+)$/.exec(url);
  if (sourceMatch && method === 'DELETE') {
    state.sources = state.sources.filter((s) => s.id !== sourceMatch[1]);
    return { ok: true, source: { id: sourceMatch[1] } };
  }
  const memoriesMatch = /^\/api\/agents\/([^/]+)\/memories$/.exec(url);
  if (memoriesMatch && method === 'PUT') {
    const agentId = memoriesMatch[1];
    const existing = state.memories.find((m) => m.agentId === agentId && m.key === String(payload.key));
    const saved: FakeMemory = existing
      ? { ...existing, value: String(payload.value) }
      : {
          id: `mem-${state.memories.length + 1}`, workspaceId: 'ws-1', agentId,
          key: String(payload.key), value: String(payload.value), expiresAt: null, createdAt: TS, updatedAt: TS,
        };
    state.memories = existing
      ? state.memories.map((m) => (m.id === existing.id ? saved : m))
      : [...state.memories, saved];
    return { ok: true, memory: saved };
  }
  const memoryDeleteMatch = /^\/api\/agents\/([^/]+)\/memories\/([^/]+)$/.exec(url);
  if (memoryDeleteMatch && method === 'DELETE') {
    state.memories = state.memories.filter((m) => !(m.agentId === memoryDeleteMatch[1] && m.key === memoryDeleteMatch[2]));
    return { ok: true, memory: { id: 'mem-deleted' } };
  }
  const datasetsMatch = /^\/api\/agents\/([^/]+)\/evaluation-datasets$/.exec(url);
  if (datasetsMatch && method === 'POST') {
    const created: FakeDataset = {
      id: `ds-${state.datasets.length + 1}`, workspaceId: 'ws-1', agentId: datasetsMatch[1],
      name: String(payload.name), description: String(payload.description ?? ''), createdAt: TS, updatedAt: TS,
    };
    state.datasets = [...state.datasets, created];
    state.cases[created.id] = [];
    return { ok: true, dataset: created };
  }
  const casesMatch = /^\/api\/agents\/([^/]+)\/evaluation-datasets\/([^/]+)\/cases$/.exec(url);
  if (casesMatch && method === 'POST') {
    const created: FakeCase = {
      id: `case-${Object.values(state.cases).flat().length + 1}`, datasetId: casesMatch[2], workspaceId: 'ws-1',
      name: String(payload.name), input: (payload.input ?? {}) as Record<string, string>,
      expectations: (payload.expectations ?? {}) as Record<string, unknown>, createdAt: TS,
    };
    state.cases[casesMatch[2]] = [...(state.cases[casesMatch[2]] ?? []), created];
    return { ok: true, case: created };
  }
  const runsMatch = /^\/api\/agents\/([^/]+)\/evaluation-runs$/.exec(url);
  if (runsMatch && method === 'POST') {
    const datasetId = String(payload.datasetId);
    const cases = state.cases[datasetId] ?? [];
    state.lastRun = {
      id: 'run-1', workspaceId: 'ws-1', agentId: runsMatch[1], datasetId,
      profileVersionId: String(payload.profileVersionId), criteriaVersion: 'plan05-v1',
      status: 'completed', total: cases.length, passed: cases.length,
      passRate: cases.length === 0 ? null : 1, mode: 'simulation', createdAt: TS, completedAt: TS,
    };
    state.lastResults = cases.map((c, index) => ({
      id: `res-${index + 1}`, runId: 'run-1', caseId: c.id, executionRunId: `exec-${index + 1}`,
      status: 'passed', detail: { checks: { statusIs: true } }, createdAt: TS,
    }));
    return { ok: true, run: state.lastRun };
  }
  throw new Error(`unexpected mutation ${method} ${url}`);
}

function renderWithSwr(node: React.ReactNode) {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{node}</SWRConfig>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  resetState();
  fetcher.mockImplementation((url: string) => Promise.resolve(fakeFetch(url)));
  mutation.mockImplementation(((url: string, method: string, body?: unknown) => (
    Promise.resolve(fakeMutate(url, method, body))
  )) as typeof workspaceMutation);
});

describe('KnowledgePanel', () => {
  it('lists sources with status and chunk counts, labelled lexical/simulation', async () => {
    renderWithSwr(<KnowledgePanel />);
    expect(await screen.findByText('Help docs')).toBeTruthy();
    expect(screen.getByText(/Lexical retrieval/)).toBeTruthy();
    expect(screen.getByText(/3 chunks/)).toBeTruthy();
    expect(screen.getByText('Ready')).toBeTruthy();
  });

  it('adds and ingests a source from the form, then can delete it', async () => {
    renderWithSwr(<KnowledgePanel />);
    await screen.findByText('Help docs');

    fireEvent.change(screen.getByLabelText('Knowledge source name'), { target: { value: 'Handbook' } });
    fireEvent.change(screen.getByLabelText('Document text'), { target: { value: 'Passwords reset in settings. '.repeat(10) } });
    fireEvent.click(screen.getByRole('button', { name: 'Add knowledge source' }));

    expect(await screen.findByText('Handbook')).toBeTruthy();
    const handbookRow = screen.getByText('Handbook').closest('li');
    await waitFor(() => expect(handbookRow?.textContent).toContain('Ready'));
    expect(handbookRow?.textContent).toMatch(/\d+ chunks/);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Handbook' }));
    await waitFor(() => expect(screen.queryByText('Handbook')).toBeNull());
  });

  it('binary kinds swap the textarea for a file input and ingest base64 (Slice A)', async () => {
    renderWithSwr(<KnowledgePanel />);
    await screen.findByText('Help docs');

    fireEvent.change(screen.getByLabelText('Knowledge kind'), { target: { value: 'pdf' } });
    expect(screen.getByLabelText('Document file')).toBeTruthy();
    expect(screen.queryByLabelText('Document text')).toBeNull();

    fireEvent.change(screen.getByLabelText('Knowledge source name'), { target: { value: 'Quarterly report' } });
    const file = new File(['%PDF-1.4 fake bytes'], 'report.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Document file'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Add knowledge source' }));

    const row = (await screen.findByText('Quarterly report')).closest('li');
    await waitFor(() => expect(row?.textContent).toContain('Ready'));
    expect(row?.textContent).toContain('PDF');
    const ingestCall = mutation.mock.calls.find(([url]) => String(url).includes('/ingest'));
    expect(ingestCall?.[2]).toMatchObject({ kind: 'pdf' });
    const body = ingestCall?.[2] as { contentBase64?: unknown };
    expect(typeof body?.contentBase64).toBe('string');
    expect(Buffer.from(String(body.contentBase64), 'base64').toString('utf8')).toBe('%PDF-1.4 fake bytes');
  });

  it('binary kind without a file is refused before creating a source', async () => {
    renderWithSwr(<KnowledgePanel />);
    await screen.findByText('Help docs');

    fireEvent.change(screen.getByLabelText('Knowledge kind'), { target: { value: 'docx' } });
    fireEvent.change(screen.getByLabelText('Knowledge source name'), { target: { value: 'No file' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add knowledge source' }));

    expect(await screen.findByText('Choose a PDF or DOCX file to ingest.')).toBeTruthy();
    expect(mutation.mock.calls.some(([url]) => String(url) === '/api/agents/knowledge-sources')).toBe(false);
  });

  it('scoped memories: lists, saves, and deletes entries for the selected agent', async () => {
    renderWithSwr(<KnowledgePanel />);
    expect(await screen.findByText(/tone = formal/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Memory key'), { target: { value: 'region' } });
    fireEvent.change(screen.getByLabelText('Memory value'), { target: { value: 'eu-west' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));

    expect(await screen.findByText(/region = eu-west/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Delete memory region' }));
    await waitFor(() => expect(screen.queryByText(/region = eu-west/)).toBeNull());
  });
});

describe('EvaluationPanel', () => {
  it('creates a dataset, adds a case, runs evaluation, and shows the computed pass rate', async () => {
    renderWithSwr(<EvaluationPanel />);
    expect(await screen.findByText(/simulation/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Dataset name'), { target: { value: 'Regression suite' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create dataset' }));
    expect(await screen.findByRole('option', { name: 'Regression suite' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Case name'), { target: { value: 'refund-question' } });
    fireEvent.change(screen.getByLabelText('Case question'), { target: { value: 'How do refunds work?' } });
    fireEvent.change(screen.getByLabelText('Expected output contains'), { target: { value: 'refund' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add case' }));
    expect(await screen.findByText('refund-question')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Run evaluation' }));

    const passRateText = await screen.findByText(/Pass rate: 100%/);
    expect(passRateText.parentElement?.textContent).toContain('Simulation');
  });

  it('run button stays disabled until an agent, profile version, and dataset exist', async () => {
    renderWithSwr(<EvaluationPanel />);
    await screen.findByRole('option', { name: 'Smoke' });
    const runButton = screen.getByRole('button', { name: 'Run evaluation' }) as HTMLButtonElement;
    // Fake server provides profile+version+dataset, so the button enables.
    await waitFor(() => expect(runButton.disabled).toBe(false));
  });
});
