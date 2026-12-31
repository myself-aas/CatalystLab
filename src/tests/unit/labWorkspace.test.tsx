import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { ProjectWorkspace } from '../../pages/ProjectWorkspace';
import { SANDBOX_TEMPLATES } from '@codesandbox/sandpack-react/unstyled';
import type { WorkspaceProject } from '../../pages/workspaceTypes';

vi.mock('@codesandbox/sandpack-react/unstyled', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@codesandbox/sandpack-react/unstyled')>();
  const React = await import('react');
  return {
    ...actual,
    SandpackLayout: ({ children }: { children: ReactNode }) => React.createElement('div', null, children),
    SandpackCodeEditor: () => {
      const { sandpack } = actual.useSandpack();
      return React.createElement('div', null,
        React.createElement('output', { 'data-testid': 'source' }, sandpack.files['/App.js']?.code),
        React.createElement('button', { type: 'button', onClick: () => sandpack.updateFile('/App.js', 'EDITED') }, 'Edit source'),
      );
    },
    SandpackPreview: React.forwardRef(() => null),
  };
});

function project(id = 'one', code = 'ORIGINAL'): WorkspaceProject {
  return { id, name: 'Project', framework: 'react-vite', revision: 1, files: { '/App.js': code, '/styles.css': 'body {}' }, createdAt: '2026-01-01', updatedAt: '2026-01-01' };
}

const baseProps = { saveStatus: 'saved' as const, saveError: '', onClose: vi.fn() };

describe('workspace editor snapshots', () => {
  it('does not persist generated Sandpack files or reset edits on parent rerenders', async () => {
    const onProjectChange = vi.fn();
    const initial = project();
    const { rerender } = render(<ProjectWorkspace {...baseProps} project={initial} onProjectChange={onProjectChange} />);
    await waitFor(() => expect(screen.getByTestId('source')).toHaveTextContent('ORIGINAL'));
    expect(onProjectChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Edit source' }));
    await waitFor(() => expect(onProjectChange).toHaveBeenCalledWith({ '/App.js': 'EDITED', '/styles.css': 'body {}' }, 'Project'));
    rerender(<ProjectWorkspace {...baseProps} project={{ ...initial, files: { ...initial.files } }} saveStatus="saving" onProjectChange={onProjectChange} />);
    expect(screen.getByTestId('source')).toHaveTextContent('EDITED');
    expect(screen.getByText('Saving changes')).toBeInTheDocument();
  });

  it('drops legacy default template artifacts while keeping custom project files', async () => {
    const onProjectChange = vi.fn();
    const initial = project();
    initial.files = { ...initial.files, '/package.json': SANDBOX_TEMPLATES.react.files['/package.json'].code, '/public/index.html': 'custom html' };
    render(<ProjectWorkspace {...baseProps} project={initial} onProjectChange={onProjectChange} />);
    const fileRail = within(screen.getByRole('complementary', { name: 'Project files' }));
    expect(fileRail.queryByText('package.json')).not.toBeInTheDocument();
    expect(fileRail.getByText('public/index.html')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit source' }));
    await waitFor(() => expect(onProjectChange).toHaveBeenCalledWith({ '/App.js': 'EDITED', '/styles.css': 'body {}', '/public/index.html': 'custom html' }, 'Project'));
  });

  it('renames from the current editor snapshot and resets only for a different project', async () => {
    const onProjectChange = vi.fn();
    const { rerender } = render(<ProjectWorkspace {...baseProps} project={project()} onProjectChange={onProjectChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit source' }));
    await waitFor(() => expect(screen.getByTestId('source')).toHaveTextContent('EDITED'));
    const name = screen.getByLabelText('Project name');
    expect(screen.getByRole('heading', { level: 1, name: 'Project workspace' })).toBeInTheDocument();
    Object.defineProperty(name, 'value', { configurable: true, writable: true, value: 'Renamed' });
    fireEvent.input(name);
    expect(screen.getByRole('heading', { level: 1, name: 'Renamed workspace' })).toBeInTheDocument();
    expect(onProjectChange).toHaveBeenLastCalledWith({ '/App.js': 'EDITED', '/styles.css': 'body {}' }, 'Renamed');

    rerender(<ProjectWorkspace {...baseProps} project={project('two', 'SECOND')} onProjectChange={onProjectChange} />);
    await waitFor(() => expect(screen.getByTestId('source')).toHaveTextContent('SECOND'));
    expect(screen.getByLabelText('Project name')).toHaveAttribute('value', 'Project');
  });
});
