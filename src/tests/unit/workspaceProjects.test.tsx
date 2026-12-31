import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import type { User } from '@supabase/auth-js';
import useSWR from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeSupabaseAuth } from '../../lib/supabase';
import { workspaceMutation } from '../../pages/workspaceApi';
import { WorkspacePage } from '../../pages/WorkspacePage';

vi.mock('../../lib/supabaseConfig', () => ({ isSupabaseConfigured: () => true, prefersGoogleRedirect: () => false }));
vi.mock('../../lib/supabase', () => ({ subscribeSupabaseAuth: vi.fn(), signOutSupabase: vi.fn() }));
vi.mock('../../pages/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/workspaceApi')>();
  return { ...actual, workspaceFetcher: vi.fn(), workspaceMutation: vi.fn() };
});
vi.mock('swr', () => ({ default: vi.fn() }));
vi.mock('../../pages/ProjectWorkspace', () => ({ ProjectWorkspace: ({ onClose }: { onClose: () => void }) => <button type="button" onClick={onClose}>Close project</button> }));

const swr = vi.mocked(useSWR);
const subscribe = vi.mocked(subscribeSupabaseAuth);
const mutation = vi.mocked(workspaceMutation);
const mutateList = vi.fn();
let listener: ((user: User | null) => void) | undefined;
const project = { id: 'one', name: 'One', framework: 'react-vite', revision: 1, updatedAt: '2026-01-01', createdAt: '2026-01-01', files: { '/App.js': 'export default function App() { return null; }' } };

function HistoryProbe() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return <><output data-testid="location">{pathname}</output><button type="button" onClick={() => navigate(-1)}>Browser back</button></>;
}

function renderProjectHistory(initialEntries: string[]) {
  swr.mockImplementation((key) => ({ data: Array.isArray(key) && key[0] === '/api/workspace/projects' ? { projects: [project] } : Array.isArray(key) && key[0] === '/api/workspace/projects/one' ? { project } : undefined, error: undefined, isLoading: false, isValidating: false, mutate: mutateList }) as ReturnType<typeof useSWR>);
  return render(<MemoryRouter initialEntries={initialEntries}><HistoryProbe /><Routes><Route path="/start" element={<p>Start destination</p>} /><Route path="/workspace" element={<WorkspacePage />} /><Route path="/workspace/:projectId" element={<WorkspacePage />} /></Routes></MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  listener = undefined;
  subscribe.mockImplementation((callback) => { listener = callback; callback({ id: 'owner-a' } as User); return () => undefined; });
  swr.mockImplementation((key) => ({ data: Array.isArray(key) && key[0] === '/api/workspace/projects' ? { projects: [project] } : undefined, error: undefined, isLoading: false, isValidating: false, mutate: mutateList }) as ReturnType<typeof useSWR>);
  mutation.mockResolvedValue(undefined);
});

describe('account-scoped project list', () => {
  it('uses distinct SWR keys when the authenticated account changes', async () => {
    render(<MemoryRouter initialEntries={['/workspace']}><WorkspacePage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('One')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Conversation demo' })).toHaveAttribute('href', '/chat');
    const projectsHeading = screen.getByRole('heading', { name: 'Your projects' });
    expect(screen.getByRole('link', { name: 'Jump to your projects' })).toHaveAttribute('href', `#${projectsHeading.id}`);
    expect(projectsHeading).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('button', { name: 'Remix' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export ZIP' })).toBeInTheDocument();
    expect(screen.getByText('Preview available')).toBeInTheDocument();
    expect(swr).toHaveBeenCalledWith(['/api/workspace/projects', 'owner-a'], expect.any(Function));
    act(() => listener?.({ id: 'owner-b' } as User));
    expect(swr).toHaveBeenCalledWith(['/api/workspace/projects', 'owner-b'], expect.any(Function));
  });

  it('opens project cards as links and returns to the dashboard without a duplicate history entry', async () => {
    renderProjectHistory(['/start', '/workspace']);
    const card = await screen.findByRole('link', { name: /one/i });
    expect(card).toHaveAttribute('href', '/workspace/one');
    fireEvent.click(card);
    await screen.findByRole('button', { name: 'Close project' });
    fireEvent.click(screen.getByRole('button', { name: 'Close project' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/workspace'));
    fireEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    await waitFor(() => expect(screen.getByText('Start destination')).toBeInTheDocument());
  });

  it('replaces a directly opened project with the dashboard when it closes', async () => {
    renderProjectHistory(['/start', '/workspace/one']);
    await screen.findByRole('button', { name: 'Close project' });
    fireEvent.click(screen.getByRole('button', { name: 'Close project' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/workspace'));
    fireEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    await waitFor(() => expect(screen.getByText('Start destination')).toBeInTheDocument());
  });

  it('requires confirmation before deleting and refreshes the owner-scoped list', async () => {
    localStorage.setItem('clab.projectDraft:owner-a:one', '{"name":"draft"}');
    render(<MemoryRouter initialEntries={['/workspace']}><WorkspacePage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('One')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Delete One' }));
    expect(mutation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('group', { name: 'Confirm deletion of One' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete One' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete project' }));
    await waitFor(() => expect(mutation).toHaveBeenCalledWith('/api/workspace/projects/one', 'DELETE'));
    expect(mutateList).toHaveBeenCalled();
    expect(localStorage.getItem('clab.projectDraft:owner-a:one')).toBeNull();
  });
});
