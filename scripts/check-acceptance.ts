#!/usr/bin/env node
/**
 * Evidence-register gate (Plan 01, Task 2).
 *
 * Registers use the columns: ID | Requirement | Status | Owner | Evidence | Build SHA | Date
 * Status is one of `Not run`, `Pass`, `Fail`, `Blocked`, `N/A`.
 * A `Pass` row must carry evidence, a build SHA and a date; a `Blocked` or
 * `N/A` row must carry its reason in Evidence. Anything else is refused, so a
 * checklist item cannot be marked passed without supporting evidence.
 * Only 7-column rows are treated as register rows; other tables in the same
 * files (for example the spec §10 decision table) are ignored.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const STATUSES = new Set(['Not run', 'Pass', 'Fail', 'Blocked', 'N/A']);

export function checkRegister(markdown: string): string[] {
  const problems: string[] = [];
  for (const line of markdown.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed.split('|').slice(1, -1).map((cell) => cell.trim());
    if (cells.length !== 7) continue;
    const [id, , status, , evidence, sha, date] = cells;
    if (!id || id === 'ID' || /^:?-{3,}:?$/.test(id)) continue;
    if (!STATUSES.has(status)) {
      problems.push(`${id}: unknown status "${status}".`);
    } else if (status === 'Pass' && (!evidence || !sha || !date)) {
      problems.push(`${id}: Pass needs evidence, build SHA and date.`);
    } else if ((status === 'Blocked' || status === 'N/A') && !evidence) {
      problems.push(`${id}: ${status} needs a reason in Evidence.`);
    }
  }
  return problems;
}

const REGISTER_FILES = ['docs/quality/wcag22-aa-matrix.md', 'docs/release/final-acceptance.md'];

function main(): void {
  const problems: string[] = [];
  for (const file of REGISTER_FILES) {
    let markdown: string;
    try {
      markdown = readFileSync(resolve(process.cwd(), file), 'utf8');
    } catch {
      problems.push(`${file}: register file is missing.`);
      continue;
    }
    for (const problem of checkRegister(markdown)) problems.push(`${file}: ${problem}`);
  }
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
  console.log(`✓ acceptance registers hold (${REGISTER_FILES.join(', ')}).`);
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(resolve(entry)).href) main();
