import express, { type Request, type RequestHandler, type Response } from 'express';
import { eq } from 'drizzle-orm';
import { logger } from './logger';
import { getDb } from '../db';
import { authOwnerAliases } from '../db/schema';
import { supabaseOwnerId, verifySupabaseAccessToken } from '../../src/lib/serverAuth';

export type ResolveUser = (req: Request, res: Response) => Promise<string | null>;

/**
 * Resolves the verified owner for a request. Sends 401 or 503 itself and
 * returns null when the caller must stop. Ownership is derived only from the
 * verified Supabase access token; an unverifiable token fails closed.
 */
export async function requireVerifiedOwner(
  req: Request,
  res: Response,
  database: typeof getDb,
): Promise<string | null> {
  if (!process.env.DATABASE_URL) {
    res.status(503).json({ ok: false, error: 'Workspace storage is not configured.' });
    return null;
  }

  // Supabase sessions arrive as a Bearer access token. The API never trusts a
  // client-supplied owner or falls back to an identity when verification fails.
  const authorization = req.get('authorization');
  if (authorization?.startsWith('Bearer ')) {
    const identity = await verifySupabaseAccessToken(authorization.slice('Bearer '.length).trim());
    if (identity) {
      (req as Request & { verifiedIdentity?: { plan: string; uid: string } }).verifiedIdentity = {
        plan: 'supabase', uid: identity.uid,
      };
      try {
        const [alias] = await database().select({ legacyOwnerId: authOwnerAliases.legacyOwnerId })
          .from(authOwnerAliases).where(eq(authOwnerAliases.supabaseUserId, identity.uid)).limit(1);
        return alias?.legacyOwnerId ?? supabaseOwnerId(identity.uid);
      } catch (error) {
        const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
        const causeCode = typeof error === 'object' && error !== null && 'cause' in error && typeof error.cause === 'object' && error.cause !== null && 'code' in error.cause ? error.cause.code : undefined;
        if (code === '42P01' || causeCode === '42P01') return supabaseOwnerId(identity.uid); // New installs can run before the optional compatibility migration.
        logger.error({ error }, '[lab] project owner lookup failed');
        res.status(503).json({ ok: false, error: 'Workspace storage is temporarily unavailable.' });
        return null;
      }
    }
    res.status(401).json({ ok: false, error: 'Your session could not be verified. Sign in again.' });
    return null;
  }

  res.status(401).json({ ok: false, error: 'Sign in to access your workspace.' });
  return null;
}

/**
 * Guards shared by workspace routers, in order: private/no-store responses,
 * same-origin checks for writes, JSON-only writes, then the 256kb body parser.
 * Two routes are exceptions: knowledge ingest (binary pdf/docx payloads)
 * and the composer attachment scan (one base64 file). Both legitimately
 * exceed 256kb, so the parser skips those router-relative paths and the
 * routes mount their own capped parsers instead. The same-origin and
 * JSON-only checks above still apply to both.
 */
export function workspaceGuards(): RequestHandler[] {
  return [
    (_req, res, next) => {
      res.setHeader('Cache-Control', 'private, no-store');
      next();
    },
    (req, res, next) => {
      if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
        next();
        return;
      }
      const origin = req.get('origin');
      if (origin) {
        let allowed = false;
        try {
          const parsed = new URL(origin);
          const configured = process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN).origin : '';
          const forwardedHost = req.get('x-forwarded-host');
          const host = forwardedHost && req.app.get('trust proxy') ? forwardedHost : req.get('host');
          allowed = parsed.origin === configured || parsed.host === host;
        } catch {
          allowed = false;
        }
        if (!allowed) {
          res.status(403).json({ ok: false, error: 'Cross-origin workspace changes are not allowed.' });
          return;
        }
      }
      next();
    },
    (req, res, next) => {
      if ((req.method === 'POST' || req.method === 'PUT') && !req.is('application/json')) {
        res.status(415).json({ ok: false, error: 'Send workspace changes as JSON.' });
        return;
      }
      next();
    },
    (req, res, next) => {
      // D5: composer attachment scans carry one base64 file (≤2MB decoded),
      // like knowledge ingest; the route mounts its own capped parser.
      if (req.method === 'POST' && (
        /^\/knowledge-sources\/[^/]+\/ingest$/.test(req.path)
        || req.path === '/composer/attachment-scan'
      )) {
        next();
        return;
      }
      express.json({ limit: '256kb' })(req, res, next);
    },
  ];
}
