import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq, isNull, lte } from 'drizzle-orm';
import type { AgentDb } from './db';
import type { Outcome, Role } from './repository';
import {
  agentMemories as agentMemoriesTable, agents as agentsTable, auditEvents,
  knowledgeChunks, knowledgeSources, memberships,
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

const SUPPORTED_KINDS: readonly string[] = ['text', 'markdown', 'html', 'pdf', 'docx'];

/** Thrown when an ingest payload claims an unsupported document kind. */
export class UnsupportedKnowledgeKindError extends Error {
  constructor(kind: string) {
    super(`Knowledge kind "${kind}" is not supported.`);
    this.name = 'UnsupportedKnowledgeKindError';
  }
}

/**
 * Thrown when a binary (pdf/docx) payload cannot be decoded or parsed.
 * Carries no parser detail: routes map it to a fixed 422 so internal
 * parser errors never reach clients.
 */
export class KnowledgeExtractionError extends Error {
  constructor(kind: string) {
    super(`Knowledge ${kind} document could not be read.`);
    this.name = 'KnowledgeExtractionError';
  }
}

const BASE64_SHAPE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Strict base64: Buffer.from alone silently ignores invalid characters. */
function decodeBase64Strict(contentBase64: string, kind: string): Buffer {
  if (!contentBase64 || contentBase64.length % 4 !== 0 || !BASE64_SHAPE.test(contentBase64)) {
    throw new KnowledgeExtractionError(kind);
  }
  return Buffer.from(contentBase64, 'base64');
}

/**
 * Scanned-PDF OCR fallback bounds: pages beyond the cap contribute no
 * text (honest truncation — the cap keeps a pathological upload from
 * turning one ingest into unbounded CPU), rendered at 2x for legibility.
 */
const OCR_MAX_PAGES = 20;
const OCR_SCALE = 2;

interface OcrCanvas {
  width: number;
  height: number;
  getContext(kind: '2d'): unknown;
  toBuffer(format: 'image/png'): Buffer;
}

interface OcrCanvasFactory {
  create(width: number, height: number): OcrCanvas;
  reset(canvas: OcrCanvas, width: number, height: number): void;
  destroy(canvas: OcrCanvas): void;
}

/**
 * Best-effort OCR of a rendered PDF document (scanned/image-only pages).
 * The tesseract worker is created per call and always terminated — ingest
 * is a rare path, and a leaked worker would pin the server process. Any
 * failure propagates to the caller, which falls back to the (empty)
 * embedded-text result rather than failing the ingest.
 */
async function ocrPdfDocument(
  doc: { numPages: number; getPage(pageNumber: number): Promise<{
    getViewport(options: { scale: number }): { width: number; height: number };
    render(params: Record<string, unknown>): { promise: Promise<void> };
  }> },
  // The render canvas is created by the caller, never via the pdfjs
  // canvas factory: pdfjs resets factory-created canvases after each
  // render, which would clear the page before it can be encoded.
  createRenderCanvas: (width: number, height: number) => OcrCanvas,
): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const eng = (await import('@tesseract.js-data/eng')).default;
  // cacheMethod 'none': always load the bundled traineddata from
  // langPath and never write a cache file into the process cwd.
  const worker = await createWorker('eng', 1, { langPath: eng.langPath, gzip: eng.gzip, cacheMethod: 'none' });
  try {
    const pages: string[] = [];
    const pageCount = Math.min(doc.numPages, OCR_MAX_PAGES);
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: OCR_SCALE });
      const canvas = createRenderCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      const png = canvas.toBuffer('image/png');

      const { data } = await worker.recognize(png);
      pages.push(data.text);
    }
    return pages.join('\n');
  } finally {
    await worker.terminate();
  }
}

/**
 * Extracts plain text from a decoded pdf/docx payload. Parsers load lazily
 * (dynamic import) so server start never pays for them. Scanned/image-only
 * PDFs have no embedded text: when extraction yields none, a best-effort
 * OCR pass (render + tesseract, local traineddata) supplies the text;
 * if OCR is unavailable or fails, the honest empty result stands and
 * callers treat it as ready with zero chunks. Structural failures throw
 * KnowledgeExtractionError.
 */
async function extractBinaryText(kind: 'pdf' | 'docx', bytes: Buffer): Promise<string> {
  try {
    if (kind === 'docx') {
      const { extractRawText } = await import('mammoth');
      const result = await extractRawText({ buffer: bytes });
      return result.value;
    }
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    // The canvas factory must reach getDocument (pdfjs v6 ignores it on
    // render params) for page rendering/OCR; text extraction works
    // without it, so a missing canvas package only disables OCR.
    let canvasFactory: OcrCanvasFactory | undefined;
    let createRenderCanvas: ((width: number, height: number) => OcrCanvas) | undefined;
    try {
      const { createCanvas } = await import('@napi-rs/canvas');
      const createOcrCanvas = (width: number, height: number): OcrCanvas =>
        createCanvas(width, height) as unknown as OcrCanvas;
      canvasFactory = {
        create: createOcrCanvas,
        reset: (canvas: OcrCanvas, width: number, height: number) => { canvas.width = width; canvas.height = height; },
        destroy: (canvas: OcrCanvas) => { canvas.width = 0; canvas.height = 0; },
      };
      createRenderCanvas = createOcrCanvas;
    } catch {
      canvasFactory = undefined;
      createRenderCanvas = undefined;
    }
    const doc = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      verbosity: 0,
      ...(canvasFactory ? { canvasFactory: canvasFactory as never } : {}),
    }).promise;
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
    }
    const joined = pages.join('\n');
    if (joined.trim() || !canvasFactory || !createRenderCanvas) return joined;
    try {
      return await ocrPdfDocument(doc, (width, height) => createRenderCanvas(width, height));
    } catch {
      return joined;
    }
  } catch (caught) {
    if (caught instanceof KnowledgeExtractionError) throw caught;
    throw new KnowledgeExtractionError(kind);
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

/** Text kinds carry their payload inline; binary kinds carry base64. */
export type IngestInput =
  | { kind: 'text' | 'markdown' | 'html'; text: string }
  | { kind: 'pdf' | 'docx'; contentBase64: string };

/**
 * Ingests a document payload into a source: converts HTML→text when the
 * payload kind is html, extracts pdf/docx text from the decoded bytes
 * (quotas always measure the decoded size), chunks deterministically, and
 * atomically replaces the source's chunks in one transaction. Quotas are
 * checked before any write; over-quota ⇒ `limit` with nothing stored.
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

  let byteSize: number;
  let plainText: string;
  if ('text' in input) {
    byteSize = Buffer.byteLength(input.text, 'utf8');
    if (byteSize > quotas.maxSourceBytes) return { kind: 'limit' };
    plainText = input.kind === 'html' ? stripHtml(input.text) : input.text;
  } else {
    const bytes = decodeBase64Strict(input.contentBase64, input.kind);
    byteSize = bytes.length;
    if (byteSize > quotas.maxSourceBytes) return { kind: 'limit' };
    plainText = await extractBinaryText(input.kind, bytes);
  }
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

// ---------------------------------------------------------------------------
// Scoped persistent agent memory (Task 4). Rows keyed by
// (workspace, agent, key); expired rows read as absent and are purged
// lazily. The manifest's ttlSeconds is the declared default; entries
// carry their own expiry once written.
// ---------------------------------------------------------------------------


export interface MemorySummary {
  id: string;
  workspaceId: string;
  agentId: string;
  key: string;
  value: string;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export const DEFAULT_MEMORY_TTL_SECONDS = 86400;
export const MAX_MEMORY_VALUE_CHARS = 10000;
const MEMORY_KEY_PATTERN = /^[A-Za-z0-9_.-]{1,120}$/;

function toMemorySummary(row: typeof agentMemoriesTable.$inferSelect): MemorySummary {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    agentId: row.agentId,
    key: row.key,
    value: row.value,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function isExpired(row: typeof agentMemoriesTable.$inferSelect, now: Date): boolean {
  return row.expiresAt !== null && row.expiresAt.getTime() <= now.getTime();
}

/**
 * Scheduled memory-expiry sweep (D12): delete every expired memory row
 * across all workspaces. Reads already purge lazily per agent (the v1
 * contract); this is the global backstop so expired rows cannot pile
 * up in agents nobody reads. Returns the number deleted.
 */
export async function purgeExpiredMemories(db: AgentDb, at: Date = new Date()): Promise<number> {
  const deleted = await db
    .delete(agentMemoriesTable)
    .where(lte(agentMemoriesTable.expiresAt, at))
    .returning({ id: agentMemoriesTable.id });
  return deleted.length;
}

async function findAgentInWorkspace(db: AgentDb, workspaceId: string, agentId: string): Promise<boolean> {
  const [row] = await db.select({ id: agentsTable.id }).from(agentsTable)
    .where(and(eq(agentsTable.id, agentId), eq(agentsTable.workspaceId, workspaceId)))
    .limit(1);
  return Boolean(row);
}

async function findMemoryRow(
  db: AgentDb, workspaceId: string, agentId: string, key: string,
): Promise<typeof agentMemoriesTable.$inferSelect | null> {
  const [row] = await db.select().from(agentMemoriesTable)
    .where(and(
      eq(agentMemoriesTable.workspaceId, workspaceId),
      eq(agentMemoriesTable.agentId, agentId),
      eq(agentMemoriesTable.key, key),
    ))
    .limit(1);
  return row ?? null;
}

export interface PutMemoryInput {
  key: string;
  value: string;
  ttlSeconds?: number;
}

export async function putMemory(
  db: AgentDb, userId: string, workspaceId: string, agentId: string,
  input: PutMemoryInput, now: () => Date = () => new Date(),
): Promise<Outcome<MemorySummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  if (!(await findAgentInWorkspace(db, workspaceId, agentId))) return { kind: 'missing' };
  if (!MEMORY_KEY_PATTERN.test(input.key)) {
    return {
      kind: 'invalid',
      issues: [{ code: 'invalid_memory_key', message: 'Memory key must be 1-120 chars of letters, digits, "_", "." or "-".' }],
    };
  }
  if (input.value.length > MAX_MEMORY_VALUE_CHARS) return { kind: 'limit' };
  const at = now();
  const ttl = input.ttlSeconds ?? DEFAULT_MEMORY_TTL_SECONDS;
  const expiresAt = new Date(at.getTime() + ttl * 1000);
  const existing = await findMemoryRow(db, workspaceId, agentId, input.key);
  let row: typeof agentMemoriesTable.$inferSelect;
  if (existing) {
    const [updated] = await db.update(agentMemoriesTable)
      .set({ value: input.value, expiresAt, updatedAt: at })
      .where(eq(agentMemoriesTable.id, existing.id))
      .returning();
    row = updated;
  } else {
    const [inserted] = await db.insert(agentMemoriesTable).values({
      id: randomUUID(),
      workspaceId,
      agentId,
      key: input.key,
      value: input.value,
      expiresAt,
      createdBy: userId,
      updatedAt: at,
    }).returning();
    row = inserted;
  }
  await auditKnowledge(db, workspaceId, userId, 'memory.written', row.id, {
    agentId,
    key: input.key,
    valueChars: input.value.length,
  });
  return { kind: 'ok', value: toMemorySummary(row) };
}

export async function getMemory(
  db: AgentDb, userId: string, workspaceId: string, agentId: string, key: string,
  now: () => Date = () => new Date(),
): Promise<Outcome<MemorySummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const row = await findMemoryRow(db, workspaceId, agentId, key);
  if (!row) return { kind: 'missing' };
  if (isExpired(row, now())) {
    await db.delete(agentMemoriesTable).where(eq(agentMemoriesTable.id, row.id));
    return { kind: 'missing' };
  }
  return { kind: 'ok', value: toMemorySummary(row) };
}

export async function listMemories(
  db: AgentDb, userId: string, workspaceId: string, agentId: string,
  now: () => Date = () => new Date(),
): Promise<Outcome<MemorySummary[]>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const rows = await db.select().from(agentMemoriesTable)
    .where(and(
      eq(agentMemoriesTable.workspaceId, workspaceId),
      eq(agentMemoriesTable.agentId, agentId),
    ))
    .orderBy(agentMemoriesTable.key);
  const at = now();
  const live = rows.filter((row) => !isExpired(row, at));
  const expiredIds = rows.filter((row) => isExpired(row, at)).map((row) => row.id);
  for (const id of expiredIds) {
    await db.delete(agentMemoriesTable).where(eq(agentMemoriesTable.id, id));
  }
  return { kind: 'ok', value: live.map(toMemorySummary) };
}

export async function deleteMemory(
  db: AgentDb, userId: string, workspaceId: string, agentId: string, key: string,
): Promise<Outcome<MemorySummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const row = await findMemoryRow(db, workspaceId, agentId, key);
  if (!row) return { kind: 'missing' };
  await db.delete(agentMemoriesTable).where(eq(agentMemoriesTable.id, row.id));
  await auditKnowledge(db, workspaceId, userId, 'memory.deleted', row.id, { agentId, key });
  return { kind: 'ok', value: toMemorySummary(row) };
}

export type MemoryLoader = (
  input: { workspaceId: string; agentId: string },
  now: Date,
) => Promise<Record<string, string>>;

/** DB-backed loader used by startRun preload for scoped-mode manifests. */
export function createDbMemoryLoader(db: AgentDb): MemoryLoader {
  return async ({ workspaceId, agentId }, now) => {
    const rows = await db.select().from(agentMemoriesTable)
      .where(and(
        eq(agentMemoriesTable.workspaceId, workspaceId),
        eq(agentMemoriesTable.agentId, agentId),
      ));
    const entries: Record<string, string> = {};
    for (const row of rows) {
      if (!isExpired(row, now)) entries[row.key] = row.value;
    }
    return entries;
  };
}
