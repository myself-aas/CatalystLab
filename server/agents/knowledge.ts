import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { AgentDb } from './db';
import type { Outcome, Role } from './repository';
import {
  auditEvents, knowledgeChunks, knowledgeSources, memberships,
  type KnowledgeKind, type KnowledgeStatus,
} from '../db/agentSchema';

/**
 * Knowledge sources, ingestion, and (Task 3+) lexical retrieval —
 * Plan 05 mock core. See docs/architecture/knowledge-evaluation-decision.md:
 * text/markdown/HTML-strip ingestion only, hard quotas, deterministic
 * chunking with SHA-256 provenance, no document text in audits/logs.
 */

export interface KnowledgeQuotas {
  maxSourceBytes: number;
  maxChunksPerSource: number;
  maxSourcesPerWorkspace: number;
  maxWorkspaceBytes: number;
}

export const DEFAULT_KNOWLEDGE_QUOTAS: KnowledgeQuotas = {
  maxSourceBytes: 1_000_000,
  maxChunksPerSource: 2_000,
  maxSourcesPerWorkspace: 100,
  maxWorkspaceBytes: 10_000_000,
};

export const MAX_CHUNK_CHARS = 900;

const SUPPORTED_KINDS: readonly string[] = ['text', 'markdown', 'html'];

/** Thrown when an ingest payload claims an unsupported document kind. */
export class UnsupportedKnowledgeKindError extends Error {
  constructor(kind: string) {
    super(`Knowledge kind "${kind}" is not supported.`);
    this.name = 'UnsupportedKnowledgeKindError';
  }
}

export interface KnowledgeSourceSummary {
  id: string;
  workspaceId: string;
  name: string;
  kind: KnowledgeKind;
  status: KnowledgeStatus;
  byteSize: number;
  chunkCount: number;
  createdAt: Date;
  updatedAt: Date;
}

function toSourceSummary(row: typeof knowledgeSources.$inferSelect): KnowledgeSourceSummary {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    kind: row.kind,
    status: row.status,
    byteSize: row.byteSize,
    chunkCount: row.chunkCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function findWorkspaceRole(db: AgentDb, userId: string, workspaceId: string): Promise<Role | null> {
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .limit(1);
  return row?.role ?? null;
}

async function auditKnowledge(
  db: AgentDb,
  workspaceId: string,
  actorId: string,
  action: string,
  targetId: string,
  detail: Record<string, unknown>,
): Promise<void> {
  await db.insert(auditEvents).values({
    id: randomUUID(),
    workspaceId,
    actorId,
    action,
    targetType: 'knowledge_source',
    targetId,
    detail,
  });
}

/** Splits one over-long paragraph at whitespace boundaries (≤900 chars). */
function hardSplit(paragraph: string): string[] {
  if (paragraph.length <= MAX_CHUNK_CHARS) return [paragraph];
  const pieces: string[] = [];
  let rest = paragraph;
  while (rest.length > MAX_CHUNK_CHARS) {
    const slice = rest.slice(0, MAX_CHUNK_CHARS);
    const cut = Math.max(slice.lastIndexOf('\n'), slice.lastIndexOf(' '), slice.lastIndexOf('. '));
    if (cut < MAX_CHUNK_CHARS * 0.4) {
      pieces.push(slice);
      rest = rest.slice(MAX_CHUNK_CHARS);
    } else {
      pieces.push(slice.slice(0, cut + 1).trim());
      rest = rest.slice(cut + 1).trimStart();
    }
  }
  if (rest.trim()) pieces.push(rest.trim());
  return pieces.filter((piece) => piece.length > 0);
}

/**
 * Deterministic chunking: paragraphs (blank-line separated) merged up
 * to MAX_CHUNK_CHARS, over-long paragraphs hard-split. Same input
 * always yields the same chunks.
 */
export function chunkText(text: string): string[] {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p.length > 0);
  const chunks: string[] = [];
  let current = '';
  const flush = () => {
    if (current) chunks.push(current);
    current = '';
  };
  for (const paragraph of paragraphs) {
    for (const piece of hardSplit(paragraph)) {
      if (!current) {
        current = piece;
      } else if (current.length + 2 + piece.length <= MAX_CHUNK_CHARS) {
        current = `${current}\n\n${piece}`;
      } else {
        flush();
        current = piece;
      }
    }
  }
  flush();
  return chunks;
}

/** Dependency-free HTML → text: drop script/style bodies, strip tags, decode a fixed entity set. */
export function stripHtml(html: string): string {
  const withoutBlocks = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const decoded = withoutBlocks
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
  return decoded
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

export interface CreateKnowledgeSourceInput {
  name: string;
  kind: KnowledgeKind;
}

export async function createKnowledgeSource(
  db: AgentDb, userId: string, workspaceId: string,
  input: CreateKnowledgeSourceInput, quotas: KnowledgeQuotas = DEFAULT_KNOWLEDGE_QUOTAS,
): Promise<Outcome<KnowledgeSourceSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  if (!SUPPORTED_KINDS.includes(input.kind)) {
    throw new UnsupportedKnowledgeKindError(input.kind);
  }
  const active = await db.select({ id: knowledgeSources.id }).from(knowledgeSources)
    .where(and(eq(knowledgeSources.workspaceId, workspaceId), isNull(knowledgeSources.deletedAt)));
  if (active.length >= quotas.maxSourcesPerWorkspace) return { kind: 'limit' };
  const [row] = await db.insert(knowledgeSources).values({
    id: randomUUID(),
    workspaceId,
    name: input.name,
    kind: input.kind,
    createdBy: userId,
  }).returning();
  await auditKnowledge(db, workspaceId, userId, 'knowledge.source.created', row.id, {
    kind: row.kind,
    status: row.status,
  });
  return { kind: 'ok', value: toSourceSummary(row) };
}

async function findSourceRow(
  db: AgentDb, workspaceId: string, sourceId: string,
): Promise<typeof knowledgeSources.$inferSelect | null> {
  const [row] = await db.select().from(knowledgeSources)
    .where(and(
      eq(knowledgeSources.id, sourceId),
      eq(knowledgeSources.workspaceId, workspaceId),
      isNull(knowledgeSources.deletedAt),
    ))
    .limit(1);
  return row ?? null;
}

export async function listKnowledgeSources(
  db: AgentDb, userId: string, workspaceId: string,
): Promise<Outcome<KnowledgeSourceSummary[]>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const rows = await db.select().from(knowledgeSources)
    .where(and(eq(knowledgeSources.workspaceId, workspaceId), isNull(knowledgeSources.deletedAt)))
    .orderBy(desc(knowledgeSources.createdAt));
  return { kind: 'ok', value: rows.map(toSourceSummary) };
}

export async function getKnowledgeSource(
  db: AgentDb, userId: string, workspaceId: string, sourceId: string,
): Promise<Outcome<KnowledgeSourceSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const row = await findSourceRow(db, workspaceId, sourceId);
  if (!row) return { kind: 'missing' };
  return { kind: 'ok', value: toSourceSummary(row) };
}

export interface IngestInput {
  kind: KnowledgeKind;
  text: string;
}

/**
 * Ingests a document payload into a source: converts HTML→text when the
 * payload kind is html, chunks deterministically, and atomically
 * replaces the source's chunks in one transaction. Quotas are checked
 * before any write; over-quota ⇒ `limit` with nothing stored.
 */
export async function ingestSource(
  db: AgentDb, userId: string, workspaceId: string, sourceId: string,
  input: IngestInput, quotas: KnowledgeQuotas = DEFAULT_KNOWLEDGE_QUOTAS,
): Promise<Outcome<KnowledgeSourceSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  if (!SUPPORTED_KINDS.includes(input.kind)) {
    throw new UnsupportedKnowledgeKindError(input.kind);
  }
  const source = await findSourceRow(db, workspaceId, sourceId);
  if (!source) return { kind: 'missing' };

  const byteSize = Buffer.byteLength(input.text, 'utf8');
  if (byteSize > quotas.maxSourceBytes) return { kind: 'limit' };
  const plainText = input.kind === 'html' ? stripHtml(input.text) : input.text;
  const chunks = chunkText(plainText);
  if (chunks.length > quotas.maxChunksPerSource) return { kind: 'limit' };

  const others = await db.select({ byteSize: knowledgeSources.byteSize }).from(knowledgeSources)
    .where(and(
      eq(knowledgeSources.workspaceId, workspaceId),
      isNull(knowledgeSources.deletedAt),
    ));
  const otherBytes = others.reduce((sum, row) => sum + row.byteSize, 0) - source.byteSize;
  if (otherBytes + byteSize > quotas.maxWorkspaceBytes) return { kind: 'limit' };

  const updated = await db.transaction(async (tx) => {
    await tx.delete(knowledgeChunks).where(eq(knowledgeChunks.sourceId, sourceId));
    for (let index = 0; index < chunks.length; index += 1) {
      const text = chunks[index];
      await tx.insert(knowledgeChunks).values({
        id: randomUUID(),
        sourceId,
        workspaceId,
        chunkIndex: index,
        text,
        charCount: text.length,
        contentHash: createHash('sha256').update(text, 'utf8').digest('hex'),
      });
    }
    const [row] = await tx.update(knowledgeSources).set({
      kind: input.kind,
      status: 'ready',
      byteSize,
      chunkCount: chunks.length,
      updatedAt: new Date(),
    }).where(eq(knowledgeSources.id, sourceId)).returning();
    return row;
  });
  await auditKnowledge(db, workspaceId, userId, 'knowledge.source.ingested', sourceId, {
    kind: input.kind,
    status: 'ready',
    byteSize,
    chunkCount: chunks.length,
  });
  return { kind: 'ok', value: toSourceSummary(updated) };
}

/** Soft delete: the source (and its chunks) stop resolving everywhere. */
export async function deleteKnowledgeSource(
  db: AgentDb, userId: string, workspaceId: string, sourceId: string,
): Promise<Outcome<KnowledgeSourceSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const source = await findSourceRow(db, workspaceId, sourceId);
  if (!source) return { kind: 'missing' };
  const [row] = await db.update(knowledgeSources)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(knowledgeSources.id, sourceId))
    .returning();
  await auditKnowledge(db, workspaceId, userId, 'knowledge.source.deleted', sourceId, {
    status: row.status,
    chunkCount: row.chunkCount,
  });
  return { kind: 'ok', value: toSourceSummary(row) };
}

// ---------------------------------------------------------------------------
// Lexical retrieval (Task 3). Behind the Retriever port so an embeddings
// implementation can replace it later without touching the runtime.
// ---------------------------------------------------------------------------

export interface RetrievalHit {
  sourceId: string;
  chunkIndex: number;
  text: string;
  score: number;
}

export interface Retriever {
  /**
   * Returns ranked hits, an empty array for "source exists, no matches",
   * or null when the source is missing/foreign/deleted (fail-closed).
   */
  retrieve(input: {
    workspaceId: string;
    sourceId: string;
    query: string;
    limit: number;
  }): Promise<RetrievalHit[] | null>;
}

export const RETRIEVAL_HIT_LIMIT = 3;
const MAX_TERM_OCCURRENCES = 3;

function tokenizeTerms(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length > 0);
}

function lexicalScore(chunkText: string, terms: readonly string[]): number {
  if (terms.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const token of tokenizeTerms(chunkText)) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  let score = 0;
  for (const term of terms) {
    score += Math.min(counts.get(term) ?? 0, MAX_TERM_OCCURRENCES);
  }
  return score;
}

/** The wired v1 retriever: tenant-scoped lexical ranking over stored chunks. */
export function createLexicalRetriever(db: AgentDb): Retriever {
  return {
    async retrieve({ workspaceId, sourceId, query, limit }) {
      const [source] = await db.select({ id: knowledgeSources.id }).from(knowledgeSources)
        .where(and(
          eq(knowledgeSources.id, sourceId),
          eq(knowledgeSources.workspaceId, workspaceId),
          isNull(knowledgeSources.deletedAt),
        ))
        .limit(1);
      if (!source) return null;
      const terms = [...new Set(tokenizeTerms(query))];
      if (terms.length === 0) return [];
      const chunks = await db.select().from(knowledgeChunks)
        .where(and(
          eq(knowledgeChunks.sourceId, sourceId),
          eq(knowledgeChunks.workspaceId, workspaceId),
        ));
      return chunks
        .map((chunk) => ({
          sourceId,
          chunkIndex: chunk.chunkIndex,
          text: chunk.text,
          score: lexicalScore(chunk.text, terms),
        }))
        .filter((hit) => hit.score > 0)
        .sort((a, b) => b.score - a.score || a.chunkIndex - b.chunkIndex)
        .slice(0, Math.max(0, limit));
    },
  };
}
