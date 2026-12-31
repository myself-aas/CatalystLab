// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkRegister } from '../../../scripts/check-acceptance';

const row = (status: string, evidence = '', sha = '', date = '') =>
  `| ID | Requirement | Status | Owner | Evidence | Build SHA | Date |\n| --- | --- | --- | --- | --- | --- | --- |\n| A-1 | Example | ${status} | web | ${evidence} | ${sha} | ${date} |`;

describe('acceptance register gate', () => {
  it('refuses Pass without evidence, SHA and date', () => {
    expect(checkRegister(row('Pass'))).toEqual(['A-1: Pass needs evidence, build SHA and date.']);
    expect(checkRegister(row('Pass', '[run](https://example.com/1)', 'dc03ae2', '2026-12-31'))).toEqual([]);
  });

  it('requires a reason for Blocked and N/A', () => {
    expect(checkRegister(row('Blocked'))).toEqual(['A-1: Blocked needs a reason in Evidence.']);
    expect(checkRegister(row('N/A'))).toEqual(['A-1: N/A needs a reason in Evidence.']);
  });

  it('refuses an unknown status', () => {
    expect(checkRegister(row('Done'))).toEqual(['A-1: unknown status "Done".']);
  });

  it('lists every WCAG 2.2 A and AA criterion once', () => {
    // `\d+` (not the plan's `\d`): criteria 1.4.10–1.4.13 and 2.4.11 have a two-digit final component.
    const ids = [...readFileSync('docs/quality/wcag22-aa-matrix.md', 'utf8').matchAll(/^\| (\d+\.\d+\.\d+) \|/gm)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(55);
    expect(ids).toHaveLength(55);
    expect(ids).not.toContain('4.1.1');
  });
});
