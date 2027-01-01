/**
 * Local-development Postgres seed (companion to the D1 demo seed in
 * scripts/seed.ts). Creates — idempotently — a demo organization and
 * shared workspace with an owner membership for the given user, plus one
 * demo agent in that user's personal workspace (where the Studio shows
 * agents), so a fresh local database (after `npm run db:migrate`) has
 * sign-in-ready demo data.
 *
 * Usage: npm run db:seed:local -- --user <supabase-sub>
 * The user id is the Supabase Auth subject (`sub` claim) of your local
 * dev account; a full `supabase:<sub>` id is also accepted. Refuses to
 * run when NODE_ENV=production.
 */
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { config as loadDotenv } from 'dotenv';
import { Pool } from 'pg';
import { AGENT_TEMPLATES } from '../src/agents/templates';
import { createAgent, ensurePersonalWorkspace } from '../server/agents/repository';
import type { AgentDb } from '../server/agents/db';
import { agents, memberships, organizations, workspaces } from '../server/db/agentSchema';

export const DEMO_ORG_ID = 'org-demo';
export const DEMO_WORKSPACE_ID = 'ws-demo';

/** Deterministic per-user membership id, so several local devs can seed one database. */
export function demoMembershipId(ownerId: string): string {
  const digest = createHash('sha256').update(ownerId).digest('hex').slice(0, 12);
  return `mem-demo-${digest}`;
}
export const DEMO_AGENT_TEMPLATE_ID = 'support-triage';
export const DEMO_AGENT_NAME = 'Support triage — demo seed';

export function normalizeDemoUserId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('A demo user is required: pass --user <supabase-sub> (or a full supabase:<sub> id).');
  }
  return trimmed.startsWith('supabase:') ? trimmed : `supabase:${trimmed}`;
}

export interface SeedLocalResult {
  organizationId: string;
  workspaceId: string;
  personalWorkspaceId: string;
  ownerId: string;
  agentId: string;
  agentCreated: boolean;
}

/** Idempotent: safe to re-run; never duplicates the demo agent. */
export async function seedLocalDemo(db: AgentDb, rawUserId: string): Promise<SeedLocalResult> {
  const ownerId = normalizeDemoUserId(rawUserId);
  await db.insert(organizations)
    .values({ id: DEMO_ORG_ID, name: 'Demo Organization' })
    .onConflictDoNothing();
  await db.insert(workspaces)
    .values({ id: DEMO_WORKSPACE_ID, organizationId: DEMO_ORG_ID, name: 'Demo Workspace' })
    .onConflictDoNothing();
  const membershipId = demoMembershipId(ownerId);
  await db.insert(memberships)
    .values({ id: membershipId, workspaceId: DEMO_WORKSPACE_ID, userId: ownerId, role: 'owner' })
    .onConflictDoNothing();
  const [membership] = await db.select({ id: memberships.id }).from(memberships)
    .where(and(eq(memberships.workspaceId, DEMO_WORKSPACE_ID), eq(memberships.userId, ownerId))).limit(1);
  if (!membership) {
    throw new Error(`Demo membership for ${ownerId} was not created (id ${membershipId} may already belong to another user).`);
  }

  // createAgent always lands in the owner's personal workspace; reuse an
  // existing demo-named agent there instead of duplicating on re-runs.
  const personalWorkspaceId = await ensurePersonalWorkspace(db, ownerId);
  const [existing] = await db.select({ id: agents.id }).from(agents)
    .where(and(eq(agents.workspaceId, personalWorkspaceId), eq(agents.name, DEMO_AGENT_NAME))).limit(1);
  if (existing) {
    return {
      organizationId: DEMO_ORG_ID,
      workspaceId: DEMO_WORKSPACE_ID,
      personalWorkspaceId,
      ownerId,
      agentId: existing.id,
      agentCreated: false,
    };
  }
  const template = AGENT_TEMPLATES.find((entry) => entry.id === DEMO_AGENT_TEMPLATE_ID);
  if (!template) throw new Error(`Demo template ${DEMO_AGENT_TEMPLATE_ID} is not registered.`);
  const manifest = structuredClone(template.manifest);
  manifest.name = DEMO_AGENT_NAME;
  const outcome = await createAgent(db, ownerId, manifest);
  if (outcome.kind !== 'ok') throw new Error(`Demo agent creation failed: ${JSON.stringify(outcome)}`);
  return {
    organizationId: DEMO_ORG_ID,
    workspaceId: DEMO_WORKSPACE_ID,
    personalWorkspaceId: outcome.value.workspaceId,
    ownerId,
    agentId: outcome.value.id,
    agentCreated: true,
  };
}

async function main(): Promise<void> {
  loadDotenv({ path: path.resolve(process.cwd(), '.env.development.local'), quiet: true });
  loadDotenv({ quiet: true });
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed: NODE_ENV=production. The local seed targets development databases only.');
  }
  const args = process.argv.slice(2);
  const userFlag = args.indexOf('--user');
  const rawUser = userFlag >= 0 ? args[userFlag + 1] : undefined;
  if (!rawUser) {
    throw new Error('Usage: npm run db:seed:local -- --user <supabase-sub>  (run `npm run db:migrate` first)');
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set. Copy .env.local.example to .env.development.local and run `npm run db:migrate` first.');
  }
  const pool = new Pool({ connectionString });
  try {
    const db = drizzle(pool) as unknown as AgentDb;
    const result = await seedLocalDemo(db, rawUser);
    console.log(
      `Seeded demo workspace ${result.workspaceId} (org ${result.organizationId}) for ${result.ownerId}; `
      + (result.agentCreated
        ? `created demo agent ${result.agentId} in personal workspace ${result.personalWorkspaceId}`
        : `demo agent ${result.agentId} already present`),
    );
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
