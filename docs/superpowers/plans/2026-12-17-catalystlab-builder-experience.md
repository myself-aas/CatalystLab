# CatalystLab Builder Experience Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the core AI-builder interaction patterns from AI Studio, Lovable, and Base44 into CatalystLab: plan before build, visual iteration, responsive flow testing, project history/drafts, templates, and safe import/export.

**Architecture:** Extend the existing prompt-first React/Vite project workspace rather than replacing its editor. AI generation is a proposal; users see a diff, can test it in the isolated preview, then apply it as a revision or discard. Store immutable project checkpoints separately from the current working files. Import/export and reference attachments are bounded and pass the same security validation as user-authored project files.

**Tech Stack:** React + TypeScript, Vite, Sandpack, Express, Neon + Drizzle, Cloudflare Workers AI via the AI plan.

**Spec:** `docs/superpowers/specs/2026-12-17-catalystlab-v0-style-features.md`

## Global Constraints

- Keep projects private by default and preserve existing owner-scoped API behavior.
- Generated or imported code is untrusted and only runs in the isolated preview.
- Do not scrape arbitrary URLs server-side; accept user-uploaded reference files or an explicitly confirmed user-owned site, with SSRF protections.
- Keep source files and attachments under documented size/type/count limits; never import secrets or executable archives without validation.
- Keep React + Vite functional throughout; unsupported framework previews remain labeled unsupported.
- Do not commit/push unless explicitly requested.

## Review Focus

- A discarded draft or failed preview cannot mutate the saved project; test revert, retry, and stale revision paths.
- A malicious ZIP/path/symlink or huge image cannot escape extraction or exceed quotas; test archive entries and byte counts.
- An arbitrary URL cannot reach localhost/private metadata networks through import; test SSRF and redirects.
- Keyboard/touch preview edits remain usable at phone/tablet/desktop sizes; test focus order and toolbar targets.
- Restoring an old code checkpoint cannot silently revert live database rows; test code and data-history separation.

---

### Task 1: Planning/build modes and prompt context

**Files:**
- Modify: `src/pages/LabAuthPanel.tsx`, `src/pages/LabPage.tsx`, `src/pages/LabWorkspace.tsx`, `src/pages/labApi.ts`
- Create: `src/pages/labBuildModes.ts`, `src/tests/unit/labBuildModes.test.ts`, `src/tests/unit/labPromptContext.test.tsx`

**Interfaces:**
- `BuildMode = 'plan' | 'build'`
- `createPromptContext(input: { prompt:string; selectedPaths:string[]; files:LabFiles; attachments:File[] }): Promise<{ prompt:string; files:LabFiles; attachments:File[] }>`

- [ ] **Step 1: Write tests** for plan mode that performs no writes, build mode that produces a diff, attachment count/type/byte limits, selected-file-only context, and keyboard-accessible mode switching.
- [ ] **Step 2: Run** `npx vitest run src/tests/unit/labBuildModes.test.ts src/tests/unit/labPromptContext.test.tsx`; expect missing mode/context behavior.
- [ ] **Step 3: Implement** plan/build UI, optional speech-to-text behind browser feature detection, user-provided file/reference attachments, and clear progress/error state; AI service uses the interface from the AI plan.
- [ ] **Step 4: Validate** targeted tests and `npm run ci`; expected: plan mode never changes files and build mode waits for user review.

### Task 2: Immutable history, drafts, compare, and restore

**Files:**
- Modify: `server/db/schema.ts`, `server/core/labRoutes.ts`, `src/pages/LabPage.tsx`, `src/pages/LabWorkspace.tsx`
- Create: `server/db/002_lab_project_revisions.sql`, `src/pages/labHistory.ts`, `src/tests/unit/labHistory.test.ts`, `src/tests/unit/labHistoryPanel.test.tsx`

**Interfaces:**
- `lab_project_revisions`: revision UUID, project ID, owner ID, revision number, name, files JSON, source (`manual|ai|restore|import`), created timestamp; unique `(project_id, revision_number)`.
- `restoreProjectRevision(projectId: string, revisionId: string, expectedRevision: number): Promise<LabProject>` creates a new revision; it never rewinds the revision counter.

- [ ] **Step 1: Write tests** for owner-only history, autosave checkpoints, AI/import source labels, side-by-side diff, restore as a new revision, stale revision conflict, and draft discard.
- [ ] **Step 2: Run** `npm test -- src/tests/unit/labHistory.test.ts src/tests/unit/labHistoryPanel.test.tsx`; expect history API/UI failures.
- [ ] **Step 3: Implement** SQL/Drizzle revision records and compare/restore UI; do not snapshot Supabase app data or claim database rollback.
- [x] **Step 4: Validate** tests and the migration against a test database; hosted apply requires a separate user-approved migration step. Validated migration idempotency, constraints, uniqueness, and cascade behavior with embedded PGlite; hosted migration remains unapplied.

### Task 3: Visual preview toolbar and responsive flow testing

**Files:**
- Modify: `src/pages/LabWorkspace.tsx`, `src/pages/lab.css`
- Create: `src/pages/PreviewToolbar.tsx`, `src/pages/previewEdits.ts`, `src/tests/unit/previewEdits.test.ts`, `src/tests/unit/previewToolbar.test.tsx`

**Interfaces:**
- `applyVisualEdit(files: LabFiles, input: { nodeId:string; property:'text'|'surface'|'padding'|'radius'; value:string }): LabFiles`
- Viewports are fixed named presets: phone `390x844`, tablet `768x1024`, desktop `1440x900`.

- [ ] **Step 1: Write tests** for selection bridge origin/source validation, inline text edit, supported CSS token edits, unsafe property rejection, annotation capture, viewport switching, and comment anchoring.
- [ ] **Step 2: Run** `npx vitest run src/tests/unit/previewEdits.test.ts src/tests/unit/previewToolbar.test.tsx`; expect missing annotation/toolbar cases.
- [ ] **Step 3: Implement** selectable/annotatable preview toolbar and responsive viewport controls, using design tokens rather than arbitrary CSS injection.
- [x] **Step 4: Validate** keyboard, touch target, reduced-motion and narrow-width behavior. Reviewed controls for labeled buttons, visible focus, minimum touch targets, reduced-motion handling, and responsive narrow layouts; focused toolbar/preview tests pass. No saved project is changed without user action.

### Task 4: Gallery, remix, safe imports, assets, and portable export

**Files:**
- Modify: `src/pages/labTemplates.ts`, `src/pages/LabPage.tsx`, `server/core/labRoutes.ts`, `src/pages/labTypes.ts`
- Create: `src/pages/labGallery.ts`, `src/pages/projectArchive.ts`, `src/tests/unit/labGallery.test.ts`, `src/tests/unit/projectArchive.test.ts`

**Interfaces:**
- `exportProjectArchive(project: LabProject): Promise<Blob>`
- `importProjectArchive(file: File): Promise<{ name:string; framework:LabFramework; files:LabFiles }>`
- `remixProject(projectId: string, templateId?: string): Promise<LabProject>` creates a private owner-scoped copy.

- [x] **Step 1: Write tests** for starter gallery metadata, remix independence and owner-scoped API calls, ZIP traversal/symlink/duplicate/oversize/bomb rejection, allowed extensions, image size/type/dimension limits, export round-trip, SVG active content, and website-reference URL SSRF rejection.
- [x] **Step 2: Run** focused gallery, archive, and route tests; all pass.
- [x] **Step 3: Implement** gallery/remix and archive import/export. Any website reference is a manually reviewed, read-only design input; the application performs no arbitrary server-side scraping or code execution.
- [x] **Step 4: Validate** focused tests and `npm run ci`; accepted text/assets are validated before persistence. Full CI passes.
