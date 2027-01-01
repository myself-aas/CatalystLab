// @vitest-environment node
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import type { AgentDb } from '../../../server/agents/db';
import type { Outcome } from '../../../server/agents/repository';
import {
  cloneListing, createListing, deleteListing, deriveCostDisclosure, getListing,
  listListings, reviewListing, submitListing, updateListing, withdrawListing,
} from '../../../server/agents/marketplace';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

/**
 * D7 marketplace persistence leg: listing CRUD over pinned published
 * versions, the publisher-review state machine (with separation of
 * duties), server-derived cost disclosure snapshots, and clone-to-draft
 * from approved listings only.
 */

let testDb: AgentTestDb;

function ok<T>(outcome: Outcome<T>): T {
  if (outcome.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(outcome)}`);
  return outcome.value;
}

async function rows(db: AgentDb, query: ReturnType<typeof sql>): Promise<Record<string, unknown>[]> {
  const result = await db.execute(query);
  return (result as { rows?: Record<string, unknown>[] }).rows ?? (result as unknown as Record<string, unknown>[]);
}

/** trigger → llm("Answer {{question}}") → output — golden-valid shape. */
function llmManifest(overrides: Partial<AgentManifest> = {}): AgentManifest {
  const base = AGENT_TEMPLATES.find((t) => t.id === 'device-telemetry');
  if (!base) throw new Error('template missing');
  const manifest = structuredClone(base.manifest) as AgentManifest;
  manifest.workflow = {
    nodes: [
      { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: ['question'] } },
      { id: 'draft', kind: 'llm', label: 'Draft', config: { prompt: 'Answer {{question}}', outputKey: 'answer' } },
      { id: 'done', kind: 'output', label: 'Done', config: { text: 'A: {{answer}}' } },
    ],
    edges: [
      { id: 'e1', from: 'start', fromPort: 'next', to: 'draft' },
      { id: 'e2', from: 'draft', fromPort: 'next', to: 'done' },
    ],
  };
  return { ...manifest, ...overrides };
}

function noModelManifest(): AgentManifest {
  const manifest = llmManifest();
  manifest.workflow = {
    nodes: [
      { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: ['question'] } },
      { id: 'fetch', kind: 'tool', label: 'Fetch', config: { toolId: 'device.telemetry', input: { deviceId: '{{question}}' }, outputKey: 'reading' } },
      { id: 'done', kind: 'output', label: 'Done', config: { text: '{{reading}}' } },
    ],
    edges: [
      { id: 'e1', from: 'start', fromPort: 'next', to: 'fetch' },
      { id: 'e2', from: 'fetch', fromPort: 'next', to: 'done' },
    ],
  };
  manifest.tools = [{ toolId: 'device.telemetry', scopes: ['device:read'] }];
  return manifest;
}

const consequentialManifest = (): AgentManifest => llmManifest({
  tools: [{ toolId: 'hotel.book', scopes: ['hotel:book'] }],
});

beforeAll(async () => {
  testDb = await createAgentTestDb();
  await testDb.exec("INSERT INTO organizations (id, name) VALUES ('org-1', 'Org One')");
  await testDb.exec(
    "INSERT INTO workspaces (id, organization_id, name) VALUES ('ws-1', 'org-1', 'Workspace 1'), ('ws-2', 'org-1', 'Workspace 2')",
  );
  await testDb.exec(
    `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES
     ('mem-m-publisher', 'ws-1', 'owner-1', 'owner'),
     ('mem-m-reviewer', 'ws-1', 'editor-1', 'editor'),
     ('mem-m-viewer', 'ws-1', 'viewer-1', 'viewer'),
     ('mem-m-other', 'ws-2', 'owner-2', 'owner')
     ON CONFLICT (workspace_id, user_id) DO NOTHING`,
  );
  await testDb.exec(
    `INSERT INTO agents (id, workspace_id, name, draft, latest_version) VALUES
     ('agent-1', 'ws-1', 'Agent One', '{}'::jsonb, 2),
     ('agent-2', 'ws-1', 'Agent Two', '{}'::jsonb, NULL),
     ('agent-3', 'ws-1', 'Agent Three', '{}'::jsonb, 2),
     ('agent-4', 'ws-1', 'Agent Four', '{}'::jsonb, 1)
     ON CONFLICT (id) DO NOTHING`,
  );
  const { db } = testDb;
  const seedVersion = async (id: string, agentId: string, version: number, manifest: AgentManifest) => {
    await db.execute(sql`INSERT INTO agent_versions (id, agent_id, version, manifest, published_by)
      VALUES (${id}, ${agentId}, ${version}, ${JSON.stringify(manifest)}::jsonb, 'owner-1')`);
  };
  await seedVersion('av-1-1', 'agent-1', 1, llmManifest());
  await seedVersion('av-1-2', 'agent-1', 2, consequentialManifest());
  await seedVersion('av-3-1', 'agent-3', 1, noModelManifest());
  await seedVersion('av-3-2', 'agent-3', 2, noModelManifest());
  await seedVersion('av-4-1', 'agent-4', 1, llmManifest());
});

afterAll(async () => {
  await testDb.close();
});

// `npm test` runs with --sequence.shuffle: tests must not depend on
// listings created by earlier tests (the unique live-listing index and
// the stale "Concierge" listing made outcomes order-dependent).
beforeEach(async () => {
  await testDb.exec('DELETE FROM marketplace_listings');
});

describe('cost disclosure derivation', () => {
  it('tiers manifests by consequential tools, then model use, then neither', () => {
    expect(deriveCostDisclosure(consequentialManifest())).toMatchObject({
      costTier: 'consequential', usesConsequentialTools: true,
    });
    expect(deriveCostDisclosure(llmManifest()).costTier).toBe('model');
    expect(deriveCostDisclosure(noModelManifest())).toMatchObject({
      costTier: 'none', usesConsequentialTools: false,
    });
    expect(deriveCostDisclosure(llmManifest()).costDisclosure).toContain('model provider');
  });
});

describe('listing creation', () => {
  it('pins the latest published version and snapshots cost disclosure', async () => {
    const { db } = testDb;
    const listing = ok(await createListing(db, 'owner-1', 'ws-1', {
      agentId: 'agent-1', title: 'Concierge', category: 'Travel',
    }));
    expect(listing.status).toBe('draft');
    expect(listing.sourceVersion).toBe(2);
    expect(listing.costTier).toBe('consequential');
    expect(listing.publisherId).toBe('owner-1');
  });

  it('refuses duplicates, unpublished agents, viewers, and foreign tenancy', async () => {
    const { db } = testDb;
    ok(await createListing(db, 'owner-1', 'ws-1', {
      agentId: 'agent-1', title: 'Concierge',
    }));
    expect((await createListing(db, 'owner-1', 'ws-1', {
      agentId: 'agent-1', title: 'Dup',
    })).kind).toBe('conflict');
    expect((await createListing(db, 'owner-1', 'ws-1', {
      agentId: 'agent-2', title: 'Unpublished',
    })).kind).toBe('invalid');
    expect((await createListing(db, 'viewer-1', 'ws-1', {
      agentId: 'agent-3', title: 'Viewer attempt',
    })).kind).toBe('forbidden');
    expect((await createListing(db, 'owner-2', 'ws-2', {
      agentId: 'agent-1', title: 'Foreign',
    })).kind).toBe('missing');
  });

  it('honours an explicit version pin (cost tier follows the pinned manifest)', async () => {
    const { db } = testDb;
    const listing = ok(await createListing(db, 'editor-1', 'ws-1', {
      agentId: 'agent-1', version: 1, title: 'Support bot v1',
    }));
    expect(listing.sourceVersion).toBe(1);
    expect(listing.costTier).toBe('model');
    ok(await deleteListing(db, 'editor-1', 'ws-1', listing.id));
    expect((await getListing(db, 'editor-1', 'ws-1', listing.id)).kind).toBe('missing');
  });
});

describe('publisher-review flow', () => {
  async function pendingListing(title: string, agentId = 'agent-3') {
    const { db } = testDb;
    const listing = ok(await createListing(db, 'owner-1', 'ws-1', {
      agentId, title,
    }));
    return ok(await submitListing(db, 'owner-1', 'ws-1', listing.id));
  }

  it('draft → pending → approved records reviewer and audits each step', async () => {
    const { db } = testDb;
    const pending = await pendingListing('Telemetry reader');
    expect(pending.status).toBe('pending_review');
    expect(pending.submittedAt).toBeInstanceOf(Date);
    expect(pending.costTier).toBe('none');

    // Separation of duties: publisher and viewers cannot review.
    expect((await reviewListing(db, 'owner-1', 'ws-1', pending.id, { decision: 'approved' })).kind).toBe('forbidden');
    expect((await reviewListing(db, 'viewer-1', 'ws-1', pending.id, { decision: 'approved' })).kind).toBe('forbidden');
    expect((await reviewListing(db, 'owner-2', 'ws-2', pending.id, { decision: 'approved' })).kind).toBe('missing');

    const approved = ok(await reviewListing(db, 'editor-1', 'ws-1', pending.id, {
      decision: 'approved', note: 'Mock tools only; safe.',
    }));
    expect(approved.status).toBe('approved');
    expect(approved.reviewerId).toBe('editor-1');
    expect(approved.reviewNote).toBe('Mock tools only; safe.');
    expect(approved.reviewedAt).toBeInstanceOf(Date);

    const audits = await rows(db, sql`SELECT action FROM audit_events WHERE target_id = ${pending.id} ORDER BY created_at`);
    expect(audits.map((row) => row.action)).toEqual([
      'marketplace.listing.created',
      'marketplace.listing.submitted',
      'marketplace.listing.reviewed',
    ]);
  });

  it('rejection allows edit + resubmission; approved listings withdraw then delete', async () => {
    const { db } = testDb;
    const pending = await pendingListing('Telemetry reader 2', 'agent-4');
    const rejected = ok(await reviewListing(db, 'editor-1', 'ws-1', pending.id, {
      decision: 'rejected', note: 'Title too vague.',
    }));
    expect(rejected.status).toBe('rejected');

    const edited = ok(await updateListing(db, 'owner-1', 'ws-1', pending.id, { title: 'Device telemetry reader' }));
    expect(edited.title).toBe('Device telemetry reader');

    const resubmitted = ok(await submitListing(db, 'owner-1', 'ws-1', pending.id));
    expect(resubmitted.status).toBe('pending_review');
    expect(resubmitted.reviewerId).toBeNull();

    // Approved listings cannot be deleted outright — withdraw first.
    ok(await reviewListing(db, 'editor-1', 'ws-1', pending.id, { decision: 'approved' }));
    expect((await deleteListing(db, 'owner-1', 'ws-1', pending.id)).kind).toBe('invalid');
    const withdrawn = ok(await withdrawListing(db, 'owner-1', 'ws-1', pending.id));
    expect(withdrawn.status).toBe('withdrawn');
    expect((await submitListing(db, 'owner-1', 'ws-1', pending.id)).kind).toBe('invalid');
    ok(await deleteListing(db, 'owner-1', 'ws-1', pending.id));
  });

  it('lists workspace listings for the agent and stays tenant-scoped', async () => {
    const { db } = testDb;
    ok(await createListing(db, 'owner-1', 'ws-1', {
      agentId: 'agent-1', title: 'Concierge', category: 'Travel',
    }));
    const mine = ok(await listListings(db, 'viewer-1', 'ws-1', 'agent-1'));
    expect(mine.some((row) => row.title === 'Concierge')).toBe(true);
    expect((await listListings(db, 'owner-2', 'ws-2')).kind).toBe('ok');
    const foreign = ok(await listListings(db, 'owner-2', 'ws-2'));
    expect(foreign).toHaveLength(0);
  });
});

describe('clone from approved listing', () => {
  it('clones the pinned manifest into a new draft without mutating the source', async () => {
    const { db } = testDb;
    const listing = ok(await createListing(db, 'owner-1', 'ws-1', {
      agentId: 'agent-4', title: 'Cloneable telemetry',
    }));
    // Not approved yet → clone refused.
    expect((await cloneListing(db, 'editor-1', 'ws-1', listing.id)).kind).toBe('invalid');

    ok(await submitListing(db, 'owner-1', 'ws-1', listing.id));
    ok(await reviewListing(db, 'editor-1', 'ws-1', listing.id, { decision: 'approved' }));

    expect((await cloneListing(db, 'viewer-1', 'ws-1', listing.id)).kind).toBe('forbidden');

    const before = await rows(db, sql`SELECT manifest FROM agent_versions WHERE id = 'av-4-1'`);
    const cloned = ok(await cloneListing(db, 'editor-1', 'ws-1', listing.id));
    expect(cloned.id).not.toBe('agent-4');

    const after = await rows(db, sql`SELECT manifest FROM agent_versions WHERE id = 'av-4-1'`);
    expect(after[0].manifest).toEqual(before[0].manifest);

    const audits = await rows(db, sql`SELECT detail FROM audit_events WHERE target_id = ${listing.id} AND action = 'marketplace.listing.cloned'`);
    expect(audits).toHaveLength(1);
    expect((audits[0].detail as { clonedAgentId?: string }).clonedAgentId).toBe(cloned.id);
  });
});
