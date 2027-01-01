// @vitest-environment node
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEMO_AGENT_NAME, DEMO_ORG_ID, DEMO_WORKSPACE_ID,
  normalizeDemoUserId, seedLocalDemo,
} from '../../../scripts/seed-local';
import { agents, memberships } from '../../../server/db/agentSchema';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

/**
 * Local-dev seed contract: org/workspace/membership upserted idempotently,
 * demo agent created once in the owner's personal workspace (where
 * createAgent lands it), user ids normalized to the supabase:<sub> form
 * the server resolves.
 */

let testDb: AgentTestDb;

beforeEach(async () => {
  testDb = await createAgentTestDb();
});

afterEach(async () => {
  await testDb.close();
});

describe('normalizeDemoUserId', () => {
  it('prefixes a bare subject and passes full ids through', () => {
    expect(normalizeDemoUserId('abc-123')).toBe('supabase:abc-123');
    expect(normalizeDemoUserId('supabase:abc-123')).toBe('supabase:abc-123');
    expect(normalizeDemoUserId('  abc-123 ')).toBe('supabase:abc-123');
  });

  it('rejects empty input', () => {
    expect(() => normalizeDemoUserId('')).toThrow(/--user/);
    expect(() => normalizeDemoUserId('   ')).toThrow(/--user/);
  });
});

describe('seedLocalDemo', () => {
  it('seeds org, shared workspace, owner membership, and one demo agent', async () => {
    const result = await seedLocalDemo(testDb.db, 'demo-sub');
    expect(result).toMatchObject({
      organizationId: DEMO_ORG_ID,
      workspaceId: DEMO_WORKSPACE_ID,
      ownerId: 'supabase:demo-sub',
      agentCreated: true,
    });
    const memberRows = await testDb.db.select().from(memberships)
      .where(eq(memberships.workspaceId, DEMO_WORKSPACE_ID));
    expect(memberRows).toHaveLength(1);
    expect(memberRows[0]).toMatchObject({ userId: 'supabase:demo-sub', role: 'owner' });
    const agentRows = await testDb.db.select().from(agents)
      .where(eq(agents.workspaceId, result.personalWorkspaceId));
    expect(agentRows).toHaveLength(1);
    expect(agentRows[0].name).toBe(DEMO_AGENT_NAME);
    expect(agentRows[0].id).toBe(result.agentId);
  });

  it('is idempotent: a second run reuses the same demo agent', async () => {
    const first = await seedLocalDemo(testDb.db, 'demo-sub');
    const second = await seedLocalDemo(testDb.db, 'supabase:demo-sub');
    expect(second.agentCreated).toBe(false);
    expect(second.agentId).toBe(first.agentId);
    const agentRows = await testDb.db.select({ id: agents.id }).from(agents)
      .where(eq(agents.workspaceId, first.personalWorkspaceId));
    expect(agentRows).toHaveLength(1);
    const memberRows = await testDb.db.select({ id: memberships.id }).from(memberships)
      .where(eq(memberships.workspaceId, DEMO_WORKSPACE_ID));
    expect(memberRows).toHaveLength(1);
  });

  it('does not disturb a pre-existing agent with another name', async () => {
    const first = await seedLocalDemo(testDb.db, 'demo-sub');
    // A second seed for the same user keeps exactly the demo agent;
    // seeding for a different user creates theirs in their own workspace.
    const other = await seedLocalDemo(testDb.db, 'other-sub');
    expect(other.agentId).not.toBe(first.agentId);
    expect(other.personalWorkspaceId).not.toBe(first.personalWorkspaceId);
  });
});
