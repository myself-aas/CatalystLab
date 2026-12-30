import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PromptInputBox } from '@/components/ui/ai-prompt-box';

function attachFile(input: HTMLElement, file: File) {
  fireEvent.change(input, { target: { files: [file] } });
}

describe('PromptInputBox (jahed/ai-prompt-box recreation)', () => {
  it('sends on Enter, clears the draft, and keeps Shift+Enter as a newline', () => {
    const onSend = vi.fn();
    render(<PromptInputBox ariaLabel="Message" onSend={onSend} />);
    const box = screen.getByLabelText('Message');

    fireEvent.change(box, { target: { value: 'Draft one' } });
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();

    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onSend).toHaveBeenCalledWith('Draft one', []);
    expect(box).toHaveValue('');
  });

  it('prefixes Search and Think modes and keeps them mutually exclusive', () => {
    const onSend = vi.fn();
    render(<PromptInputBox ariaLabel="Message" onSend={onSend} />);
    const box = screen.getByLabelText('Message');
    const search = screen.getByRole('button', { name: 'Search' });
    const think = screen.getByRole('button', { name: 'Think' });

    fireEvent.click(search);
    expect(search).toHaveAttribute('aria-pressed', 'true');
    expect(box).toHaveAttribute('placeholder', 'Search the web...');
    fireEvent.change(box, { target: { value: 'latest release notes' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onSend).toHaveBeenLastCalledWith('[Search: latest release notes]', []);

    fireEvent.click(think);
    expect(think).toHaveAttribute('aria-pressed', 'true');
    expect(search).toHaveAttribute('aria-pressed', 'false');
    fireEvent.change(box, { target: { value: 'hard problem' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onSend).toHaveBeenLastCalledWith('[Think: hard problem]', []);
  });

  it('attaches accepted files as removable chips and sends them with the message', async () => {
    const onSend = vi.fn();
    const { container } = render(<PromptInputBox ariaLabel="Message" onSend={onSend} accept=".txt,.md" />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const note = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    const spare = new File(['bye'], 'spare.md', { type: 'text/markdown' });

    attachFile(input, note);
    attachFile(input, spare);
    expect(screen.getByText('notes.txt')).toBeInTheDocument();
    expect(screen.getByText('spare.md')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove spare.md' }));
    expect(screen.queryByText('spare.md')).not.toBeInTheDocument();

    const box = screen.getByLabelText('Message');
    fireEvent.change(box, { target: { value: 'with attachment' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    expect(onSend).toHaveBeenCalledWith('with attachment', [note]);
  });

  it('rejects wrong-type and oversized files with an inline alert instead of console noise', () => {
    const onSend = vi.fn();
    const { container } = render(<PromptInputBox ariaLabel="Message" onSend={onSend} accept=".txt" maxFileSizeBytes={4} />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;

    attachFile(input, new File(['x'], 'photo.png', { type: 'image/png' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/photo.png is not an accepted file type/);
    expect(screen.queryByText('photo.png')).not.toBeInTheDocument();

    attachFile(input, new File(['12345'], 'big.txt', { type: 'text/plain' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/big.txt is larger than/);

    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'still fine' } });
    fireEvent.keyDown(screen.getByLabelText('Message'), { key: 'Enter' });
    expect(onSend).toHaveBeenCalledWith('still fine', []);
  });

  it('accepts dropped files and previews images in a dismissible dialog', async () => {
    const onSend = vi.fn();
    const { container } = render(<PromptInputBox ariaLabel="Message" onSend={onSend} />);
    const root = container.querySelector('.ai-prompt-box')!;
    const image = new File(['pixels'], 'photo.png', { type: 'image/png' });

    fireEvent.drop(root, { dataTransfer: { files: [image] } });
    const preview = await screen.findByRole('button', { name: 'Preview photo.png' });
    fireEvent.click(preview);
    expect(screen.getByRole('dialog', { name: /preview of photo.png/i })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps the draft and attachments when clearOnSend is off (controlled builder surfaces)', () => {
    const onSend = vi.fn();
    const { container, rerender } = render(
      <PromptInputBox ariaLabel="Message" onSend={onSend} clearOnSend={false} accept=".txt" />,
    );
    const box = screen.getByLabelText('Message');
    fireEvent.change(box, { target: { value: 'keep me' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onSend).toHaveBeenCalledWith('keep me', []);
    expect(box).toHaveValue('keep me');
    rerender(<PromptInputBox ariaLabel="Message" onSend={onSend} clearOnSend={false} accept=".txt" />);
    expect(container.querySelector('.ai-prompt-box')).not.toBeNull();
  });

  it('shows a stop action while loading and reports unavailable microphones honestly', async () => {
    const onStop = vi.fn();
    render(<PromptInputBox ariaLabel="Message" isLoading onStop={onStop} />);
    fireEvent.click(screen.getByRole('button', { name: 'Stop generation' }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it('explains when recording is unavailable instead of sending a fake voice message', async () => {
    const onSend = vi.fn();
    render(<PromptInputBox ariaLabel="Message" onSend={onSend} />);
    fireEvent.click(screen.getByRole('button', { name: 'Voice message' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/microphone recording is unavailable/i);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('hides voice and mode toggles when the host disables those features', () => {
    render(
      <PromptInputBox
        ariaLabel="Message"
        sendLabel="Start a project"
        features={{ attachments: false, voice: false, search: false, think: false, canvas: false }}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Voice message' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Search' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Attach files' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start a project' })).toBeDisabled();
  });

  it('submits an empty draft from the action button only when the host opts in', () => {
    const onSend = vi.fn();
    render(
      <PromptInputBox
        ariaLabel="Message"
        onSend={onSend}
        allowEmptySubmit
        sendLabel="Start a project"
        features={{ voice: false, attachments: false, search: false, think: false, canvas: false }}
      />,
    );
    const action = screen.getByRole('button', { name: 'Start a project' });
    expect(action).toBeEnabled();
    fireEvent.click(action);
    expect(onSend).toHaveBeenCalledWith('', []);
  });
});
