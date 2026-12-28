/**
 * Validates agent-emitted edit ops before anything touches a tree. Input is untrusted model output, so every
 * field is checked by hand. The contract is also written as src/edit/ops.schema.json; a test keeps them in step.
 */
export const OP_NAMES = ['patch', 'add', 'rewrite', 'variant'] as const;
export type OpName = (typeof OP_NAMES)[number];

export interface Hunk {
  find: string;
  replace: string;
}

export type EditOp =
  | { op: 'patch'; file: string; hunks: Hunk[] }
  | { op: 'add'; file: string; content: string }
  | { op: 'rewrite'; file: string; content: string }
  | { op: 'variant'; component: string; name: string; extends: string; css: string };

const MAX_PATH_LENGTH = 255;
const MAX_OPS = 200;
const MAX_HUNKS_PER_OP = 50;
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Relative, normalized paths only. Returns the problem, or null when the path is acceptable. */
export function pathProblem(file: string): string | null {
  if (typeof file !== 'string' || file.length === 0) return 'path must be a non-empty string';
  if (file.length > MAX_PATH_LENGTH) return 'path is too long';
  if (file.startsWith('/') || /^[a-zA-Z]:/.test(file)) return 'path must be relative';
  if (file.includes('\\')) return 'path must use forward slashes';
  if (file.includes('\0')) return 'path contains a NUL byte';
  for (const segment of file.split('/')) {
    if (segment === '' || segment === '.' || segment === '..') return `path has an invalid segment "${segment}"`;
  }
  return null;
}

export type ValidationResult = { ok: true; ops: EditOp[] } | { ok: false; errors: string[] };

export function validateOps(input: unknown): ValidationResult {
  const errors: string[] = [];
  if (!Array.isArray(input)) return { ok: false, errors: ['ops must be an array'] };
  if (input.length === 0) errors.push('ops must not be empty');
  if (input.length > MAX_OPS) errors.push(`ops exceeds ${MAX_OPS}`);

  const ops: EditOp[] = [];
  input.forEach((raw, index) => {
    const at = `ops[${index}]`;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      errors.push(`${at} must be an object`);
      return;
    }
    const record = raw as Record<string, unknown>;
    const name = record.op;
    if (typeof name !== 'string' || !(OP_NAMES as readonly string[]).includes(name)) {
      errors.push(`${at}.op must be one of ${OP_NAMES.join(', ')}`);
      return;
    }
    if (name === 'patch') {
      const problem = pathProblem(record.file as string);
      if (problem) errors.push(`${at}.file: ${problem}`);
      if (!Array.isArray(record.hunks) || record.hunks.length === 0) {
        errors.push(`${at}.hunks must be a non-empty array`);
        return;
      }
      if (record.hunks.length > MAX_HUNKS_PER_OP) errors.push(`${at}.hunks exceeds ${MAX_HUNKS_PER_OP}`);
      const hunks: Hunk[] = [];
      record.hunks.forEach((hunk, h) => {
        const hat = `${at}.hunks[${h}]`;
        const fields = hunk as Record<string, unknown>;
        if (typeof hunk !== 'object' || hunk === null) errors.push(`${hat} must be an object`);
        else if (typeof fields.find !== 'string' || fields.find.length === 0) errors.push(`${hat}.find must be a non-empty string`);
        else if (typeof fields.replace !== 'string') errors.push(`${hat}.replace must be a string`);
        else hunks.push({ find: fields.find, replace: fields.replace });
      });
      if (hunks.length === record.hunks.length && !problem) ops.push({ op: 'patch', file: record.file as string, hunks });
    } else if (name === 'add' || name === 'rewrite') {
      const problem = pathProblem(record.file as string);
      if (problem) errors.push(`${at}.file: ${problem}`);
      if (typeof record.content !== 'string') errors.push(`${at}.content must be a string`);
      else if (!problem) ops.push({ op: name, file: record.file as string, content: record.content });
    } else {
      const fields = ['component', 'name', 'extends'] as const;
      for (const field of fields) {
        if (typeof record[field] !== 'string' || !NAME.test(record[field] as string)) errors.push(`${at}.${field} must be a lowercase name`);
      }
      if (typeof record.css !== 'string') errors.push(`${at}.css must be a string`);
      else if (typeof record.component === 'string' && typeof record.name === 'string' && typeof record.extends === 'string' && typeof record.css === 'string') {
        ops.push({ op: 'variant', component: record.component, name: record.name, extends: record.extends, css: record.css });
      }
    }
  });

  return errors.length === 0 ? { ok: true, ops } : { ok: false, errors };
}
