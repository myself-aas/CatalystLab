import { Router, type NextFunction, type Request, type Response } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { requireVerifiedOwner, workspaceGuards, type ResolveUser } from '../core/requestGuards';
import { getDb as workspaceGetDb } from '../db';
import { logger } from '../core/logger';
import { checkManifest } from '../../src/agents/checkManifest';
import { deterministicCompiler, type AgentCompiler } from '../../src/agents/compiler';
import { parseManifest, type AgentManifest, type AgentNode } from '../../src/agents/manifest';
import { AGENT_TEMPLATES } from '../../src/agents/templates';
import type { AgentDetail, AgentSummary, AgentVersionSummary, RunDetail, RunSummary } from '../../src/agents/apiTypes';
import {
  archiveAgent, createAgent, getAgent, listAgents, listVersions, publishAgent,
  restoreVersion, saveDraft, type AgentRow, type Outcome,
} from './repository';
import { stubModel } from './models';
import { mockTools } from './tools';
import { advanceRun, cancelRun, decideApproval, startRun, type RuntimeDeps } from './runtime';
import {
  countActiveRuns, findPendingApprovalForRun, getApprovalById, getRunRecord,
  getVersionManifest, insertRunAudit, listRunEvents, listRunsForAgent,
  type ApprovalRecord, type RunEvent, type RunRecord,
} from './runRepository';
import {
  createPin, createProfile, deletePin, listPins, listProfiles, listProfileVersions,
  renameProfile, resolveProfileVersionForAgent, snapshotProfileVersion, softDeleteProfile,
  type ProfilePinRow, type ProfileRow, type ProfileVersionRow,
} from './profiles';
import type {
  AgentProfileSummary, PinResponse, PinsResponse, ProfileListResponse, ProfilePinSummary,
  ProfileResponse, ProfileVersionResponse, ProfileVersionsResponse, ProfileVersionSummary,
} from '../../src/agents/apiTypes';
import type { AgentDb } from './db';

export interface AgentRouterDependencies {
  resolveUser?: ResolveUser;
  getDb?: () => AgentDb;
  enabled?: () => boolean;
  runtime?: Pick<RuntimeDeps, 'model' | 'tools' | 'now'>;
  /** Prompt-to-agent compiler; deterministic by default, injectable for a live provider later. */
  compiler?: AgentCompiler;
}

const createBodySchema = z.strictObject({
  templateId: z.string().min(1).optional(),
  manifest: z.unknown().optional(),
}).refine((body) => (body.templateId === undefined) !== (body.manifest === undefined), {
  message: 'Send exactly one of templateId or manifest.',
});

const saveBodySchema = z.strictObject({
  manifest: z.unknown(),
  revision: z.number().int().positive(),
});

const publishBodySchema = z.strictObject({
  revision: z.number().int().positive(),
});

const restoreBodySchema = z.strictObject({
  expectedRevision: z.number().int().positive(),
});

const archiveBodySchema = z.strictObject({});

const MAX_ACTIVE_RUNS_PER_WORKSPACE = 10;

const createRunBodySchema = z.strictObject({
  input: z.record(z.string(), z.string().max(2000)),
  version: z.number().int().positive().optional(),
  profileVersionId: z.string().min(1).max(64).optional(),
});

const decisionBodySchema = z.strictObject({
  decision: z.enum(['approved', 'rejected']),
});

const compileBodySchema = z.strictObject({
  prompt: z.string().min(1).max(2000),
  base: z.unknown().optional(),
  answers: z.record(z.string(), z.string().max(200)).optional(),
  selectionNodeId: z.string().min(1).max(80).optional(),
});

const profileBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500),
});

const pinBodySchema = z.strictObject({
  versionId: z.string().min(1).max(64),
  purpose: z.enum(['development', 'release', 'rollback', 'recovery']),
});

function pathParam(req: Request, name: string): string {
  const value = req.params[name];
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function summary(row: AgentRow): AgentSummary {
  return {
    id: row.id,
    name: row.manifest.name,
    revision: row.revision,
    latestVersion: row.latestVersion,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function detail(row: AgentRow): AgentDetail {
  return {
    ...summary(row),
    manifest: row.manifest,
    role: row.role,
    issues: checkManifest(row.manifest),
  };
}

function profileSummary(row: ProfileRow): AgentProfileSummary {
  return {
    id: row.id,
    agentId: row.agentId,
    name: row.name,
    description: row.description,
    latestVersionId: row.latestVersionId,
    createdAt: row.createdAt.toISOString(),
  };
}

function profileVersionSummary(row: ProfileVersionRow): ProfileVersionSummary {
  return {
    id: row.id,
    profileId: row.profileId,
    version: row.version,
    workerType: row.workerType,
    modelProvider: row.modelProvider,
    modelId: row.modelId,
    agentVersion: row.agentVersion,
    manifestDigest: row.manifestDigest,
    configSha256: row.configSha256,
    createdAt: row.createdAt.toISOString(),
  };
}

function pinSummary(row: ProfilePinRow): ProfilePinSummary {
  return {
    id: row.id,
    profileId: row.profileId,
    versionId: row.versionId,
    purpose: row.purpose,
    createdAt: row.createdAt.toISOString(),
  };
}

function errorMessage(outcome: Exclude<Outcome<unknown>, { kind: 'ok' }>): { status: number; error: string } {
  switch (outcome.kind) {
    case 'missing': return { status: 404, error: 'Agent not found.' };
    case 'forbidden': return { status: 403, error: 'Your role cannot change this agent.' };
    case 'conflict': return { status: 409, error: 'This agent changed elsewhere. Reload the latest revision before saving.' };
    case 'limit': return { status: 429, error: 'This workspace has reached its agent limit.' };
    case 'invalid': return { status: 422, error: 'This agent cannot be published yet.' };
  }
}

function sendOutcome<T>(res: Response, outcome: Outcome<T>, ok: (value: T) => void): void {
  if (outcome.kind === 'ok') {
    ok(outcome.value);
    return;
  }
  const { status, error } = errorMessage(outcome);
  res.status(status).json(outcome.kind === 'invalid'
    ? { ok: false, error, issues: outcome.issues }
    : { ok: false, error });
}

/**
 * Profile-endpoint outcomes with profile-accurate copy: the shared
 * `errorMessage` speaks about draft revisions and agent limits, which
 * would mislead here. Statuses match the shared mapping exactly.
 */
function sendProfileOutcome<T>(
  res: Response,
  outcome: Outcome<T>,
  ok: (value: T) => void,
  messages: { conflict?: string } = {},
): void {
  if (outcome.kind === 'ok') {
    ok(outcome.value);
    return;
  }
  if (outcome.kind === 'limit') {
    res.status(429).json({ ok: false, error: 'This agent has reached its profile limit.' });
    return;
  }
  if (outcome.kind === 'conflict') {
    res.status(409).json({ ok: false, error: messages.conflict ?? 'This profile changed elsewhere. Reload and try again.' });
    return;
  }
  if (outcome.kind === 'invalid') {
    res.status(422).json({ ok: false, error: 'Publish the agent before snapshotting a profile.' });
    return;
  }
  const { status, error } = errorMessage(outcome);
  res.status(status).json({ ok: false, error });
}

function badBody(res: Response, error: string): void {
  // Deliberately no validation-issue echo: schema issues name the client's own
  // rejected keys (e.g. a stray `workspaceId`), which must never surface.
  res.status(400).json({ ok: false, error });
}

function serverError(res: Response, error: unknown, where: string): void {
  logger.error({ error }, `[agents] ${where} failed`);
  if (!res.headersSent) res.status(500).json({ ok: false, error: 'Agent request could not be completed.' });
}

function toRunDetail(record: RunRecord, events: RunEvent[], approval: ApprovalRecord | null): RunDetail {
  return {
    id: record.id,
    agentId: record.agentId,
    version: record.version,
    profileVersionId: record.profileVersionId,
    manifestDigest: record.manifestDigest,
    mode: 'simulation',
    status: record.status,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    output: record.output,
    startedAt: record.startedAt.toISOString(),
    finishedAt: record.finishedAt?.toISOString() ?? null,
    events: events.map((event) => ({
      seq: event.seq,
      type: event.type,
      nodeId: event.nodeId,
      detail: event.detail,
      at: event.at.toISOString(),
    })),
    approval: approval ? {
      id: approval.id,
      nodeId: approval.nodeId,
      summary: approval.summary,
      expiresAt: approval.expiresAt.toISOString(),
    } : null,
  };
}

async function loadRunDetail(db: AgentDb, runId: string): Promise<RunDetail | null> {
  const record = await getRunRecord(db, runId);
  if (!record) return null;
  const [events, approval] = await Promise.all([
    listRunEvents(db, runId),
    findPendingApprovalForRun(db, runId),
  ]);
  return toRunDetail(record, events, approval);
}

function stripRunEvents(detail: RunDetail): RunSummary {
  return {
    id: detail.id,
    agentId: detail.agentId,
    version: detail.version,
    profileVersionId: detail.profileVersionId,
    manifestDigest: detail.manifestDigest,
    mode: detail.mode,
    status: detail.status,
    errorCode: detail.errorCode,
    errorMessage: detail.errorMessage,
    output: detail.output,
    startedAt: detail.startedAt,
    finishedAt: detail.finishedAt,
    approval: detail.approval,
  };
}

/** The agent (through membership) and a run of that agent; null answers 404 for both tenancy failures. */
async function loadAgentAndRun(
  db: AgentDb,
  userId: string,
  agentId: string,
  runId: string,
): Promise<{ agent: AgentRow; record: RunRecord } | null> {
  const agentOutcome = await getAgent(db, userId, agentId);
  if (agentOutcome.kind !== 'ok') return null;
  const record = await getRunRecord(db, runId);
  if (!record || record.agentId !== agentId) return null;
  return { agent: agentOutcome.value, record };
}

function parseBodyManifest(res: Response, input: unknown): AgentManifest | null {
  const parsed = parseManifest(input);
  if (!parsed.ok) {
    badBody(res, 'Agent manifest is invalid.');
    return null;
  }
  return parsed.manifest;
}

export function createAgentRouter(dependencies: AgentRouterDependencies = {}): Router {
  const router = Router();
  const database = dependencies.getDb ?? ((): AgentDb => workspaceGetDb() as unknown as AgentDb);
  const resolveUser: ResolveUser = dependencies.resolveUser
    ?? ((req: Request, res: Response) => requireVerifiedOwner(req, res, workspaceGetDb));
  const isEnabled = dependencies.enabled ?? (() => process.env.AGENT_STUDIO_ENABLED === '1');
  const runtimeFor = (db: AgentDb): RuntimeDeps => ({
    db,
    model: dependencies.runtime?.model ?? stubModel,
    tools: dependencies.runtime?.tools ?? mockTools,
    now: dependencies.runtime?.now,
  });
  const currentTime = (): Date => (dependencies.runtime?.now ?? (() => new Date()))();
  const compiler = dependencies.compiler ?? deterministicCompiler;

  // The kill switch comes before authentication and body handling: with the
  // flag off, every agents path is a plain 404 as if the feature did not exist.
  router.use((_req: Request, res: Response, next: NextFunction) => {
    if (!isEnabled()) {
      res.status(404).json({ ok: false, error: 'Not found.' });
      return;
    }
    next();
  });
  router.use(...workspaceGuards());

  router.get('/capabilities', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    res.json({ ok: true, mode: 'simulation', compiler: 'deterministic' });
  });

  router.get('/', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const rows = await listAgents(database(), userId);
      res.json({ ok: true, agents: rows.map(summary) });
    } catch (error) {
      serverError(res, error, 'agent list');
    }
  });

  router.post('/', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = createBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Agent creation details are invalid.');
      return;
    }
    let manifest: AgentManifest;
    if (body.data.templateId !== undefined) {
      const template = AGENT_TEMPLATES.find((t) => t.id === body.data.templateId);
      if (!template) {
        badBody(res, 'Unknown agent template.');
        return;
      }
      manifest = structuredClone(template.manifest);
    } else {
      const parsed = parseBodyManifest(res, body.data.manifest);
      if (!parsed) return;
      manifest = parsed;
    }
    try {
      sendOutcome(res, await createAgent(database(), userId, manifest), (row) => {
        res.status(201).json({ ok: true, agent: detail(row) });
      });
    } catch (error) {
      serverError(res, error, 'agent creation');
    }
  });

  // Prompt-to-agent compilation. Proposals only: this route reads no agent
  // rows and writes nothing; applying a proposal stays with POST / (create)
  // and the revision-checked draft PUT (edit). Registered before '/:id' so
  // 'compile' can never be captured as an agent id.
  router.post('/compile', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = compileBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Compile request details are invalid.');
      return;
    }
    let base: AgentManifest | undefined;
    if (body.data.base !== undefined) {
      const parsed = parseBodyManifest(res, body.data.base);
      if (!parsed) return;
      base = parsed;
    }
    try {
      const result = compiler.compile({
        prompt: body.data.prompt,
        base,
        answers: body.data.answers,
        selectionNodeId: body.data.selectionNodeId,
      });
      res.json({ ok: true, result });
    } catch (error) {
      serverError(res, error, 'agent compile');
    }
  });

  router.get('/:id', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendOutcome(res, await getAgent(database(), userId, pathParam(req, 'id')), (row) => {
        res.json({ ok: true, agent: detail(row) });
      });
    } catch (error) {
      serverError(res, error, 'agent load');
    }
  });

  router.put('/:id', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = saveBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Agent changes are invalid.');
      return;
    }
    const manifest = parseBodyManifest(res, body.data.manifest);
    if (!manifest) return;
    try {
      // A manifest whose `name` disagrees with the stored identity is still
      // saved as the draft; the route never trusts client-supplied tenancy.
      sendOutcome(res, await saveDraft(database(), userId, pathParam(req, 'id'), manifest, body.data.revision), (row) => {
        res.json({ ok: true, agent: detail(row) });
      });
    } catch (error) {
      serverError(res, error, 'agent save');
    }
  });

  router.post('/:id/publish', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = publishBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Publish details are invalid.');
      return;
    }
    try {
      sendOutcome(res, await publishAgent(database(), userId, pathParam(req, 'id'), body.data.revision), ({ version }) => {
        res.status(201).json({ ok: true, version });
      });
    } catch (error) {
      serverError(res, error, 'agent publish');
    }
  });

  router.get('/:id/versions', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendOutcome(res, await listVersions(database(), userId, pathParam(req, 'id')), (versions) => {
        const summaries: AgentVersionSummary[] = versions.map((v) => ({
          version: v.version,
          manifest: v.manifest,
          publishedAt: v.publishedAt.toISOString(),
        }));
        res.json({ ok: true, versions: summaries });
      });
    } catch (error) {
      serverError(res, error, 'agent versions');
    }
  });

  router.post('/:id/versions/:version/restore', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = restoreBodySchema.safeParse(req.body);
    const version = Number(pathParam(req, 'version'));
    if (!body.success || !Number.isInteger(version) || version <= 0) {
      badBody(res, 'Restore details are invalid.');
      return;
    }
    try {
      sendOutcome(res, await restoreVersion(database(), userId, pathParam(req, 'id'), version, body.data.expectedRevision), (row) => {
        res.json({ ok: true, agent: detail(row) });
      });
    } catch (error) {
      serverError(res, error, 'agent restore');
    }
  });

  router.post('/:id/archive', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Archive details are invalid.');
      return;
    }
    try {
      sendOutcome(res, await archiveAgent(database(), userId, pathParam(req, 'id')), () => {
        res.status(204).end();
      });
    } catch (error) {
      serverError(res, error, 'agent archive');
    }
  });

  router.post('/:id/profiles', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = profileBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Profile details are invalid.');
      return;
    }
    try {
      const outcome = await createProfile(database(), userId, pathParam(req, 'id'), body.data);
      sendProfileOutcome(res, outcome, (row) => {
        const payload: ProfileResponse = { ok: true, profile: profileSummary(row) };
        res.status(201).json(payload);
      }, { conflict: 'A profile with this name already exists.' });
    } catch (error) {
      serverError(res, error, 'profile create');
    }
  });

  router.get('/:id/profiles', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendOutcome(res, await listProfiles(database(), userId, pathParam(req, 'id')), (rows) => {
        const payload: ProfileListResponse = { ok: true, profiles: rows.map(profileSummary) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'profile list');
    }
  });

  router.put('/:id/profiles/:profileId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = profileBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Profile details are invalid.');
      return;
    }
    try {
      sendProfileOutcome(res, await renameProfile(database(), userId, pathParam(req, 'id'), pathParam(req, 'profileId'), body.data), (row) => {
        const payload: ProfileResponse = { ok: true, profile: profileSummary(row) };
        res.json(payload);
      }, { conflict: 'A profile with this name already exists.' });
    } catch (error) {
      serverError(res, error, 'profile rename');
    }
  });

  router.delete('/:id/profiles/:profileId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Profile details are invalid.');
      return;
    }
    try {
      sendOutcome(res, await softDeleteProfile(database(), userId, pathParam(req, 'id'), pathParam(req, 'profileId')), () => {
        res.status(204).end();
      });
    } catch (error) {
      serverError(res, error, 'profile delete');
    }
  });

  router.post('/:id/profiles/:profileId/versions', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Profile snapshot details are invalid.');
      return;
    }
    try {
      const outcome = await snapshotProfileVersion(database(), userId, pathParam(req, 'id'), pathParam(req, 'profileId'));
      sendProfileOutcome(res, outcome, (row) => {
        const payload: ProfileVersionResponse = { ok: true, profileVersion: profileVersionSummary(row) };
        res.status(201).json(payload);
      });
    } catch (error) {
      serverError(res, error, 'profile snapshot');
    }
  });

  router.get('/:id/profiles/:profileId/versions', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendOutcome(res, await listProfileVersions(database(), userId, pathParam(req, 'id'), pathParam(req, 'profileId')), (rows) => {
        const payload: ProfileVersionsResponse = { ok: true, versions: rows.map(profileVersionSummary) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'profile versions');
    }
  });

  router.post('/:id/profiles/:profileId/pins', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = pinBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Pin details are invalid.');
      return;
    }
    try {
      sendProfileOutcome(res, await createPin(database(), userId, pathParam(req, 'id'), pathParam(req, 'profileId'), body.data.versionId, body.data.purpose), (row) => {
        const payload: PinResponse = { ok: true, pin: pinSummary(row) };
        res.status(201).json(payload);
      }, { conflict: 'This version is already pinned for that purpose.' });
    } catch (error) {
      serverError(res, error, 'profile pin create');
    }
  });

  router.get('/:id/profiles/:profileId/pins', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      sendOutcome(res, await listPins(database(), userId, pathParam(req, 'id'), pathParam(req, 'profileId')), (rows) => {
        const payload: PinsResponse = { ok: true, pins: rows.map(pinSummary) };
        res.json(payload);
      });
    } catch (error) {
      serverError(res, error, 'profile pin list');
    }
  });

  router.delete('/:id/profiles/:profileId/pins/:pinId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Pin details are invalid.');
      return;
    }
    try {
      sendOutcome(res, await deletePin(database(), userId, pathParam(req, 'id'), pathParam(req, 'profileId'), pathParam(req, 'pinId')), () => {
        res.status(204).end();
      });
    } catch (error) {
      serverError(res, error, 'profile pin delete');
    }
  });

  router.post('/:id/runs', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = createRunBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Run details are invalid.');
      return;
    }
    const agentId = pathParam(req, 'id');
    try {
      const dbh = database();
      const agentOutcome = await getAgent(dbh, userId, agentId);
      if (agentOutcome.kind !== 'ok') {
        res.status(404).json({ ok: false, error: 'Agent not found.' });
        return;
      }
      const agent = agentOutcome.value;
      if (agent.role === 'viewer') {
        res.status(403).json({ ok: false, error: 'Your role cannot run this agent.' });
        return;
      }
      let manifest = agent.manifest;
      let version: number | null = null;
      if (body.data.version !== undefined) {
        const snapshot = await getVersionManifest(dbh, agentId, body.data.version);
        if (!snapshot) {
          res.status(404).json({ ok: false, error: 'Version not found.' });
          return;
        }
        manifest = snapshot;
        version = body.data.version;
      }
      let profilePin: { id: string; manifestDigest: string } | null = null;
      if (body.data.profileVersionId !== undefined) {
        profilePin = await resolveProfileVersionForAgent(dbh, agentId, body.data.profileVersionId);
        if (!profilePin) {
          res.status(404).json({ ok: false, error: 'Profile version not found.' });
          return;
        }
      }
      const issues = checkManifest(manifest);
      if (issues.length > 0) {
        res.status(422).json({ ok: false, error: 'This agent cannot be run yet.', issues });
        return;
      }
      const trigger = manifest.workflow.nodes.find(
        (node): node is Extract<AgentNode, { kind: 'trigger' }> => node.kind === 'trigger',
      );
      if (!trigger) {
        res.status(422).json({ ok: false, error: 'This agent cannot be run yet.' });
        return;
      }
      const expectedKeys = new Set(trigger.config.inputKeys);
      const providedKeys = Object.keys(body.data.input);
      if (providedKeys.length !== expectedKeys.size || providedKeys.some((key) => !expectedKeys.has(key))) {
        badBody(res, 'Run input must match the agent trigger fields.');
        return;
      }
      // The active-run count and the insert share one advisory-locked
      // transaction, so parallel starts cannot overshoot the limit.
      const started = await dbh.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${agent.workspaceId}))`);
        const active = await countActiveRuns(tx, agent.workspaceId);
        if (active >= MAX_ACTIVE_RUNS_PER_WORKSPACE) return { kind: 'limit' as const };
        const runId = await startRun(runtimeFor(tx), {
          workspaceId: agent.workspaceId,
          agentId,
          version,
          manifest,
          startedBy: userId,
          input: body.data.input,
          profileVersionId: profilePin?.id ?? null,
          manifestDigest: profilePin?.manifestDigest ?? null,
        });
        await insertRunAudit(tx, {
          workspaceId: agent.workspaceId,
          actorId: userId,
          action: 'run.started',
          runId,
          detail: { agentId, version, profileVersionId: profilePin?.id ?? null },
        });
        return { kind: 'ok' as const, runId };
      });
      if (started.kind === 'limit') {
        res.status(429).json({ ok: false, error: 'This workspace has reached its active run limit.' });
        return;
      }
      // The stub finishes in milliseconds, so the run advances inside the request.
      await advanceRun(runtimeFor(dbh), started.runId);
      const run = await loadRunDetail(dbh, started.runId);
      res.status(201).json({ ok: true, run });
    } catch (error) {
      serverError(res, error, 'run start');
    }
  });

  router.get('/:id/runs', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    try {
      const dbh = database();
      const agentId = pathParam(req, 'id');
      const agentOutcome = await getAgent(dbh, userId, agentId);
      if (agentOutcome.kind !== 'ok') {
        res.status(404).json({ ok: false, error: 'Agent not found.' });
        return;
      }
      const records = await listRunsForAgent(dbh, agentId, 20);
      const runs: RunSummary[] = [];
      for (const record of records) {
        const detail = await loadRunDetail(dbh, record.id);
        if (detail) runs.push(stripRunEvents(detail));
      }
      res.json({ ok: true, runs });
    } catch (error) {
      serverError(res, error, 'run list');
    }
  });

  router.get('/:id/runs/:runId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const agentId = pathParam(req, 'id');
    const runId = pathParam(req, 'runId');
    try {
      const dbh = database();
      const loaded = await loadAgentAndRun(dbh, userId, agentId, runId);
      if (!loaded) {
        res.status(404).json({ ok: false, error: 'Run not found.' });
        return;
      }
      const { record } = loaded;
      if (
        record.status === 'running'
        && record.leaseUntil
        && record.leaseUntil.getTime() <= currentTime().getTime()
      ) {
        await advanceRun(runtimeFor(dbh), runId);
      }
      const run = await loadRunDetail(dbh, runId);
      res.json({ ok: true, run });
    } catch (error) {
      serverError(res, error, 'run load');
    }
  });

  router.post('/:id/runs/:runId/approvals/:approvalId', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = decisionBodySchema.safeParse(req.body);
    if (!body.success) {
      badBody(res, 'Decision details are invalid.');
      return;
    }
    const agentId = pathParam(req, 'id');
    const runId = pathParam(req, 'runId');
    const approvalId = pathParam(req, 'approvalId');
    try {
      const dbh = database();
      const loaded = await loadAgentAndRun(dbh, userId, agentId, runId);
      if (!loaded) {
        res.status(404).json({ ok: false, error: 'Run not found.' });
        return;
      }
      const approval = await getApprovalById(dbh, approvalId);
      if (!approval || approval.runId !== runId) {
        res.status(404).json({ ok: false, error: 'Approval not found.' });
        return;
      }
      const approverRoles: readonly string[] = loaded.record.manifest.permissions.approverRoles;
      if (!approverRoles.includes(loaded.agent.role)) {
        res.status(403).json({ ok: false, error: 'Your role cannot decide approvals for this agent.' });
        return;
      }
      const outcome = await decideApproval(runtimeFor(dbh), {
        runId, approvalId, userId, decision: body.data.decision,
      });
      if (outcome !== 'ok') {
        res.status(409).json({ ok: false, error: 'This approval can no longer be decided.' });
        return;
      }
      await insertRunAudit(dbh, {
        workspaceId: loaded.agent.workspaceId,
        actorId: userId,
        action: 'run.approval_decided',
        runId,
        detail: { agentId, approvalId, decision: body.data.decision },
      });
      await advanceRun(runtimeFor(dbh), runId);
      const run = await loadRunDetail(dbh, runId);
      res.json({ ok: true, run });
    } catch (error) {
      serverError(res, error, 'approval decision');
    }
  });

  router.post('/:id/runs/:runId/cancel', async (req: Request, res: Response) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const body = archiveBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      badBody(res, 'Cancel details are invalid.');
      return;
    }
    const agentId = pathParam(req, 'id');
    const runId = pathParam(req, 'runId');
    try {
      const dbh = database();
      const loaded = await loadAgentAndRun(dbh, userId, agentId, runId);
      if (!loaded) {
        res.status(404).json({ ok: false, error: 'Run not found.' });
        return;
      }
      const outcome = await cancelRun(runtimeFor(dbh), runId);
      if (outcome !== 'ok') {
        res.status(409).json({ ok: false, error: 'This run can no longer be cancelled.' });
        return;
      }
      await insertRunAudit(dbh, {
        workspaceId: loaded.agent.workspaceId,
        actorId: userId,
        action: 'run.cancelled',
        runId,
        detail: { agentId },
      });
      const run = await loadRunDetail(dbh, runId);
      res.json({ ok: true, run });
    } catch (error) {
      serverError(res, error, 'run cancel');
    }
  });

  return router;
}
