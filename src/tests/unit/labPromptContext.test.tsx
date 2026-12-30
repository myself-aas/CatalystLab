import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';

type PromptContext = { prompt: string; files: Record<string, string>; attachments: File[] };
type PromptProposal = { changes: Array<{ path: string; before: string; after: string }> };
type BuildModeControl = (props: { mode: 'plan' | 'build'; onModeChange: (mode: 'plan' | 'build') => void }) => ReactElement;
type LabPromptComposerType = (props: {
  files: Record<string, string>;
  activePath: string;
  onContextReady: (context: PromptContext) => void;
  onGenerate?: (context: PromptContext) => Promise<PromptProposal>;
  onApply?: (proposal: PromptProposal) => void;
}) => ReactElement;

function loadComponent<T>(path: string): T | undefined {
  const modules = import.meta.glob<Record<string, T>>('../../pages/*.tsx', { eager: true });
  const key = Object.keys(modules).find((modulePath) => modulePath.endsWith(path));
  return key ? Object.values(modules[key]!)[0] : undefined;
}

describe('LabBuildModeControl', () => {
  it('switches modes using keyboard-operable native buttons', () => {
    const LabBuildModeControl = loadComponent<BuildModeControl>('LabBuildModeControl.tsx');
    expect(LabBuildModeControl).toBeTypeOf('function');
    const onModeChange = vi.fn();
    const Component = LabBuildModeControl!;
    render(<Component mode="plan" onModeChange={onModeChange} />);

    const buildButton = screen.getByRole('button', { name: 'Build' });
    expect(screen.getByRole('button', { name: 'Plan' })).toHaveAttribute('aria-pressed', 'true');
    expect(buildButton).toHaveAttribute('aria-pressed', 'false');
    buildButton.focus();
    expect(buildButton).toHaveFocus();
    fireEvent.click(buildButton);
    expect(onModeChange).toHaveBeenCalledWith('build');
  });

  it('prepares only selected project files without changing the project', async () => {
    const LabPromptComposer = loadComponent<LabPromptComposerType>('LabPromptComposer.tsx');
    expect(LabPromptComposer).toBeTypeOf('function');
    const onContextReady = vi.fn();
    const Component = LabPromptComposer!;
    render(<Component files={{ '/App.js': 'export default 1;', '/styles.css': 'body { color: black; }' }} activePath="/App.js" onContextReady={onContextReady} />);

    fireEvent.change(screen.getByRole('textbox', { name: /what should we work on/i }), { target: { value: 'Update the app' } });
    fireEvent.click(screen.getByRole('button', { name: /review context/i }));

    await waitFor(() => expect(onContextReady).toHaveBeenCalledWith({ prompt: 'Update the app', files: { '/App.js': 'export default 1;' }, attachments: [] }));
    expect(await screen.findByText(/no project files changed/i)).toBeInTheDocument();
  });

  it('collapses advanced context by default and exposes it through a keyboard-operable control', () => {
    const LabPromptComposer = loadComponent<LabPromptComposerType>('LabPromptComposer.tsx');
    const Component = LabPromptComposer!;
    render(<Component files={{ '/App.js': 'export default 1;', '/styles.css': 'body {}' }} activePath="/App.js" onContextReady={() => undefined} />);
    const toggle = screen.getByRole('button', { name: /context & attachments/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'lab-prompt-context');
    expect(screen.queryByRole('checkbox', { name: 'styles.css' })).not.toBeInTheDocument();
    toggle.focus();
    expect(toggle).toHaveFocus();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('checkbox', { name: 'App.js' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'styles.css' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'styles.css' }));
    expect(screen.getByRole('button', { name: /attach files/i })).toBeInTheDocument();
    expect(document.querySelector('#lab-prompt-attachments')).not.toBeNull();
    fireEvent.click(toggle);
    expect(screen.queryByRole('checkbox', { name: 'styles.css' })).not.toBeInTheDocument();
    expect(toggle).toHaveTextContent('2 files');
    fireEvent.click(toggle);
    expect(screen.getByRole('checkbox', { name: 'styles.css' })).toBeChecked();
  });

  it('keeps Build generation unavailable until a safe inference service is connected', () => {
    const LabPromptComposer = loadComponent<LabPromptComposerType>('LabPromptComposer.tsx');
    expect(LabPromptComposer).toBeTypeOf('function');
    const Component = LabPromptComposer!;
    render(<Component files={{ '/App.js': 'export default 1;' }} activePath="/App.js" onContextReady={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: 'Build' }));
    expect(screen.getByRole('button', { name: /generate changes.*unavailable/i })).toBeDisabled();
    expect(screen.getByText(/no provider request or project edit will happen/i)).toBeInTheDocument();
  });

  it('shows a generated diff and waits for explicit apply or discard', async () => {
    const LabPromptComposer = loadComponent<LabPromptComposerType>('LabPromptComposer.tsx');
    expect(LabPromptComposer).toBeTypeOf('function');
    const proposal: PromptProposal = { changes: [{ path: '/App.js', before: 'return <main>Old</main>;', after: 'return <main>New</main>;' }] };
    const onGenerate = vi.fn(async () => proposal);
    const onApply = vi.fn();
    const Component = LabPromptComposer!;
    render(<Component files={{ '/App.js': proposal.changes[0]!.before }} activePath="/App.js" onContextReady={() => undefined} onGenerate={onGenerate} onApply={onApply} />);

    fireEvent.change(screen.getByRole('textbox', { name: /what should we work on/i }), { target: { value: 'Update the page title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Build' }));
    fireEvent.click(screen.getByRole('button', { name: /generate changes/i }));

    expect(await screen.findByText('return <main>Old</main>;')).toBeInTheDocument();
    expect(screen.getByText('return <main>New</main>;')).toBeInTheDocument();
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /discard draft/i }));
    expect(await screen.findByText(/draft discarded.*project files were not changed/i)).toBeInTheDocument();
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /generate changes/i }));
    await screen.findByText('return <main>New</main>;');
    fireEvent.click(screen.getByRole('button', { name: /apply changes/i }));
    expect(onApply).toHaveBeenCalledWith(proposal);
  });
});
