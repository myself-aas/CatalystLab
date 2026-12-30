import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireVerifiedOwner, workspaceGuards, type ResolveUser } from '../core/requestGuards';
import { getDb as labGetDb } from '../db';
import { logger } from '../core/logger';
import { checkManifest } from '../../src/agents/checkManifest';
import { parseManifest, type AgentManifest } from '../../src/agents/manifest';
import { AGENT_TEMPLATES } from '../../src/agents/templates';
import type { AgentDetail, AgentSummary, AgentVersionSummary } from '../../src/agents/apiTypes';
import {
  archiveAgent, createAgent, getAgent, listAgents, listVersions, publishAgent,
  restoreVersion, saveDraft, type AgentRow, type Outcome,
} from './repository';
import type { AgentDb } from './db';

export interface AgentRouterDependencies {
  resolveUser?: ResolveUser;
  getDb?: () => AgentDb;
  enabled?: () => boolean;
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

function badBody(res: Response, error: string): void {
  // Deliberately no validation-issue echo: schema issues name the client's own
  // rejected keys (e.g. a stray `workspaceId`), which must never surface.
  res.status(400).json({ ok: false, error });
}

function serverError(res: Response, error: unknown, where: string): void {
  logger.error({ error }, `[agents] ${where} failed`);
  if (!res.headersSent) res.status(500).json({ ok: false, error: 'Agent request could not be completed.' });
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
  const database = dependencies.getDb ?? ((): AgentDb => labGetDb() as unknown as AgentDb);
  const resolveUser: ResolveUser = dependencies.resolveUser
    ?? ((req: Request, res: Response) => requireVerifiedOwner(req, res, labGetDb));
  const isEnabled = dependencies.enabled ?? (() => process.env.AGENT_STUDIO_ENABLED === '1');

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
    res.json({ ok: true, mode: 'simulation' });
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

  return router;
}
