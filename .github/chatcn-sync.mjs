// Temporary chatcn registry sync (the sandbox cannot reach chatcn.dev directly,
// and Actions artifacts live on a blocked host — so this script runs in Actions
// and commits the installed files to the branch). Removed after installation.
//
// It emulates `npx shadcn@latest add https://chatcn.dev/r/chatbot.json` plus the
// rest of the free registry: computes the chatbot transitive closure, installs
// every non-Pro item whose npm dependencies stay within the allowed set, stages
// alternate themes, and reports anything it had to skip.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";

const ROOT = process.cwd();
const BASE = "https://chatcn.dev/r";

function bail(stage, err) {
  try {
    writeFileSync(join(ROOT, "chatcn-sync-report.json"), JSON.stringify({ stage, error: String((err && err.stack) || err) }, null, 2));
  } catch { /* nothing to do */ }
  console.error(stage, err);
  process.exit(1);
}
process.on("uncaughtException", (e) => bail("uncaught", e));
process.on("unhandledRejection", (e) => bail("unhandled", e));

// All registry item names (from registry.directory metadata snapshot).
const NAMES = ["agent-card","agent-lanes","agent-notification","agent-ops","ai-pricing","ai-product-hero","ansi-output","api-key-input","app-builder","app-mode-switcher","approval-inbox","approval-mode","artifact","artifact-panel","artifact-versions","aspect-ratio-picker","attach-bloom","attachment","audio-player","audio-visualizer","auto-title","background-run","branch-navigator","button","calculator-widget","canvas","car-display","card-carousel","changed-files","character-counter","chart","chat-header","chat-layout","chat-search","chat-sidebar","chatbot","chatcn-ag-ui","chatcn-ai-sdk","chatcn-ansi","chatcn-assistant-ui","chatcn-diff","chatcn-event-card","chatcn-export","chatcn-fixtures","chatcn-frames","chatcn-genui","chatcn-highlighter","chatcn-icons","chatcn-keyboard","chatcn-langgraph","chatcn-micro","chatcn-mock-transport","chatcn-partial-json","chatcn-prompt-template","chatcn-rich-input","chatcn-stream","chatcn-theme","chatcn-types","checkpoint","chip-reorder","citation","code-block","coding-agent","command-palette","commit-card","comparison-table","composer-mobile","computer-view","confirmation-card","connectors","contact-card","context-chips","context-meter","control-glow","conversation","conversation-divider","cooldown-ring","copy-button","copy-flight","cost-display","custom-instructions","data-table","deploy-status","dialog","dictation-button","diff-viewer","dither-upload","document-viewer","done-bell","drop-zone","effort-dial","empty-state","environment-variables","erase-wipe","eval-results","event-card","export-menu","faq","file-card","file-tree","flight-card","focus-accordion","follow-ups","form-widget","generation-settings","generation-stats","handoff","home-widgets","image","image-compare","image-edit-region","image-generation","image-grid","image-loader","inbox-frame","inline-chip","inline-code","inline-suggestion","issue-thread","json-viewer","jsx-preview","kbd","kbd-press","keyboard","keyboard-shortcuts","knowledge-base","link-preview","lock-grant","map-placeholder","markdown","math","mcp-app-frame","media-gallery","meeting-grid","memory-chip","memory-manager","mention-menu","menu","mermaid","message","message-actions","message-delete","message-edit","message-error","message-feedback","message-parts","message-skeleton","mic-selector","mode-switcher","model-coin","model-parameters","model-picker","model-status","notebook-cell","number-scrub","odometer-pager","onboarding","open-in-chat","order-summary","package-info","permission-mode","phone-keyboard","pin-drop","plain-screen","plan","popover","preview-toolbar","product-card","project-switcher","prompt-input","prompt-template","pull-refresh","pull-request-card","questionnaire","queued-messages","quick-replies","quote-reply","rate-limit-banner","read-aloud","reasoning","reasoning-effort","receipt-chat","reconnect-strip","research-agent","research-progress","research-report","resizable","response-compare","retrieved-chunks","retry-spin","rich-prompt-input","rubber-tabs","run-check","run-inbox","run-status","safety-notice","sandbox","schema-display","scroll-to-bottom","search-page","search-results","seed-dice","selection-toolbar","send-button","send-morph","settings-panel","share-dialog","share-fold","shimmer-text","site-widget","slash-menu","snippet","source-document","sources","spinner","sql-result","stack-trace","stat-card","step-timer","streaming-caret","streaming-text","stretch-switch","style-picker","subagent","suggestion-fly","suggestions","swipe-reply","system-notice","system-prompt-editor","table","takeover-banner","task","temporary-chat","terminal","test-results","text-thread","theme-clay","theme-cobalt","theme-contrast","theme-forest","theme-lagoon","theme-olive","theme-plum","theme-sand","theme-slate","thinking-indicator","thread-list","thread-summary","thumbs-pour","ticker-card","timeline-widget","todo-list","tool-bash","tool-browser","tool-call","tool-code-exec","tool-fallback","tool-file-edit","tool-file-read","tool-file-write","tool-image-gen","tool-mcp","tool-memory","tool-search-code","tool-toggle","tool-web-fetch","tool-web-search","tooltip","touch-playback","trace","trace-group","transcript","upload-queue","usage-meter","use-chatcn-ag-ui","use-chatcn-announce","use-chatcn-audio-level","use-chatcn-auto-height","use-chatcn-auto-resize","use-chatcn-cadence","use-chatcn-canvas-selection","use-chatcn-canvas-suggestions","use-chatcn-chat","use-chatcn-dictation","use-chatcn-diff-review","use-chatcn-elapsed","use-chatcn-file-drop","use-chatcn-genui-mcp-app","use-chatcn-genui-spec","use-chatcn-highlight","use-chatcn-hotkeys","use-chatcn-ime-submit","use-chatcn-langgraph","use-chatcn-media-eta","use-chatcn-media-mask","use-chatcn-mention-trigger","use-chatcn-middle-truncate","use-chatcn-plan-reorder","use-chatcn-read-aloud","use-chatcn-research-toc","use-chatcn-run-notification","use-chatcn-run-replay","use-chatcn-settings-countdown","use-chatcn-settings-undo","use-chatcn-shell-fuzzy","use-chatcn-shell-keyboard","use-chatcn-shell-layout","use-chatcn-shell-media","use-chatcn-stick-to-bottom","use-chatcn-stream","use-chatcn-terminal-follow","use-chatcn-tree-navigation","use-chatcn-voice-canvas","use-chatcn-voice-devices","use-chatcn-voice-mock","use-chatcn-voice-simulator","video-generation","voice-controls","voice-orb","voice-picker","voice-session","voice-type","waveform","weather-card","web-preview","workflow"];

// npm dependencies the project is allowed to take on.
const ALLOWED_NPM = new Set([
  "streamdown",
  "@base-ui/react",
  "katex",
  "mermaid",
  "shiki",
  "clsx",
  "tailwind-merge",
]);

// Imports that only exist in other people's apps — items using them are skipped.
const LOCAL_OK = /^@\/(components\/ui\/chatcn|hooks\/use-chatcn|lib\/chatcn|lib\/utils)/;
const BARE_OK = new Set(["react", "react-dom", ...ALLOWED_NPM]);
function depName(d) { const i = d.indexOf("@", d.startsWith("@") ? 1 : 0); return i === -1 ? d : d.slice(0, i); }
function foreignImports(src) {
  const bad = [];
  for (const m of src.matchAll(/from\s+["']([^"']+)["']/g)) {
    const s = m[1];
    if (s.startsWith(".") || s.startsWith("node:")) continue;
    if (s.startsWith("@/")) { if (!LOCAL_OK.test(s)) bad.push(s); continue; }
    const pkg = s.startsWith("@") ? s.split("/").slice(0, 2).join("/") : s.split("/")[0];
    if (!BARE_OK.has(pkg)) bad.push(s);
  }
  return bad;
}

async function get(url) {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

async function mapBatched(values, fn, size = 16) {
  const out = [];
  for (let i = 0; i < values.length; i += size) {
    out.push(...(await Promise.all(values.slice(i, i + size).map(fn))));
  }
  return out;
}

// ---------------------------------------------------------------- fetch items
console.log(`fetching ${NAMES.length} items (top-level + base variant)...`);
const topResults = await mapBatched(NAMES, async (n) => {
  try { return [n, await get(`${BASE}/${n}.json`)]; } catch { return [n, null]; }
});
const baseResults = await mapBatched(NAMES, async (n) => {
  try { return [n, await get(`${BASE}/base/${n}.json`)]; } catch { return [n, null]; }
});
const top = new Map(topResults.filter(([, v]) => v));
const base = new Map(baseResults.filter(([, v]) => v));
// Prefer the base-ui flavor (what the chatbot's registryDependencies point at),
// fall back to top-level; blocks/themes only exist top-level.
const items = new Map([...top, ...base]);
for (const [n, v] of top) if (n === "chatbot" || n.startsWith("theme-") || n === "chatcn-theme") items.set(n, v);
console.log(`fetched ${items.size}/${NAMES.length} items (top ${top.size}, base ${base.size})`);

let proSet = new Set();
try {
  const idx = await get(`${BASE}/registry.json`);
  proSet = new Set((idx.items ?? []).filter((i) => i.pro).map((i) => i.name));
  console.log(`index: ${idx.items?.length ?? 0} items, ${proSet.size} pro`);
} catch (e) {
  console.log("index unavailable:", e.message);
}

// ------------------------------------------------------------------- closure
function resolveDep(dep) {
  if (dep === "utils") return null;
  const m = dep.match(/\/r\/(?:base\/)?([a-z0-9-]+)\.json$/);
  if (!m) return null;
  return items.get(m[1]) ?? null;
}

function closure(roots) {
  const seen = new Map(); // name -> item
  const npm = new Set();
  const unresolved = [];
  const queue = [...roots];
  while (queue.length) {
    const name = queue.shift();
    if (seen.has(name)) continue;
    const item = items.get(name);
    if (!item) { unresolved.push(name); continue; }
    seen.set(name, item);
    for (const d of item.dependencies ?? []) npm.add(d);
    for (const d of item.registryDependencies ?? []) {
      const it = resolveDep(d);
      if (it) queue.push(it.name);
      else if (d !== "utils") unresolved.push(d);
    }
  }
  return { items: seen, npm, unresolved };
}

const main = closure(["chatbot"]);
console.log(`chatbot closure: ${main.items.size} items, npm: ${[...main.npm].join(", ") || "(none)"}`);
if (main.unresolved.length) console.log("UNRESOLVED in main closure:", main.unresolved.join(", "));
const fatalDeps = [...main.npm].filter((d) => !ALLOWED_NPM.has(depName(d)));
if (fatalDeps.length) {
  console.error(`FATAL: main closure needs disallowed npm deps: ${fatalDeps.join(", ")}`);
  writeFileSync(join(ROOT, "chatcn-sync-report.json"), JSON.stringify({ stage: "fatal-npm", closure: main.items.size, fatalDeps, npm: [...main.npm] }, null, 2));
  process.exit(1);
}

// Install set: the closure + every free item whose own closure stays inside
// ALLOWED_NPM and whose source only imports local/allowed modules.
const all = new Map(main.items);
const skipped = { pro: [], npm: [], imports: [], unresolved: [] };
const candidates = NAMES.filter((n) => !all.has(n));
const extraResults = await mapBatched(candidates, async (n) => {
  if (proSet.has(n)) return [n, "pro", null];
  const item = items.get(n);
  if (!item) return [n, "missing", null];
  if (item.type === "registry:theme") return [n, "theme", null]; // themes staged separately
  const c = closure([n]);
  if (c.unresolved.length) return [n, "unresolved", c.unresolved.join(",")];
  for (const d of c.npm) if (!ALLOWED_NPM.has(depName(d))) return [n, `npm:${d}`, null];
  // foreign import scan (only when content exists)
  for (const f of item.files ?? []) {
    if (!f.content) continue;
    const bad = foreignImports(f.content);
    if (bad.length) return [n, "imports", bad[0]];
  }
  return [n, "ok", c];
}, 8);

for (const [n, verdict, detail] of extraResults) {
  if (verdict === "ok") {
    for (const [k, v] of detail.items) if (!all.has(k)) all.set(k, v);
  } else if (verdict === "theme") {
    // staged below
  } else if (verdict === "missing") {
    // not fatal: some names may be index-only
  } else {
    skipped[verdict.startsWith("npm:") ? "npm" : verdict === "pro" ? "pro" : verdict === "imports" ? "imports" : "unresolved"]
      .push(detail ? `${n} (${detail})` : n);
  }
}
console.log(`install set: ${all.size} items`);
console.log(`skipped pro: ${skipped.pro.length} | npm: ${skipped.npm.length} | imports: ${skipped.imports.length} | unresolved: ${skipped.unresolved.length}`);
if (skipped.npm.length) console.log("  npm-skipped:", skipped.npm.join(", "));
if (skipped.imports.length) console.log("  import-skipped:", skipped.imports.join(", "));
if (skipped.unresolved.length) console.log("  unresolved-skipped:", skipped.unresolved.join(", "));

// ------------------------------------------------------------------- writing
function targetPath(target) {
  if (target.startsWith("@ui/chatcn/")) return join("src/components/ui/chatcn/", target.slice("@ui/chatcn/".length));
  if (target.startsWith("@components/")) return join("src/components/", target.slice("@components/".length));
  if (target.startsWith("@hooks/")) return join("src/hooks/", target.slice("@hooks/".length));
  if (target.startsWith("@lib/")) return join("src/lib/", target.slice("@lib/".length));
  if (target.startsWith("@styles/")) return join("src/styles/", target.slice("@styles/".length));
  return null;
}

let written = 0;
const skippedFiles = [];
const npmUnion = new Set(main.npm);
for (const [name, item] of all) {
  for (const d of item.dependencies ?? []) npmUnion.add(d);
  for (const f of item.files ?? []) {
    if (f.path.endsWith("index.css")) { skippedFiles.push(`${name}: index.css`); continue; }
    if (typeof f.content !== "string") { skippedFiles.push(`${name}: ${f.path} (no content)`); continue; }
    const rel = targetPath(f.target ?? "");
    if (!rel) { skippedFiles.push(`${name}: ${f.path} (target ${f.target})`); continue; }
    const abs = join(ROOT, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, f.content);
    written++;
  }
}
console.log(`wrote ${written} files; skipped ${skippedFiles.length}: ${skippedFiles.slice(0, 10).join(" | ")}`);

// Alternate themes -> src/styles/chatcn-themes/ (not imported by default;
// the active theme lives in src/index.css).
let themes = 0;
for (const n of NAMES.filter((x) => x.startsWith("theme-"))) {
  const item = items.get(n);
  const css = item?.themes?.[0]?.css;
  if (!css) continue;
  const abs = join(ROOT, "src/styles/chatcn-themes", `${n}.css`);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, `/* chatcn alternate theme: ${n} (from chatcn.dev/r) */\n${css}`);
  themes++;
}
console.log(`staged ${themes} alternate themes`);

// ------------------------------------------------------------------- report
const report = {
  fetched: items.size,
  closure: main.items.size,
  installSet: all.size,
  written,
  themes,
  npmUnion: [...npmUnion].sort(),
  skippedFiles,
  skipped,
};
writeFileSync(join(ROOT, "chatcn-sync-report.json"), JSON.stringify(report, null, 2));
console.log("npm union:", report.npmUnion.join(", "));
console.log("DONE");
