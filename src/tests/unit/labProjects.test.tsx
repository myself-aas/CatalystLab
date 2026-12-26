import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { User } from 'firebase/auth';
import useSWR from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeFirebaseAuth } from '../../lib/firebase';
import { labMutation } from '../../pages/labApi';
import { LabPage } from '../../pages/LabPage';

vi.mock('../../lib/firebaseConfig', () => ({ isFirebaseConfigured: () => true }));
vi.mock('../../lib/firebase', () => ({ subscribeFirebaseAuth: vi.fn(), signOutFirebase: vi.fn() }));
vi.mock('../../pages/labApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/labApi')>();
  return { ...actual, labFetcher: vi.fn(), labMutation: vi.fn() };
});
vi.mock('swr', () => ({ default: vi.fn() }));

const swr = vi.mocked(useSWR);
const subscribe = vi.mocked(subscribeFirebaseAuth);
const mutation = vi.mocked(labMutation);
const mutateList = vi.fn();
let listener: ((user: User | null) => void) | undefined;
const project = { id: 'one', name: 'One', framework: 'react-vite', revision: 1, updatedAt: '2026-01-01' };

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  listener = undefined;
  subscribe.mockImplementation((callback) => { listener = callback; callback({ uid: 'owner-a' } as User); return () => undefined; });
  swr.mockImplementation((key) => ({ data: Array.isArray(key) && key[0] === '/api/lab/projects' ? { projects: [project] } : undefined, error: undefined, isLoading: false, isValidating: false, mutate: mutateList }) as ReturnType<typeof useSWR>);
  mutation.mockResolvedValue(undefined);
});

describe('account-scoped project list', () => {
  it('uses distinct SWR keys when the authenticated account changes', async () => {
    render(<MemoryRouter initialEntries={['/lab']}><LabPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('One')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Conversation demo' })).toHaveAttribute('href', '/chat');
    const projectsHeading = screen.getByRole('heading', { name: 'Your projects' });
    expect(screen.getByRole('link', { name: 'Jump to your projects' })).toHaveAttribute('href', `#${projectsHeading.id}`);
    expect(projectsHeading).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('button', { name: 'Remix' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export ZIP' })).toBeInTheDocument();
    expect(screen.getByText('Preview available')).toBeInTheDocument();
    expect(swr).toHaveBeenCalledWith(['/api/lab/projects', 'owner-a'], expect.any(Function));
    act(() => listener?.({ uid: 'owner-b' } as User));
    expect(swr).toHaveBeenCalledWith(['/api/lab/projects', 'owner-b'], expect.any(Function));
  });

  it('requires confirmation before deleting and refreshes the owner-scoped list', async () => {
    localStorage.setItem('clab.projectDraft:owner-a:one', '{"name":"draft"}');
    render(<MemoryRouter initialEntries={['/lab']}><LabPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('One')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Delete One' }));
    expect(mutation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('group', { name: 'Confirm deletion of One' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete One' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete project' }));
    await waitFor(() => expect(mutation).toHaveBeenCalledWith('/api/lab/projects/one', 'DELETE'));
    expect(mutateList).toHaveBeenCalled();
    expect(localStorage.getItem('clab.projectDraft:owner-a:one')).toBeNull();
  });
});
