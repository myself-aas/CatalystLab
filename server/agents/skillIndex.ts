import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import committedIndex from './skillIndexData.json';

/**
 * D17: skills-discovery index (Cloudflare draft v0.2.0 semantics),
 * published at /.well-known/agent-skills/index.json behind the
 * SKILLS_INDEX flag. The index is read-only discovery metadata: it
 * advertises installed skills with SHA-256 digests so consumers can
 * verify integrity (DISC-03); it cannot execute anything. Digests are
 * regenerated deterministically by `npm run skills:index`.
 */

export interface SkillIndexEntry {
  name: string;
  path: string;
  sha256: string;
  bytes: number;
}

export interface SkillIndex {
  version: string;
  skills: SkillIndexEntry[];
}

export const SKILL_INDEX_VERSION = '0.2.0-draft';

export function skillsIndexEnabled(): boolean {
  return process.env.SKILLS_INDEX === '1';
}

/** The committed, generated index (sorted by name at generation time). */
export function getSkillIndex(): SkillIndex {
  return committedIndex as SkillIndex;
}

/** Express handler for GET /.well-known/agent-skills/index.json (flag-gated). */
export function skillIndexHandler() {
  return (_req: Request, res: Response) => {
    if (!skillsIndexEnabled()) {
      res.status(404).json({ ok: false, error: 'Not found.' });
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.json(getSkillIndex());
  };
}

export function sha256Hex(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export interface SkillIndexVerification {
  ok: boolean;
  mismatches: { name: string; reason: string }[];
}

/**
 * DISC-03 verifier: recomputes digests over supplied artifact bytes
 * and reports every entry whose bytes are missing or whose digest or
 * size disagrees with the index.
 */
export function verifySkillIndex(
  index: SkillIndex,
  readArtifact: (entry: SkillIndexEntry) => Buffer | string | null,
): SkillIndexVerification {
  const mismatches: SkillIndexVerification['mismatches'] = [];
  for (const entry of index.skills) {
    const bytes = readArtifact(entry);
    if (bytes === null) {
      mismatches.push({ name: entry.name, reason: 'artifact missing' });
      continue;
    }
    const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    if (buffer.length !== entry.bytes) {
      mismatches.push({
        name: entry.name,
        reason: `size mismatch: index ${entry.bytes}, artifact ${buffer.length}`,
      });
      continue;
    }
    if (sha256Hex(buffer) !== entry.sha256) {
      mismatches.push({ name: entry.name, reason: 'sha256 mismatch' });
    }
  }
  return { ok: mismatches.length === 0, mismatches };
}
