import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MarketplacePanel } from '../../pages/studio/MarketplacePanel';
import { workspaceFetcher, workspaceMutation } from '../../pages/workspaceApi';

vi.mock('../../pages/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pages/workspaceApi')>();
  return { ...actual, workspaceFetcher: vi.fn(), workspaceMutation: vi.fn() };
});

const fetcher = vi.mocked(workspaceFetcher);
const mutation = vi.mocked(workspaceMutation);

/**
 * D7 panel coverage: listings render status + server-derived cost
 * disclosure; approved listings offer clone (with confirmation notice);
 * pending listings offer the review form; creation posts title/category.
 */

const TS = '2026-12-31T00:00:00.000Z';

function listing(overrides: Record<string, unknown>) {
  return {
    id: 'listing-1', workspaceId: 'ws-1', publisherId: 'supabase:a',
    sourceAgentId: 'agent-1', sourceVersion: 2, title: 'Telemetry helper',
    description: '', category: 'IoT', status: 'draft',
    costTier: 'model', usesConsequentialTools: false,
    costDisclosure: 'Uses a language model at run time. Runs are billed by your model provider at their rates — not by CatalystLab.',
    reviewerId: null, reviewedAt: null, reviewNote: '', submittedAt: null,
    createdAt: TS, updatedAt: TS,
    ...overrides,
  };
}

const pending = listing({ id: 'listing-2', title: 'North-star sorter', status: 'pending_review' });
const approved = listing({ id: 'listing-3', title: 'Approved helper', status: 'approved' });

function fakeFetch(url: string): unknown {
  if (url === '/api/agents') {
    return { ok: true, agents: [{ id: 'agent-1', name: 'Support Triage' }] };
  }
  if (url === '/api/agents/agent-1/marketplace-listings') {
    return { ok: true, listings: [approved, pending] };
  }
  throw new Error(`unexpected GET ${url}`);
}

function renderPanel() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MarketplacePanel />
    </SWRConfig>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  fetcher.mockImplementation((async (url: string) => fakeFetch(url)) as never);
  mutation.mockImplementation((async (url: string, _method: string, body?: unknown) => {
    if (url.endsWith('/clone')) {
      return { ok: true, agent: { id: 'agent-9', name: 'Telemetry helper (clone)', workspaceId: 'ws-1' } };
    }
    if (url.endsWith('/review')) {
      return { ok: true, listing: { ...pending, status: (body as { decision: string }).decision } };
    }
    if (url.endsWith('/marketplace-listings')) {
      return { ok: true, listing: listing({ title: (body as { title: string }).title }) };
    }
    return { ok: true, listing: pending };
  }) as never);
});

describe('MarketplacePanel (D7)', () => {
  it('renders approved listings with cost disclosure and clones on demand', async () => {
    renderPanel();
    expect(await screen.findByText('Approved helper')).toBeTruthy();
    expect(screen.getByText(/Approved · v2 · IoT/)).toBeTruthy();
    expect(screen.getAllByText(/billed by your model provider/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Clone to draft' }));
    await waitFor(() => {
      expect(screen.getByText(/Cloned “Approved helper”/)).toBeTruthy();
    });
    const cloneCall = mutation.mock.calls.find(([url]) => String(url).endsWith('/clone'));
    expect(cloneCall?.[0]).toContain('/marketplace-listings/listing-3/clone');
  });

  it('records a review decision with note from the pending queue', async () => {
    renderPanel();
    expect(await screen.findByText('North-star sorter')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Review decision for North-star sorter'), {
      target: { value: 'rejected' },
    });
    fireEvent.change(screen.getByLabelText('Review note for North-star sorter'), {
      target: { value: 'Needs a clearer description.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Record review' }));

    await waitFor(() => {
      const reviewCall = mutation.mock.calls.find(([url]) => String(url).endsWith('/review'));
      expect(reviewCall?.[2]).toMatchObject({
        decision: 'rejected', note: 'Needs a clearer description.',
      });
    });
  });

  it('creates a listing from the form', async () => {
    renderPanel();
    expect(await screen.findByText('Approved helper')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Listing title'), { target: { value: 'Fresh listing' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Support' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create listing' }));

    await waitFor(() => {
      const createCall = mutation.mock.calls.find(
        ([url, method]) => String(url).endsWith('/marketplace-listings') && method === 'POST',
      );
      expect(createCall?.[2]).toMatchObject({ title: 'Fresh listing', category: 'Support' });
    });
  });
});
