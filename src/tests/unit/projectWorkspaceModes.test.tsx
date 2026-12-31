import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProjectWorkspace } from '@/pages/ProjectWorkspace';
import type { WorkspaceProject } from '@/pages/workspaceTypes';

const project: WorkspaceProject = {
  id: 'project-1',
  name: 'A small starter',
  framework: 'react-vite',
  revision: 1,
  updatedAt: '2026-12-17T00:00:00.000Z',
  createdAt: '2026-12-17T00:00:00.000Z',
  files: {
    '/App.js': 'export default function App() { return <main>Starter</main>; }',
    '/styles.css': 'body { margin: 0; }',
  },
};

describe('ProjectWorkspace builder modes', () => {
  it('offers accessible Plan and Build modes without changing saved files', () => {
    const onProjectChange = vi.fn();
    render(<ProjectWorkspace project={project} saveStatus="saved" saveError="" onProjectChange={onProjectChange} onClose={() => undefined} />);
    const initialSaveCalls = onProjectChange.mock.calls.length;

    const modeGroup = screen.getByRole('group', { name: 'Builder mode' });
    expect(modeGroup).toBeInTheDocument();
    expect(within(modeGroup).getByRole('button', { name: 'Plan' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(modeGroup).getByRole('button', { name: 'Build' })).toHaveAttribute('aria-pressed', 'false');
    expect(onProjectChange).toHaveBeenCalledTimes(initialSaveCalls);
    fireEvent.click(within(modeGroup).getByRole('button', { name: 'Build' }));
    expect(onProjectChange).toHaveBeenCalledTimes(initialSaveCalls);
  });

  it('uses roving keyboard tabs on narrow screens without removing editor or inspector actions', () => {
    const matchMedia = vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({ matches: query === '(max-width: 900px)', media: query, onchange: null, addListener: () => undefined, removeListener: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => false }));
    try {
      render(<ProjectWorkspace project={project} saveStatus="saved" saveError="" onProjectChange={() => undefined} onClose={() => undefined} />);
      const editor = screen.getByRole('tab', { name: 'Editor' });
      const preview = screen.getByRole('tab', { name: 'Preview' });
      const inspector = screen.getByRole('tab', { name: 'Inspector' });
      expect(editor).toHaveAttribute('aria-selected', 'true');
      expect(editor).toHaveAttribute('tabindex', '0');
      expect(preview).toHaveAttribute('tabindex', '-1');
      expect(screen.getByRole('tabpanel', { name: 'Editor' })).toHaveAttribute('id', 'workspace-workspace-panel-editor');
      expect(screen.queryByRole('tabpanel', { name: 'Preview' })).not.toBeInTheDocument();
      editor.focus();
      fireEvent.keyDown(editor, { key: 'ArrowRight' });
      expect(preview).toHaveFocus();
      expect(screen.getByRole('tabpanel', { name: 'Preview' })).toBeInTheDocument();
      fireEvent.keyDown(preview, { key: 'End' });
      expect(inspector).toHaveFocus();
      expect(screen.getByRole('tabpanel', { name: 'Inspector' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Enable selection' }));
      expect(preview).toHaveAttribute('aria-selected', 'true');
      expect(preview).toHaveFocus();
      expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
      fireEvent.keyDown(preview, { key: 'Home' });
      expect(editor).toHaveFocus();
      expect(screen.getByRole('tabpanel', { name: 'Editor' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'styles.css' })).toBeInTheDocument();
    } finally { matchMedia.mockRestore(); }
  });

  it('flushes pending saves and restores with the latest autosave revision', async () => {
    const revision = { id: 'revision-1', projectId: project.id, revision: 1, name: project.name, files: project.files, source: 'manual', createdAt: '2026-12-17T00:00:00.000Z' };
    const restored = { ...project, revision: 4, name: 'Restored canvas', files: { '/App.js': 'restored', '/styles.css': 'body {}' } };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => new Response(JSON.stringify(init?.method === 'POST' ? { project: restored } : { revisions: [revision] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const beforeRestore = vi.fn().mockResolvedValue(true);
    const onProjectChange = vi.fn();
    try {
      render(<ProjectWorkspace project={project} saveStatus="saved" saveError="" onProjectChange={onProjectChange} beforeRestore={beforeRestore} getRevision={() => 3} onClose={() => undefined} />);
      fireEvent.click(screen.getByRole('button', { name: /history/i }));
      fireEvent.click(await screen.findByRole('button', { name: /restore a small starter/i }));
      await waitFor(() => expect(onProjectChange).toHaveBeenCalledWith(restored.files, restored.name, restored.revision));
      expect(beforeRestore).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(`/api/workspace/projects/${project.id}/revisions/${revision.id}/restore`, expect.objectContaining({ method: 'POST', body: JSON.stringify({ expectedRevision: 3 }) }));
      expect(onProjectChange.mock.calls.filter((call) => call.length === 2)).toHaveLength(0);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('exposes history disclosure state and returns focus to its trigger', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ revisions: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    try {
      render(<ProjectWorkspace project={project} saveStatus="saved" saveError="" onProjectChange={() => undefined} onClose={() => undefined} />);
      const trigger = screen.getByRole('button', { name: 'History' });
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(trigger).toHaveAttribute('aria-controls', 'workspace-project-history');
      fireEvent.click(trigger);
      expect(trigger).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('heading', { name: 'Project history' })).toHaveFocus();
      await screen.findByText('No saved checkpoints yet.');
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(trigger).toHaveFocus();
      expect(screen.queryByRole('region', { name: 'Project history' })).not.toBeInTheDocument();
    } finally { fetchMock.mockRestore(); }
  });

  it('loads revision history from the owner-scoped project endpoint when opened', async () => {
    const response = new Response(JSON.stringify({ revisions: [{
      id: 'revision-1', projectId: project.id, revision: 1, name: project.name,
      files: project.files, source: 'manual', createdAt: '2026-12-17T00:00:00.000Z',
    }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);
    render(<ProjectWorkspace project={project} saveStatus="saved" saveError="" onProjectChange={() => undefined} onClose={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: /history/i }));

    expect(await screen.findByText(project.name)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(`/api/workspace/projects/${project.id}/revisions`, expect.any(Object));
    fetchMock.mockRestore();
  });
});
