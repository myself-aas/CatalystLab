import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProjectHistoryPanel } from '@/pages/ProjectHistoryPanel';

const revisions = [{ id: 'revision-old', projectId: 'project-1', name: 'Original canvas', revision: 1, files: { '/App.js': 'return <h1>Old</h1>;' }, source: 'manual' as const, createdAt: '2026-12-17T00:00:00Z' }];
const props = { revisions, currentFiles: { '/App.js': 'return <h1>New</h1>;' }, open: true, error: '', onClose: vi.fn() };

describe('ProjectHistoryPanel', () => {
  it('shows a side-by-side code comparison without restoring automatically', () => {
    const onRestore = vi.fn();
    render(<ProjectHistoryPanel {...props} onRestore={onRestore} />);
    expect(screen.getByText('return <h1>Old</h1>;')).toBeInTheDocument();
    expect(screen.getByText('return <h1>New</h1>;')).toBeInTheDocument();
    expect(screen.getByText(/code history only/i)).toBeInTheDocument();
    expect(onRestore).not.toHaveBeenCalled();
  });

  it('restores only after explicit user confirmation', () => {
    const onRestore = vi.fn();
    render(<ProjectHistoryPanel {...props} onRestore={onRestore} />);
    fireEvent.click(screen.getByRole('button', { name: /restore original canvas/i }));
    expect(onRestore).toHaveBeenCalledWith(revisions[0]);
  });

  it('focuses the heading on open and supports keyboard close', () => {
    const onClose = vi.fn();
    render(<ProjectHistoryPanel {...props} onClose={onClose} onRestore={vi.fn()} />);
    const heading = screen.getByRole('heading', { name: 'Project history' });
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(heading).toHaveFocus();
    fireEvent.keyDown(heading, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
