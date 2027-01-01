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
    if (method === 'POST' && url === '/api/agents/composer/attachment-scan') {
      const payload = body as { name: string };
      return {
        ok: true,
        scan: { name: payload.name, size: 6, sha256: 'a'.repeat(64), status: 'clean', issues: [] },
      };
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

  it('attachments are validated locally, server-checked, listed, and removable (D5)', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    const fileInput = within(region).getByLabelText('Attach knowledge files');
    expect(within(region).getByText(/not stored/i)).toBeInTheDocument();
    expect(within(region).getByText(/not an antivirus scan/i)).toBeInTheDocument();

    fireEvent.change(fileInput, { target: { files: [new File(['x'], 'photo.png', { type: 'image/png' })] } });
    expect(await within(region).findByText(/photo\.png.*not supported/i)).toBeInTheDocument();
    expect(within(region).queryByRole('button', { name: 'Remove photo.png' })).not.toBeInTheDocument();

    fireEvent.change(fileInput, { target: { files: [new File(['# FAQ'], 'faq.md', { type: 'text/markdown' })] } });
    expect(await within(region).findByText('faq.md')).toBeInTheDocument();
    expect(await within(region).findByText(/Checked by the server/)).toBeInTheDocument();
    fireEvent.click(within(region).getByRole('button', { name: 'Remove faq.md' }));
    await waitFor(() => expect(within(region).queryByText('faq.md')).not.toBeInTheDocument());
    expect(compileCalls).toEqual([]);
  });

  it('a rejected server scan shows its issues and blocks creation until removed or retried', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    fireEvent.change(within(region).getByLabelText('Describe the agent you want'), {
      target: { value: 'Create an agent that searches hotels for a city and books one for a guest' },
    });
    const create = within(region).getByRole('button', { name: 'Create agent' }) as HTMLButtonElement;
    expect(create.disabled).toBe(false);

    mutation.mockImplementationOnce((async (url: string, method: string, body?: unknown) => {
      if (method === 'POST' && url === '/api/agents/composer/attachment-scan') {
        const payload = body as { name: string };
        return {
          ok: true,
          scan: {
            name: payload.name, size: 8, sha256: 'b'.repeat(64), status: 'rejected',
            issues: ['"fake.pdf" does not look like a valid PDF file.'],
          },
        };
      }
      throw new WorkspaceApiError('Unexpected mutation in test.', 404);
    }) as typeof workspaceMutation);

    const fileInput = within(region).getByLabelText('Attach knowledge files');
    fireEvent.change(fileInput, { target: { files: [new File(['not a pdf'], 'fake.pdf', { type: 'application/pdf' })] } });
    expect(await within(region).findByText(/does not look like a valid PDF/)).toBeInTheDocument();
    await waitFor(() => expect(create.disabled).toBe(true));

    // Retry with a clean verdict clears the block.
    fireEvent.click(within(region).getByRole('button', { name: 'Retry check for fake.pdf' }));
    expect(await within(region).findByText(/Checked by the server/)).toBeInTheDocument();
    await waitFor(() => expect(create.disabled).toBe(false));
    expect(compileCalls).toEqual([]);
  });

  it('creation stays disabled while a scan is in flight', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    fireEvent.change(within(region).getByLabelText('Describe the agent you want'), {
      target: { value: 'Create an agent that searches hotels for a city and books one for a guest' },
    });
    const create = within(region).getByRole('button', { name: 'Create agent' }) as HTMLButtonElement;

    let release: (value: unknown) => void = () => undefined;
    const gate = new Promise<unknown>((resolve) => { release = resolve; });
    mutation.mockImplementationOnce((async (url: string, method: string, body?: unknown) => {
      if (method === 'POST' && url === '/api/agents/composer/attachment-scan') {
        await gate;
        const payload = body as { name: string };
        return { ok: true, scan: { name: payload.name, size: 6, sha256: 'a'.repeat(64), status: 'clean', issues: [] } };
      }
      throw new WorkspaceApiError('Unexpected mutation in test.', 404);
    }) as typeof workspaceMutation);

    const fileInput = within(region).getByLabelText('Attach knowledge files');
    fireEvent.change(fileInput, { target: { files: [new File(['# FAQ'], 'faq.md', { type: 'text/markdown' })] } });
    expect(await within(region).findByText(/Checking…/)).toBeInTheDocument();
    await waitFor(() => expect(create.disabled).toBe(true));

    release(undefined);
    expect(await within(region).findByText(/Checked by the server/)).toBeInTheDocument();
    await waitFor(() => expect(create.disabled).toBe(false));
  });
});

describe('WS-03 submission lifecycle', () => {
  function hangNextCompile(): (value: unknown) => void {
    let release: (value: unknown) => void = () => undefined;
    const gate = new Promise<unknown>((resolve) => { release = resolve; });
    mutation.mockImplementationOnce((async (url: string, method: string, body?: unknown) => {
      if (method === 'POST' && url === '/api/agents/compile') {
        compileCalls.push(body as CompileRequest);
        return gate;
      }
      throw new WorkspaceApiError('Unexpected mutation in test.', 404);
    }) as typeof workspaceMutation);
    return release;
  }

  async function typeHotelPrompt(region: HTMLElement) {
    fireEvent.change(within(region).getByLabelText('Describe the agent you want'), {
      target: { value: 'Create an agent that searches hotels for a city and books one for a guest' },
    });
  }

  it('CMP-05: repeated submit attempts during planning fire exactly one compile request', async () => {
    const release = hangNextCompile();
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    await typeHotelPrompt(region);
    const input = within(region).getByLabelText('Describe the agent you want');
    const createButton = within(region).getByRole('button', { name: 'Create agent' });
    fireEvent.click(createButton);
    fireEvent.click(createButton);
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(compileCalls).toHaveLength(1));
    release({
      ok: true,
      result: deterministicCompiler.compile({ prompt: 'Create an agent that searches hotels for a city and books one for a guest' }),
    });
    expect(await within(region).findByRole('region', { name: 'Compiled draft preview' })).toBeInTheDocument();
    expect(compileCalls).toHaveLength(1);
  });

  it('CMP-10: cancel during planning discards the late result and claims no agent was created', async () => {
    const release = hangNextCompile();
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    await typeHotelPrompt(region);
    fireEvent.click(within(region).getByRole('button', { name: 'Create agent' }));
    await waitFor(() => expect(compileCalls).toHaveLength(1));

    fireEvent.click(within(region).getByRole('button', { name: 'Cancel creation' }));
    expect(await within(region).findByText(/canceled/i)).toBeInTheDocument();
    expect(within(region).getByText(/No agent was created/i)).toBeInTheDocument();

    release({
      ok: true,
      result: deterministicCompiler.compile({ prompt: 'Create an agent that searches hotels for a city and books one for a guest' }),
    });
    // Give the late resolution a chance to (incorrectly) render.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(within(region).queryByRole('region', { name: 'Compiled draft preview' })).not.toBeInTheDocument();
    const input = within(region).getByLabelText('Describe the agent you want') as HTMLTextAreaElement;
    expect(input.value).toContain('searches hotels');
  });

  it('CMP-08: the review shows the chosen model and capability preferences', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    await typeHotelPrompt(region);
    fireEvent.click(within(region).getByLabelText(/Knowledge search/));
    fireEvent.click(within(region).getByRole('button', { name: 'Create agent' }));
    const preview = await within(region).findByRole('region', { name: 'Compiled draft preview' });
    expect(within(preview).getByText(/Deterministic simulator/)).toBeInTheDocument();
    expect(within(preview).getByText(/Knowledge search/)).toBeInTheDocument();
    // No cancel affordance once the proposal is under review.
    expect(within(region).queryByRole('button', { name: 'Cancel creation' })).not.toBeInTheDocument();
  });

  it('creating from review posts exactly once even on double click', async () => {
    let resolveCreate: (value: unknown) => void = () => undefined;
    const gate = new Promise<unknown>((resolve) => { resolveCreate = resolve; });
    let createCalls = 0;
    mutation.mockImplementation((async (url: string, method: string, body?: unknown) => {
      if (method === 'POST' && url === '/api/agents/compile') {
        compileCalls.push(body as CompileRequest);
        return { ok: true, result: deterministicCompiler.compile(body as CompileRequest) };
      }
      if (method === 'POST' && url === '/api/agents') {
        createCalls += 1;
        return gate;
      }
      throw new WorkspaceApiError('Unexpected mutation in test.', 404);
    }) as typeof workspaceMutation);

    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    await typeHotelPrompt(region);
    fireEvent.click(within(region).getByRole('button', { name: 'Create agent' }));
    const preview = await within(region).findByRole('region', { name: 'Compiled draft preview' });
    const createButton = within(preview).getByRole('button', { name: 'Create agent from this description' });
    fireEvent.click(createButton);
    fireEvent.click(createButton);
    await waitFor(() => expect(createCalls).toBe(1));
    resolveCreate({ ok: true, agent: { id: 'agent-created' } });
  });
});

describe('WS-03 auth handoff and draft continuity', () => {
  const hotelPrompt = 'Create an agent that searches hotels for a city and books one for a guest';

  it('CMP-06: a 401 during compile saves the draft and offers sign-in without prompt in the URL', async () => {
    mutation.mockImplementation((async (url: string, method: string) => {
      if (method === 'POST' && url === '/api/agents/compile') {
        throw new WorkspaceApiError('Sign in to access your workspace.', 401);
      }
      throw new WorkspaceApiError('Unexpected mutation in test.', 404);
    }) as typeof workspaceMutation);

    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    fireEvent.change(within(region).getByLabelText('Describe the agent you want'), { target: { value: hotelPrompt } });
    fireEvent.click(within(region).getByRole('button', { name: 'Create agent' }));

    expect(await within(region).findByText(/saved on this device/i)).toBeInTheDocument();
    const link = within(region).getByRole('link', { name: /Sign in to continue/i });
    const href = link.getAttribute('href') ?? '';
    expect(href).toContain('/login');
    expect(href).toContain('returnTo=');
    expect(href).not.toContain('hotels');
    expect(href).not.toContain(encodeURIComponent('searches hotels'));
    // Draft persisted for post-auth resume.
    await waitFor(() => {
      const raw = window.localStorage.getItem('clab-agent-composer-draft-v1');
      expect(raw).toContain('searches hotels');
    });
  });

  it('resume after auth requires explicit Restore; nothing auto-submits', async () => {
    const { saveComposerDraft } = await import('../../pages/studio/composerDraft');
    saveComposerDraft({
      prompt: hotelPrompt,
      modelPreference: 'deterministic-simulator',
      capabilities: ['knowledge-search'],
      attachments: [],
    });

    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    expect(await within(region).findByText(/Continue creating this agent\?/i)).toBeInTheDocument();
    const input = within(region).getByLabelText('Describe the agent you want') as HTMLTextAreaElement;
    expect(input.value).toBe('');
    expect(compileCalls).toEqual([]);

    fireEvent.click(within(region).getByRole('button', { name: 'Restore my description' }));
    await waitFor(() => expect(input.value).toBe(hotelPrompt));
    expect(within(region).getByLabelText(/Knowledge search/)).toBeChecked();
    expect(within(region).queryByText(/Continue creating this agent\?/i)).not.toBeInTheDocument();
    expect(compileCalls).toEqual([]);
  });

  it('Discard clears the stored draft permanently', async () => {
    const { saveComposerDraft } = await import('../../pages/studio/composerDraft');
    saveComposerDraft({ prompt: hotelPrompt, modelPreference: 'deterministic-simulator', capabilities: [], attachments: [] });

    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    fireEvent.click(await within(region).findByRole('button', { name: 'Discard my description' }));
    await waitFor(() => expect(window.localStorage.getItem('clab-agent-composer-draft-v1')).toBeNull());
    expect(within(region).queryByText(/Continue creating this agent\?/i)).not.toBeInTheDocument();
  });

  it('autosaved draft survives unmount/remount (navigation continuity)', async () => {
    const first = render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    fireEvent.change(within(region).getByLabelText('Describe the agent you want'), { target: { value: hotelPrompt } });
    await waitFor(() => {
      const raw = window.localStorage.getItem('clab-agent-composer-draft-v1');
      expect(raw).toContain('searches hotels');
    });
    first.unmount();

    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region2 = await panel();
    expect(await within(region2).findByText(/Continue creating this agent\?/i)).toBeInTheDocument();
    fireEvent.click(within(region2).getByRole('button', { name: 'Restore my description' }));
    const input = within(region2).getByLabelText('Describe the agent you want') as HTMLTextAreaElement;
    await waitFor(() => expect(input.value).toBe(hotelPrompt));
  });

  it('CMP-09: a failed compile keeps the prompt and can be retried successfully', async () => {
    let calls = 0;
    mutation.mockImplementation((async (url: string, method: string, body?: unknown) => {
      if (method === 'POST' && url === '/api/agents/compile') {
        calls += 1;
        if (calls === 1) throw new WorkspaceApiError('The description could not be compiled.', 500);
        return { ok: true, result: deterministicCompiler.compile(body as CompileRequest) };
      }
      throw new WorkspaceApiError('Unexpected mutation in test.', 404);
    }) as typeof workspaceMutation);

    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    const input = within(region).getByLabelText('Describe the agent you want') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: hotelPrompt } });
    fireEvent.click(within(region).getByRole('button', { name: 'Create agent' }));
    expect(await within(region).findByRole('alert')).toHaveTextContent(/could not be compiled/i);
    expect(input.value).toBe(hotelPrompt);

    fireEvent.click(within(region).getByRole('button', { name: 'Create agent' }));
    expect(await within(region).findByRole('region', { name: 'Compiled draft preview' })).toBeInTheDocument();
  });
});

describe('cross-tab draft conflicts (D6)', () => {
  const DRAFT_KEY = 'clab-agent-composer-draft-v1';
  const myPrompt = 'Create an agent that searches hotels for a city and books one for a guest';
  const theirPrompt = 'Create a multilingual support agent that answers from my docs';

  // Simulates another tab saving (or clearing) the draft: writes the same
  // localStorage record, then fires the storage event a real second tab
  // would receive here. savedAt is pushed into the future so the write is
  // unconditionally newer than anything this tab has saved.
  async function otherTabSave(prompt: string) {
    const { saveComposerDraft } = await import('../../pages/studio/composerDraft');
    saveComposerDraft({
      prompt,
      modelPreference: 'deterministic-simulator',
      capabilities: [],
      attachments: [],
    }, undefined, Date.now() + 60_000);
    window.dispatchEvent(new StorageEvent('storage', {
      key: DRAFT_KEY,
      newValue: window.localStorage.getItem(DRAFT_KEY),
    }));
  }

  function otherTabClear() {
    window.localStorage.removeItem(DRAFT_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: DRAFT_KEY, newValue: null }));
  }

  async function typeMyPrompt(region: HTMLElement) {
    fireEvent.change(within(region).getByLabelText('Describe the agent you want'), { target: { value: myPrompt } });
    // Let the 300ms autosave land so this tab's own clock is established.
    await waitFor(() => {
      expect(window.localStorage.getItem(DRAFT_KEY)).toContain('searches hotels');
    });
  }

  it('a newer other-tab draft surfaces a conflict, pauses autosave, and Keep mine overwrites', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    await typeMyPrompt(region);

    await otherTabSave(theirPrompt);
    const conflict = await within(region).findByRole('group', { name: 'Draft updated in another tab' });
    expect(within(conflict).getByText(/another tab/)).toBeInTheDocument();

    // Autosave is paused while the conflict is undecided: further typing
    // must not clobber the other tab's saved draft.
    fireEvent.change(within(region).getByLabelText('Describe the agent you want'), { target: { value: `${myPrompt} with parking search` } });
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(window.localStorage.getItem(DRAFT_KEY)).toContain('multilingual support');

    fireEvent.click(within(conflict).getByRole('button', { name: 'Keep mine' }));
    await waitFor(() => expect(within(region).queryByRole('group', { name: 'Draft updated in another tab' })).not.toBeInTheDocument());
    expect(window.localStorage.getItem(DRAFT_KEY)).toContain('parking search');
  });

  it('Use the other tab\'s draft replaces the local text', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    await typeMyPrompt(region);

    await otherTabSave(theirPrompt);
    const conflict = await within(region).findByRole('group', { name: 'Draft updated in another tab' });
    fireEvent.click(within(conflict).getByRole('button', { name: "Use the other tab's draft" }));

    const input = within(region).getByLabelText('Describe the agent you want') as HTMLTextAreaElement;
    await waitFor(() => expect(input.value).toBe(theirPrompt));
    expect(within(region).queryByRole('group', { name: 'Draft updated in another tab' })).not.toBeInTheDocument();
  });

  it('an other-tab discard resolves a pending resume offer instead of resurrecting it', async () => {
    const { saveComposerDraft } = await import('../../pages/studio/composerDraft');
    saveComposerDraft({ prompt: myPrompt, modelPreference: 'deterministic-simulator', capabilities: [], attachments: [] });

    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    expect(await within(region).findByText(/Continue creating this agent\?/i)).toBeInTheDocument();

    otherTabClear();
    await waitFor(() => expect(within(region).queryByText(/Continue creating this agent\?/i)).not.toBeInTheDocument());
    // The composer is usable and autosaves fresh text again.
    await typeMyPrompt(region);
  });

  it('a newer other-tab save updates the pending resume offer', async () => {
    const { saveComposerDraft } = await import('../../pages/studio/composerDraft');
    saveComposerDraft({ prompt: myPrompt, modelPreference: 'deterministic-simulator', capabilities: [], attachments: [] });

    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    expect(await within(region).findByText(/Continue creating this agent\?/i)).toBeInTheDocument();

    await otherTabSave(theirPrompt);
    expect(await within(region).findByText(/multilingual support/)).toBeInTheDocument();
    expect(within(region).queryByRole('group', { name: 'Draft updated in another tab' })).not.toBeInTheDocument();

    fireEvent.click(within(region).getByRole('button', { name: 'Restore my description' }));
    const input = within(region).getByLabelText('Describe the agent you want') as HTMLTextAreaElement;
    await waitFor(() => expect(input.value).toBe(theirPrompt));
  });

  it('an identical other-tab save converges silently with no conflict banner', async () => {
    render(<MemoryRouter><PromptCreatePanel /></MemoryRouter>);
    const region = await panel();
    await typeMyPrompt(region);

    await otherTabSave(myPrompt);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(within(region).queryByRole('group', { name: 'Draft updated in another tab' })).not.toBeInTheDocument();
  });
});
