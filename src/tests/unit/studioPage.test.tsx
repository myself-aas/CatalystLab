import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { User } from '@supabase/auth-js';
import useSWR from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceApiError, workspaceMutation } from '../../pages/workspaceApi';
import { workspaceCloseDestination, workspaceDestination } from '../../pages/workspaceNavigation';
import { WorkspacePage } from '../../pages/WorkspacePage';
import { StudioPage } from '../../pages/studio/StudioPage';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { applyOp } from '../../agents/ops';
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
vi.mock('../../pages/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/workspaceApi')>();
  return { ...actual, workspaceFetcher: vi.fn(), workspaceMutation: vi.fn() };
});
vi.mock('swr', () => ({ default: vi.fn(), useSWRConfig: () => ({ mutate: vi.fn() }) }));

const swr = vi.mocked(useSWR);
const mutation = vi.mocked(workspaceMutation);
const mutateAgents = vi.fn();

let capabilitiesData: unknown = { ok: true, mode: 'simulation' };
let capabilitiesError: unknown;
let agentsData: unknown = { ok: true, agents: [] };

const summary = (overrides: Partial<AgentSummary>): AgentSummary => ({
  id: 'agent-1',
  name: 'Support triage',
  workspaceId: 'ws-1',
  revision: 2,
  latestVersion: 2,
  updatedAt: '2026-12-30T00:00:00.000Z',
  ...overrides,
});

function LocationProbe() {
  const { pathname } = useLocation();
  return <output data-testid="location">{pathname}</output>;
}

function renderStudio(path = '/studio') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocationProbe />
      <Routes>
        <Route path="/studio" element={<StudioPage />} />
        <Route path="/studio/:agentId" element={<StudioPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.user = { id: 'owner-a', email: 'owner@example.com' } as User;
  authState.ready = true;
  capabilitiesData = { ok: true, mode: 'simulation' };
  capabilitiesError = undefined;
  agentsData = { ok: true, agents: [] };
  mutateAgents.mockResolvedValue(undefined);
  swr.mockImplementation(((key: unknown) => {
    const url = Array.isArray(key) ? key[0] : key;
    if (url === '/api/agents/capabilities') {
      return { data: capabilitiesData, error: capabilitiesError, isLoading: false, isValidating: false, mutate: vi.fn() };
    }
    if (url === '/api/agents') {
      return { data: agentsData, error: undefined, isLoading: false, isValidating: false, mutate: mutateAgents };
    }
    if (url === '/api/workspace/projects') {
      return { data: { projects: [] }, error: undefined, isLoading: false, isValidating: false, mutate: vi.fn() };
    }
    if (url === '/api/agents/agent-9') {
      const manifest = structuredClone(AGENT_TEMPLATES[0].manifest);
      return {
        data: {
          ok: true,
          agent: {
            id: 'agent-9', name: manifest.name, revision: 2, latestVersion: 2,
            updatedAt: '2026-12-30T00:00:00.000Z', manifest, role: 'owner', issues: [],
          },
        },
        error: undefined, isLoading: false, isValidating: false, mutate: vi.fn(),
      };
    }
    if (url === '/api/agents/agent-9/versions') {
      return { data: { ok: true, versions: [] }, error: undefined, isLoading: false, isValidating: false, mutate: vi.fn() };
    }
    return { data: undefined, error: undefined, isLoading: false, isValidating: false, mutate: vi.fn() };
  }) as typeof useSWR);
});

describe('studio destinations', () => {
  it('keeps studio destinations and rejects open-redirect shapes', () => {
    expect(workspaceDestination('/studio')).toBe('/studio');
    expect(workspaceDestination('/studio/abc')).toBe('/studio/abc');
    expect(workspaceDestination('/studio//evil.example')).toBe('/workspace');
    expect(workspaceDestination('/studio/a/b')).toBe('/workspace');
    expect(workspaceCloseDestination('/studio/abc')).toBe('/studio/abc');
    expect(workspaceCloseDestination('/studio//evil.example')).toBe('/');
    expect(workspaceDestination('/workspace/kept')).toBe('/workspace/kept');
    expect(workspaceDestination('https://evil.example')).toBe('/workspace');
  });
});

describe('studio shell', () => {
  it('shows the sign-in panel returning to /studio when signed out', async () => {
    authState.user = null;
    renderStudio('/studio');
    expect(await screen.findByText('Sign-in panel for /studio')).toBeInTheDocument();
  });

  it('returns to the agent path when signed out on an agent route', async () => {
    authState.user = null;
    renderStudio('/studio/agent-9');
    expect(await screen.findByText('Sign-in panel for /studio/agent-9')).toBeInTheDocument();
  });

  it('shows the unavailable message with a link to /lab when capabilities 404s', async () => {
    capabilitiesError = new WorkspaceApiError('Not found.', 404);
    capabilitiesData = undefined;
    renderStudio();
    expect(await screen.findByText('Agent Studio is not available on this deployment.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to your projects' })).toHaveAttribute('href', '/workspace');
  });

  it('renders the editor shell for an agent route with noindex', async () => {
    renderStudio('/studio/agent-9');
    expect(await screen.findByRole('heading', { name: 'Agent editor' })).toBeInTheDocument();
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex');
  });
});

describe('agent list', () => {
  it('shows each agent name with its version or Draft state', async () => {
    agentsData = {
      ok: true,
      agents: [
        summary({ id: 'agent-1', name: 'Support triage', latestVersion: 2 }),
        summary({ id: 'agent-2', name: 'Weekend bot', latestVersion: null, revision: 1 }),
      ],
    };
    renderStudio();
    expect(await screen.findByRole('link', { name: 'Support triage' })).toHaveAttribute('href', '/studio/agent-1');
    expect(screen.getByText('Version 2')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Weekend bot' })).toHaveAttribute('href', '/studio/agent-2');
    expect(screen.getByText('Draft')).toBeInTheDocument();
  });

  it('template cards show category, scopes, Mock tools, and Needs approval only for consequential tools', async () => {
    renderStudio();
    const hotelCard = (await screen.findByRole('heading', { name: 'Hotel booking' })).closest('article');
    if (!hotelCard) throw new Error('hotel template card missing');
    expect(within(hotelCard).getByText('TRAVEL')).toBeInTheDocument();
    expect(within(hotelCard).getByText(/hotel:book/)).toBeInTheDocument();
    expect(within(hotelCard).getByText('Mock tools')).toBeInTheDocument();
    expect(within(hotelCard).getByText('Needs approval')).toBeInTheDocument();

    const supportCard = screen.getByRole('heading', { name: 'Support triage' }).closest('article');
    if (!supportCard) throw new Error('support template card missing');
    expect(within(supportCard).queryByText('Needs approval')).not.toBeInTheDocument();
    expect(within(supportCard).getByText(/kb:read/)).toBeInTheDocument();
  });

  it('creating from a template posts { templateId } and opens the new agent', async () => {
    mutation.mockResolvedValueOnce({ ok: true, agent: { id: 'created-1' } });
    renderStudio();
    fireEvent.click(await screen.findByRole('button', { name: 'Create agent from template Support triage' }));
    await waitFor(() => expect(mutation).toHaveBeenCalledWith('/api/agents', 'POST', { templateId: 'support-triage' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/studio/created-1'));
  });

  it('archiving asks for confirmation before posting', async () => {
    agentsData = { ok: true, agents: [summary({ id: 'agent-1', name: 'Support triage' })] };
    mutation.mockResolvedValueOnce(undefined);
    renderStudio();
    fireEvent.click(await screen.findByRole('button', { name: 'Archive Support triage' }));
    expect(await screen.findByRole('group', { name: 'Confirm archiving of Support triage' })).toBeInTheDocument();
    expect(mutation).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('group', { name: 'Confirm archiving of Support triage' })).not.toBeInTheDocument();
    expect(mutation).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Archive Support triage' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Archive agent' }));
    await waitFor(() => expect(mutation).toHaveBeenCalledWith('/api/agents/agent-1/archive', 'POST', {}));
    await waitFor(() => expect(mutateAgents).toHaveBeenCalled());
  });
});

describe('lab header agents link', () => {
  it('shows the Agents link only when capabilities succeeds', async () => {
    render(<MemoryRouter initialEntries={['/workspace']}><WorkspacePage /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'Agents' })).toHaveAttribute('href', '/studio');
  });

  it('hides the Agents link when capabilities 404s', async () => {
    capabilitiesError = new WorkspaceApiError('Not found.', 404);
    capabilitiesData = undefined;
    render(<MemoryRouter initialEntries={['/workspace']}><WorkspacePage /></MemoryRouter>);
    await screen.findByRole('heading', { name: 'Your projects' });
    expect(screen.queryByRole('link', { name: 'Agents' })).not.toBeInTheDocument();
  });
});

describe('template marketplace search and filters (WS-04)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const createButtons = () => screen.queryAllByRole('button', { name: /Create agent from template/ });

  it('TMP-01: typing filters only after the 300ms debounce and keeps focus and query', () => {
    renderStudio();
    const input = screen.getByLabelText('Search templates');
    input.focus();
    fireEvent.change(input, { target: { value: 'ho' } });
    fireEvent.change(input, { target: { value: 'hotel' } });
    // Inside the debounce window the grid is unchanged and the input intact.
    expect(createButtons()).toHaveLength(20);
    expect(document.activeElement).toBe(input);

    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(screen.getByRole('button', { name: 'Create agent from template Hotel booking' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create agent from template Stay shortlist' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create agent from template Support triage' })).not.toBeInTheDocument();
    expect(input).toHaveValue('hotel');
    expect(document.activeElement).toBe(input);
    expect(screen.getByText(/2 templates/)).toBeInTheDocument();
  });

  it('category chips filter immediately and expose pressed state', () => {
    renderStudio();
    expect(createButtons()).toHaveLength(20);
    expect(screen.getByRole('button', { name: 'All templates' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Travel' }));
    expect(createButtons()).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Travel' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'All templates' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/3 templates/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'All templates' }));
    expect(createButtons()).toHaveLength(20);
  });

  it('TMP-02: no matches shows the empty state; clear and suggested categories recover', () => {
    renderStudio();
    const input = screen.getByLabelText('Search templates');
    fireEvent.change(input, { target: { value: 'zzzqqq' } });
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(createButtons()).toHaveLength(0);
    expect(screen.getByText(/No templates match/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();

    // Suggested category jumps straight to that category with the query cleared.
    fireEvent.click(screen.getByRole('button', { name: 'Scheduling templates' }));
    expect(input).toHaveValue('');
    expect(createButtons()).toHaveLength(3);

    // Re-enter the empty state, then Clear filters restores everything.
    fireEvent.change(input, { target: { value: 'zzzqqq' } });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(createButtons()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(input).toHaveValue('');
    expect(createButtons()).toHaveLength(20);
  });
});

describe('template preview sheet (WS-04)', () => {
  it('TMP-04: Preview opens a labelled dialog with ordered workflow, scopes, approval disclosure, prerequisites and sample input; Esc restores focus', async () => {
    renderStudio();
    const previewButton = await screen.findByRole('button', { name: 'Preview Hotel booking template' });
    fireEvent.click(previewButton);

    const dialog = screen.getByRole('dialog', { name: 'Hotel booking' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const withinDialog = within(dialog);

    // Overview (template summary)
    expect(withinDialog.getByText(/Searches mock hotels for a city and date/)).toBeInTheDocument();

    // Workflow steps in manifest order
    const workflow = withinDialog.getByRole('list', { name: 'Workflow steps' });
    const stepLabels = within(workflow).getAllByRole('listitem').map((item) => item.textContent ?? '');
    expect(stepLabels[0]).toContain('Trip details');
    expect(stepLabels[1]).toContain('Search hotels');
    expect(stepLabels[2]).toContain('Book hotel');
    expect(stepLabels[3]).toContain('Booking confirmed');

    // Scopes + consequential-approval disclosure
    expect(withinDialog.getByText(/hotel:book/)).toBeInTheDocument();
    expect(withinDialog.getByText(/Consequential tool/)).toBeInTheDocument();

    // Prerequisites labelled as mock/simulation-only (TMP-06)
    expect(withinDialog.getByText(/Hotel booking \(mock\)/)).toBeInTheDocument();
    expect(withinDialog.getAllByText(/Mock tool — simulation only/).length).toBeGreaterThanOrEqual(2);

    // Sample inputs
    expect(withinDialog.getByText('Kyoto')).toBeInTheDocument();
    expect(withinDialog.getByText('Ashif Ahmed')).toBeInTheDocument();

    // Initial focus lands on Close; Esc closes and restores focus to Preview.
    const closeButton = withinDialog.getByRole('button', { name: 'Close' });
    expect(document.activeElement).toBe(closeButton);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Hotel booking' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(previewButton);
  });

  it('Close and backdrop clicks close and restore focus; non-consequential templates show no approval disclosure', async () => {
    renderStudio();
    const previewButton = await screen.findByRole('button', { name: 'Preview FAQ answerer template' });
    fireEvent.click(previewButton);

    const dialog = screen.getByRole('dialog', { name: 'FAQ answerer' });
    expect(within(dialog).queryByText(/Consequential tool/)).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Search knowledge base \(mock\)/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(previewButton);

    // Reopen and close via the backdrop.
    fireEvent.click(previewButton);
    const reopened = screen.getByRole('dialog', { name: 'FAQ answerer' });
    fireEvent.click(reopened.parentElement as HTMLElement);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(previewButton);
  });
});

describe('clone-to-draft integrity (WS-04)', () => {
  const sourceOf = (id: string) => {
    const found = AGENT_TEMPLATES.find((template) => template.id === id);
    if (!found) throw new Error(`no template ${id}`);
    return found;
  };

  it('TMP-05: card create posts only { templateId } and leaves the registry deep-equal', async () => {
    const source = sourceOf('meeting-brief');
    const snapshot = structuredClone(source.manifest);
    mutation.mockResolvedValueOnce({ ok: true, agent: { id: 'created-9' } });
    renderStudio();

    fireEvent.click(await screen.findByRole('button', { name: 'Create agent from template Meeting brief' }));
    await waitFor(() => expect(mutation).toHaveBeenCalledWith('/api/agents', 'POST', { templateId: 'meeting-brief' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/studio/created-9'));

    expect(source.manifest).toEqual(snapshot);
  });

  it('TMP-05: Use this template from the preview also posts only { templateId } and preserves the registry', async () => {
    const source = sourceOf('meeting-brief');
    const snapshot = structuredClone(source.manifest);
    mutation.mockResolvedValueOnce({ ok: true, agent: { id: 'created-10' } });
    renderStudio();

    fireEvent.click(await screen.findByRole('button', { name: 'Preview Meeting brief template' }));
    const dialog = screen.getByRole('dialog', { name: 'Meeting brief' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create agent from template Meeting brief' }));

    await waitFor(() => expect(mutation).toHaveBeenCalledWith('/api/agents', 'POST', { templateId: 'meeting-brief' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/studio/created-10'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(source.manifest).toEqual(snapshot);
  });

  it('TMP-05: editor ops on a cloned draft never mutate the input manifest or the registry source', () => {
    const source = sourceOf('meeting-brief');
    const snapshot = structuredClone(source.manifest);
    const draft = structuredClone(source.manifest);

    const edited = applyOp(draft, { type: 'updateNode', nodeId: 'events', label: 'Changed label' });
    expect(edited.workflow.nodes.find((node) => node.id === 'events')?.label).toBe('Changed label');
    // applyOp is pure: its input draft is untouched.
    expect(draft.workflow.nodes.find((node) => node.id === 'events')?.label).toBe('List events');

    // Even mutating the edited result cannot reach the registry entry.
    edited.name = 'Mutated after ops';
    expect(source.manifest).toEqual(snapshot);
  });
});
