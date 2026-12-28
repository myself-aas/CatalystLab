/**
 * Phase 9 edit harness. Ops are applied to a staged copy of the tree; the caller swaps the copy in only when every op
 * succeeds. Matching is byte-exact: `find` is UTF-8 encoded and compared with Buffer bytes. There is no line-ending or
 * Unicode normalization, so an LF hunk does not match a CRLF file, and NFC does not match NFD.
 */
import { type EditOp, validateOps } from './validate';

/** A tree is a map from relative path to file bytes. The input map is never mutated. */
export type Tree = ReadonlyMap<string, Uint8Array>;

export class EditRejected extends Error {
  constructor(
    readonly opIndex: number,
    readonly file: string,
    readonly reason: string,
  ) {
    super(`ops[${opIndex}] ${file}: ${reason}`);
    this.name = 'EditRejected';
  }
}

/** Overlapping occurrences count too, so "aa" in "aaa" is two matches and therefore ambiguous. */
export function countMatches(haystack: Uint8Array, needle: Uint8Array): number {
  const hay = Buffer.from(haystack.buffer, haystack.byteOffset, haystack.byteLength);
  const pin = Buffer.from(needle.buffer, needle.byteOffset, needle.byteLength);
  let count = 0;
  let at = hay.indexOf(pin, 0);
  while (at !== -1) {
    count += 1;
    at = hay.indexOf(pin, at + 1);
  }
  return count;
}

function replaceOnce(haystack: Uint8Array, find: Uint8Array, replace: Uint8Array): Uint8Array {
  const hay = Buffer.from(haystack.buffer, haystack.byteOffset, haystack.byteLength);
  const at = hay.indexOf(Buffer.from(find.buffer, find.byteOffset, find.byteLength));
  const out = Buffer.concat([hay.subarray(0, at), Buffer.from(replace.buffer, replace.byteOffset, replace.byteLength), hay.subarray(at + find.byteLength)]);
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}

export interface Generation {
  tree: Map<string, Uint8Array>;
  /** Files touched by any op, and the subset rewritten in full. rewrite_ratio = rewritten / touched (0 when nothing touched). */
  touchedFiles: number;
  rewrittenFiles: number;
  rewriteRatio: number;
}

/** Applies ops to a staged copy. Throws EditRejected on the first failing op; the input tree is untouched either way. */
export function applyOps(tree: Tree, input: unknown): Generation {
  const validated = validateOps(input);
  if (!validated.ok) throw new EditRejected(-1, '(ops)', validated.errors.join('; '));

  const staged = new Map<string, Uint8Array>(tree);
  const touched = new Set<string>();
  const rewritten = new Set<string>();

  validated.ops.forEach((op: EditOp, index: number) => {
    if (op.op === 'variant') throw new EditRejected(index, op.component, 'variant ops are not implemented; the generation is rejected');
    touched.add(op.file);
    const current = staged.get(op.file);

    if (op.op === 'add') {
      if (current !== undefined) throw new EditRejected(index, op.file, 'add targets a file that already exists');
      staged.set(op.file, new TextEncoder().encode(op.content));
      return;
    }
    if (current === undefined) throw new EditRejected(index, op.file, 'file does not exist');

    if (op.op === 'rewrite') {
      staged.set(op.file, new TextEncoder().encode(op.content));
      rewritten.add(op.file);
      return;
    }

    // patch: each hunk applies to the result of the previous hunk, so later hunks see earlier edits.
    let bytes = current;
    op.hunks.forEach((hunk, h) => {
      const find = new TextEncoder().encode(hunk.find);
      const matches = countMatches(bytes, find);
      if (matches === 0) throw new EditRejected(index, op.file, `hunk ${h} find matched 0 times (byte-exact; re-read the file)`);
      if (matches > 1) throw new EditRejected(index, op.file, `hunk ${h} find matched ${matches} times; it must match exactly once`);
      bytes = replaceOnce(bytes, find, new TextEncoder().encode(hunk.replace));
    });
    staged.set(op.file, bytes);
  });

  const touchedFiles = touched.size;
  const rewrittenFiles = rewritten.size;
  return {
    tree: staged,
    touchedFiles,
    rewrittenFiles,
    rewriteRatio: touchedFiles === 0 ? 0 : rewrittenFiles / touchedFiles,
  };
}

export interface DiskWriter {
  read(file: string): Uint8Array | undefined;
  write(file: string, bytes: Uint8Array): void;
  remove(file: string): void;
}

/**
 * Swaps staged files into the real tree. If any write fails, every file already written is restored from the
 * snapshot taken before the first write, so the tree is byte-identical to before.
 */
export function commitGeneration(writer: DiskWriter, before: Tree, after: Tree): void {
  const changed: string[] = [];
  for (const [file, bytes] of after) {
    const old = before.get(file);
    if (old === undefined || Buffer.compare(Buffer.from(old), Buffer.from(bytes)) !== 0) changed.push(file);
  }
  const snapshot = new Map<string, Uint8Array | undefined>();
  for (const file of changed) snapshot.set(file, writer.read(file));
  try {
    for (const file of changed) writer.write(file, after.get(file)!);
  } catch (error) {
    for (const [file, bytes] of snapshot) {
      if (bytes === undefined) writer.remove(file);
      else writer.write(file, bytes);
    }
    throw error;
  }
}
