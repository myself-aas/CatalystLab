#!/usr/bin/env node
/**
 * Raw color-literal ratchet for authored root and standalone UI sources.
 * New TypeScript/TSX color literals are blocked. CSS is frozen per file so a
 * migration can tighten each baseline without allowing another file to regress.
 * Email inline CSS and generated starter source stay self-contained.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import postcss from 'postcss';

const TS_BASELINE = 0;
// Authored CSS baselines: zero since the Sunny Beach token migration.
// All authored CSS is token-only (Sunny Beach palette migration, 2026-12-31):
// every baseline is zero and new literals fail the gate.
const CSS_BASELINES = {
  'apps/cloudflare-ai-chat/src/styles.css': 0,
  'src/index.css': 0,
  'src/pages/workspace-capabilities.css': 0,
  'src/pages/workspace-history.css': 0,
  'src/pages/workspace-prompt-composer.css': 0,
  'src/pages/workspace-prompt-proposal.css': 0,
  'src/pages/workspace.css': 0,
};
const EXEMPT = /(?:^|\/)src\/(?:lib\/emailService\.ts|pages\/workspaceStarterTemplates\.ts)$/;
const HEX = /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?![\w-])/gi;
const TS_HEX = /(?<!&)#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3})\b(?!:)/gi;
const FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi;
const TOKEN_PROPERTY = /^--(?:color|app|chart|landing|workspace|capability|chatcn)-[a-z][\w-]*$/i;
const COLOR_PROPERTY = /^(?:--|color$|background(?:-|$)|border(?:-|$)|outline(?:-|$)|box-shadow$|text-shadow$|fill$|stroke(?:-|$)|caret-color$|accent-color$|text-decoration(?:-color)?$|column-rule(?:-|$)|scrollbar-color$|mask(?:-image)?$|filter$|flood-color$|lighting-color$|stop-color$)|(?:^|-)color$/i;
const NAMED = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen').split(' '));
const IGNORED = /\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|url\(\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^)]*)\s*\)/gi;

const relative = (root, file) => path.relative(root, file).split(path.sep).join('/');

export function isExempt(file) {
  const normalized = file.replaceAll('\\', '/');
  return /\.d\.ts$/.test(normalized) || EXEMPT.test(normalized);
}

export function isTokenDeclaration(property) {
  return TOKEN_PROPERTY.test(property);
}

export function findTsLiterals(content) {
  return [...content.matchAll(TS_HEX)].map(([value]) => value);
}

export function findCssLiterals(content, filename = 'input.css') {
  const matches = [];
  const root = postcss.parse(content, { from: filename });
  root.walkDecls((declaration) => {
    if (isTokenDeclaration(declaration.prop)) return;
    const value = declaration.value.replace(IGNORED, (item) => ' '.repeat(item.length));
    matches.push(...[...value.matchAll(HEX)].map(([item]) => item));
    for (const match of value.matchAll(FUNCTION)) {
      const rest = value.slice(match.index + match[0].length);
      if (!/^\s*(?:from\s+)?var\(/i.test(rest)) matches.push(match[0].slice(0, -1));
    }
    if (COLOR_PROPERTY.test(declaration.prop) || /\bcolor-mix\(/i.test(value)) {
      const withoutVariables = value.replace(/--[a-z][\w-]*/gi, (item) => ' '.repeat(item.length));
      for (const match of withoutVariables.matchAll(/\b[a-z]+\b/gi)) {
        if (NAMED.has(match[0].toLowerCase())) matches.push(match[0]);
      }
    }
  });
  return matches;
}

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!['node_modules', 'dist', 'coverage', 'build'].includes(entry.name)) files.push(...walk(path.join(directory, entry.name)));
    } else if (/\.(?:tsx?|css)$/.test(entry.name)) {
      const file = path.join(directory, entry.name);
      if (!isExempt(file)) files.push(file);
    }
  }
  return files;
}

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const ts = new Map();
  const css = new Map();
  for (const file of [path.join(root, 'src'), path.join(root, 'apps/cloudflare-ai-chat/src')].flatMap(walk)) {
    const name = relative(root, file);
    const content = readFileSync(file, 'utf8');
    const isCss = file.endsWith('.css');
    const hits = isCss ? findCssLiterals(content, name) : findTsLiterals(content);
    if (hits.length || isCss) (isCss ? css : ts).set(name, hits.length);
  }
  const tsTotal = [...ts.values()].reduce((total, count) => total + count, 0);
  const cssTotal = [...css.values()].reduce((total, count) => total + count, 0);
  const cssBaseline = Object.values(CSS_BASELINES).reduce((total, count) => total + count, 0);
  const failures = [];
  if (tsTotal > TS_BASELINE) failures.push(`TypeScript/TSX: ${tsTotal} raw hex literals exceeds baseline ${TS_BASELINE}`);
  if (cssTotal > cssBaseline) failures.push(`Authored CSS: ${cssTotal} raw color literals exceeds baseline ${cssBaseline}`);
  for (const [file, count] of css) {
    if (count > (CSS_BASELINES[file] ?? 0)) failures.push(`${file}: ${count} raw color literals exceeds baseline ${CSS_BASELINES[file] ?? 0}`);
  }
  if (process.argv.includes('--report')) {
    for (const [scope, entries] of [['TypeScript/TSX', ts], ['Authored CSS', css]]) {
      if (entries.size) console.log(`\n${scope}:`);
      for (const [file, count] of [...entries].sort((a, b) => b[1] - a[1])) {
        console.log(`${String(count).padStart(5)}  ${file}${scope === 'Authored CSS' ? ` (baseline ${CSS_BASELINES[file] ?? 0})` : ''}`);
      }
    }
  }
  if (failures.length) {
    console.error(`✗ raw-color-literal ratchet failed:\n${failures.map((failure) => `  ${failure}`).join('\n')}\n  Use semantic tokens; run npm run check:colors -- --report for the file breakdown.`);
    return 1;
  }
  console.log(`✓ raw-color-literal ratchet passed: TypeScript/TSX ${tsTotal}/${TS_BASELINE}; authored CSS ${cssTotal}/${cssBaseline}`);
  if (cssTotal < cssBaseline) console.log('  CSS baseline can be tightened: update affected file counts in scripts/check-raw-color-literals.mjs.');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main());
