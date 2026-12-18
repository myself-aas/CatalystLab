import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LabWorkspace } from '@/pages/LabWorkspace';
import type { LabProject } from '@/pages/labTypes';

const project: LabProject = {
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

describe('LabWorkspace builder modes', () => {
  it('offers accessible Plan and Build modes without changing saved files', () => {
    const onProjectChange = vi.fn();
    render(<LabWorkspace project={project} saveStatus="saved" saveError="" onProjectChange={onProjectChange} onClose={() => undefined} />);
    const initialSaveCalls = onProjectChange.mock.calls.length;

    const modeGroup = screen.getByRole('group', { name: 'Builder mode' });
    expect(modeGroup).toBeInTheDocument();
    expect(within(modeGroup).getByRole('button', { name: 'Plan' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(modeGroup).getByRole('button', { name: 'Build' })).toHaveAttribute('aria-pressed', 'false');
    expect(onProjectChange).toHaveBeenCalledTimes(initialSaveCalls);
    fireEvent.click(within(modeGroup).getByRole('button', { name: 'Build' }));
    expect(onProjectChange).toHaveBeenCalledTimes(initialSaveCalls);
  });

  it('loads revision history from the owner-scoped project endpoint when opened', async () => {
    const response = new Response(JSON.stringify({ revisions: [{
      id: 'revision-1', projectId: project.id, revision: 1, name: project.name,
      files: project.files, source: 'manual', createdAt: '2026-12-17T00:00:00.000Z',
    }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);
    render(<LabWorkspace project={project} saveStatus="saved" saveError="" onProjectChange={() => undefined} onClose={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: /history/i }));

    expect(await screen.findByText(project.name)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(`/api/lab/projects/${project.id}/revisions`, expect.any(Object));
    fetchMock.mockRestore();
  });
});
