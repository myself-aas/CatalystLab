import { describe, expect, it } from 'vitest';
import { findCssLiterals, findTsLiterals, isExempt, isTokenDeclaration } from '../../../scripts/check-raw-color-literals.mjs';

const hash = '#';
const hex = (value: string) => `${hash}${value}`;

describe('raw color ratchet', () => {
  it('preserves the TypeScript hex guard without treating issue IDs as colors', () => {
    expect(findTsLiterals(`const colors = ["${hex('abc')}", "${hex('ABCDEF')}", "${hex('12345678')}"]; const issue = "${hex('4821')}"; const entity = "&${hex('fff')};";`)).toEqual([hex('abc'), hex('ABCDEF'), hex('12345678')]);
  });

  it('exempts semantic token definitions but not Material overrides or arbitrary custom properties', () => {
    const css = `:root {
      --color-surface: ${hex('fff')};
      --app-foreground: rgb(1 2 3);
      --chart-accent: hsl(20 40% 50%);
      --landing-ink: ${hex('20231f')};
      --workspace-muted: ${hex('9aa4bd')};
      --capability-accent: red;
      --chatcn-bg: oklch(1 0 0);
      --md-sys-color-primary: ${hex('abc')};
      --custom: white;
    }`;
    expect(findCssLiterals(css)).toEqual([hex('abc'), 'white']);
    expect(isTokenDeclaration('--color-bench')).toBe(true);
    expect(isTokenDeclaration('--md-sys-color-primary')).toBe(false);
  });

  it('counts raw hex, functional and named colors in authored declarations', () => {
    const css = `.example {
      color: ${hex('abc')};
      background: linear-gradient(${hex('abcd')}, ${hex('abcdef')}, ${hex('12345678')});
      border-color: rgb(1 2 3);
      outline-color: rgba(1, 2, 3, .5);
      box-shadow: 0 0 hsl(20 30% 40%), 0 0 hsla(20, 30%, 40%, .5);
      fill: oklch(0.5 0.2 25);
      stroke: color(display-p3 1 0 0);
      accent-color: rebeccapurple;
      caret-color: white;
    }`;
    expect(findCssLiterals(css)).toEqual([hex('abc'), hex('abcd'), hex('abcdef'), hex('12345678'), 'rgb', 'rgba', 'hsl', 'hsla', 'oklch', 'color', 'rebeccapurple', 'white']);
  });

  it('ignores comments, selectors, strings, URLs and semantic color references', () => {
    const css = `/* color: ${hex('fff')}; */
      ${hex('abc')} { color: var(--color-red); background: color-mix(in srgb, var(--color-teal) 12%, transparent); }
      .example { color: currentColor; border-color: rgb(from var(--color-bench) r g b / .1); font-family: Arial Black; content: 'red ${hex('fff')}'; background: url('${hex('fff')}'); }`;
    expect(findCssLiterals(css)).toEqual([]);
  });

  it('exempts email and generated starter source but not authored UI CSS', () => {
    expect(isExempt('src/lib/emailService.ts')).toBe(true);
    expect(isExempt('/home/user/CatalystLab/src/pages/workspaceStarterTemplates.ts')).toBe(true);
    expect(isExempt('src\\pages\\workspaceStarterTemplates.ts')).toBe(true);
    expect(isExempt('src/types/example.d.ts')).toBe(true);
    expect(isExempt('src/pages/workspace.css')).toBe(false);
    expect(isExempt('apps/cloudflare-ai-chat/src/styles.css')).toBe(false);
  });
});
