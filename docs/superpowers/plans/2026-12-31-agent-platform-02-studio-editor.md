# Agent Platform 02: Studio Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Plan 01 read-only graph and outline editor into a direct-manipulation studio editor — interactive canvas with typed ports, tree/dependency/mind-map views, command palette, split panes and themes — while every edit still flows through the same `ManifestOp` values and every pointer action keeps a keyboard/non-drag path.

**Architecture:** `AgentManifest` remains the only source of truth (roadmap D3). Canvas, tree, dependency and mind-map views are projections of the manifest plus transient UI state (selection, viewport, snap, active view); they never keep a second editable copy. All structural edits dispatch `ManifestOp`s through `useAgentDraft`, so undo/redo, autosave, conflict handling and publish checks behave identically in every view. Node `position` is the one presentation field stored in the manifest (templates already carry it, and the publish diff intentionally ignores positions); grouping in this plan is view-only because schema v1 has no group field and Plan 02 makes no schema change.

**Tech Stack:** TypeScript 6, React 19, Vitest 5, Playwright with axe-core, existing chatcn `Workflow`/`CommandPalette`/`Resizable` components. No new dependencies.

**Spec:** `docs/CatalystLab Technical Specification.md` §3 (builder/design system), §8 (WCAG rows for canvas), §9 FA-04/FA-21/FA-22 (partially). Scope split and decisions D1–D7: `docs/superpowers/plans/2026-12-31-agent-platform-roadmap.md`.

**Depends on:** Plan 01 exit gate (create from template → edit → publish → simulate → approve passes in a browser, tenant isolation green), met and merged before this plan was initiated.

**Exit gate:** Every canvas action has a keyboard path; ≥ 50 fps at 100 nodes on the recorded reference laptop; 25, 100 and 500-node results published. Results measured anywhere else are published with their environment labelled and do not satisfy the reference-laptop criterion.

## Global Constraints

- One canonical `AgentManifest`. Canvas/tree/dependency/mind-map edits emit only existing `ManifestOp` values via `useAgentDraft.dispatch`; no view keeps private edit state that can diverge from the draft.
- Transient UI state (selection, viewport pan/zoom, snap toggle, active view, theme preference) never enters the manifest, autosave storage or API payloads. Node `position` is manifest data, but the publish diff ignores positions by design.
- No schema change and no migration in Plan 02. If direct editing proves to need grouped nodes as data, that is a separate ADR and schema-version decision, not a silent extension.
- `AGENT_STUDIO_ENABLED` must equal `1` for the feature to exist. The default is off. Runs stay labelled `Simulation`; tools stay `mode: 'mock'`. Plan 02 adds no live model, live tools or prompt-to-agent creation (streamed conversational editing is Plan 03), so FA-04 cannot fully close here.
- Derive ownership only from the verified token. A resource in another workspace answers 404, never 403.
- Every pointer manipulation (drag node, drag port, pan, reorder) has a single-pointer cancellation path (Escape restores the pre-drag state; nothing dispatches until drop/commit) and a keyboard/non-drag alternative. The Plan 01 outline editor remains that required alternative and is not removed.
- Controls are at least 44×44 px where practical and never under 24×24 px (port handles included). Layouts work at 320 px. Motion respects `prefers-reduced-motion`; forced-colors mode keeps visible focus and selection.
- Raw colors belong only in token definitions (`npm run check:colors`). Theme work maps existing semantic tokens; it does not introduce feature-level color literals.
- New modules shared by browser and server go in `src/agents/` and import nothing from Node, `server/` or React. Studio projections live in `src/pages/studio/` and stay pure functions of the manifest.
- Server test files start with `// @vitest-environment node`.
- Work on a branch, not `main`. Prefix commit messages with `feat(agents):`, `test:` or `docs:`.

## Review Focus

1. A canvas drag, port connection or mind-map reorder dispatches an invalid op (into trigger, reused port, self-edge): the draft is unchanged and `draft.error` explains why.
2. A node is dragged and the tab crashes or autosave conflicts mid-drag: the manifest in storage is always a whole op result, never a half-dragged position stream (positions dispatch once, on drop).
3. A 500-node manifest with a cycle: every projection terminates, marks the repeated/cyclic occurrence, and does not recurse infinitely.
4. Keyboard-only user performs add/connect/move/delete/publish/run without a pointer, including while the canvas is the focused surface; focus is never lost when a node is removed.
5. Theme switch changes tokens only: text/background contrast still passes the browser audit in both effective themes, and forced-colors/reduced-motion journeys still pass.

## File Structure

| File | Responsibility |
| --- | --- |
| `docs/architecture/studio-theme-decision.md` | Theme decision record required by roadmap conflict 5 (Task 1) |
| `src/pages/studio/studioProjections.ts` | Pure manifest → tree/dependency/mind-map projections (Task 2) |
| `src/pages/studio/GraphView.tsx` | Canvas surface: run-status mapping (Plan 01), persisted positions, interactive viewport (Task 3); direct editing in Tasks 4–5 |
| `src/pages/studio/StudioCanvas.tsx` | Created in Task 4/5 if port handles, node dragging or a minimap cannot be added cleanly to the chatcn `Workflow` shell |
| `src/pages/studio/{TreeView,DependencyView,MindMapView}.tsx` or `StudioViews.tsx` | Non-canvas synchronized views consuming the Task 2 projections (Task 6) |
| `src/pages/studio/AgentEditor.tsx` | View switching, split panes, toolbar, command palette host (Tasks 6–8) |
| `src/pages/studio/studio.css` | Studio tokens/classes for canvas, views, panes, themes (Tasks 3–8) |
| `scripts/studio-browser-checks.ts` | Pointer/keyboard/forced-colors journeys extended per task |
| `docs/quality/studio-performance.md` | 25/100/500-node results with environments (Task 9) |

---

### Task 1: Theme decision record

**Files:**
- Create: `docs/architecture/studio-theme-decision.md`
- Modify: `docs/superpowers/plans/2026-12-31-agent-platform-roadmap.md` (conflict 5 pointer)

**Interfaces:**
- Produces: the theme contract Task 8 implements — modes, default, storage key, scope (Studio-local vs app-global), token mapping for light/dark, and what stays unchanged (workspace bench, forced colors, reduced motion).

Context the record must address: spec §3 asks for light/dark/system themes; the app today is a light paper dashboard with a dark bench workspace (`src/index.css`, `DESIGN.md`); chatcn tokens already have a `.dark` set while the product tokens do not switch globally. The decision is recorded before any theme code, per roadmap conflict 5.

- [ ] **Step 1:** Audit current token surfaces (`:root` product tokens, bench tokens, chatcn `:root`/`.dark`) and write down which pairs already satisfy contrast on their intended surfaces.
- [ ] **Step 2:** Decide: modes, default, persistence, scope, and how the effective theme reaches the studio root and the chatcn graph.
- [ ] **Step 3:** Record rejected alternatives (global app theme switch in Plan 02; new raw colors in feature CSS) and the consequences for FA-22 evidence.
- [ ] **Step 4:** Commit `docs: record the studio theme decision for Plan 02`.

### Task 2: Studio projections (tree, dependencies, mind map)

**Files:**
- Create: `src/pages/studio/studioProjections.ts`
- Test: `src/tests/unit/studioProjections.test.ts`

**Interfaces:**
- Consumes: `AgentManifest`, `AgentNode`, `NODE_PORTS` from `src/agents/manifest.ts`.
- Produces:
  - `treeRows(manifest): StudioTreeRow[]` — pre-order rows `{ node, depth, parentId, edgeId, viaPort, repeated, cyclic }` from the trigger, following edges in manifest order. A row whose node was already emitted is flagged `repeated` (and `cyclic` when the target is an ancestor on the current path) and is not recursed into. Unreachable nodes are appended at depth 0 in manifest order.
  - `dependencyMap(manifest): Map<string, StudioDependencies>` and `dependenciesFor(manifest, nodeId)` — upstream/downstream `{ nodeId, label, viaPort, edgeId }` lists in edge order.
  - `mindMapBranches(manifest): { center: { title, subtitle }, branches: { id, title, viaPort, nodeIds }[] }` — center is the agent/trigger; branches are the trigger's direct successors with their reachable node ids, plus an `Unconnected` branch for unreachable nodes.

Behavior:

- All traversals are iterative and safe on a 500-node manifest and on cyclic graphs (roadmap exit gate measures 500 nodes).
- Projections are pure: no React, no DOM, no mutation of the manifest; identical input produces identical output order.
- Unknown/dangling edge endpoints never throw; they surface as the ids the manifest contains (issues themselves remain `checkManifest`'s job).

- [ ] **Step 1: Write failing tests:** support-template tree order/depths/branch ports (`approved`/`rejected`); a back-edge produces one `cyclic` repeated row and terminates; a diamond emits the shared node once expanded and once `repeated`; an unreachable node lands in `Unconnected`; dependencies of the approval node list the draft upstream and both branch targets downstream; a 500-node chain projects without stack overflow.
- [ ] **Step 2:** Run the test file. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the three projections.
- [ ] **Step 4:** Run the test and `npm run check:colors`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(agents): add studio tree/dependency/mind-map projections`.

### Task 3: Interactive canvas viewport with persisted positions

**Files:**
- Modify: `src/pages/studio/GraphView.tsx`, `src/pages/studio/studio.css`
- Test: `src/tests/unit/agentRunPanel.test.tsx`

**Interfaces:**
- Consumes: chatcn `Workflow` (`interactive` viewport: pan, Ctrl/Cmd-wheel and pinch zoom, zoom controls), `AgentNode.position`.
- Produces: `toWorkflowGraph` carries a node's `position` into `WorkflowNode.x/y` when present (nodes without one keep auto-layout); `GraphView` renders the interactive viewport. Selection and run-status mapping are unchanged.

- [ ] **Step 1: Write failing tests:** `toWorkflowGraph` maps template positions to `x/y` and omits them for unpositioned nodes; the rendered graph exposes zoom in/out and fit controls; selecting a canvas node still selects its outline row.
- [ ] **Step 2:** Run the test file. Expected: FAIL (positions dropped, no zoom controls).
- [ ] **Step 3: Implement:** pass positions through, enable `interactive`, and update the panel note so it no longer calls the canvas read-only-only (direct editing is Tasks 4–5; selection is already shared).
- [ ] **Step 4:** Run the test file plus `npm run build && npm run check:bundle`. Expected: PASS, `studio` at or under 90 kB gzip.
- [ ] **Step 5: Commit** `feat(agents): interactive studio canvas viewport with persisted positions`.

### Task 4: Direct canvas node movement (drag, snap, keyboard)

**Files:**
- Create or modify: `src/pages/studio/StudioCanvas.tsx` (preferred if the chatcn node shell cannot host drag safely) or `src/pages/studio/GraphView.tsx`
- Modify: `src/pages/studio/AgentEditor.tsx`, `src/pages/studio/studio.css`
- Test: `src/tests/unit/agentEditor.test.tsx`, extend `scripts/studio-browser-checks.ts`

**Interfaces:**
- Consumes: `ManifestOp` `moveNode`, `useAgentDraft.dispatch`, Task 3 viewport.
- Produces: pointer/touch/pen node dragging that dispatches exactly one `moveNode` on drop (never during the drag), an 8 px snap toggle (default on), and keyboard movement of the selected/focused node (`Alt`+arrows by the snap step, `Shift` for 1 px) announced in a `role="status"` region.

- [ ] **Step 1: Write failing tests:** dragging a node dispatches one `moveNode` with snapped coordinates on drop and none before; Escape mid-drag leaves the manifest unchanged; `Alt`+ArrowDown moves the selected node by one snap step with no pointer involved; a node without a stored position gets one on first move and the canvas stops auto-placing it.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement** with Pointer Events (single-pointer), pointer capture, and the outline as the unchanged non-drag alternative. Decide the `Workflow`-extension vs `StudioCanvas` question here and record it in the PR/commit body.
- [ ] **Step 4:** Run unit tests, `npm run audit:studio`, and the browser audit. Expected: PASS at 1440/390/320 widths.
- [ ] **Step 5: Commit** `feat(agents): drag nodes on the studio canvas`.

### Task 5: Typed-port connections on the canvas

**Files:**
- Modify: `src/pages/studio/StudioCanvas.tsx` or `GraphView.tsx`, `src/pages/studio/studio.css`
- Test: `src/tests/unit/agentEditor.test.tsx`, extend `scripts/studio-browser-checks.ts`

**Interfaces:**
- Consumes: `NODE_PORTS` (the typed ports), `ManifestOp` `connect`/`disconnect`, `newNodeId`-style free edge ids.
- Produces: labeled output-port handles per node; dragging from a port to a target node dispatches `connect` once on drop; invalid targets (trigger, self, unknown port, reused non-parallel port) surface `draft.error` with the manifest untouched. Disconnect stays available from the outline/inspector edge list.

- [ ] **Step 1: Write failing tests:** dragging the approval node's `rejected` port onto an output node creates that edge (and only that port's edge); dropping on the trigger or on the node itself changes nothing and shows the op error; the same connection made from the keyboard outline flow still works and both surfaces agree afterwards.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.** Port handles are real buttons ≥ 24×24 px with accessible names (`Connect from “<label>” <port> port`); the keyboard path for this action is the outline's Connect flow, which the canvas note names explicitly.
- [ ] **Step 4:** Run unit tests and `npm run audit:studio` (pointer + keyboard-only + forced-colors journeys). Expected: PASS.
- [ ] **Step 5: Commit** `feat(agents): connect typed ports on the studio canvas`.

### Task 6: Tree, dependency and mind-map views

**Files:**
- Create: `src/pages/studio/StudioViews.tsx` (or split per view)
- Modify: `src/pages/studio/AgentEditor.tsx`, `src/pages/studio/studio.css`
- Test: `src/tests/unit/agentEditor.test.tsx`

**Interfaces:**
- Consumes: Task 2 projections, shared `draft.selectedId`/`draft.select`, `KIND_LABELS`.
- Produces: a view switcher (Canvas / Outline / Tree / Dependencies / Mind map) where every view selects the same node; tree rows indent by depth and name branch ports; the dependency view lists upstream/downstream for the selected node with buttons that select them; the mind map renders center + branches as nested lists with buttons. Views are read/select surfaces in this task — edits keep flowing through outline/canvas ops.

- [ ] **Step 1: Write failing tests:** switching views keeps the selected node selected everywhere; the tree shows the approval branches indented under their port names; selecting a downstream dependency selects that node in the outline; the mind map's center is the agent name and its `Unconnected` branch lists an unreachable node.
- [ ] **Step 2:** Run the test. Expected: FAIL.
- [ ] **Step 3: Implement** the switcher and views; at ≤ 900 px the views join the existing tab pattern instead of stacking.
- [ ] **Step 4:** Run the test and the frontend browser audit (axe + overflow at 1440/768/390/320). Expected: PASS.
- [ ] **Step 5: Commit** `feat(agents): add tree, dependency and mind-map studio views`.

### Task 7: Command palette, split panes, grouping surface, minimap

**Files:**
- Modify: `src/pages/studio/AgentEditor.tsx`, `src/pages/studio/StudioCanvas.tsx` or `GraphView.tsx`, `src/pages/studio/studio.css`
- Test: `src/tests/unit/agentEditor.test.tsx`

**Interfaces:**
- Consumes: chatcn `CommandPalette` and `Resizable` (already vendored), Tasks 3–6.
- Produces: a keyboard-invoked command palette (add step by kind, switch view, undo/redo, publish, start run) that dispatches the same ops/actions as the toolbar; resizable split between canvas/views and inspector; visual grouping of canvas nodes by branch/kind (view-only, no manifest field); a minimap whose click/drag recenters the viewport.

- [ ] **Step 1: Write failing tests:** opening the palette by keyboard and choosing “Add model step” adds and selects the node; choosing a view command switches surfaces with focus managed; resizing panes does not change the saved manifest; the minimap reflects node count and recenters the canvas on activation.
- [ ] **Step 2:** Run the test. Expected: FAIL.
- [ ] **Step 3: Implement.** Palette commands that need a selected node say so when there is none instead of no-oping silently.
- [ ] **Step 4:** Run the test, `npm run build && npm run check:bundle`. Expected: PASS within the studio ceiling; if the palette/panes push it over, lazy-load the canvas views before touching budgets.
- [ ] **Step 5: Commit** `feat(agents): studio command palette, split panes and minimap`.

### Task 8: Studio themes (per the Task 1 record)

**Files:**
- Modify: `src/index.css` (token definitions only), `src/pages/studio/AgentEditor.tsx`, `src/pages/studio/studio.css`
- Test: `src/tests/unit/agentEditor.test.tsx`, `scripts/frontend-browser-audit.mjs` states

**Interfaces:**
- Consumes: `docs/architecture/studio-theme-decision.md`.
- Produces: the recorded modes/default/persistence implemented Studio-locally; the chatcn graph receives the matching dark token set when the effective theme is dark; system mode follows `prefers-color-scheme` live.

- [ ] **Step 1: Write failing tests:** choosing Dark persists and applies `data-studio-theme="dark"` (and the chatcn dark class on the graph) without touching the saved manifest; System follows a mocked `prefers-color-scheme` change; reloading restores the choice.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement** using semantic token pairs only; run `npm run check:colors` (must stay 0/0).
- [ ] **Step 4:** Run the frontend browser audit in both effective themes (axe contrast gates). Expected: PASS; record measured ratios in the PR body.
- [ ] **Step 5: Commit** `feat(agents): light/dark/system studio themes`.

### Task 9: Performance evidence (25 / 100 / 500 nodes)

**Files:**
- Create: `scripts/studio-performance.ts`, `docs/quality/studio-performance.md`
- Modify: `scripts/studio-browser-checks.ts` (fixture generation), `docs/quality/performance-budget.md`

**Interfaces:**
- Produces: generated manifests at 25/100/500 nodes (chains and branch-heavy shapes, all positions set), a browser measurement of initial render, pan/zoom and drag responsiveness (frame times / fps), and a published table naming the machine, browser, Node version and build SHA for every row.

- [ ] **Step 1:** Generate the fixtures deterministically (seeded); assert `checkManifest` reports no structural issues other than any deliberately planted ones.
- [ ] **Step 2:** Measure in Chromium via the existing harness: cold render, 10 s pan/zoom script, and a node drag; record fps and long-task counts.
- [ ] **Step 3:** Publish `docs/quality/studio-performance.md`. The ≥ 50 fps @ 100 nodes exit criterion is marked met only by a run on the recorded reference laptop; sandbox numbers are labelled non-reference evidence.
- [ ] **Step 4:** If a size misses, optimize the hot path (memoized projections/layout, no per-frame manifest cloning beyond the single drop op) and re-measure before moving on.
- [ ] **Step 5: Commit** `test: publish studio canvas performance at 25/100/500 nodes`.

### Task 10: Browser evidence, registers and handover

**Files:**
- Modify: `scripts/studio-browser-checks.ts`, `scripts/frontend-browser-audit.mjs`, `docs/release/final-acceptance.md`, `docs/quality/wcag22-aa-matrix.md`, `docs/architecture/current-state.md`

**Interfaces:**
- Produces: extended pointer/keyboard-only/forced-colors/reduced-motion journeys covering canvas drag, port connect, view switching, palette and theme switch; register updates strictly from that evidence.

- [ ] **Step 1:** Extend the studio journey: create → drag a node → connect by port → switch tree/mind-map views → publish → run → approve, once by pointer and once keyboard-only.
- [ ] **Step 2:** Run `npm run ci`, `npm run audit:frontend:ci`, `npm run audit:studio`, `npm run check:colors`, `npm run check:acceptance`.
- [ ] **Step 3:** Update registers honestly: FA-04 stays Blocked until Plan 03 adds prompt-to-agent creation (Plan 02 covers graph editing/mind maps/tree); FA-21 stays Blocked without assistive-technology sessions; FA-22 stays Blocked without a human zoom pass. Canvas-specific WCAG rows (2.5.7 dragging alternatives, 2.5.8 target size, 2.1.1 keyboard) gain the executed evidence.
- [ ] **Step 4:** Write the handover in `docs/architecture/current-state.md`: commands/results, simulated-vs-real boundaries, open defects, blocked gates, rollback (flag off hides `/api/agents` and the studio entry point exactly as in Plan 01).
- [ ] **Step 5: Commit** `test: add Plan 02 studio browser evidence and handover`.
