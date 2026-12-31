import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deterministicCompiler } from '../../agents/compiler';
import type { CompileRequest } from '../../agents/apiTypes';
import { WorkspaceApiError, workspaceMutation } from '../../pages/workspaceApi';
import { PromptCreatePanel } from '../../pages/studio/PromptCreate';

vi.mock('../../pages/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/workspaceApi')>();
  return { ...actual, workspaceMutation: vi.fn() };
});

const mutation = vi.mocked(workspaceMutation);
const compileCalls: CompileRequest[] = [];

function installMutation() {
  compileCalls.length = 0;
  mutation.mockImplementation((async (url: string, method: string, body?: unknown) => {
    if (method === 'POST' && url === '/api/agents/compile') {
      const payload = body as CompileRequest;
      compileCalls.push(payload);
      return { ok: true, result: deterministicCompiler.compile(payload) };
    }
    if (method === 'POST' && url === '/api/agents') {
      return { ok: true, agent: { id: 'agent-created' } };
    }
    throw new WorkspaceApiError('Unexpected mutation in test.', 404);
  }) as typeof workspaceMutation);
}

function panel() {
  return screen.findByRole('region', { name: 'Start from a description' });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  installMutation();
});

describe('WS-03 composer surface', () => {
  it('CMP-01: shows placeholder and ten suggestion chips when empty', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    const input = within(region).getByLabelText('Describe the agent you want');
    expect(input.getAttribute('placeholder')).toMatch(/Describe the AI agent you want to build/);
    const chips = within(region).getAllByRole('button', { name: /Customer Support|AI Call Center|Flight Booking|Hotel Reservations|Medical Appointments|E-commerce|Fraud Monitoring|Smart Home|IoT Monitoring|GitHub Assistant/ });
    expect(chips).toHaveLength(10);
  });

  it('a suggestion chip populates an editable prompt without submitting', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    fireEvent.click(within(region).getByRole('button', { name: 'Hotel Reservations' }));
    const input = within(region).getByLabelText('Describe the agent you want') as HTMLTextAreaElement;
    expect(input.value.toLowerCase()).toContain('hotel');
    expect(compileCalls).toEqual([]);
    expect(await within(region).findByText(/added to the description/i)).toBeInTheDocument();
  });

  it('CMP-03: Create agent is enabled only for a meaningful prompt', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    const input = within(region).getByLabelText('Describe the agent you want');
    const create = within(region).getByRole('button', { name: 'Create agent' });
    expect(create).toBeDisabled();
    fireEvent.change(input, { target: { value: '   ' } });
    expect(create).toBeDisabled();
    fireEvent.change(input, { target: { value: '!!!' } });
    expect(create).toBeDisabled();
    fireEvent.change(input, { target: { value: 'An agent that searches hotels and books one' } });
    expect(create).toBeEnabled();
  });

  it('CMP-02: over-length prompts show an inline field error instead of submitting', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    const input = within(region).getByLabelText('Describe the agent you want');
    fireEvent.change(input, { target: { value: 'agent '.repeat(400) } });
    expect(await within(region).findByText(/2000/)).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: 'Create agent' })).toBeDisabled();
    expect(compileCalls).toEqual([]);
  });

  it('CMP-04: submitting invalid input focuses a field-level error summary', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    const input = within(region).getByLabelText('Describe the agent you want');
    input.focus();
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    const summary = await within(region).findByRole('alert');
    expect(summary).toHaveTextContent(/Describe the agent you want/);
    await waitFor(() => expect(document.activeElement).toBe(summary));
    expect(compileCalls).toEqual([]);
  });

  it('Enter inserts a newline; Ctrl+Enter submits', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    const input = within(region).getByLabelText('Describe the agent you want');
    fireEvent.change(input, { target: { value: 'Create an agent that searches hotels for a city' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(compileCalls).toEqual([]);
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(compileCalls).toHaveLength(1));
    expect(compileCalls[0].prompt).toContain('searches hotels');
  });

  it('model selector offers the built-in simulator and shows the live model unavailable with a reason', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    const model = within(region).getByLabelText('Model') as HTMLSelectElement;
    const options = [...model.options].map((o) => ({ label: o.textContent, disabled: o.disabled, value: o.value }));
    expect(options[0]).toMatchObject({ value: 'deterministic-simulator', disabled: false });
    expect(options[1]).toMatchObject({ value: 'live-model', disabled: true });
    expect(within(region).getByText(/Not configured/)).toBeInTheDocument();
  });

  it('capability toggles explain permission implications and can be changed', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    const knowledge = within(region).getByLabelText(/Knowledge search/);
    expect(knowledge).not.toBeChecked();
    fireEvent.click(knowledge);
    expect(knowledge).toBeChecked();
    expect(within(region).getByText(/Read-only/)).toBeInTheDocument();
  });

  it('attachments are validated locally, listed, removable, and never sent', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    const fileInput = within(region).getByLabelText('Attach knowledge files');
    expect(within(region).getByText(/not sent anywhere/i)).toBeInTheDocument();

    fireEvent.change(fileInput, { target: { files: [new File(['x'], 'photo.png', { type: 'image/png' })] } });
    expect(await within(region).findByText(/photo\.png.*not supported/i)).toBeInTheDocument();
    expect(within(region).queryByRole('button', { name: 'Remove photo.png' })).not.toBeInTheDocument();

    fireEvent.change(fileInput, { target: { files: [new File(['# FAQ'], 'faq.md', { type: 'text/markdown' })] } });
    expect(await within(region).findByText('faq.md')).toBeInTheDocument();
    fireEvent.click(within(region).getByRole('button', { name: 'Remove faq.md' }));
    await waitFor(() => expect(within(region).queryByText('faq.md')).not.toBeInTheDocument());
    expect(compileCalls).toEqual([]);
  });
});
