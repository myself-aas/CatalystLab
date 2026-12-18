import express, { Router, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import { and, count, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { logger } from './logger';
import { getDb } from '../db';
import { labProjectRevisions, labProjects, type LabProjectRevisionSource } from '../db/schema';
import { firebaseOwnerId, verifyFirebaseIdToken } from '../../src/lib/serverAuth';

const MAX_PROJECTS_PER_USER = 25;
const MAX_FILES = 40;
const MAX_FILE_BYTES = 40_000;
const MAX_PROJECT_BYTES = 200_000;
const blockedPathParts = new Set(['.git', 'node_modules', 'dist', '.next', 'coverage']);

export function validateProjectFiles(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  if (entries.length === 0 || entries.length > MAX_FILES) return false;

  let totalBytes = 0;
  for (const [filePath, contents] of entries) {
    if (
      !filePath.startsWith('/') ||
      filePath.length > 180 ||
      filePath.includes('\\') ||
      filePath.split('/').some((part) => part === '..' || blockedPathParts.has(part)) ||
      /(^|\/)\.env(?:\.|$)|\.(?:pem|key|p12|pfx)$/i.test(filePath) ||
      typeof contents !== 'string'
    ) {
      return false;
    }

    const size = Buffer.byteLength(contents, 'utf8');
    if (size > MAX_FILE_BYTES) return false;
    totalBytes += size;
    if (totalBytes > MAX_PROJECT_BYTES) return false;
  }

  return true;
}

const filesSchema = z.custom<Record<string, string>>(validateProjectFiles, {
  message: 'Project files include an invalid path or exceed the supported size.',
});

const createSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    framework: z.literal('react-vite'),
    files: filesSchema,
  })
  .strict();

const revisionSourceSchema = z.enum(['manual', 'ai', 'restore', 'import']);
const restoreSchema = z.object({ expectedRevision: z.number().int().positive() }).strict();

const saveSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    files: filesSchema,
    revision: z.number().int().positive(),
    source: revisionSourceSchema.optional(),
  })
  .strict();

async function requireUser(req: Request, res: Response): Promise<string | null> {
  if (!process.env.DATABASE_URL) {
    res.status(503).json({ ok: false, error: 'Workspace storage is not configured.' });
    return null;
  }

  // Firebase sessions arrive as a Bearer ID token. Verification fails closed:
  // an unverifiable token answers 401 instead of falling back to any identity.
  const authorization = req.get('authorization');
  if (authorization?.startsWith('Bearer ')) {
    const identity = await verifyFirebaseIdToken(authorization.slice('Bearer '.length).trim());
    if (identity) {
      (req as Request & { verifiedIdentity?: { plan: string; uid: string } }).verifiedIdentity = {
        plan: 'firebase',
        uid: identity.uid,
      };
      return firebaseOwnerId(identity.uid);
    }
    res.status(401).json({ ok: false, error: 'Your session could not be verified. Sign in again.' });
    return null;
  }

  res.status(401).json({ ok: false, error: 'Sign in to access your workspace.' });
  return null;
}

function projectSummary(project: typeof labProjects.$inferSelect) {
  return {
    id: project.id,
    name: project.name,
    framework: project.framework,
    revision: project.revision,
    updatedAt: project.updatedAt,
  };
}

function projectPayload(project: typeof labProjects.$inferSelect) {
  return { ...project, userId: undefined };
}

export interface LabRouterDependencies {
  resolveUser?: (req: Request, res: Response) => Promise<string | null>;
  getDb?: typeof getDb;
}

export function createLabRouter(dependencies: LabRouterDependencies = {}): Router {
  const router = Router();
  const resolveUser = dependencies.resolveUser ?? requireUser;
  const database = dependencies.getDb ?? getDb;
  router.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    const origin = req.get('origin');
    if (origin) {
      let originHost = '';
      try {
        originHost = new URL(origin).host;
      } catch {
        res.status(403).json({ ok: false, error: 'Cross-origin workspace changes are not allowed.' });
        return;
      }
      if (originHost !== req.get('host')) {
        res.status(403).json({ ok: false, error: 'Cross-origin workspace changes are not allowed.' });
        return;
      }
    }
    next();
  });
  router.use((req, res, next) => {
    if ((req.method === 'POST' || req.method === 'PUT') && !req.is('application/json')) {
      res.status(415).json({ ok: false, error: 'Send workspace changes as JSON.' });
      return;
    }
    next();
  });
  router.use(express.json({ limit: '256kb' }));

  router.get('/projects', async (req, res) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;

    try {
      const projects = await database()
        .select()
        .from(labProjects)
        .where(eq(labProjects.userId, userId))
        .orderBy(desc(labProjects.updatedAt))
        .limit(100);
      res.json({ ok: true, projects: projects.map(projectSummary) });
    } catch (error) {
      logger.error({ error }, '[lab] project list failed');
      res.status(500).json({ ok: false, error: 'Projects could not be loaded.' });
    }
  });

  router.post('/projects', async (req, res) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Project details are invalid.', issues: parsed.error.issues });
      return;
    }

    try {
      const db = database();
      const result = await db.transaction(async (tx) => {
        const [ownerProjects] = await tx
          .select({ total: count() })
          .from(labProjects)
          .where(eq(labProjects.userId, userId));
        if (ownerProjects.total >= MAX_PROJECTS_PER_USER) return null;

        const [project] = await tx
          .insert(labProjects)
          .values({
            id: randomUUID(),
            userId,
            name: parsed.data.name,
            framework: parsed.data.framework,
            files: parsed.data.files,
          })
          .returning();
        await tx.insert(labProjectRevisions).values({
          id: randomUUID(),
          projectId: project.id,
          ownerId: userId,
          revision: project.revision,
          name: project.name,
          files: project.files,
          source: 'manual',
        });
        return project;
      });
      if (!result) {
        res.status(429).json({ ok: false, error: 'This account has reached its project limit.' });
        return;
      }
      res.status(201).json({ ok: true, project: projectPayload(result) });
    } catch (error) {
      logger.error({ error }, '[lab] project creation failed');
      res.status(500).json({ ok: false, error: 'Project could not be created.' });
    }
  });

  router.get('/projects/:id', async (req, res) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const id = req.params.id;

    try {
      const project = await database().query.labProjects.findFirst({
        where: and(eq(labProjects.id, id), eq(labProjects.userId, userId)),
      });
      if (!project) {
        res.status(404).json({ ok: false, error: 'Project not found.' });
        return;
      }
      res.json({ ok: true, project: projectPayload(project) });
    } catch (error) {
      logger.error({ error }, '[lab] project load failed');
      res.status(500).json({ ok: false, error: 'Project could not be loaded.' });
    }
  });

  router.put('/projects/:id', async (req, res) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const parsed = saveSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Project changes are invalid.' });
      return;
    }

    try {
      const db = database();
      const source: LabProjectRevisionSource = parsed.data.source ?? 'manual';
      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(labProjects)
          .set({
            name: parsed.data.name,
            files: parsed.data.files,
            revision: parsed.data.revision + 1,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(labProjects.id, req.params.id),
              eq(labProjects.userId, userId),
              eq(labProjects.revision, parsed.data.revision),
            ),
          )
          .returning();
        if (!row) return null;
        await tx.insert(labProjectRevisions).values({
          id: randomUUID(),
          projectId: row.id,
          ownerId: userId,
          revision: row.revision,
          name: row.name,
          files: row.files,
          source,
        });
        return row;
      });

      if (!updated) {
        res.status(409).json({ ok: false, error: 'This project changed elsewhere. Reload the latest revision before saving.' });
        return;
      }
      res.json({ ok: true, project: updated });
    } catch (error) {
      logger.error({ error }, '[lab] project save failed');
      res.status(500).json({ ok: false, error: 'Project could not be saved.' });
    }
  });

  router.get('/projects/:id/revisions', async (req, res) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;

    try {
      const project = await database().query.labProjects.findFirst({
        where: and(eq(labProjects.id, req.params.id), eq(labProjects.userId, userId)),
      });
      if (!project) {
        res.status(404).json({ ok: false, error: 'Project not found.' });
        return;
      }
      const revisions = await database()
        .select()
        .from(labProjectRevisions)
        .where(and(eq(labProjectRevisions.projectId, project.id), eq(labProjectRevisions.ownerId, userId)))
        .orderBy(desc(labProjectRevisions.revision))
        .limit(100);
      res.json({
        ok: true,
        revisions: revisions.map(({ ownerId: _ownerId, ...revision }) => revision),
      });
    } catch (error) {
      logger.error({ error }, '[lab] project history failed');
      res.status(500).json({ ok: false, error: 'Project history could not be loaded.' });
    }
  });

  router.post('/projects/:id/revisions/:revisionId/restore', async (req, res) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;
    const parsed = restoreSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Restore details are invalid.' });
      return;
    }

    try {
      const db = database();
      const outcome = await db.transaction(async (tx) => {
        const [checkpoint] = await tx
          .select()
          .from(labProjectRevisions)
          .where(and(
            eq(labProjectRevisions.id, req.params.revisionId),
            eq(labProjectRevisions.projectId, req.params.id),
            eq(labProjectRevisions.ownerId, userId),
          ))
          .limit(1);
        if (!checkpoint) return { kind: 'missing' as const };

        const [project] = await tx
          .update(labProjects)
          .set({
            name: checkpoint.name,
            files: checkpoint.files,
            revision: parsed.data.expectedRevision + 1,
            updatedAt: new Date(),
          })
          .where(and(
            eq(labProjects.id, req.params.id),
            eq(labProjects.userId, userId),
            eq(labProjects.revision, parsed.data.expectedRevision),
          ))
          .returning();
        if (!project) return { kind: 'conflict' as const };

        await tx.insert(labProjectRevisions).values({
          id: randomUUID(),
          projectId: project.id,
          ownerId: userId,
          revision: project.revision,
          name: project.name,
          files: project.files,
          source: 'restore',
        });
        return { kind: 'restored' as const, project };
      });
      if (outcome.kind === 'missing') {
        res.status(404).json({ ok: false, error: 'Project revision not found.' });
        return;
      }
      if (outcome.kind === 'conflict') {
        res.status(409).json({ ok: false, error: 'This project changed elsewhere. Reload the latest revision before restoring.' });
        return;
      }
      res.json({ ok: true, project: outcome.project });
    } catch (error) {
      logger.error({ error }, '[lab] project revision restore failed');
      res.status(500).json({ ok: false, error: 'Project revision could not be restored.' });
    }
  });

  router.delete('/projects/:id', async (req, res) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;

    try {
      const [deleted] = await database()
        .delete(labProjects)
        .where(and(eq(labProjects.id, req.params.id), eq(labProjects.userId, userId)))
        .returning({ id: labProjects.id });
      if (!deleted) {
        res.status(404).json({ ok: false, error: 'Project not found.' });
        return;
      }
      res.status(204).end();
    } catch (error) {
      logger.error({ error }, '[lab] project delete failed');
      res.status(500).json({ ok: false, error: 'Project could not be deleted.' });
    }
  });

  return router;
}

