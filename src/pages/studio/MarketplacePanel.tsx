import { useState, type FormEvent } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import type {
  AgentSummary, MarketplaceListingResponse, MarketplaceListingsResponse,
  MarketplaceListingSummary, AgentDetail,
} from '../../agents/apiTypes';
import { workspaceFetcher, workspaceMutation } from '../workspaceApi';

interface AgentsResponse { ok: boolean; agents: AgentSummary[] }

const AGENTS_KEY = '/api/agents';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'This action could not be completed.';
}

const STATUS_LABEL: Record<MarketplaceListingSummary['status'], string> = {
  draft: 'Draft',
  pending_review: 'Pending review',
  approved: 'Approved',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

/**
 * Marketplace persistence leg (D7): workspace listings pin a published
 * agent version, flow through publisher review (a second workspace
 * member decides — the publisher cannot), and carry a server-derived
 * cost disclosure snapshot. Approved listings clone into a fresh draft
 * in the caller's workspace without mutating the source.
 */
export function MarketplacePanel() {
  const { mutate } = useSWRConfig();
  const { data: agentsData } = useSWR<AgentsResponse>(
    AGENTS_KEY, (url: string) => workspaceFetcher<AgentsResponse>(url),
  );
  const agents = agentsData?.agents ?? [];

  const [selectedAgentId, setSelectedAgentId] = useState('');
  const agentId = selectedAgentId || agents[0]?.id || '';
  const listingsKey = agentId ? `${AGENTS_KEY}/${encodeURIComponent(agentId)}/marketplace-listings` : null;
  const { data: listingsData } = useSWR<MarketplaceListingsResponse>(
    listingsKey, (url: string) => workspaceFetcher<MarketplaceListingsResponse>(url),
  );
  const listings = listingsData?.listings ?? [];

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [reviewDecisions, setReviewDecisions] = useState<Record<string, 'approved' | 'rejected'>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function runAction(busy: string, action: () => Promise<void>): Promise<void> {
    setBusyId(busy);
    setError('');
    setNotice('');
    try {
      await action();
      if (listingsKey) await mutate(listingsKey);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function createListing(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmed = title.trim();
    if (!listingsKey || !trimmed) return;
    await runAction('create-listing', async () => {
      await workspaceMutation<MarketplaceListingResponse>(listingsKey, 'POST', {
        title: trimmed,
        ...(category.trim() ? { category: category.trim() } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
      });
      setTitle('');
      setCategory('');
      setDescription('');
    });
  }

  function listingUrl(listingId: string, suffix = ''): string {
    return `${listingsKey}/${encodeURIComponent(listingId)}${suffix}`;
  }

  async function submitListing(listingId: string): Promise<void> {
    await runAction(`submit-${listingId}`, async () => {
      await workspaceMutation<MarketplaceListingResponse>(listingUrl(listingId, '/submit'), 'POST', {});
    });
  }

  async function withdrawListing(listingId: string): Promise<void> {
    await runAction(`withdraw-${listingId}`, async () => {
      await workspaceMutation<MarketplaceListingResponse>(listingUrl(listingId, '/withdraw'), 'POST', {});
    });
  }

  async function deleteListing(listingId: string): Promise<void> {
    await runAction(`delete-${listingId}`, async () => {
      await workspaceMutation<{ ok: boolean }>(listingUrl(listingId), 'DELETE', {});
    });
  }

  async function reviewListing(listing: MarketplaceListingSummary): Promise<void> {
    const decision = reviewDecisions[listing.id] ?? 'approved';
    const note = (reviewNotes[listing.id] ?? '').trim();
    await runAction(`review-${listing.id}`, async () => {
      await workspaceMutation<MarketplaceListingResponse>(listingUrl(listing.id, '/review'), 'POST', {
        decision,
        ...(note ? { note } : {}),
      });
    });
  }

  async function cloneListing(listing: MarketplaceListingSummary): Promise<void> {
    await runAction(`clone-${listing.id}`, async () => {
      const response = await workspaceMutation<{ ok: boolean; agent: AgentDetail }>(
        listingUrl(listing.id, '/clone'), 'POST', {},
      );
      setNotice(`Cloned “${listing.title}” as a new draft (${response.agent.name}). Find it in your agents list.`);
    });
  }

  return (
    <section aria-label="Marketplace" className="studio-connections">
      <div className="studio-section-heading">
        <h2>Marketplace</h2>
        <p>
          <strong>List a published agent version for reuse in this workspace.</strong>
          {' '}
          Listings pin one published version, carry a cost disclosure derived from that
          version (consequential tools, model use, or neither), and are reviewed by a
          second workspace member before they can be cloned.
        </p>
      </div>

      {error && <p className="studio-panel-error" role="alert">{error}</p>}
      {notice && <p className="studio-panel-note" role="status">{notice}</p>}

      {agents.length === 0 ? (
        <p className="studio-panel-note">No agents yet. Publish an agent, then list it here.</p>
      ) : (
        <>
          <div className="studio-field">
            <label htmlFor="studio-marketplace-agent">Agent to list</label>
            <select
              id="studio-marketplace-agent"
              value={agentId}
              onChange={(event) => setSelectedAgentId(event.target.value)}
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>{agent.name}</option>
              ))}
            </select>
          </div>

          <form className="studio-connections-form" onSubmit={(event) => { void createListing(event); }}>
            <div className="studio-field">
              <label htmlFor="studio-marketplace-title">Listing title</label>
              <input
                id="studio-marketplace-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="e.g. Device telemetry helper"
              />
            </div>
            <div className="studio-field">
              <label htmlFor="studio-marketplace-category">Category</label>
              <input
                id="studio-marketplace-category"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                placeholder="General"
              />
            </div>
            <div className="studio-field">
              <label htmlFor="studio-marketplace-description">Description (optional)</label>
              <input
                id="studio-marketplace-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="What does it do?"
              />
            </div>
            <button type="submit" disabled={busyId === 'create-listing' || !title.trim()}>
              Create listing
            </button>
          </form>

          {listings.length === 0 ? (
            <p className="studio-panel-note">No listings for this agent yet.</p>
          ) : (
            <ul className="studio-connections-list">
              {listings.map((listing) => (
                <li key={listing.id} className="studio-connection-row">
                  <div className="studio-connection-main">
                    <p className="studio-connection-name">{listing.title}</p>
                    <p className="studio-connection-meta">
                      <span>
                        {`${STATUS_LABEL[listing.status]} · v${listing.sourceVersion} · ${listing.category}`}
                      </span>
                    </p>
                    <p className="studio-connection-meta">
                      <span>{listing.costDisclosure}</span>
                    </p>
                    {listing.description && (
                      <p className="studio-connection-meta"><span>{listing.description}</span></p>
                    )}
                    {listing.status === 'rejected' && listing.reviewNote && (
                      <p className="studio-connection-meta">
                        <span>{`Reviewer note: ${listing.reviewNote}`}</span>
                      </p>
                    )}
                  </div>
                  <div className="studio-connection-actions">
                    {(listing.status === 'draft' || listing.status === 'rejected') && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === `submit-${listing.id}`}
                          onClick={() => { void submitListing(listing.id); }}
                        >
                          Submit for review
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `delete-${listing.id}`}
                          onClick={() => { void deleteListing(listing.id); }}
                        >
                          Delete listing
                        </button>
                      </>
                    )}
                    {listing.status === 'pending_review' && (
                      <>
                        <select
                          aria-label={`Review decision for ${listing.title}`}
                          value={reviewDecisions[listing.id] ?? 'approved'}
                          onChange={(event) => setReviewDecisions((current) => ({
                            ...current,
                            [listing.id]: event.target.value as 'approved' | 'rejected',
                          }))}
                        >
                          <option value="approved">Approve</option>
                          <option value="rejected">Reject</option>
                        </select>
                        <input
                          aria-label={`Review note for ${listing.title}`}
                          value={reviewNotes[listing.id] ?? ''}
                          onChange={(event) => setReviewNotes((current) => ({
                            ...current,
                            [listing.id]: event.target.value,
                          }))}
                          placeholder="Optional note"
                        />
                        <button
                          type="button"
                          disabled={busyId === `review-${listing.id}`}
                          onClick={() => { void reviewListing(listing); }}
                        >
                          Record review
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `withdraw-${listing.id}`}
                          onClick={() => { void withdrawListing(listing.id); }}
                        >
                          Withdraw
                        </button>
                      </>
                    )}
                    {listing.status === 'approved' && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === `clone-${listing.id}`}
                          onClick={() => { void cloneListing(listing); }}
                        >
                          Clone to draft
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `withdraw-${listing.id}`}
                          onClick={() => { void withdrawListing(listing.id); }}
                        >
                          Withdraw
                        </button>
                      </>
                    )}
                    {listing.status === 'withdrawn' && (
                      <button
                        type="button"
                        disabled={busyId === `delete-${listing.id}`}
                        onClick={() => { void deleteListing(listing.id); }}
                      >
                        Delete listing
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
