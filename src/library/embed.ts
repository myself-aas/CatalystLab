/**
 * Embedding boundary. Production embeddings come from a hosted model this sandbox cannot reach, so there is
 * deliberately no default production implementation here. `hashingEmbedder` is a deterministic, offline
 * feature-hashing embedder for tests: it proves the plumbing, not retrieval quality.
 */
export interface Embedder {
  readonly name: string;
  readonly dimensions: number;
  /**
   * Cosine at or above which a candidate is merged into an existing artifact as a variant. A property of the embedder,
   * because it depends on how the vectors behave: a feature-hashing embedder scores distinct sections with the same
   * shape around 0.95, so only near-exact duplicates are safe to merge. A semantic model needs a lower value.
   */
  readonly similarityThreshold: number;
  /** Async because a hosted model (Workers AI) is. The hashing embedder resolves immediately. */
  embed(text: string): Promise<Float32Array>;
}

/** Near-exact only. See Embedder.similarityThreshold. Not a calibrated retrieval setting. */
export const HASHING_SIMILARITY_THRESHOLD = 0.99;

/** Function words carry no retrieval signal and would otherwise add noise to every query. */
const STOPWORDS = new Set(['a', 'an', 'and', 'for', 'in', 'of', 'on', 'the', 'to', 'with']);

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function fnv1a(value: string, seed: number): number {
  let hash = (FNV_OFFSET ^ seed) >>> 0;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash;
}

export function hashingEmbedder(dimensions = 256): Embedder {
  if (!Number.isInteger(dimensions) || dimensions < 8) throw new Error('dimensions must be an integer of at least 8.');
  return {
    name: `hashing-${dimensions}`,
    dimensions,
    similarityThreshold: HASHING_SIMILARITY_THRESHOLD,
    async embed(text: string): Promise<Float32Array> {
      const vector = new Float32Array(dimensions);
      const words = (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((word) => !STOPWORDS.has(word));
      for (const word of words) {
        const bucket = fnv1a(word, 0) % dimensions;
        const sign = fnv1a(word, 1) & 1 ? 1 : -1;
        vector[bucket] += sign;
      }
      let norm = 0;
      for (const value of vector) norm += value * value;
      norm = Math.sqrt(norm);
      if (norm > 0) for (let i = 0; i < vector.length; i += 1) vector[i] /= norm;
      return vector;
    },
  };
}

/** Cosine similarity. Mismatched lengths are a bug and throw. */
export function cosine(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) throw new Error(`Embedding length mismatch: ${a.length} vs ${b.length}.`);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}

/** Little-endian float32 BLOB, the format written to `artifacts.embedding`. */
export function packVector(vector: Float32Array): Uint8Array {
  return new Uint8Array(vector.buffer.slice(vector.byteOffset, vector.byteOffset + vector.byteLength));
}

export function unpackVector(bytes: ArrayBuffer | Uint8Array, dimensions: number): Float32Array {
  const buffer = bytes instanceof Uint8Array ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes;
  if (buffer.byteLength !== dimensions * 4) throw new Error(`Stored embedding is ${buffer.byteLength} bytes; expected ${dimensions * 4}.`);
  return new Float32Array(buffer);
}
