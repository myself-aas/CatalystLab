# Agent Platform 01: Foundation Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in user can create an agent from a template, edit it in an accessible outline, publish an immutable version, and run a durable simulation that stops for approval before any consequential action.

**Architecture:** One Zod-validated `AgentManifest` is the only source of truth, and every edit is a `ManifestOp`. Express routes under `/api/agents` store drafts, versions, runs and approvals in Neon, scoped by workspace membership. A resumable step engine runs manifests against a stub model and mock tools; its tool gateway enforces approval and idempotency.

**Tech Stack:** TypeScript 6, React 19, Express 5, Drizzle 0.45, Postgres (PGlite in tests), Zod 4, Vitest 5, Playwright with axe-core. No new dependencies.

**Spec:** `docs/CatalystLab Technical Specification.md`. Scope split and decisions D1 to D7: `docs/superpowers/plans/2026-12-31-agent-platform-roadmap.md`.

## Global Constraints

- "Do not delete user data." No migration alters or drops an existing table. `/lab` URLs and `/api/lab` responses stay unchanged.
- Every `server/db/*.sql` file must be safe to run repeatedly. `scripts/migrate-db.mjs` reruns all of them each time.
- Derive ownership only from the verified token. A resource in another workspace answers 404, never 403.
- "Never expose provider secrets in browser code or logs"; "authorize all tool calls server-side."
- "Distinguish mock, staging and production integrations." Every run surface shows the text `Simulation`; every tool here has `mode: 'mock'`.
- "Require explicit approval for bookings, purchases, refunds, infrastructure mutation and physical device actions."
- `AGENT_STUDIO_ENABLED` must equal `1` for the feature to exist. The default is off.
- "Never mark a checklist item passed without supporting evidence."
- Production CSP forbids inline scripts and styles. Raw colors belong only in token definitions (`npm run check:colors`).
- Controls are at least 44×44 px where practical and never under 24×24 px. Layouts work at 320 px. Motion respects `prefers-reduced-motion`.
- New modules shared by browser and server go in `src/agents/` and import nothing from Node, `server/` or React.
- Server test files start with `// @vitest-environment node`.
- Work on a branch, not `main`. Prefix commit messages with `feat(agents):`, `refactor:`, `test:` or `docs:`.

## Review Focus

1. Approve is double-clicked, or clicked after the run was cancelled or the approval expired: one booking at most, and the later request gets 409 (Task 10).
2. The server dies after a booking starts but before its result is saved: resuming fails the run with `outcome_unknown` and does not book again (Task 9).
3. A prompt uses `{{city}}` but nothing produced `city`: the run fails and names the key, and no tool receives a blank (Task 9).
4. User input or tool output contains `{{…}}` or HTML: it appears as literal text and is never expanded again or rendered as markup (Tasks 9 and 14).
5. The feature is switched off, or the session expires, while an editor has unsaved changes: the edits stay in the local draft and the error is shown (Task 11).

## File Structure

| File | Responsibility |
| --- | --- |
| `src/agents/manifest.ts` | Manifest types, Zod schema, `parseManifest` |
| `src/agents/toolCatalog.ts` | Browser-safe tool metadata |
| `src/agents/checkManifest.ts` | Graph and policy rules |
| `src/agents/ops.ts`, `src/agents/diff.ts` | Editing operations; reviewable changes |
| `src/agents/templates.ts` | Starter manifests |
| `src/agents/apiTypes.ts` | JSON shapes shared by API and UI |
| `server/core/requestGuards.ts` | Identity, origin and JSON checks shared by lab and agent routes |
| `server/db/004_agent_platform.sql`, `server/db/005_agent_runs.sql`, `server/db/agentSchema.ts` | Tables |
| `server/agents/{db,repository,routes,tools,models,template,runtime,runRepository}.ts` | Server modules |
| `src/pages/useRevisionedAutosave.ts` | Autosave logic extracted from the project hook |
| `src/pages/studio/*` | Studio pages, outline, inspector, graph, run panel, CSS |
| `src/tests/helpers/agentDb.ts` | PGlite database with all migrations applied |

---

### Task 1: Honest baseline and scope documents

**Files:**
- Modify: `src/library/templates.ts:66`, `.gitattributes`, `src/tests/unit/deployCli.test.ts`, `src/tests/unit/autoMergeGate.test.ts`, `AGENTS.md`, `PRODUCT.md`, `GLOSSARY.md`
- Create: `docs/architecture/current-state.md`
- Test: `src/tests/unit/templates.test.ts`

Failures measured on Windows, leaving out the three `phase1RoutingAudit` ones that came from the deleted `wrangler.jsonc`:

| Test | Cause |
| --- | --- |
| `gates.test.ts`, `templates.test.ts` | `loadTemplate` splits paths on `/` only |
| `publicRoutes.test.ts` (AdSense crawler) | `public/robots.txt` was checked out with CRLF |
| `deployCli.test.ts` (symlinks) | Windows denies `symlink` without the privilege |
| `autoMergeGate.test.ts` (merges a green PR) | `jq` is not installed |
| `controlPlaneDb.test.ts` (applies migrations) | Not known. `reset` exits non-zero after all 13 migrations report success |

- [ ] **Step 1: Check the working tree.** Run `git status --short`. Expected: `wrangler.jsonc` is not listed as deleted. If it is, stop and ask the owner before restoring it.
- [ ] **Step 2: Write the failing test** in `templates.test.ts`:

```ts
it('accepts a Windows directory path', () => {
  const directory = path.resolve('templates', 'static.blog.v1').replaceAll('/', '\\');
  const fs = { ...fsAdapter, read: (file: string) => fsAdapter.read(file.replaceAll('\\', '/')) };
  expect(loadTemplate(directory, fs).manifest.id).toBe('static.blog.v1');
});
```

`fsAdapter` is already defined at the top of the file. Import `loadTemplate` beside `loadTemplates`.

- [ ] **Step 3:** Run `npx vitest run src/tests/unit/templates.test.ts`. Expected: FAIL with "must match the directory name".
- [ ] **Step 4: Fix the causes.** Split on `/[\\/]/` in `loadTemplate`. Add `* text=auto eol=lf` as the first line of `.gitattributes`, then run `git checkout -- public/robots.txt`. Skip the symlink test with `it.skipIf` when a probe `symlinkSync` in a temp directory throws `EPERM`. Skip the auto-merge test when `jq --version` fails and `process.env.CI` is unset.
- [ ] **Step 5: Diagnose `controlPlaneDb`.** Print `result.status`, `result.signal` and `result.error` from the failing child process. If the cause is in this repository, fix it. If it is Wrangler on Windows, record it in Step 6 with the captured exit code and leave the test failing.
- [ ] **Step 6: Write `docs/architecture/current-state.md`** with: the command results from this task; a compatibility matrix (existing routes, APIs, tables and env keys, each marked unchanged or extended); the reuse list and gaps from the roadmap; and a rollback plan (unset `AGENT_STUDIO_ENABLED`, redeploy the previous build, leave the new tables in place). Add a line at the top of `docs/current-state.md` that points to it.
- [ ] **Step 7: Amend scope.** `AGENTS.md` rule 1 becomes: "Keep this repository focused on the coding workspace and the agent studio. Do not add unrelated commerce or editorial-publishing modules." Add the agent paths to its Architecture list. Update `PRODUCT.md` scope and add Agent, Manifest, Version, Run, Approval and Workspace to `GLOSSARY.md`.
- [ ] **Step 8: Verify.** Run `npm run ci`. Expected: exit 0, or only the `controlPlaneDb` failure recorded in Step 6.
- [ ] **Step 9: Commit** `test: make the baseline pass on Windows and record current state`.

### Task 2: Evidence registers with a gate

**Files:**
- Create: `docs/quality/performance-budget.md`, `docs/quality/load-test-plan.md`, `docs/quality/wcag22-aa-matrix.md`, `docs/release/final-acceptance.md`, `scripts/check-acceptance.ts`, `src/tests/unit/acceptanceRegister.test.ts`
- Modify: `package.json`

**Interfaces:**
- Produces: `checkRegister(markdown: string): string[]`, which returns one message per bad row. Script `npm run check:acceptance`.

Register tables use the columns `ID | Requirement | Status | Owner | Evidence | Build SHA | Date`. Status is one of `Not run`, `Pass`, `Fail`, `Blocked`, `N/A`.

- [ ] **Step 1: Write the failing test.**

```ts
const row = (status: string, evidence = '', sha = '', date = '') =>
  `| ID | Requirement | Status | Owner | Evidence | Build SHA | Date |\n| --- | --- | --- | --- | --- | --- | --- |\n| A-1 | Example | ${status} | web | ${evidence} | ${sha} | ${date} |`;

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
  const ids = [...readFileSync('docs/quality/wcag22-aa-matrix.md', 'utf8').matchAll(/^\| (\d\.\d\.\d+) \|/gm)].map((match) => match[1]);
  expect(new Set(ids).size).toBe(55);
  expect(ids).toHaveLength(55);
  expect(ids).not.toContain('4.1.1');
});
```

- [ ] **Step 2:** Run `npx vitest run src/tests/unit/acceptanceRegister.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `checkRegister` and a command-line entry that checks the WCAG and final-acceptance files, prints the messages and exits 1 if there are any. Add `"check:acceptance": "tsx scripts/check-acceptance.ts"` and insert it in `ci` after `check:colors`.
- [ ] **Step 4: Write the documents.** The WCAG register holds all 55 criteria from https://www.w3.org/TR/WCAG22/ (31 A, 24 AA). `final-acceptance.md` holds one row for each checkbox in spec §9, §12.3 and §17, plus the §10 decision table. `performance-budget.md` copies the ten §6 rows with an empty "Measured" column. `load-test-plan.md` copies the ten §7 scenarios with their pass conditions. Every status starts as `Not run`, except the gates the roadmap lists as needing a person, which are `Blocked` with that reason.
- [ ] **Step 5:** Run the test and `npm run check:acceptance`. Expected: PASS and exit 0.
- [ ] **Step 6: Commit** `docs: add evidence registers and refuse unsupported passes`.

### Task 3: Route-level bundle budgets

**Files:**
- Modify: `scripts/check-bundle-budget.mjs`, `vite.config.ts` (`build.manifest: true`)
- Create: `scripts/check-bundle-budget.d.mts`, `src/tests/unit/bundleBudget.test.ts`

**Interfaces:**
- Produces: `routeChunks(manifest, entryKey: string): Set<string>`, the JS files reachable through static `imports`; `evaluateBudgets(sizes: Map<string, {raw:number; gzip:number}>, routes: Record<string, Set<string>>, budgets: Record<string, {gzipKb:number}>): {route:string; gzipKb:number; ok:boolean}[]`.

Budgets in gzip kB. A route's size excludes chunks that are already in `initial`.

| Route key | Entry | Ceiling |
| --- | --- | --- |
| `initial` | `index.html` | 215 |
| `workspace` | `src/pages/LabWorkspace.tsx` | Measured value + 5%, rounded up |
| `chat` | `src/pages/ConversationPage.tsx` | Measured value + 5%, rounded up |
| `studio` | `src/pages/studio/StudioPage.tsx` | 90, skipped while the entry is absent |

- [ ] **Step 1: Write failing tests** on a small fake manifest: `routeChunks` follows nested `imports`, ignores `dynamicImports` and survives an import cycle; `evaluateBudgets` returns `ok: false` for a route 1 kB over its ceiling and does not count a chunk that is also in `initial`.
- [ ] **Step 2:** Run `npx vitest run src/tests/unit/bundleBudget.test.ts`. Expected: FAIL, export not found.
- [ ] **Step 3: Implement.** Guard the command-line part so that importing the module runs nothing. Keep `largestChunkRawKb` and `largestChunkGzipKb`. Lower `initialGzipKb` from 540 to 215 (measured: 203). Remove the two `total*` ceilings, and state in the header comment that per-route ceilings replaced them because an unvisited route should not limit another route. Delete `.vite/manifest.json` from `dist/client` after reading it, so it is never served.
- [ ] **Step 4: Verify.** Run `npm run build && npm run check:bundle`. Expected: every route is listed and passes. Record the measured values in `docs/quality/performance-budget.md`.
- [ ] **Step 5: Commit** `refactor: budget JavaScript per route`.

### Task 4: Shared request guards

**Files:**
- Create: `server/core/requestGuards.ts`, `src/tests/server/requestGuards.test.ts`
- Modify: `server/core/labRoutes.ts`

**Interfaces:**
- Produces:

```ts
export type ResolveUser = (req: Request, res: Response) => Promise<string | null>;
/** Sends 401 or 503 itself and returns null when the caller must stop. */
export function requireVerifiedOwner(req: Request, res: Response, database: typeof getDb): Promise<string | null>;
/** no-store header, same-origin check for writes, JSON-only writes, 256kb body parser, in that order. */
export function workspaceGuards(): RequestHandler[];
```

- [ ] **Step 1: Write tests** against an Express app that mounts `workspaceGuards()` and an echo route: a POST with `Origin: https://evil.example` gives 403; a POST with `text/plain` gives 415; a GET sets `Cache-Control: private, no-store`; a POST with no `Origin` passes.
- [ ] **Step 2:** Run `npx vitest run src/tests/server/requestGuards.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Move** `requireUser` and the three `router.use` blocks out of `labRoutes.ts` without changing behavior or messages. `createLabRouter` keeps its signature.
- [ ] **Step 4:** Run `npx vitest run src/tests/server src/tests/unit/labRoutes.test.ts`. Expected: PASS with `labRoutes.test.ts` unmodified.
- [ ] **Step 5: Commit** `refactor: share workspace request guards`.

### Task 5: Manifest contract, tool catalog and checks

**Files:**
- Create: `src/agents/manifest.ts`, `src/agents/toolCatalog.ts`, `src/agents/checkManifest.ts`
- Test: `src/tests/unit/agentManifest.test.ts`

**Interfaces:**
- Produces:

```ts
export const MANIFEST_SCHEMA_VERSION = 1;
export type NodeKind = 'trigger' | 'llm' | 'retrieval' | 'tool' | 'condition' | 'parallel' | 'wait' | 'approval' | 'handoff' | 'subagent' | 'output';
export type NodeConfig = {
  trigger: { inputKeys: string[] };
  llm: { prompt: string; outputKey: string };
  retrieval: { sourceId: string; query: string; outputKey: string };
  tool: { toolId: string; input: Record<string, string>; outputKey: string };
  condition: { left: string; op: 'equals' | 'contains' | 'exists'; right: string };
  parallel: Record<string, never>;
  wait: { seconds: number };          // 1..86400
  approval: { message: string };
  handoff: { agentId: string };
  subagent: { agentId: string; outputKey: string };
  output: { text: string };
};
export type AgentNode = { [K in NodeKind]: { id: string; kind: K; label: string; position?: { x: number; y: number }; config: NodeConfig[K] } }[NodeKind];
export interface AgentEdge { id: string; from: string; fromPort: string; to: string }
export interface AgentManifest {
  schemaVersion: 1;
  name: string; description: string; instructions: string;
  model: { provider: 'stub'; modelId: string; maxOutputTokens: number };
  tools: { toolId: string; scopes: string[] }[];
  workflow: { nodes: AgentNode[]; edges: AgentEdge[] };
  memory: { mode: 'none' | 'run' };
  knowledge: { sourceIds: string[] };
  channels: 'studio'[];
  evaluation: { minPassRate: number | null };
  deploymentTargets: never[];
  permissions: { approverRoles: ('owner' | 'editor')[] };
  limits: { maxSteps: number; maxTokens: number };
}
export const NODE_PORTS: Record<NodeKind, readonly string[]>;
export type ParseResult = { ok: true; manifest: AgentManifest } | { ok: false; issues: { path: string; message: string }[] };
export function parseManifest(input: unknown): ParseResult;

export interface ToolMeta { id: string; title: string; description: string; scopes: readonly string[]; consequential: boolean; mode: 'mock'; inputKeys: readonly string[] }
export const TOOL_CATALOG: readonly ToolMeta[];
export function toolMeta(id: string): ToolMeta | undefined;

export type IssueCode = 'duplicate_id' | 'trigger_count' | 'missing_output' | 'dangling_edge' | 'unknown_port' | 'edge_into_trigger' | 'port_reused' | 'cycle' | 'unreachable' | 'unknown_tool' | 'tool_not_granted' | 'missing_scope' | 'kind_not_runnable';
export interface ManifestIssue { code: IssueCode; nodeId?: string; edgeId?: string; message: string }
export function checkManifest(manifest: AgentManifest): ManifestIssue[];
```

Values:

- Ports: `condition` has `true`, `false`; `approval` has `approved`, `rejected`; `output` has none; every other kind has `next`.
- Limits: name 1–80 characters, description 500, instructions 8,000, prompt and output text 4,000, label 1–60, ids and output keys `^[a-z][a-z0-9_-]{0,39}$`, 500 nodes, 1,000 edges, 20 tools, `maxOutputTokens` 1–4,096, `maxSteps` 1–100, `maxTokens` 1–100,000. All objects are strict.
- Each output port carries one edge, except `parallel.next`, which may carry several.
- Runnable kinds in this plan: `trigger`, `llm`, `tool`, `condition`, `approval`, `output`. The other five give `kind_not_runnable`.
- `approverRoles` holds at least one role.
- Catalog:

| id | Scopes | Consequential | Input keys |
| --- | --- | --- | --- |
| `kb.search` | `kb:read` | No | `query` |
| `ticket.create` | `ticket:write` | No | `subject`, `body` |
| `hotel.search` | `hotel:read` | No | `city`, `checkIn` |
| `hotel.book` | `hotel:book` | **Yes** | `hotelId`, `guest` |
| `device.telemetry` | `device:read` | No | `deviceId` |

- [ ] **Step 1: Write the failing tests.** Build a valid three-node manifest (`start` → `reply` → `done`) with a local `validManifest()` helper, then assert:

```ts
it('accepts a valid manifest with no issues', () => {
  const parsed = parseManifest(validManifest());
  expect(parsed.ok && checkManifest(parsed.manifest)).toEqual([]);
});
it.each([
  ['an unknown top-level key', (m: any) => { m.apiKey = 'x'; }],
  ['another schema version', (m: any) => { m.schemaVersion = 2; }],
  ['501 nodes', (m: any) => { m.workflow.nodes = Array.from({ length: 501 }, (_, i) => ({ ...m.workflow.nodes[0], id: `n${i}` })); }],
  ['a prototype key as an id', (m: any) => { m.workflow.nodes[0].id = '__proto__'; }],
])('refuses %s', (_name, mutate) => {
  const manifest = validManifest(); mutate(manifest);
  expect(parseManifest(manifest).ok).toBe(false);
});
```

Add one `checkManifest` case for each of the 13 issue codes, each asserting that the expected code is reported with the right `nodeId` or `edgeId`. Add a 500-node chain that returns `[]`, which proves the traversal is not recursive.

- [ ] **Step 2:** Run `npx vitest run src/tests/unit/agentManifest.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the three modules. `AgentManifest` must match `z.infer` of the schema; add a compile-time equality check in `manifest.ts`.
- [ ] **Step 4:** Run the test and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(agents): add the manifest contract`.

### Task 6: Operations, diff and starter templates

**Files:**
- Create: `src/agents/ops.ts`, `src/agents/diff.ts`, `src/agents/templates.ts`
- Test: `src/tests/unit/agentOps.test.ts`, `src/tests/unit/agentTemplates.test.ts`

**Interfaces:**
- Consumes: Task 5 types.
- Produces:

```ts
export type ManifestOp =
  | { type: 'setDetails'; patch: Partial<Pick<AgentManifest, 'name' | 'description' | 'instructions'>> }
  | { type: 'addNode'; node: AgentNode; after?: { nodeId: string; port: string } }
  | { type: 'updateNode'; nodeId: string; label?: string; config?: Partial<AgentNode['config']> }
  | { type: 'removeNode'; nodeId: string }
  | { type: 'connect'; edge: AgentEdge }
  | { type: 'disconnect'; edgeId: string }
  | { type: 'moveNode'; nodeId: string; position: { x: number; y: number } }
  | { type: 'grantTool'; toolId: string; scopes: string[] }
  | { type: 'revokeTool'; toolId: string };
/** Pure. Throws ManifestOpError and leaves the input untouched when an op does not apply. */
export function applyOp(manifest: AgentManifest, op: ManifestOp): AgentManifest;
export class ManifestOpError extends Error {}
export function newNodeId(manifest: AgentManifest, kind: NodeKind): string; // 'llm-1', 'llm-2', …

export interface ManifestChange { path: string; kind: 'added' | 'removed' | 'changed'; before?: unknown; after?: unknown }
export function diffManifests(before: AgentManifest, after: AgentManifest): ManifestChange[];

export interface AgentTemplate { id: string; title: string; category: string; summary: string; manifest: AgentManifest; sampleInput: Record<string, string> }
export const AGENT_TEMPLATES: readonly AgentTemplate[];
```

Behavior the signatures do not settle: `addNode` with `after` splices the node into that port's existing edge. `removeNode` drops the node's edges and reconnects only when the node had exactly one incoming and one outgoing edge. The trigger cannot be removed. `connect` replaces the port's current edge, except on `parallel.next`. `revokeTool` is refused while a node uses the tool. `diffManifests` matches nodes and edges by id, uses paths such as `workflow.nodes.reply.config.prompt`, and ignores `position`.

Templates:

| id | Flow |
| --- | --- |
| `support-triage` | trigger(`question`) → `kb.search` → llm draft → approval → `ticket.create` → output; rejection → output "No ticket was created." |
| `hotel-booking` | trigger(`city`, `checkIn`, `guest`) → `hotel.search` → `hotel.book` → output. It has no approval node: the runtime itself pauses at `hotel.book` |
| `device-telemetry` | trigger(`deviceId`) → `device.telemetry` → condition(status equals `alert`) → llm advice → output; otherwise → output. Read-only |

- [ ] **Step 1: Write failing tests:** splice on add; reconnect on linear remove; no reconnect when a condition node is removed; removing the trigger throws; revoking a tool in use throws; the input object is unchanged after every op (deep-freeze it); `applyOp` output always passes `parseManifest`; a diff of a prompt edit is exactly one `changed` entry; moving a node gives an empty diff. For each template: `parseManifest` succeeds, `checkManifest` returns `[]`, `sampleInput` keys equal the trigger's `inputKeys`, and only `hotel-booking` uses a consequential tool.
- [ ] **Step 2:** Run both test files. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the three modules.
- [ ] **Step 4:** Run both files. Expected: PASS.
- [ ] **Step 5: Commit** `feat(agents): add manifest operations, diffs and three templates`.

### Task 7: Tenancy, agents and immutable versions

**Files:**
- Create: `server/db/004_agent_platform.sql`, `server/db/agentSchema.ts`, `server/agents/db.ts`, `server/agents/repository.ts`, `src/tests/helpers/agentDb.ts`
- Test: `src/tests/server/agentRepository.test.ts`

**Interfaces:**
- Produces:

```ts
// server/agents/db.ts. Satisfied by getDb() and by drizzle(new PGlite()).
export type AgentDb = PgDatabase<PgQueryResultHKT, any, any>;
// server/agents/repository.ts
export type Role = 'owner' | 'editor' | 'viewer';
export interface AgentRow { id: string; workspaceId: string; manifest: AgentManifest; revision: number; latestVersion: number | null; role: Role; updatedAt: Date }
export type Outcome<T> = { kind: 'ok'; value: T } | { kind: 'missing' } | { kind: 'forbidden' } | { kind: 'conflict' } | { kind: 'limit' } | { kind: 'invalid'; issues: ManifestIssue[] };
export function ensurePersonalWorkspace(db: AgentDb, userId: string): Promise<string>;
export function listAgents(db: AgentDb, userId: string): Promise<AgentRow[]>;
export function getAgent(db: AgentDb, userId: string, agentId: string): Promise<Outcome<AgentRow>>;
export function createAgent(db: AgentDb, userId: string, manifest: AgentManifest): Promise<Outcome<AgentRow>>;
export function saveDraft(db: AgentDb, userId: string, agentId: string, manifest: AgentManifest, revision: number): Promise<Outcome<AgentRow>>;
export function publishAgent(db: AgentDb, userId: string, agentId: string, revision: number): Promise<Outcome<{ version: number }>>;
export function listVersions(db: AgentDb, userId: string, agentId: string): Promise<Outcome<{ version: number; manifest: AgentManifest; publishedAt: Date }[]>>;
export function restoreVersion(db: AgentDb, userId: string, agentId: string, version: number, expectedRevision: number): Promise<Outcome<AgentRow>>;
export function archiveAgent(db: AgentDb, userId: string, agentId: string): Promise<Outcome<null>>;
// src/tests/helpers/agentDb.ts. Applies every server/db/*.sql in order, twice.
export function createAgentTestDb(): Promise<{ db: AgentDb; exec(sql: string): Promise<unknown>; close(): Promise<void> }>;
```

Tables, all in `public`, all `CREATE … IF NOT EXISTS`, text ids:

| Table | Columns beyond `id`, `created_at` | Constraints |
| --- | --- | --- |
| `organizations` | `name`, `personal_owner_id` null | `personal_owner_id` unique |
| `workspaces` | `organization_id`, `name` | FK |
| `memberships` | `workspace_id`, `user_id`, `role` | unique (`workspace_id`, `user_id`); role check; index on `user_id` |
| `agents` | `workspace_id`, `name`, `draft` jsonb, `revision` int, `latest_version` int null, `archived_at` null, `updated_at` | index (`workspace_id`, `updated_at` desc) |
| `agent_versions` | `agent_id`, `version`, `manifest` jsonb, `published_by` | unique (`agent_id`, `version`); FK `ON DELETE RESTRICT`; trigger refuses UPDATE and DELETE |
| `audit_events` | `workspace_id`, `actor_id`, `action`, `target_type`, `target_id`, `detail` jsonb | index (`workspace_id`, `created_at` desc); same trigger |

Rules: 50 active agents per workspace, counted under `pg_advisory_xact_lock(hashtext(workspace_id))`. Every query joins `memberships` on the user. Viewers get `forbidden` on writes; non-members get `missing`. A draft may have `checkManifest` issues; publishing one returns `invalid`. Create, publish, restore and archive each write one audit row in the same transaction, and `detail` never holds manifest text.

- [ ] **Step 1: Write failing tests** on `createAgentTestDb()`:

```ts
it('hides another tenant’s agent from every operation', async () => {
  const mine = ok(await createAgent(db, 'supabase:a', template('support-triage')));
  for (const outcome of [
    await getAgent(db, 'supabase:b', mine.id),
    await saveDraft(db, 'supabase:b', mine.id, mine.manifest, 1),
    await publishAgent(db, 'supabase:b', mine.id, 1),
    await listVersions(db, 'supabase:b', mine.id),
    await restoreVersion(db, 'supabase:b', mine.id, 1, 1),
    await archiveAgent(db, 'supabase:b', mine.id),
  ]) expect(outcome).toEqual({ kind: 'missing' });
  expect(await listAgents(db, 'supabase:b')).toEqual([]);
});
it('refuses to change a published version', async () => {
  const agent = ok(await createAgent(db, 'supabase:a', template('support-triage')));
  await publishAgent(db, 'supabase:a', agent.id, 1);
  await expect(exec(`UPDATE agent_versions SET version = 9`)).rejects.toThrow(/immutable/);
  await expect(exec(`DELETE FROM agent_versions`)).rejects.toThrow(/immutable/);
});
```

Also cover: a stale revision gives `conflict` and leaves the draft unchanged; two `saveDraft` calls with the same revision yield one `ok` and one `conflict`; a viewer row inserted by SQL can read but gets `forbidden` on save; restore creates a new draft revision and leaves versions unchanged; two parallel `ensurePersonalWorkspace` calls return the same id; agent 51 gives `limit`; publishing a manifest with an unreachable node gives `invalid`; existing `lab_projects` rows survive the migrations.

- [ ] **Step 2:** Run `npx vitest run src/tests/server/agentRepository.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the SQL, schema and repository. Create the trigger with `CREATE OR REPLACE FUNCTION` and `DROP TRIGGER IF EXISTS`.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(agents): add tenancy, agents and immutable versions`.

### Task 8: Agents API behind the flag

**Files:**
- Create: `server/agents/routes.ts`, `src/agents/apiTypes.ts`
- Modify: `server/app.ts` (mount next to `/api/lab`), `.env.example`, `.env.staging.example`, `.env.production.example`, `docker-compose.yml`
- Test: `src/tests/server/agentRoutes.test.ts`

**Interfaces:**
- Consumes: `requireVerifiedOwner`, `workspaceGuards` (Task 4), the repository (Task 7), `AGENT_TEMPLATES` (Task 6).
- Produces: `createAgentRouter(deps?: { resolveUser?: ResolveUser; getDb?: () => AgentDb; enabled?: () => boolean }): Router`, and `apiTypes.ts` with `AgentSummary { id; name; revision; latestVersion; updatedAt }`, `AgentDetail extends AgentSummary { manifest; role; issues: ManifestIssue[] }` and `AgentVersionSummary { version; manifest; publishedAt }`. Dates are ISO strings.

| Method and path under `/api/agents` | Body | Success |
| --- | --- | --- |
| `GET /capabilities` | None | 200 `{ ok, mode: 'simulation' }` |
| `GET /` | None | 200 `{ ok, agents }` |
| `POST /` | `{ templateId }` or `{ manifest }` | 201 `{ ok, agent }` |
| `GET /:id` | None | 200 `{ ok, agent }` |
| `PUT /:id` | `{ manifest, revision }` | 200 `{ ok, agent }` |
| `POST /:id/publish` | `{ revision }` | 201 `{ ok, version }` |
| `GET /:id/versions` | None | 200 `{ ok, versions }` |
| `POST /:id/versions/:version/restore` | `{ expectedRevision }` | 200 `{ ok, agent }` |
| `POST /:id/archive` | `{}` | 204 |

Failures use `{ ok: false, error }`: `missing` 404, `forbidden` 403, `conflict` 409, `limit` 429, `invalid` 422 with `issues`, bad body 400. With the flag off, every path answers 404 before authentication. `/capabilities` requires sign-in.

- [ ] **Step 1: Write failing tests** with injected `resolveUser` and the PGlite database: the flag off gives 404 on all nine routes; a full create, save, publish and restore flow; each failure status above; a body with an extra `workspaceId` gives 400; an exported manifest (`GET /:id`) posted back through `POST /` creates an equal draft; no response contains `workspaceId` or the owner id.
- [ ] **Step 2:** Run the test. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Read `process.env.AGENT_STUDIO_ENABLED === '1'` on each request. Add the key, empty, to all three env templates and pass it through in Compose.
- [ ] **Step 4:** Run `npx vitest run src/tests/server/agentRoutes.test.ts src/tests/server/app.test.ts` and `npm run check:env`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(agents): add the agents API behind a flag`.

### Task 9: Durable simulation runtime

**Files:**
- Create: `server/db/005_agent_runs.sql`, `server/agents/{models,tools,template,runRepository,runtime}.ts`
- Modify: `server/db/agentSchema.ts`
- Test: `src/tests/server/agentRuntime.test.ts`

**Interfaces:**
- Consumes: `AgentDb`, `AgentManifest`, `toolMeta`, `NODE_PORTS`.
- Produces:

```ts
export interface ModelProvider { id: string; complete(input: { system: string; prompt: string; maxOutputTokens: number }): Promise<{ text: string; tokensIn: number; tokensOut: number }> }
export const stubModel: ModelProvider;                     // deterministic; text starts with '[simulated] '
export class RetryableToolError extends Error {}
export interface ToolRuntime { call(toolId: string, input: Record<string, string>, ctx: { idempotencyKey: string }): Promise<string> }
export const mockTools: ToolRuntime;
/** Replaces {{key}} once from state. Throws MissingValueError(key). Inserted text is never scanned again. */
export function renderTemplate(text: string, state: Record<string, string>): string;

export type RunStatus = 'queued' | 'running' | 'waiting_approval' | 'succeeded' | 'failed' | 'cancelled';
export type RunErrorCode = 'missing_value' | 'tool_failed' | 'model_failed' | 'outcome_unknown' | 'step_limit' | 'token_limit' | 'approval_expired';
export type RunEvent = { seq: number; type: 'step_started' | 'step_finished' | 'tool_retry' | 'approval_requested' | 'approval_decided' | 'run_finished'; nodeId: string | null; detail: Record<string, unknown>; at: Date };
export interface RuntimeDeps { db: AgentDb; model: ModelProvider; tools: ToolRuntime; now?: () => Date; sleep?: (ms: number) => Promise<void> }
export function startRun(deps: RuntimeDeps, input: { workspaceId: string; agentId: string; version: number | null; manifest: AgentManifest; startedBy: string; input: Record<string, string> }): Promise<string>;
export function advanceRun(deps: RuntimeDeps, runId: string): Promise<RunStatus>;
export function decideApproval(deps: RuntimeDeps, input: { runId: string; approvalId: string; userId: string; decision: 'approved' | 'rejected' }): Promise<'ok' | 'conflict'>;
export function cancelRun(deps: RuntimeDeps, runId: string): Promise<'ok' | 'conflict'>;
```

Tables: `execution_runs` (workspace, agent, nullable version, `manifest` snapshot, `mode` = `'simulation'`, status, `current_node_id`, `state` jsonb, `steps`, `tokens_used`, `error_code`, `output`, `lease_token`, `lease_until`, `started_by`, times), `run_events` (primary key `run_id`, `seq`), `run_tool_calls` (primary key `idempotency_key`; status `started`, `succeeded` or `failed`; result), `approvals` (run, node, `input_hash`, `summary`, status `pending`, `approved`, `rejected`, `expired` or `cancelled`, `expires_at`, `decided_by`; unique `run_id`, `node_id`).

Algorithm for `advanceRun`:

1. Claim the run with one conditional UPDATE: status `queued` or `running`, and no live lease. Set a random `lease_token` and a 30-second lease. If no row returns, return the current status and do nothing.
2. For each node, commit one transaction holding the new state, next node, counters and events, conditional on `lease_token` and status `running`. If it matches no row, stop; another worker or a cancel won.
3. Before a tool call, insert `run_tool_calls` with key `<runId>:<nodeId>`. If the row exists as `succeeded`, reuse its result. If it exists as `started` and the tool is consequential, fail with `outcome_unknown`. If the tool is not consequential, call again with the same key.
4. A consequential tool pauses first. Insert a `pending` approval that holds the SHA-256 of the rendered input and expires after 24 hours, set `waiting_approval` and return. On resume, render the input again and proceed only when the approval is `approved` and the hash matches.
5. Retry `RetryableToolError` up to 3 attempts, with 200 ms then 400 ms waits. Never retry any other error from a consequential tool.
6. Fail with `step_limit` or `token_limit` before the step that would exceed the manifest limit.

An approval node uses the same table and follows its `approved` or `rejected` port. Rejecting a consequential tool ends the run as `succeeded` with output "Rejected. Nothing was changed." Cancelling a run also sets its pending approval to `cancelled`.

- [ ] **Step 1: Write failing tests:**

```ts
it('does not repeat a booking whose outcome is unknown', async () => {
  const booked: string[] = [];
  const tools: ToolRuntime = { call: async (id, input, ctx) => {
    if (id !== 'hotel.book') return mockTools.call(id, input, ctx);
    booked.push(ctx.idempotencyKey);
    throw new Crash();              // simulates process death: the test DB wrapper rejects every later write
  } };
  const runId = await runToBooking({ tools });
  await crashAndExpireLease(runId);
  expect(await advanceRun(healthyDeps, runId)).toBe('failed');
  expect((await getRun(runId)).errorCode).toBe('outcome_unknown');
  expect(booked).toHaveLength(1);
});
it('names a missing value and calls no tool', async () => {
  const run = await simulate(manifestUsing('{{city}}'), {});
  expect(run).toMatchObject({ status: 'failed', errorCode: 'missing_value' });
  expect(run.events.at(-1)?.detail).toMatchObject({ key: 'city' });
  expect(toolCalls).toEqual([]);
});
it('does not expand placeholders that arrive in data', () => {
  expect(renderTemplate('Hi {{name}}', { name: '{{secret}}', secret: 'x' })).toBe('Hi {{secret}}');
});
```

Also cover: each template succeeds with its `sampleInput` (golden outputs), approving where asked; `support-triage` follows the rejection branch and creates no ticket; `hotel-booking` pauses at `hotel.book` although its graph has no approval node; rejecting there books nothing; editing `state` between approval and resume fails the hash check and does not book; two concurrent `advanceRun` calls make one tool call per node; cancelling during a step stops the next one; three retryable failures give `tool_failed`; a tool that fails twice and then works succeeds with two `tool_retry` events; both limits; `{{__proto__}}` gives `missing_value`.

- [ ] **Step 2:** Run the test. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Mock tools return fixed text: `kb.search` a one-sentence article, `ticket.create` `TICKET-1001`, `hotel.search` `hotel-001`, `hotel.book` `BOOKING-1001`, and `device.telemetry` `alert` for a `deviceId` ending in `-alert`, otherwise `ok`. Look up state with `Object.hasOwn`. Event `detail` holds ids, durations, token counts and key names. It never holds prompts, tool input or tool output.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(agents): add the durable simulation runtime`.

### Task 10: Runs and approvals API

**Files:**
- Modify: `server/agents/routes.ts`, `server/agents/runRepository.ts`, `src/agents/apiTypes.ts`
- Test: `src/tests/server/agentRunRoutes.test.ts`

**Interfaces:**
- Consumes: Task 9 functions.
- Produces: `RunDetail { id; agentId; version: number | null; mode: 'simulation'; status; errorCode; errorMessage; output; startedAt; finishedAt; events: { seq; type; nodeId; detail; at }[]; approval: { id; nodeId; summary; expiresAt } | null }` in `apiTypes.ts`. `createAgentRouter` also accepts `runtime?: Pick<RuntimeDeps, 'model' | 'tools' | 'now'>`.

| Method and path | Body | Success |
| --- | --- | --- |
| `POST /:id/runs` | `{ input, version? }` | 201 `{ ok, run }` |
| `GET /:id/runs` | None | 200, latest 20 without events |
| `GET /:id/runs/:runId` | None | 200 `{ ok, run }` |
| `POST /:id/runs/:runId/approvals/:approvalId` | `{ decision }` | 200 `{ ok, run }` |
| `POST /:id/runs/:runId/cancel` | `{}` | 200 `{ ok, run }` |

Runs without `version` use the saved draft. A manifest with issues gives 422. The body's `input` keys must equal the trigger's `inputKeys`; each value is at most 2,000 characters. Ten active runs per workspace, then 429. The caller's role must be in `permissions.approverRoles` to decide. Decisions and cancellations are audited. `GET` on a `running` run whose lease has expired calls `advanceRun`, so an interrupted run recovers without a worker.

- [ ] **Step 1: Write failing tests:** two parallel approvals of the same booking give one 200, one 409 and exactly one `hotel.book` call; approving after cancel gives 409; approving after `expiresAt` gives 409 and the run becomes `failed` with `approval_expired`; another tenant gets 404 on all five routes; an editor gets 403 when `approverRoles` is `['owner']`; run 11 gives 429; an expired lease is recovered by `GET`.
- [ ] **Step 2:** Run the test. Expected: FAIL with 404 responses.
- [ ] **Step 3: Implement** the routes. Advance the run within the request, because the stub finishes in milliseconds. Plan 03 moves this to a worker.
- [ ] **Step 4:** Run `npx vitest run src/tests/server/agentRunRoutes.test.ts src/tests/server/agentRoutes.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(agents): add runs and approvals to the API`.

### Task 11: Extract revisioned autosave

**Files:**
- Create: `src/pages/useRevisionedAutosave.ts`
- Modify: `src/pages/useProjectAutosave.ts`
- Test: `src/tests/unit/revisionedAutosave.test.tsx`

**Interfaces:**
- Produces:

```ts
export interface AutosaveOptions<T> {
  storageKey: string;
  initial: { value: T; revision: number };
  isSame(left: T, right: T): boolean;
  isStoredValue(value: unknown): value is T;
  validate?(value: T): string | null;          // message that blocks saving
  save(value: T, revision: number): Promise<{ revision: number }>;
  load(): Promise<{ value: T; revision: number }>;
  onSaved(): void;
  conflictMessage: string;
}
export function useRevisionedAutosave<T>(options: AutosaveOptions<T>): {
  status: SaveStatus; error: string; conflict: boolean; initialDraft: T | null;
  enqueue(value: T, restoredRevision?: number): void; flush(): Promise<boolean>; getRevision(): number;
  retry(): Promise<boolean>; overwrite(): Promise<boolean>; discard(): Promise<{ value: T; revision: number } | null>;
};
```

- [ ] **Step 1: Write failing tests** with a plain `{ text: string }` value: edits made during a save are saved next with the returned revision; a 409 sets `conflict` and keeps the edit; for each of 401 and 404, the status is `error`, the server's message is shown, the edit remains in `localStorage`, and a remount restores it.
- [ ] **Step 2:** Run the test. Expected: FAIL, module not found.
- [ ] **Step 3: Move the logic** and make `useProjectAutosave` a wrapper with its current signature, messages, 700 ms delay, `clab.projectDraft:` key and stored JSON shape. Drafts already in users' browsers must still load.
- [ ] **Step 4:** Run `npx vitest run src/tests/unit/revisionedAutosave.test.tsx src/tests/unit/projectAutosave.test.tsx src/tests/unit/labWorkspace.test.tsx`. Expected: PASS with the two existing files unmodified.
- [ ] **Step 5: Commit** `refactor: extract revisioned autosave`.

### Task 12: Studio routes and agent list

**Files:**
- Create: `src/pages/studio/StudioPage.tsx`, `src/pages/studio/AgentList.tsx`, `src/pages/studio/studio.css`, `src/pages/useSupabaseUser.ts`
- Modify: `src/App.tsx`, `src/config/site.ts`, `src/pages/labNavigation.ts`, `src/pages/LabPage.tsx`
- Test: `src/tests/unit/studioPage.test.tsx`, `src/tests/server/publicRoutes.test.ts`, `src/tests/unit/appNavigation.test.tsx`

**Interfaces:**
- Consumes: `labFetcher`, `labMutation`, `AgentSummary`, `AGENT_TEMPLATES`.
- Produces: `StudioPage` (named export, lazy-loaded) for `/studio` and `/studio/:agentId`; `useSupabaseUser(): { user: User | null; ready: boolean }`, moved from `LabPage`.

- [ ] **Step 1: Find the existing patterns.** Use `ui-consistency:finding-patterns` on the `/lab` dashboard and workspace, and apply its checklist in Tasks 12 to 14.
- [ ] **Step 2: Write failing tests:** `/studio/abc` resolves to the Studio shell with `noindex`, and `/studio/a/b` is a 404; `labDestination('/studio/abc')` returns itself, and `labDestination('/studio//evil.example')` returns `/lab`; a signed-out visitor sees the sign-in panel and returns to `/studio`; a 404 from `/capabilities` shows "Agent Studio is not available on this deployment." with a link to `/lab`; the list shows each agent's name and either "Version 2" or "Draft"; choosing a template posts `{ templateId }` and opens the new agent; the `/lab` header shows an "Agents" link only when `/capabilities` succeeds; archiving asks for confirmation first.
- [ ] **Step 3:** Run the three files. Expected: FAIL.
- [ ] **Step 4: Implement.** Add `/studio` to `PRIVATE_ROUTES` with file `studio/index.html`, and extend `canonicalRoutePath`, `isWorkspaceRoute`, `routeFor`, `robotsTxt` and both destination functions. Template cards show the category, required scopes, "Mock tools", and "Needs approval" when a tool is consequential.
- [ ] **Step 5:** Run the three files plus `src/tests/unit/labProjects.test.tsx`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(agents): add the studio list`.

### Task 13: Outline editor and inspector

**Files:**
- Create: `src/pages/studio/{AgentEditor,OutlineEditor,NodeInspector,IssueList,VersionPanel}.tsx`, `src/pages/studio/useAgentDraft.ts`
- Test: `src/tests/unit/agentEditor.test.tsx`

**Interfaces:**
- Consumes: `applyOp`, `newNodeId`, `checkManifest`, `diffManifests`, `useRevisionedAutosave`, `TOOL_CATALOG`.
- Produces: `useAgentDraft(owner: string, agent: AgentDetail): { manifest; issues; selectedId: string | null; select(id: string | null): void; dispatch(op: ManifestOp): void; undo(): void; redo(): void; canUndo: boolean; canRedo: boolean; save: ReturnType<typeof useRevisionedAutosave<AgentManifest>> }`. `selectedId` is transient and is never saved. History holds 100 entries. The storage key is `clab.agentDraft:<owner>:<agentId>`.

Behavior:

- The outline is an ordered list in breadth-first order from the trigger. Each row is a button with the node's kind, label and issue count. Branch rows name their port ("If true", "If rejected").
- Each row has a menu: Add step after, Connect to…, Disconnect, Delete. Every graph edit is possible with the keyboard and without dragging.
- After a delete, focus and selection move to the next row, or to the previous row when there is none. A `role="status"` message says what was removed and that Undo restores it.
- The inspector has a labeled field for each config value of the selected kind. Errors link to their field through `aria-describedby`. Tool nodes offer only granted tools, plus a "Grant access" control that lists the scopes.
- Publish shows the `diffManifests` changes since the latest version and asks for confirmation. It is disabled while issues exist, and the issue list says why. The version panel restores through the Task 8 route.
- At 900 px and below, Outline, Inspector and Run become keyboard-operable tabs, following the `LabWorkspace` pattern.

- [ ] **Step 1: Write failing tests:** adding a step after `reply` with the keyboard alone; delete moves focus to the next row and Undo restores the node and its edges; the trigger has no Delete item; typing a prompt sends one `PUT` with the new manifest after 700 ms; a 409 shows the conflict choices and keeps the text; Publish lists one change and posts the current revision; Publish is disabled for a manifest with an unreachable node; selecting an issue selects its node; the saved manifest never contains `selectedId`.
- [ ] **Step 2:** Run the test. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the components and hook.
- [ ] **Step 4:** Run the test and `npm run check:colors`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(agents): add the outline editor`.

### Task 14: Graph view and run panel

**Files:**
- Create: `src/pages/studio/GraphView.tsx`, `src/pages/studio/RunPanel.tsx`
- Modify: `src/pages/studio/AgentEditor.tsx`
- Test: `src/tests/unit/agentRunPanel.test.tsx`

**Interfaces:**
- Consumes: `Workflow` from `src/components/ui/chatcn/workflow.tsx`, `Trace` and `TraceStep` from `trace.tsx`, `RunStatus` from `run-status.tsx`, `ConfirmationCard` from `confirmation-card.tsx`, `RunDetail`.
- Produces: `toWorkflowGraph(manifest: AgentManifest, run: RunDetail | null): { nodes: WorkflowNode[]; edges: WorkflowEdge[] }`.

The graph is read-only here; Plan 02 adds direct editing. It shares `selectedId` with the outline. The run form has one field per trigger input key, prefilled from the template's `sampleInput` when known. A permanent "Simulation: no model or live service is connected" notice sits above the results. The panel polls a `running` run each second and stops when the run ends, waits for approval or the tab is hidden.

- [ ] **Step 1: Write failing tests:** `toWorkflowGraph` maps finished, current, waiting and failed nodes to the matching `TaskStatus`, and condition edges carry their port as a label; selecting a graph node selects its outline row, and the reverse; the approval card shows the tool title, the summary and the expiry; both decision buttons are disabled after the first click; an output of `<img src=x onerror=alert(1)>` renders as text and adds no `img` element; `outcome_unknown` explains that the action may have happened and must be checked by hand; status changes are announced in a `role="status"` region; starting a run flushes autosave first and does not start if the save fails.
- [ ] **Step 2:** Run the test. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** both components.
- [ ] **Step 4:** Run the test, then `npm run build && npm run check:bundle`. Expected: PASS, with `studio` at or under 90 kB gzip. If it is over, load `GraphView` lazily before changing any budget.
- [ ] **Step 5: Commit** `feat(agents): add the graph view and run panel`.

### Task 15: Browser evidence and handover

**Files:**
- Create: `scripts/studio-browser-checks.ts`
- Modify: `scripts/frontend-browser-audit.mjs`, `.github/workflows/ci.yml`, `package.json`, `README.md`, `docs/architecture/current-state.md`, `docs/release/final-acceptance.md`, `docs/quality/wcag22-aa-matrix.md`, `docs/quality/performance-budget.md`

**Interfaces:**
- Produces: `npm run audit:studio`. It starts the Express app with `createAgentRouter` on PGlite and a fixed test user, serves the built client, and runs the real journey against the real API.

- [ ] **Step 1: Add mocked `studio-list` and `studio-editor` states** to the frontend audit at 1440, 768, 390 and 320 px, with axe, overflow and target-size checks. Add both to `ciStates`.
- [ ] **Step 2: Write the journey:** create `hotel-booking` → edit a label → publish → run → approve the booking → see "succeeded". Do it once with a pointer and once with the keyboard only, both under `reducedMotion: 'reduce'` and once more with `forcedColors: 'active'`. Assert one `hotel.book` row in `run_tool_calls` per run, no console errors and no CSP violations. The test user is injected through `resolveUser` inside this script. Do not add an authentication bypass to `server/`.
- [ ] **Step 3: Add `audit:studio`** to the `frontend-browser` CI job after `audit:frontend:ci`. Write a JSON report and screenshots to `coverage/studio-browser/`, which the existing upload step must include.
- [ ] **Step 4: Run every gate** and save the output: `npm run ci`, `npm run audit:frontend:ci`, `npm run audit:studio`, `npm run test:coverage`, `npm run sec:secrets`, `npm audit --audit-level=low`. Start `dist/server.cjs` with the flag unset and run `npm run verify:deploy http://127.0.0.1:3000`. Expected: all exit 0.
- [ ] **Step 5: Rehearse rollback locally.** With Compose, create an agent, restart without the flag, confirm that `/api/agents` gives 404 and `/lab` projects still load, then restore the flag and confirm that the agent is unchanged. Record the time taken.
- [ ] **Step 6: Update the registers.** Mark `Pass` only for rows this evidence fully covers. Simulated runs do not satisfy rows about live integrations, staging or assistive-technology testing. Run `npm run check:acceptance`.
- [ ] **Step 7: Write the handover** in `docs/architecture/current-state.md`: commands and results, changed files, what is simulated, open defects, blocked gates and the rollback steps.
- [ ] **Step 8: Commit** `test: add studio browser evidence`.
