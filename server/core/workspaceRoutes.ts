import { Router, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { logger } from './logger';
import { getDb } from '../db';
import { projectRevisions, projects, type ProjectRevisionSource } from '../db/schema';
import { validateProjectFiles } from '../../src/lib/projectFileValidation';
import { requireVerifiedOwner, workspaceGuards, type ResolveUser } from './requestGuards';

export { validateProjectFiles };
const MAX_PROJECTS_PER_USER = 25;

const revisionSourceSchema = z.enum(['manual', 'ai', 'restore', 'import']);
const restoreSchema = z.object({ expectedRevision: z.number().int().positive() }).strict();

const filesSchema = z.custom<Record<string, string>>(validateProjectFiles, {
  message: 'Project files include an invalid path or exceed the supported size.',
});

const createSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    framework: z.literal('react-vite'),
    files: filesSchema,
    source: revisionSourceSchema.optional(),
  })
  .strict();

const saveSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    files: filesSchema,
    revision: z.number().int().positive(),
    source: revisionSourceSchema.optional(),
  })
  .strict();

function projectSummary(project: typeof projects.$inferSelect) {
  return {
    id: project.id,
    name: project.name,
    framework: project.framework,
    revision: project.revision,
    updatedAt: project.updatedAt,
  };
}

function projectPayload(project: typeof projects.$inferSelect) {
  return { ...project, userId: undefined };
}

export interface WorkspaceRouterDependencies {
  resolveUser?: ResolveUser;
  getDb?: typeof getDb;
}

export function createWorkspaceRouter(dependencies: WorkspaceRouterDependencies = {}): Router {
  const router = Router();
  const database = dependencies.getDb ?? getDb;
  const resolveUser: ResolveUser = dependencies.resolveUser ?? ((req: Request, res: Response) => requireVerifiedOwner(req, res, database));
  router.use(...workspaceGuards());

  router.get('/projects', async (req, res) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;

    try {
      const rows = await database()
        .select()
        .from(projects)
        .where(eq(projects.userId, userId))
        .orderBy(desc(projects.updatedAt))
        .limit(100);
      res.json({ ok: true, projects: rows.map(projectSummary) });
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
      const project = await database().transaction(async (tx) => {
        // Serialize the quota check and insert for each owner, including concurrent requests.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
        const [ownerProjects] = await tx
          .select({ total: count() })
          .from(projects)
          .where(eq(projects.userId, userId));
        if (ownerProjects.total >= MAX_PROJECTS_PER_USER) return null;

        const [created] = await tx
          .insert(projects)
          .values({
            id: randomUUID(),
            userId,
            name: parsed.data.name,
            framework: parsed.data.framework,
            files: parsed.data.files,
          })
          .returning();
        await tx.insert(projectRevisions).values({
          id: randomUUID(),
          projectId: created.id,
          ownerId: userId,
          revision: created.revision,
          name: created.name,
          files: created.files,
          source: parsed.data.source ?? 'manual',
        });
        return created;
      });
      if (!project) {
        res.status(429).json({ ok: false, error: 'This account has reached its project limit.' });
        return;
      }
      res.status(201).json({ ok: true, project: projectPayload(project) });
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
      const project = await database().query.projects.findFirst({
        where: and(eq(projects.id, id), eq(projects.userId, userId)),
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
      const source: ProjectRevisionSource = parsed.data.source ?? 'manual';
      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(projects)
          .set({
            name: parsed.data.name,
            files: parsed.data.files,
            revision: parsed.data.revision + 1,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(projects.id, req.params.id),
              eq(projects.userId, userId),
              eq(projects.revision, parsed.data.revision),
            ),
          )
          .returning();
        if (!row) return null;
        await tx.insert(projectRevisions).values({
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
      res.json({ ok: true, project: projectPayload(updated) });
    } catch (error) {
      logger.error({ error }, '[lab] project save failed');
      res.status(500).json({ ok: false, error: 'Project could not be saved.' });
    }
  });

  router.get('/projects/:id/revisions', async (req, res) => {
    const userId = await resolveUser(req, res);
    if (!userId) return;

    try {
      const project = await database().query.projects.findFirst({
        where: and(eq(projects.id, req.params.id), eq(projects.userId, userId)),
      });
      if (!project) {
        res.status(404).json({ ok: false, error: 'Project not found.' });
        return;
      }
      const revisions = await database()
        .select()
        .from(projectRevisions)
        .where(and(eq(projectRevisions.projectId, project.id), eq(projectRevisions.ownerId, userId)))
        .orderBy(desc(projectRevisions.revision))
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
          .from(projectRevisions)
          .where(and(
            eq(projectRevisions.id, req.params.revisionId),
            eq(projectRevisions.projectId, req.params.id),
            eq(projectRevisions.ownerId, userId),
          ))
          .limit(1);
        if (!checkpoint) return { kind: 'missing' as const };

        const [project] = await tx
          .update(projects)
          .set({
            name: checkpoint.name,
            files: checkpoint.files,
            revision: parsed.data.expectedRevision + 1,
            updatedAt: new Date(),
          })
          .where(and(
            eq(projects.id, req.params.id),
            eq(projects.userId, userId),
            eq(projects.revision, parsed.data.expectedRevision),
          ))
          .returning();
        if (!project) return { kind: 'conflict' as const };

        await tx.insert(projectRevisions).values({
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
      res.json({ ok: true, project: projectPayload(outcome.project) });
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
        .delete(projects)
        .where(and(eq(projects.id, req.params.id), eq(projects.userId, userId)))
        .returning({ id: projects.id });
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

