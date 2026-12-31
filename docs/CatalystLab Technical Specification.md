CatalystLab | Complete Refactoring Master Plan

Native AI Agent Builder | Integrated UX, domain contracts, SaaS/MCP, deployment, observability, testing and release controls

Consolidation date: 31 December 2026 | Status: implementation specification, not a report of code changes

Scope limitation: the shared Copilot chat URL could not be read. This document comprehensively consolidates the CatalystLab material available in this conversation and local previously generated documents. It cannot certify coverage of inaccessible messages in the shared chat. A repository audit is also pending.
# 1. Non-negotiable product and engineering principles
CatalystLab builds native AI agents, not websites or generic chatbot apps. User path: Describe -> Architect -> Connect -> Simulate -> Evaluate -> Deploy -> Observe.

The versioned Agent Manifest is authoritative. Workflow, Mind Map, Tree, AI Builder proposals and diagrams are projections or validated patches.

Connect SaaS accounts and MCP servers once per authorized tenant/workspace; grant capabilities separately per agent; authorize each deployment separately.

No unapproved deployment, spending, remote Git push, credential exposure, or production side effect.

Preserve existing business logic, data, auth, routing, design tokens and APIs unless a migration is reviewed and tested.

All work is test-first, reviewable, reversible, accessible and evidence-driven.
# 2. Target product environments


| Environment | Primary responsibilities | Navigation / boundary |
| --- | --- | --- |
| Public landing | Prompt composer, templates, demos, product explanation | 72px header; public footer; no production writes |
| Agent Studio | Builder chat, workflow, knowledge, tools, memory, test, activity | Contextual rail and inspector; manifest revisions |
| Integration Hub | SaaS OAuth, MCP server registry, API/database connections, grants | Tenant-scoped connection management |
| Deployment Center | Targets, preflight, approvals, releases, installations, rollback | Adapter-specific deployment authority |
| Operations | Execution traces, evaluations, usage, costs, incidents, approvals | Audit and telemetry with tenant isolation |
# 3. Unified architecture and data flow
Frontend React/TypeScript surfaces communicate through a typed API gateway and tenant policy layer. The Agent Manifest service validates edits and versions; Connection Manager and Credential Vault broker scoped SaaS credentials; MCP Gateway discovers and routes approved tools; Capability Manager enforces per-agent grants. Deployment Orchestrator uses an adapter registry and immutable approved plans. Runtime and deployment events use a transactional outbox and durable event bus, feeding an observability and analytics layer. All UI state is subordinate to server authority.
# 4. Core schemas and invariants


| Contract | Fields / guarantees |
| --- | --- |
| AgentManifest | tenantId, agentId, revision, nodes, edges, instructions, model, knowledge, tool grants, deployment profiles; immutable release revision |
| EventEnvelope | eventId, eventType, schemaVersion, tenantId, aggregateId, aggregateSeq, occurredAt, correlationId, causationId, traceId, payload; dedupe and replay |
| Connection | tenantId, providerId, externalAccountKey, owner, status, revision, credentialRef; no plaintext secret |
| OAuthGrant | connectionId, scopes, subject, consentAt, expiry; incremental consent and refresh |
| MCPServer / MCPTool | endpoint, transport, trust status, tool schema, schema hash, health; review schema drift |
| AgentCapabilityGrant | agentId, connection/tool ref, allowed actions, approval policy; deny by default |
| DeploymentPlan | agent manifest digest, targets, environment, immutable plan hash, prerequisites and steps |
| DeploymentApproval | plan hash, approver, scopes, target, expiry, decision; not transferable |
| DeploymentRelease / Installation | artifact digest, adapter version, external installation ID, observed health, rollback reference |
| DiagramProjection | manifest revision, renderer version, generated text, hash; non-authoritative |
| RunMetric | tenantId, agentId, runId, duration, tokens, estimated cost, status; PII minimized |
# 5. Detailed refactor workstreams
## WS-01 Repository discovery
Implementation: Inspect monorepo layout, React/Next.js versions, package manager, build/test scripts, auth routes, current state management, UI components, API schemas, CI and infrastructure. Generate baseline screenshots, dependency graph and risk register.

Deliverable: verified codebase inventory and ADR; gate: no assumed file paths.
## WS-02 Design system and navigation
Implementation: Separate public 72px header and authenticated compact header. Add collapsible drawer, contextual Studio rail, Integration and Deployment tabs, mobile menu/bottom navigation, workspace selector, breadcrumbs, search, notifications, profile, status footer.

Gate: keyboard, focus restoration, 320px reflow and no navigation data loss.
## WS-03 Homepage hero and composer
Implementation: Implement 760-880px desktop composer (180px minimum), 140px mobile, responsive hero, 10 prompt suggestions, model/capability controls, attachment scanning, inline validation and safe auth handoff.

Gate: CMP-01..10 and no duplicate creation.
## WS-04 Template marketplace
Implementation: Build search (250-350ms debounce), filters, cards, preview sheet, capability and integration prerequisites, clone-to-draft flow.

Gate: TMP-01..06 and source template immutability.
## WS-05 Agent Studio
Implementation: Build 4-panel desktop: rail 64-72px, builder 300-340px, flexible canvas, inspector 280-320px. Workflow/Mind Map/Tree share one manifest; support typed edges, undo/redo, autosave, conflict handling and keyboard graph editing.

Gate: manifest round-trip, diff review and accessible alternatives.
## WS-06 Agent conversational editing
Implementation: Stream typed proposals and changes; display diff, affected permissions, preview, Apply/Reject. Never silently modify the canonical manifest.

Gate: server validates revision, schema and grants.
## WS-07 Generative UI
Implementation: Select one A2UI or OpenUI runtime after proof of concept. Implement allowlisted components, schema validation, stable state, accessible fallback and explicit confirmation of consequential actions.

Gate: malformed schema cannot execute code or actions.
## WS-08 SaaS and MCP connect-once
Implementation: Implement provider registry, OAuth grants, encrypted vault references, refresh/revoke, MCP discovery, tool schema hashes, tenant-scoped connection reuse and per-agent grants.

Gate: tenant isolation, SSRF and token-leak tests.
## WS-09 Deployment orchestration
Implementation: Build target catalog, adapter preflight, immutable plan, admin approval, queue, apply, verify, reconcile, rollback, and availability labels.

Gate: no Active without external verification; no public homepage deployment.
## WS-10 Evaluation and observability
Implementation: Build deterministic public demos; authenticated test console with traces, approvals, evaluations, errors, costs, history. Consider DuckDB/Parquet analytics and ECharts/Perspective after baseline.

Gate: no fabricated metrics, no cross-tenant leakage.
## WS-11 Security and privacy
Implementation: Review auth, RBAC/ABAC, least privilege, MCP output injection, CSP, SVG sanitization, credential vault, audit retention, secret scanning and dependency licenses.

Gate: security review and negative tests.
## WS-12 Accessibility and responsive
Implementation: WCAG 2.2 AA, 4.5:1 text and 3:1 controls, 2px+ focus, 44px targets where feasible, reduced motion, screen-reader status, RTL, 200% zoom, keyboard graph editor.

Gate: axe-core, manual AT, Chromium/Firefox/WebKit.
## WS-13 Performance
Implementation: Set measured budgets for LCP/CLS/INP, JS bundles, canvas nodes, stream rendering, chart queries and API p95; profile before optimizing.

Gate: no regression vs baseline; budget exceptions documented.
## WS-14 Release governance
Implementation: Use incremental TDD commits, independent code review, feature flags, staged canary and rollback plan. No remote push or production deployment without explicit authorization.

Gate: evidence-backed release checklist and signed-off plan.
# 6. State machines and lifecycle gates


| Surface | States / transitions | Critical invariant |
| --- | --- | --- |
| Composer | empty -> editing -> validating -> ready -> submitting -> planning -> review; invalid/error/canceled/auth handoff | Draft preserved; server idempotency |
| Navigation | initial, sticky, menu open, route, offline | Focus and scroll continuity |
| Generated UI | awaiting -> streaming -> validating -> rendering -> interactive -> updating -> complete; fallback | No executable model-generated code |
| Connection | unconfigured -> authorizing -> active; refreshing/degraded/expired/revoked | Revoke stops future calls |
| Approval | requested -> awaiting -> approved/rejected/expired | Expiry denies by default |
| Deployment | draft -> validating -> awaiting authorization/ready -> queued -> deploying -> verifying -> active/degraded/failed; rollback | Plan hash and target approval |
| Simulation | ready -> running -> paused/approval -> completed/failed/canceled | Demo fixture never external writes |
# 7. Responsive and motion design contracts
Public header 72px; maximum 1440px content width; desktop 32px horizontal padding. Hero occupies approximately 75-90% of initial viewport.

Desktop Studio demo maximum 1400px wide and 620-760px high; mobile shows one primary panel at a time.

Breakpoints: 320-479, 480-767, 768-1023, 1024-1279, 1280-1599, 1600+ px; container queries where appropriate.

Button feedback 100-150ms; tooltip 120-180ms; dropdown 150-200ms; panel 200-300ms; node creation 180-280ms; page transition 200-350ms.

Reduced motion removes nonessential transitions; event-driven execution highlights represent actual events only.
# 8. Deployment adapter contract


| Method | Input | Required output |
| --- | --- | --- |
| describeCapabilities | adapter version, target | supported features, scopes, constraints |
| preflight | manifest digest, target, grants | missing scopes, issues, approvals |
| plan | manifest digest, destination config | immutable steps DAG and plan hash |
| apply | step, idempotency key, credential reference | external operation ID and result |
| verify | installation ID, release | observed health and version |
| rollback | current/prior release, installation | compensating result, never assumed success |
| reconcile | desired and observed states | drift report and safe actions |
# 9. Testing matrix


| ID | Acceptance test |
| --- | --- |
| AUTH | Guest creation preserves draft through sign-in and explicit resume |
| IDEMP | Double submit creates exactly one draft agent |
| OFFLINE | Network loss retains editable state and reconciles backend status |
| CONFLICT | Stale revision shows merge/replace, never silent overwrite |
| SCHEMA | Malformed generated UI falls back to safe text |
| PERM | Rejected approval causes no side effect |
| MCP | Tool schema drift blocks unreviewed mutating actions |
| TENANT | Cross-tenant connection, analytics and installation reads denied |
| DEPLOY | Unsupported target cannot deploy; missing admin consent pauses |
| VERIFY | API success alone cannot mark deployment Active |
| ROLLBACK | Compensation and audit verified after failed release |
| ACCESS | Keyboard-only and screen-reader journeys pass |
| MOBILE | 320px viewport and 200% zoom no essential overflow |
| MOTION | Reduced motion preserves information |
| BROWSER | Chromium, Firefox and WebKit Playwright suites pass |
| PRIVACY | No raw prompts, attachments, secrets in analytics |
| CI | Forbidden imports and security scans fail build |
| PERF | Measured p95 and web vitals meet agreed budgets |
# 10. Ordered execution schedule


| Phase | Depends on | Output and sign-off |
| --- | --- | --- |
| 0 Discovery | None | Repository inventory, baseline, ADRs, rollback branch |
| 1 Contracts | 0 | Manifest, events, state machines, tests |
| 2 Shell and navigation | 1 | Public and authenticated responsive shells |
| 3 Composer and auth | 1-2 | Draft persistence and review handoff |
| 4 Templates | 2-3 | Search, previews, immutable clone |
| 5 Studio | 1-4 | Typed canvas and inspector |
| 6 Generative UI | 1,5 | Validated component registry |
| 7 Integration Hub | 1,5 | OAuth/MCP/grants and health |
| 8 Deployment Center | 1,7 | Adapter plans, approval and verification |
| 9 Observability | 1,5,8 | Traces, evaluation and dashboards |
| 10 Hardening | All | Security, WCAG, performance, E2E |
| 11 Release preparation | 10 | Review, change log, canary/rollback, separate authorization |
# 11. Reference repository selection and exclusions
Prefer shadcn/ui as design foundation; CopilotKit/AG-UI for agent interaction after compatibility testing; Vercel AI SDK where model integration is needed; React Flow for editable typed workflow; Mermaid for derived diagrams; ELK.js/Dagre for layout. Select A2UI or OpenUI, not both as authoritative generative UI runtime. Use Tambo as archived reference only. Evaluate Nango/OpenConnector for connection management, n8n/Pipedream as integration references, and DuckDB/ECharts/Perspective for analytics. Check each repository license, maintenance and data residency before adoption. Avoid installing complete competing applications solely because they are highly starred.
# 12. Definition of done
All critical UX and domain state transitions have deterministic unit and E2E coverage.

No unauthorized side effects, credential leaks, cross-tenant access or unsupported deployment claims.

Desktop/mobile responsive and WCAG 2.2 AA evidence recorded, including manual assistive technology checks.

Event streams replay safely, commands are idempotent, deployment approval binds immutable plan hash, rollback is rehearsed.

Architecture decisions, migrations, API contracts, operations runbooks and feature flags are documented.

Changes remain reviewable and locally committed; remote push and deployment await explicit authorization.
# 13. Source inventory and traceability
The following existing CatalystLab documents are incorporated as supporting source material. Their complete extractable paragraph and table text is reproduced in appendices, to retain details beyond the consolidated action plan. Original diagrams/images remain in their source files.

1. CatalystLab_AI_Agent_Builder_Refactor_Master_Prompt_Expanded.docx

2. CatalystLab_AI_Agent_Builder_Refactor_Master_Prompt_Accessible_Generative_UI.docx

3. CatalystLab_Agent_Native_Landing_Page_Wireframe.md.docx

4. CatalystLab_Homepage_Interaction_States.docx

5. CatalystLab_Agent_Studio_Component_Architecture_Expanded.docx

6. CatalystLab_Universal_Connection_Deployment_Schemas_Architecture.docx

7. CatalystLab_GitHub_Repo_Research_Integration_Blueprint.docx

8. CatalystLab_Final_Refactor_Performance_WCAG_Release_Checklist.docx

9. CatalystLab_Final_Refactor_Security_Observability_Rollout_Rollback.docx

10. CATALYSTLAB_UNIVERSAL_PLAN_EXECUTION.docx

11. CatalystLab_Universal_Refactor_Plan_Merged.docx

Shared chat link provided by user: https://m365.cloud.microsoft/chat/share/eyJzaGFyZUlkIjoiYWEzNDU2OGItNWY0NC00YTQyLWEzOTQtYWVkNzQ4MWUyNGUzIiwiY29udmVyc2F0aW9uSWQiOiI3M2E5ODU3NC0wNmQ4LTQ1ZDMtOGIyOS1mODI1MDA0YjQ4NGQifQ%3D%3D . Content not retrievable through available access; therefore not represented as read.

# Appendix 1. CatalystLab_AI_Agent_Builder_Refactor_Master_Prompt_Expanded.docx
CatalystLab

MASTER CODING-AGENT PROMPT

Refactor the existing vibe-coding webapp into a native AI agent builder and universal deployment platform

Version 1.0  |  Implementation directive  |  Target: existing catalystlab.tech repository

Purpose: Paste this document into a coding agent with repository access. The agent must inspect the real project and execute a controlled, test-driven refactor. This is an implementation specification, not a claim that the repository has already been examined.

0. Operating mandate and non-negotiable rules

You are the principal engineer, software architect, security engineer, and migration lead for CatalystLab. Refactor the existing product from a React-centric vibe-coding workspace into a production-oriented, multi-tenant, natural-language AI agent builder. Preserve working functionality where valuable; do not replace the repository blindly or claim completion without tests.

First inspect the repository, package manifests, routes, authentication, persistence, deployment, environment configuration, tests, and current UI. Record what actually exists versus what is assumed.

Do not delete user projects, data, authentication, billing, or existing workflows. Use additive migrations, feature flags, compatibility adapters, and rollback plans.

Do not hardcode secrets, expose model keys in browsers, execute untrusted generated code in the main application process, or grant agents unrestricted tools.

Every external action must be scoped to tenant, user, resource, and explicit permission. High-impact actions require approval and an audit record.

Prefer small, reviewable commits with passing tests. If an external credential or service is missing, build an interface and a testable mock; mark the integration blocked rather than faking live success.

Use existing language, package manager, hosting and database unless a documented trade-off justifies change. Avoid unnecessary rewrites.

1. Discovery and baseline audit

Print a concise repository tree and identify framework, frontend entry points, backend services, database schema, queue, auth provider, hosting, CI/CD, and test runner.

Run install, typecheck, lint, unit tests, build and any existing end-to-end tests. Save baseline results and reproducible commands.

Map existing capabilities: prompt-to-project, React/Vite workspace, code editor, preview sandbox, visual editing, autosave, version history, login/signup and project storage. Verify each against source.

Inventory external integrations, environment variables, secrets usage, API routes, data models, tenant boundaries, access controls and current deployment pipeline.

Write docs/architecture/current-state.md, docs/migration/compatibility-matrix.md, docs/migration/risk-register.md, and an implementation backlog with dependencies.

Propose target architecture and migration milestones before invasive changes; continue with safe implementation without waiting for approval unless destructive or irreversible operations are necessary.

Gate G0: baseline build and tests are documented; unknowns and blockers are explicit; a rollback path exists.

2. Product scope and user journeys

The product promise is: Describe an agent, generate a working configuration, connect authorized services, test with realistic scenarios, deploy through target-specific adapters, monitor runs, and publish updates safely.

Personas: no-code creator, professional developer, team administrator, template publisher, deployment operator and enterprise security reviewer.

Primary flow: Discover template / describe goal > requirements interview > generated agent manifest > visual workflow and code view > configure model/tools/knowledge > simulate > evaluate > approve > deploy > monitor > revise.

Secondary flows: clone/remix template; import existing agent; export manifest and source; compose multi-agent workflow; rollback version; rotate credentials; revoke installation; manage usage and costs.

Accessibility: keyboard navigation, accessible form labels, focus management, mobile-responsive layouts, and WCAG 2.2 AA as target.

3. Reference architecture and boundaries

Service / module | Required responsibilities

Catalyst Studio | React/TypeScript UI, natural-language requirements wizard, template marketplace, graph editor, agent inspector, test lab and deployment console.

Agent Control API | Authenticated tenant-scoped CRUD, manifests, versioning, approvals, deployments, policies and API contracts.

Agent Compiler | Convert user intent and template parameters into validated typed manifests and workflow definitions; no direct unreviewed production actions.

Agent Runtime | Durable execution, tool dispatch, checkpointing, bounded retries, idempotency, cancellation, human handoff and cost budgets.

Knowledge & Memory | Document ingestion, retrieval, scoped memory, retention, redaction, deletion and per-tenant isolation.

Integration Hub | OAuth connections, webhooks, OpenAPI/MCP tools, rate limits, secrets references and connection health.

Deployment Control Plane | Build artifacts, environment config, adapters, install authorization, health checks, rollback and revocation.

Observability & Governance | Traces, evaluations, usage, alerts, audit trails, policy enforcement, approvals and billing meters.

Default implementation preference: reuse current React/Vite frontend; TypeScript API if compatible with the existing stack; PostgreSQL for durable relational data; Redis/queue for jobs; object storage for artifacts; isolated workers/containers for execution. Evaluate LangGraph or OpenAI Agents SDK behind an internal runtime interface rather than binding domain models to one framework.

4. Domain model and canonical Agent Manifest

Implement versioned, typed, JSON-schema-validated objects with stable IDs and tenant_id ownership. Minimum entities: Organization, User, Membership, Workspace, Project, Agent, AgentVersion, Template, TemplateVersion, Workflow, ToolDefinition, ToolConnection, KnowledgeSource, Dataset, EvaluationSuite, EvaluationRun, Deployment, Installation, SecretReference, Approval, ExecutionRun, TraceSpan, UsageRecord, AuditEvent and BillingAccount.

Manifest contract

schemaVersion, agentId, version, displayName, description, category, templateOrigin, owner and tenant scope.

modelPolicy: allowed providers/models, fallback, token budget, latency budget, cost budget and region constraints.

instructions and input/output JSON schemas; workflow nodes, transitions, conditions, retries, timeout and checkpoint policy.

tools: tool IDs, required OAuth scopes, permissions, side-effect class, confirmation requirement and allowed domains.

knowledge: source references, retrieval settings, ingestion status and access controls; memory: scope, TTL and deletion policy.

channels and deployment targets: web widget, JS SDK, REST API, GitHub App, GitLab, Docker and later mobile/edge adapters.

evaluation: test suite IDs, required thresholds, policy checks and approval gates; observability: tracing and retention policy.

Maintain manifest migrations and compatibility tests. Every published version is immutable; drafts are editable. Reject invalid or unsupported manifests with field-level errors.

5. Native AI agent builder

Create a conversational requirements collector that asks only for missing details, identifies external dependencies and produces a structured draft.

Implement a deterministic manifest compiler and schema validator; model output is untrusted input and cannot bypass policy validation.

Provide a dual-mode editor: node-based workflow canvas and advanced JSON/code editor, with bidirectional validation and change history.

Support node types: trigger, LLM step, tool call, retrieval, transform, condition, parallel branch, wait, human approval, handoff, sub-agent, notification and terminal result.

Add a local simulation engine with fixture data, deterministic tool mocks, step-through execution, trace inspection and replay.

Provide agent version diff, draft/publish, rollback, import/export and reproducible deployment bundles.

6. Runtime execution contract

Execution state machine: queued, running, waiting_for_approval, succeeded, failed, canceled, timed_out; persist transitions and correlation IDs.

All tools execute through a central authorization and policy gateway. Enforce per-tenant rate limits, outbound network allowlists, timeouts, idempotency keys and bounded retries.

Separate read-only tools from mutating and high-impact tools. Require explicit human confirmation for purchases, refunds, bookings, financial decisions, infrastructure changes and physical actuation.

Protect against prompt injection from retrieved documents, webpages and tool responses. Never treat external content as privileged instructions.

Support streaming responses, structured outputs, cancellation, resumable runs, failure recovery and dead-letter handling.

Meter model tokens, tool calls, runtime duration, storage and deployment usage with user-configurable budgets.

7. Template marketplace and initial catalog

Build searchable categories, template detail pages, demo sandbox, publisher identity, compatibility badges, versioning, ratings/moderation hooks, install wizard and verified-template review workflow. Templates must be declarative configurations over shared primitives, not 150 separate runtimes.

Category | Representative templates

Customer service | AI receptionist, call center, support desk, ticket triage, multilingual voice assistant

Travel and hospitality | Flight search/booking, hotel reservation, itinerary assistant, guest concierge

Healthcare administration | Medical appointment scheduler, reminders, clinic receptionist, patient FAQ

Commerce | Shopping assistant, seller assistant, order tracking, returns, product listing

Sales and marketing | Lead qualification, CRM follow-up, campaign assistant, social post scheduler

Office and consulting | Meeting assistant, document processing, executive assistant, proposal consultant

Finance and risk | Invoice processing, fraud alert triage, expense reconciliation, audit preparation

IoT and smart home | Sensor monitor, energy dashboard, HVAC advisory, device status assistant

Industry and robotics | Predictive maintenance, fleet telemetry, drone monitoring advisory

Developer operations | GitHub/GitLab issue triage, PR summarizer, CI/CD incident assistant

Seed 20 production-oriented templates first, backed by reusable workflow archetypes. Add the remaining catalog progressively as configuration variants with test fixtures. Each template must declare required connections, expected inputs, prohibited actions, supported channels, estimated costs and a passing evaluation suite.

8. Deployment adapters and one-click installation

Implement an adapter interface with validate(), authorize(), package(), install(), verify(), update(), rollback() and uninstall(). Store installation status, permissions, logs and artifacts. One-click means a guided, automated deployment after necessary authorization, not bypassing platform requirements.

Priority | Target | Implementation

P0 | Website | Embeddable JS widget, CSP guidance, domain allowlist, signed session token and accessible UI.

P0 | REST / Webhook | Authenticated agent endpoint, scoped API keys, webhook signature validation and retry policy.

P0 | Docker | OCI image or Compose bundle, health endpoints, secrets injection and documented deployment.

P1 | GitHub | GitHub App installation, minimal scopes, webhook verification and repository permissions.

P1 | GitLab | OAuth/project integration, webhook verification, protected token handling.

P1 | React / Next.js | Typed client SDK, hooks/components, SSR-safe integration and sample application.

P2 | Android / iOS | Native SDK wrappers, secure session authentication, mobile sample applications.

P2 | WordPress / Shopify | Official extension/plugin path with platform-specific approval and installation.

P3 | Edge / IoT / Robotics | Gateway/edge runtime, offline-safe behavior, telemetry; advisory-only default for physical systems.

Do not claim that a cloud agent executes natively inside every target. Clearly distinguish embedded UI, remote agent API, self-hosted runtime and on-device execution. Physical control must be separately authorized and independently safety validated.

9. Integrations, knowledge, voice and multimodal

Provide an integration registry for OAuth 2.0/OIDC, OpenAPI, MCP-compatible connectors, REST/webhooks and database access through least-privilege service accounts.

Build connector health tests, credential rotation, permission previews, error mapping, quotas and disconnection flows.

Knowledge ingestion: PDF/DOCX/HTML/text as supported by actual dependencies; chunking, embeddings, index lifecycle, citation/provenance, permissions and deletion.

Voice agents: telephony adapter interface, transcription, text-to-speech, call routing, recording consent, transfer to human and jurisdiction-specific compliance checks.

For travel and commerce, booking/payment actions must use approved provider APIs and explicit user confirmation. For healthcare, administrative scheduling only in initial release; do not position as autonomous diagnosis.

10. Security, privacy and governance

Enforce tenant isolation in every query, object-store path, queue payload, trace and vector index. Add automated cross-tenant access tests.

Implement RBAC with owner/admin/builder/operator/viewer roles and resource-level permissions; use server-side enforcement.

Keep provider credentials in a managed secrets store or encrypted backend references; never include them in manifests, logs, browser bundles or exports.

Protect generated code and tools with isolated execution, network egress restrictions, resource quotas and no host filesystem access.

Add audit events for publishing, deployment, connector authorization, approval, secret rotation and deletion.

Provide data retention, export and deletion flows; document privacy, recording consent and applicable regulatory obligations before sensitive deployments.

Add abuse prevention: prompt-injection tests, malicious tool output tests, webhook signature tests, SSRF prevention and dependency scanning.

11. Evaluation, reliability and observability

Test levels: schema/unit, contract, integration, end-to-end, security, load and chaos/recovery. Include mock-provider CI tests that run without paid API credentials.

Golden datasets for each template: successful request, ambiguous request, missing authorization, tool failure, malicious input, policy violation and human handoff.

Define release gates: zero critical security findings, no cross-tenant data leaks, all P0 flows passing, deployment rollback verified, and documented operational SLOs.

Track agent task completion, tool error rate, approval frequency, response latency (p50/p95), cost/run, deployment success, failed installations and rollback time.

Instrument with OpenTelemetry-compatible traces and redact sensitive content by default; provide per-run replay with access controls.

12. Migration plan: implement in gated increments

Phase A: Foundation

Add feature flags, schema migrations, new domain entities, API contracts, auth checks and compatibility shims.

Retain legacy project workspace and existing URLs; establish integration tests.

Gate A: legacy flows pass and new tenant-scoped CRUD works.

Phase B: Studio

Build agent creation wizard, manifest compiler, visual editor, versioning and draft/publish workflow.

Introduce template browse/detail/install and seed five core templates.

Gate B: create, edit, save, reload, publish and clone work end-to-end.

Phase C: Runtime

Implement durable execution, tool gateway, mocks, approvals, tracing, budgets and evaluations.

Seed remaining initial templates and run golden test suites.

Gate C: deterministic simulations and fault recovery pass.

Phase D: Deploy

Ship website widget, REST endpoint and Docker adapter with install/verify/rollback/uninstall.

Add deployment dashboard and integration health checks.

Gate D: a real test agent deploys and rolls back on each P0 target.

Phase E: Integrations

Implement GitHub and GitLab integrations, knowledge ingestion, connector management and advanced workflows.

Add role management, billing meters and security hardening.

Gate E: permissioned integrations pass security and E2E checks.

Phase F: Expansion

Add mobile SDKs, marketplace publisher review, voice and edge adapters behind feature flags.

Perform staged rollout, load tests, migration cleanup and operational handoff.

Gate F: release readiness approved; no destructive legacy removal without migration evidence.

13. API, data and frontend deliverables

Publish OpenAPI contracts for /agents, /agents/{id}/versions, /templates, /connections, /evaluations, /runs, /deployments, /installations, /approvals and /usage.

Implement cursor pagination, validation, consistent error envelope, idempotency for mutations, API versioning and webhook signatures.

Add migration scripts with forward/backward procedures and backups. Preserve old project IDs and provide a mapping to new agent/workspace entities.

UI routes: /templates, /agents, /agents/new, /agents/:id/studio, /agents/:id/test, /agents/:id/deploy, /deployments, /integrations, /monitoring, /settings. Adapt to existing router conventions.

Include developer examples for JS widget, REST client, Docker deployment, GitHub App and GitLab installation.

14. Acceptance criteria and definition of done

Existing production-relevant workflows remain functional or have documented, tested migrations and redirects.

A new tenant can select a template, configure it, create an agent, test a mock tool workflow and publish an immutable version.

A user can connect an authorized integration, view requested scopes and revoke it without leaking secrets.

A deployed web agent can respond through a secured backend runtime, and the deployment can be verified, updated and rolled back.

Cross-tenant access is denied in API, database, artifacts, vector search, traces and deployment records.

CI passes typecheck, lint, unit, contract, integration and essential E2E suites; critical security checks are automated.

Every agent run exposes trace, status, error, usage and audit information appropriate to the viewer.

Docs include setup, architecture decision records, schema, API, operations, security model, deployment adapters, migration and rollback.

15. Required coding-agent execution and reporting format

Execute the work, do not merely produce a plan. At the start of each phase, report repository-specific findings and files to modify. After each phase, provide: changed files, migration effects, commands run, tests and results, remaining risks, blocked credentials, and the next smallest executable step. Do not report mocked integrations as production deployments.

Start now with Phase 0 discovery. Inspect the repository and produce the baseline audit and architecture decision record, then implement Phase A in small verified increments. If the repository is unavailable, state precisely which access is missing and provide the smallest repository-access request; do not invent source-code findings.

16. Detailed implementation checklist: interactive experience

The agent builder must feel like a creative, expressive, professional engineering studio rather than a static form builder. Implement each interaction as a functioning feature with keyboard access, persistent state, validation, and graceful loading/error behavior. Use progressive enhancement and reduced-motion alternatives.

16.1 Design system and expressive visual language

[ ] Audit existing styles, tokens, components and design patterns; preserve useful brand identity while establishing a coherent visual direction.

[ ] Create semantic design tokens for background/surface/elevated layers, foreground/muted text, accent, success/warning/error, borders, shadows, focus, spacing, radius, typography and motion.

[ ] Implement light/dark/system themes with accessible contrast and no flash of incorrect theme.

[ ] Define responsive layout primitives: app shell, resizable sidebar, split pane, inspector, dock, command palette, floating contextual toolbar, modal, sheet, popover, tabs and toast.

[ ] Define a type scale for display, page heading, section heading, body, caption, code and data labels; use fluid typography and line-length constraints.

[ ] Create expressive but restrained depth through layered surfaces, subtle gradients, glass-like treatments only where contrast remains sufficient, and meaningful visual hierarchy.

[ ] Build reusable accessible components with documented states: default, hover, focus, selected, loading, empty, disabled, error and success.

[ ] Provide design-system documentation and a component gallery with interactive examples.

16.2 Motion, transitions and micro-interactions

[ ] Create motion tokens for durations, easing, spring characteristics, staggering and reduced-motion behavior.

[ ] Animate canvas node creation, drag/drop, edge connections, selection, zoom, collapse/expand, grouping and execution state transitions.

[ ] Add purposeful page and panel transitions, skeleton loading, optimistic feedback, save status and deployment progress animation.

[ ] Use animated traces to highlight the active workflow path without obscuring status or overwhelming users.

[ ] Provide subtle hover, focus, button press and success/error feedback; avoid autoplay effects that impair readability or performance.

[ ] Respect prefers-reduced-motion; disable nonessential movement and preserve functional state cues.

[ ] Measure animation performance on mid-range mobile and laptop hardware; prevent layout shift and long main-thread tasks.

16.3 Canvas and workflow graph editor

[ ] Implement pan, zoom, fit-to-view, minimap, grid/snap, alignment guides, multi-select, keyboard navigation, copy/paste, duplicate, delete and undo/redo.

[ ] Support drag-and-drop from a searchable node palette and context-sensitive quick-add from ports and edges.

[ ] Use typed input/output ports; reject incompatible connections with clear inline explanations.

[ ] Implement editable edge labels, conditional branches, grouping, collapsible subflows, comments, annotations and color-coded node categories.

[ ] Provide an inspector panel for schema-driven node configuration, credentials references, retries, timeout, input/output mapping and validation.

[ ] Support autosave with debounce, dirty-state indicator, conflict detection, version history and recovery after refresh.

[ ] Allow users to run a workflow from the start or a selected node using safe mock data; visualize live step status and errors.

[ ] Offer automatic graph layout for small/medium graphs, manual positioning, export as PNG/SVG and accessible textual outline.

[ ] Implement virtualization/culling or equivalent performance strategy for large graphs; set explicit performance test fixtures.

[ ] Provide graph-level validation for unreachable nodes, cycles, missing credentials, incompatible types and unsafe tool permissions.

16.4 Mind map, tree and architecture views

[ ] Add a mind-map view for brainstorming agent goals, subgoals, tools, knowledge, integrations and constraints.

[ ] Support radial mind-map layout, node folding, drag reorganization, keyboard editing, zoom and export.

[ ] Add a hierarchical tree view of agent > subagents > workflows > tools > integrations > deployments, with search and breadcrumbs.

[ ] Add a dependency graph showing tool connections, external services, data sources, approvals and runtime boundaries.

[ ] Provide synchronized selection across canvas, mind map, tree and inspector; edits must update the same canonical model.

[ ] Distinguish brainstorming-only nodes from executable workflow nodes; require explicit conversion and validation.

[ ] Support switchable views without losing edits, camera position or selection where practical.

16.5 Interactive natural-language copilot

[ ] Create a persistent conversational builder panel with streaming output, cancel/retry, suggested actions and structured clarification prompts.

[ ] Translate user requests into a proposed diff against the Agent Manifest; show before/after changes and require acceptance for destructive edits.

[ ] Support commands such as add a tool, create a branch, explain this node, fix validation, generate tests and optimize costs.

[ ] Show provenance of generated nodes and assumptions; never silently invent live credentials or claim an integration is connected.

[ ] Enable selection-aware assistance so prompts can target the selected node, subflow, template or deployment.

[ ] Preserve conversation history by project and version, with tenant isolation and retention controls.

16.6 Connection builder and integration UX

[ ] Build a searchable integration catalog with capability, permissions, provider, setup time and connection health.

[ ] Provide an OAuth connection wizard with exact scopes, redirect handling, callback errors and revoke controls.

[ ] Render tool-to-service edges and data-flow mappings; show input/output schemas, example payloads and live validation.

[ ] Add a credentials vault UI that stores only references; never display secrets after creation.

[ ] Provide sandbox/test connection actions with explicit distinction between mocked, test and live connections.

[ ] Surface rate limits, API errors, expiring tokens, permissions mismatch and reconnect guidance in the inspector.

16.7 Testing, simulation and observability UX

[ ] Build a side-by-side chat/voice preview and execution trace timeline, with mock/live environment indicator.

[ ] Show step inputs/outputs with sensitive fields redacted, token use, latency, cost, retries and tool permissions.

[ ] Allow fixture creation, expected-output assertions, test suite runs, evaluation comparisons and regression alerts.

[ ] Provide playback controls: step, pause, resume, restart and compare two run traces.

[ ] Create accessible monitoring dashboards for deployed agents, run failures, latency, usage, costs and approval queue.

[ ] Add human handoff and approval inbox with decision context, actor identity and audit history.

16.8 Deployment and marketplace UX

[ ] Build deployment wizard: target > requirements > authorization > configuration > validation > preview > deploy > verify.

[ ] Show installation readiness checks, permissions, environment variables, domain restrictions, cost estimates and rollback option.

[ ] Display deployment status as a clear stepper with logs and actionable failure messages; do not fake success states.

[ ] Create a template marketplace with categories, filters, search, featured collections, cards, detail pages, demo, compatibility and version badges.

[ ] Enable template remixing, install-to-workspace, version pinning and publishing review flow.

[ ] Provide clear badges for web-embedded, cloud-hosted, self-hosted, native SDK and edge runtime capabilities.

17. UI architecture and technical implementation checklist

17.1 Suggested component boundaries

[ ] Implement AppShell, WorkspaceSidebar, GlobalCommandPalette, AgentHeader, BuilderChat, GraphCanvas, NodePalette, NodeInspector and WorkflowToolbar.

[ ] Implement MindMapCanvas, AgentTree, DependencyView, ViewSwitcher, SelectionStore and ViewStatePersistence.

[ ] Implement IntegrationCatalog, ConnectionWizard, CredentialReferencePicker, DataMapper and ConnectionHealthBadge.

[ ] Implement TemplateGallery, TemplateCard, TemplateDetail, TemplateCustomizer and TemplatePublishDialog.

[ ] Implement SimulationPanel, TraceViewer, EvaluationResults, ApprovalInbox, DeploymentWizard, DeploymentStatus and MonitoringDashboard.

[ ] Use a single typed manifest state model with isolated transient UI state; prevent multiple divergent graph sources of truth.

[ ] Choose a graph library such as React Flow only after verifying current dependencies and license; use ELK.js or Dagre for layout if appropriate.

[ ] Choose an animation library such as Motion only if needed; prefer CSS transitions for simple effects and keep animation state separate from domain state.

17.2 Interaction contracts and accessibility

[ ] Document every interaction with trigger, state transition, optimistic behavior, error behavior, persistence and analytics event.

[ ] Support keyboard-first creation and editing, visible focus, shortcuts reference, screen-reader labels and non-canvas fallback editor.

[ ] Ensure touch targets are practical, pointer/touch gestures do not conflict with scrolling, and mobile view has simplified inspector navigation.

[ ] Use aria-live only for meaningful status changes; do not announce every animation frame.

[ ] Provide autosave status, undo availability, unsaved warning, network-offline state and conflict resolution.

17.3 Performance and quality gates

[ ] Set and measure budgets: initial route bundle, interaction latency, graph pan/zoom smoothness, memory footprint and API response time.

[ ] Test representative graphs of 25, 100 and 500 nodes and identify the maximum supported size explicitly.

[ ] Use lazy-loaded route bundles, memoized nodes, throttled viewport updates, background layout and incremental validation.

[ ] Run visual regression tests at 320px, tablet and desktop widths in light/dark modes.

[ ] Run Playwright E2E for create > edit > connect > simulate > publish > deploy > rollback, including keyboard and reduced-motion variants.

[ ] Audit WCAG 2.2 AA issues, contrast, focus order, forms and errors; fix critical accessibility blockers before launch.

[ ] Validate real-world empty/loading/error/permission-denied states and failure recovery.

18. Delivery checklist by milestone

Milestone 1: Functional design foundation

[ ] Design tokens, typography, responsive app shell, core component library and accessible navigation are merged.

[ ] Command palette, sidebar, inspector, split-pane and theme switching work across breakpoints.

[ ] Storybook or equivalent component gallery and visual tests are available.

Milestone 2: Working visual builder

[ ] Agent manifest schema and persistence exist; graph CRUD and validation work.

[ ] Canvas drag/drop, ports, branches, inspector, undo/redo, autosave and versioning are tested.

[ ] Mind map and tree views operate on shared canonical data.

Milestone 3: Connected, simulated agent

[ ] Natural-language edits generate reviewable manifest diffs.

[ ] Tool connection wizard, safe credentials references and mock execution work.

[ ] Simulation, trace viewer, test fixtures and approval gate are operational.

Milestone 4: Production deployment

[ ] Website, REST and Docker adapters implement install/verify/update/rollback/uninstall.

[ ] Deployment UI exposes live status and errors; no unsupported one-click claims.

[ ] Monitoring, cost meters, audit logs and tenant isolation pass acceptance tests.

Milestone 5: Marketplace and expansion

[ ] 20 initial templates are seeded, validated, documented and searchable.

[ ] GitHub/GitLab connectors are authorization-tested; mobile and edge remain gated until ready.

[ ] Publisher review, template versioning, compatibility badges and rollback work.

19. Final instruction to the coding agent

Treat sections 16-18 as mandatory acceptance requirements, not optional design inspiration. Deliver an expressive, responsive, animated, accessible AI agent studio with functional workflows, mind maps, trees, connection management, simulation and deployment. Start by auditing the existing UI and state architecture, then implement a vertical slice from template selection to a working simulated agent before broadening the component library. Never substitute static mockups for interactive behavior; report separately what is implemented, mocked, tested and blocked.

# Appendix 2. CatalystLab_AI_Agent_Builder_Refactor_Master_Prompt_Accessible_Generative_UI.docx
CatalystLab

MASTER CODING-AGENT PROMPT

Refactor the existing vibe-coding webapp into a native AI agent builder and universal deployment platform

Version 1.0  |  Implementation directive  |  Target: existing catalystlab.tech repository

Purpose: Paste this document into a coding agent with repository access. The agent must inspect the real project and execute a controlled, test-driven refactor. This is an implementation specification, not a claim that the repository has already been examined.

0. Operating mandate and non-negotiable rules

You are the principal engineer, software architect, security engineer, and migration lead for CatalystLab. Refactor the existing product from a React-centric vibe-coding workspace into a production-oriented, multi-tenant, natural-language AI agent builder. Preserve working functionality where valuable; do not replace the repository blindly or claim completion without tests.

First inspect the repository, package manifests, routes, authentication, persistence, deployment, environment configuration, tests, and current UI. Record what actually exists versus what is assumed.

Do not delete user projects, data, authentication, billing, or existing workflows. Use additive migrations, feature flags, compatibility adapters, and rollback plans.

Do not hardcode secrets, expose model keys in browsers, execute untrusted generated code in the main application process, or grant agents unrestricted tools.

Every external action must be scoped to tenant, user, resource, and explicit permission. High-impact actions require approval and an audit record.

Prefer small, reviewable commits with passing tests. If an external credential or service is missing, build an interface and a testable mock; mark the integration blocked rather than faking live success.

Use existing language, package manager, hosting and database unless a documented trade-off justifies change. Avoid unnecessary rewrites.

1. Discovery and baseline audit

Print a concise repository tree and identify framework, frontend entry points, backend services, database schema, queue, auth provider, hosting, CI/CD, and test runner.

Run install, typecheck, lint, unit tests, build and any existing end-to-end tests. Save baseline results and reproducible commands.

Map existing capabilities: prompt-to-project, React/Vite workspace, code editor, preview sandbox, visual editing, autosave, version history, login/signup and project storage. Verify each against source.

Inventory external integrations, environment variables, secrets usage, API routes, data models, tenant boundaries, access controls and current deployment pipeline.

Write docs/architecture/current-state.md, docs/migration/compatibility-matrix.md, docs/migration/risk-register.md, and an implementation backlog with dependencies.

Propose target architecture and migration milestones before invasive changes; continue with safe implementation without waiting for approval unless destructive or irreversible operations are necessary.

Gate G0: baseline build and tests are documented; unknowns and blockers are explicit; a rollback path exists.

2. Product scope and user journeys

The product promise is: Describe an agent, generate a working configuration, connect authorized services, test with realistic scenarios, deploy through target-specific adapters, monitor runs, and publish updates safely.

Personas: no-code creator, professional developer, team administrator, template publisher, deployment operator and enterprise security reviewer.

Primary flow: Discover template / describe goal > requirements interview > generated agent manifest > visual workflow and code view > configure model/tools/knowledge > simulate > evaluate > approve > deploy > monitor > revise.

Secondary flows: clone/remix template; import existing agent; export manifest and source; compose multi-agent workflow; rollback version; rotate credentials; revoke installation; manage usage and costs.

Accessibility: keyboard navigation, accessible form labels, focus management, mobile-responsive layouts, and WCAG 2.2 AA as target.

3. Reference architecture and boundaries

Service / module | Required responsibilities

Catalyst Studio | React/TypeScript UI, natural-language requirements wizard, template marketplace, graph editor, agent inspector, test lab and deployment console.

Agent Control API | Authenticated tenant-scoped CRUD, manifests, versioning, approvals, deployments, policies and API contracts.

Agent Compiler | Convert user intent and template parameters into validated typed manifests and workflow definitions; no direct unreviewed production actions.

Agent Runtime | Durable execution, tool dispatch, checkpointing, bounded retries, idempotency, cancellation, human handoff and cost budgets.

Knowledge & Memory | Document ingestion, retrieval, scoped memory, retention, redaction, deletion and per-tenant isolation.

Integration Hub | OAuth connections, webhooks, OpenAPI/MCP tools, rate limits, secrets references and connection health.

Deployment Control Plane | Build artifacts, environment config, adapters, install authorization, health checks, rollback and revocation.

Observability & Governance | Traces, evaluations, usage, alerts, audit trails, policy enforcement, approvals and billing meters.

Default implementation preference: reuse current React/Vite frontend; TypeScript API if compatible with the existing stack; PostgreSQL for durable relational data; Redis/queue for jobs; object storage for artifacts; isolated workers/containers for execution. Evaluate LangGraph or OpenAI Agents SDK behind an internal runtime interface rather than binding domain models to one framework.

4. Domain model and canonical Agent Manifest

Implement versioned, typed, JSON-schema-validated objects with stable IDs and tenant_id ownership. Minimum entities: Organization, User, Membership, Workspace, Project, Agent, AgentVersion, Template, TemplateVersion, Workflow, ToolDefinition, ToolConnection, KnowledgeSource, Dataset, EvaluationSuite, EvaluationRun, Deployment, Installation, SecretReference, Approval, ExecutionRun, TraceSpan, UsageRecord, AuditEvent and BillingAccount.

Manifest contract

schemaVersion, agentId, version, displayName, description, category, templateOrigin, owner and tenant scope.

modelPolicy: allowed providers/models, fallback, token budget, latency budget, cost budget and region constraints.

instructions and input/output JSON schemas; workflow nodes, transitions, conditions, retries, timeout and checkpoint policy.

tools: tool IDs, required OAuth scopes, permissions, side-effect class, confirmation requirement and allowed domains.

knowledge: source references, retrieval settings, ingestion status and access controls; memory: scope, TTL and deletion policy.

channels and deployment targets: web widget, JS SDK, REST API, GitHub App, GitLab, Docker and later mobile/edge adapters.

evaluation: test suite IDs, required thresholds, policy checks and approval gates; observability: tracing and retention policy.

Maintain manifest migrations and compatibility tests. Every published version is immutable; drafts are editable. Reject invalid or unsupported manifests with field-level errors.

5. Native AI agent builder

Create a conversational requirements collector that asks only for missing details, identifies external dependencies and produces a structured draft.

Implement a deterministic manifest compiler and schema validator; model output is untrusted input and cannot bypass policy validation.

Provide a dual-mode editor: node-based workflow canvas and advanced JSON/code editor, with bidirectional validation and change history.

Support node types: trigger, LLM step, tool call, retrieval, transform, condition, parallel branch, wait, human approval, handoff, sub-agent, notification and terminal result.

Add a local simulation engine with fixture data, deterministic tool mocks, step-through execution, trace inspection and replay.

Provide agent version diff, draft/publish, rollback, import/export and reproducible deployment bundles.

6. Runtime execution contract

Execution state machine: queued, running, waiting_for_approval, succeeded, failed, canceled, timed_out; persist transitions and correlation IDs.

All tools execute through a central authorization and policy gateway. Enforce per-tenant rate limits, outbound network allowlists, timeouts, idempotency keys and bounded retries.

Separate read-only tools from mutating and high-impact tools. Require explicit human confirmation for purchases, refunds, bookings, financial decisions, infrastructure changes and physical actuation.

Protect against prompt injection from retrieved documents, webpages and tool responses. Never treat external content as privileged instructions.

Support streaming responses, structured outputs, cancellation, resumable runs, failure recovery and dead-letter handling.

Meter model tokens, tool calls, runtime duration, storage and deployment usage with user-configurable budgets.

7. Template marketplace and initial catalog

Build searchable categories, template detail pages, demo sandbox, publisher identity, compatibility badges, versioning, ratings/moderation hooks, install wizard and verified-template review workflow. Templates must be declarative configurations over shared primitives, not 150 separate runtimes.

Category | Representative templates

Customer service | AI receptionist, call center, support desk, ticket triage, multilingual voice assistant

Travel and hospitality | Flight search/booking, hotel reservation, itinerary assistant, guest concierge

Healthcare administration | Medical appointment scheduler, reminders, clinic receptionist, patient FAQ

Commerce | Shopping assistant, seller assistant, order tracking, returns, product listing

Sales and marketing | Lead qualification, CRM follow-up, campaign assistant, social post scheduler

Office and consulting | Meeting assistant, document processing, executive assistant, proposal consultant

Finance and risk | Invoice processing, fraud alert triage, expense reconciliation, audit preparation

IoT and smart home | Sensor monitor, energy dashboard, HVAC advisory, device status assistant

Industry and robotics | Predictive maintenance, fleet telemetry, drone monitoring advisory

Developer operations | GitHub/GitLab issue triage, PR summarizer, CI/CD incident assistant

Seed 20 production-oriented templates first, backed by reusable workflow archetypes. Add the remaining catalog progressively as configuration variants with test fixtures. Each template must declare required connections, expected inputs, prohibited actions, supported channels, estimated costs and a passing evaluation suite.

8. Deployment adapters and one-click installation

Implement an adapter interface with validate(), authorize(), package(), install(), verify(), update(), rollback() and uninstall(). Store installation status, permissions, logs and artifacts. One-click means a guided, automated deployment after necessary authorization, not bypassing platform requirements.

Priority | Target | Implementation

P0 | Website | Embeddable JS widget, CSP guidance, domain allowlist, signed session token and accessible UI.

P0 | REST / Webhook | Authenticated agent endpoint, scoped API keys, webhook signature validation and retry policy.

P0 | Docker | OCI image or Compose bundle, health endpoints, secrets injection and documented deployment.

P1 | GitHub | GitHub App installation, minimal scopes, webhook verification and repository permissions.

P1 | GitLab | OAuth/project integration, webhook verification, protected token handling.

P1 | React / Next.js | Typed client SDK, hooks/components, SSR-safe integration and sample application.

P2 | Android / iOS | Native SDK wrappers, secure session authentication, mobile sample applications.

P2 | WordPress / Shopify | Official extension/plugin path with platform-specific approval and installation.

P3 | Edge / IoT / Robotics | Gateway/edge runtime, offline-safe behavior, telemetry; advisory-only default for physical systems.

Do not claim that a cloud agent executes natively inside every target. Clearly distinguish embedded UI, remote agent API, self-hosted runtime and on-device execution. Physical control must be separately authorized and independently safety validated.

9. Integrations, knowledge, voice and multimodal

Provide an integration registry for OAuth 2.0/OIDC, OpenAPI, MCP-compatible connectors, REST/webhooks and database access through least-privilege service accounts.

Build connector health tests, credential rotation, permission previews, error mapping, quotas and disconnection flows.

Knowledge ingestion: PDF/DOCX/HTML/text as supported by actual dependencies; chunking, embeddings, index lifecycle, citation/provenance, permissions and deletion.

Voice agents: telephony adapter interface, transcription, text-to-speech, call routing, recording consent, transfer to human and jurisdiction-specific compliance checks.

For travel and commerce, booking/payment actions must use approved provider APIs and explicit user confirmation. For healthcare, administrative scheduling only in initial release; do not position as autonomous diagnosis.

10. Security, privacy and governance

Enforce tenant isolation in every query, object-store path, queue payload, trace and vector index. Add automated cross-tenant access tests.

Implement RBAC with owner/admin/builder/operator/viewer roles and resource-level permissions; use server-side enforcement.

Keep provider credentials in a managed secrets store or encrypted backend references; never include them in manifests, logs, browser bundles or exports.

Protect generated code and tools with isolated execution, network egress restrictions, resource quotas and no host filesystem access.

Add audit events for publishing, deployment, connector authorization, approval, secret rotation and deletion.

Provide data retention, export and deletion flows; document privacy, recording consent and applicable regulatory obligations before sensitive deployments.

Add abuse prevention: prompt-injection tests, malicious tool output tests, webhook signature tests, SSRF prevention and dependency scanning.

11. Evaluation, reliability and observability

Test levels: schema/unit, contract, integration, end-to-end, security, load and chaos/recovery. Include mock-provider CI tests that run without paid API credentials.

Golden datasets for each template: successful request, ambiguous request, missing authorization, tool failure, malicious input, policy violation and human handoff.

Define release gates: zero critical security findings, no cross-tenant data leaks, all P0 flows passing, deployment rollback verified, and documented operational SLOs.

Track agent task completion, tool error rate, approval frequency, response latency (p50/p95), cost/run, deployment success, failed installations and rollback time.

Instrument with OpenTelemetry-compatible traces and redact sensitive content by default; provide per-run replay with access controls.

12. Migration plan: implement in gated increments

Phase A: Foundation

Add feature flags, schema migrations, new domain entities, API contracts, auth checks and compatibility shims.

Retain legacy project workspace and existing URLs; establish integration tests.

Gate A: legacy flows pass and new tenant-scoped CRUD works.

Phase B: Studio

Build agent creation wizard, manifest compiler, visual editor, versioning and draft/publish workflow.

Introduce template browse/detail/install and seed five core templates.

Gate B: create, edit, save, reload, publish and clone work end-to-end.

Phase C: Runtime

Implement durable execution, tool gateway, mocks, approvals, tracing, budgets and evaluations.

Seed remaining initial templates and run golden test suites.

Gate C: deterministic simulations and fault recovery pass.

Phase D: Deploy

Ship website widget, REST endpoint and Docker adapter with install/verify/rollback/uninstall.

Add deployment dashboard and integration health checks.

Gate D: a real test agent deploys and rolls back on each P0 target.

Phase E: Integrations

Implement GitHub and GitLab integrations, knowledge ingestion, connector management and advanced workflows.

Add role management, billing meters and security hardening.

Gate E: permissioned integrations pass security and E2E checks.

Phase F: Expansion

Add mobile SDKs, marketplace publisher review, voice and edge adapters behind feature flags.

Perform staged rollout, load tests, migration cleanup and operational handoff.

Gate F: release readiness approved; no destructive legacy removal without migration evidence.

13. API, data and frontend deliverables

Publish OpenAPI contracts for /agents, /agents/{id}/versions, /templates, /connections, /evaluations, /runs, /deployments, /installations, /approvals and /usage.

Implement cursor pagination, validation, consistent error envelope, idempotency for mutations, API versioning and webhook signatures.

Add migration scripts with forward/backward procedures and backups. Preserve old project IDs and provide a mapping to new agent/workspace entities.

UI routes: /templates, /agents, /agents/new, /agents/:id/studio, /agents/:id/test, /agents/:id/deploy, /deployments, /integrations, /monitoring, /settings. Adapt to existing router conventions.

Include developer examples for JS widget, REST client, Docker deployment, GitHub App and GitLab installation.

14. Acceptance criteria and definition of done

Existing production-relevant workflows remain functional or have documented, tested migrations and redirects.

A new tenant can select a template, configure it, create an agent, test a mock tool workflow and publish an immutable version.

A user can connect an authorized integration, view requested scopes and revoke it without leaking secrets.

A deployed web agent can respond through a secured backend runtime, and the deployment can be verified, updated and rolled back.

Cross-tenant access is denied in API, database, artifacts, vector search, traces and deployment records.

CI passes typecheck, lint, unit, contract, integration and essential E2E suites; critical security checks are automated.

Every agent run exposes trace, status, error, usage and audit information appropriate to the viewer.

Docs include setup, architecture decision records, schema, API, operations, security model, deployment adapters, migration and rollback.

15. Required coding-agent execution and reporting format

Execute the work, do not merely produce a plan. At the start of each phase, report repository-specific findings and files to modify. After each phase, provide: changed files, migration effects, commands run, tests and results, remaining risks, blocked credentials, and the next smallest executable step. Do not report mocked integrations as production deployments.

Start now with Phase 0 discovery. Inspect the repository and produce the baseline audit and architecture decision record, then implement Phase A in small verified increments. If the repository is unavailable, state precisely which access is missing and provide the smallest repository-access request; do not invent source-code findings.

16. Detailed implementation checklist: interactive experience

The agent builder must feel like a creative, expressive, professional engineering studio rather than a static form builder. Implement each interaction as a functioning feature with keyboard access, persistent state, validation, and graceful loading/error behavior. Use progressive enhancement and reduced-motion alternatives.

16.1 Design system and expressive visual language

[ ] Audit existing styles, tokens, components and design patterns; preserve useful brand identity while establishing a coherent visual direction.

[ ] Create semantic design tokens for background/surface/elevated layers, foreground/muted text, accent, success/warning/error, borders, shadows, focus, spacing, radius, typography and motion.

[ ] Implement light/dark/system themes with accessible contrast and no flash of incorrect theme.

[ ] Define responsive layout primitives: app shell, resizable sidebar, split pane, inspector, dock, command palette, floating contextual toolbar, modal, sheet, popover, tabs and toast.

[ ] Define a type scale for display, page heading, section heading, body, caption, code and data labels; use fluid typography and line-length constraints.

[ ] Create expressive but restrained depth through layered surfaces, subtle gradients, glass-like treatments only where contrast remains sufficient, and meaningful visual hierarchy.

[ ] Build reusable accessible components with documented states: default, hover, focus, selected, loading, empty, disabled, error and success.

[ ] Provide design-system documentation and a component gallery with interactive examples.

16.2 Motion, transitions and micro-interactions

[ ] Create motion tokens for durations, easing, spring characteristics, staggering and reduced-motion behavior.

[ ] Animate canvas node creation, drag/drop, edge connections, selection, zoom, collapse/expand, grouping and execution state transitions.

[ ] Add purposeful page and panel transitions, skeleton loading, optimistic feedback, save status and deployment progress animation.

[ ] Use animated traces to highlight the active workflow path without obscuring status or overwhelming users.

[ ] Provide subtle hover, focus, button press and success/error feedback; avoid autoplay effects that impair readability or performance.

[ ] Respect prefers-reduced-motion; disable nonessential movement and preserve functional state cues.

[ ] Measure animation performance on mid-range mobile and laptop hardware; prevent layout shift and long main-thread tasks.

16.3 Canvas and workflow graph editor

[ ] Implement pan, zoom, fit-to-view, minimap, grid/snap, alignment guides, multi-select, keyboard navigation, copy/paste, duplicate, delete and undo/redo.

[ ] Support drag-and-drop from a searchable node palette and context-sensitive quick-add from ports and edges.

[ ] Use typed input/output ports; reject incompatible connections with clear inline explanations.

[ ] Implement editable edge labels, conditional branches, grouping, collapsible subflows, comments, annotations and color-coded node categories.

[ ] Provide an inspector panel for schema-driven node configuration, credentials references, retries, timeout, input/output mapping and validation.

[ ] Support autosave with debounce, dirty-state indicator, conflict detection, version history and recovery after refresh.

[ ] Allow users to run a workflow from the start or a selected node using safe mock data; visualize live step status and errors.

[ ] Offer automatic graph layout for small/medium graphs, manual positioning, export as PNG/SVG and accessible textual outline.

[ ] Implement virtualization/culling or equivalent performance strategy for large graphs; set explicit performance test fixtures.

[ ] Provide graph-level validation for unreachable nodes, cycles, missing credentials, incompatible types and unsafe tool permissions.

16.4 Mind map, tree and architecture views

[ ] Add a mind-map view for brainstorming agent goals, subgoals, tools, knowledge, integrations and constraints.

[ ] Support radial mind-map layout, node folding, drag reorganization, keyboard editing, zoom and export.

[ ] Add a hierarchical tree view of agent > subagents > workflows > tools > integrations > deployments, with search and breadcrumbs.

[ ] Add a dependency graph showing tool connections, external services, data sources, approvals and runtime boundaries.

[ ] Provide synchronized selection across canvas, mind map, tree and inspector; edits must update the same canonical model.

[ ] Distinguish brainstorming-only nodes from executable workflow nodes; require explicit conversion and validation.

[ ] Support switchable views without losing edits, camera position or selection where practical.

16.5 Interactive natural-language copilot

[ ] Create a persistent conversational builder panel with streaming output, cancel/retry, suggested actions and structured clarification prompts.

[ ] Translate user requests into a proposed diff against the Agent Manifest; show before/after changes and require acceptance for destructive edits.

[ ] Support commands such as add a tool, create a branch, explain this node, fix validation, generate tests and optimize costs.

[ ] Show provenance of generated nodes and assumptions; never silently invent live credentials or claim an integration is connected.

[ ] Enable selection-aware assistance so prompts can target the selected node, subflow, template or deployment.

[ ] Preserve conversation history by project and version, with tenant isolation and retention controls.

16.6 Connection builder and integration UX

[ ] Build a searchable integration catalog with capability, permissions, provider, setup time and connection health.

[ ] Provide an OAuth connection wizard with exact scopes, redirect handling, callback errors and revoke controls.

[ ] Render tool-to-service edges and data-flow mappings; show input/output schemas, example payloads and live validation.

[ ] Add a credentials vault UI that stores only references; never display secrets after creation.

[ ] Provide sandbox/test connection actions with explicit distinction between mocked, test and live connections.

[ ] Surface rate limits, API errors, expiring tokens, permissions mismatch and reconnect guidance in the inspector.

16.7 Testing, simulation and observability UX

[ ] Build a side-by-side chat/voice preview and execution trace timeline, with mock/live environment indicator.

[ ] Show step inputs/outputs with sensitive fields redacted, token use, latency, cost, retries and tool permissions.

[ ] Allow fixture creation, expected-output assertions, test suite runs, evaluation comparisons and regression alerts.

[ ] Provide playback controls: step, pause, resume, restart and compare two run traces.

[ ] Create accessible monitoring dashboards for deployed agents, run failures, latency, usage, costs and approval queue.

[ ] Add human handoff and approval inbox with decision context, actor identity and audit history.

16.8 Deployment and marketplace UX

[ ] Build deployment wizard: target > requirements > authorization > configuration > validation > preview > deploy > verify.

[ ] Show installation readiness checks, permissions, environment variables, domain restrictions, cost estimates and rollback option.

[ ] Display deployment status as a clear stepper with logs and actionable failure messages; do not fake success states.

[ ] Create a template marketplace with categories, filters, search, featured collections, cards, detail pages, demo, compatibility and version badges.

[ ] Enable template remixing, install-to-workspace, version pinning and publishing review flow.

[ ] Provide clear badges for web-embedded, cloud-hosted, self-hosted, native SDK and edge runtime capabilities.

17. UI architecture and technical implementation checklist

17.1 Suggested component boundaries

[ ] Implement AppShell, WorkspaceSidebar, GlobalCommandPalette, AgentHeader, BuilderChat, GraphCanvas, NodePalette, NodeInspector and WorkflowToolbar.

[ ] Implement MindMapCanvas, AgentTree, DependencyView, ViewSwitcher, SelectionStore and ViewStatePersistence.

[ ] Implement IntegrationCatalog, ConnectionWizard, CredentialReferencePicker, DataMapper and ConnectionHealthBadge.

[ ] Implement TemplateGallery, TemplateCard, TemplateDetail, TemplateCustomizer and TemplatePublishDialog.

[ ] Implement SimulationPanel, TraceViewer, EvaluationResults, ApprovalInbox, DeploymentWizard, DeploymentStatus and MonitoringDashboard.

[ ] Use a single typed manifest state model with isolated transient UI state; prevent multiple divergent graph sources of truth.

[ ] Choose a graph library such as React Flow only after verifying current dependencies and license; use ELK.js or Dagre for layout if appropriate.

[ ] Choose an animation library such as Motion only if needed; prefer CSS transitions for simple effects and keep animation state separate from domain state.

17.2 Interaction contracts and accessibility

[ ] Document every interaction with trigger, state transition, optimistic behavior, error behavior, persistence and analytics event.

[ ] Support keyboard-first creation and editing, visible focus, shortcuts reference, screen-reader labels and non-canvas fallback editor.

[ ] Ensure touch targets are practical, pointer/touch gestures do not conflict with scrolling, and mobile view has simplified inspector navigation.

[ ] Use aria-live only for meaningful status changes; do not announce every animation frame.

[ ] Provide autosave status, undo availability, unsaved warning, network-offline state and conflict resolution.

17.3 Performance and quality gates

[ ] Set and measure budgets: initial route bundle, interaction latency, graph pan/zoom smoothness, memory footprint and API response time.

[ ] Test representative graphs of 25, 100 and 500 nodes and identify the maximum supported size explicitly.

[ ] Use lazy-loaded route bundles, memoized nodes, throttled viewport updates, background layout and incremental validation.

[ ] Run visual regression tests at 320px, tablet and desktop widths in light/dark modes.

[ ] Run Playwright E2E for create > edit > connect > simulate > publish > deploy > rollback, including keyboard and reduced-motion variants.

[ ] Audit WCAG 2.2 AA issues, contrast, focus order, forms and errors; fix critical accessibility blockers before launch.

[ ] Validate real-world empty/loading/error/permission-denied states and failure recovery.

18. Delivery checklist by milestone

Milestone 1: Functional design foundation

[ ] Design tokens, typography, responsive app shell, core component library and accessible navigation are merged.

[ ] Command palette, sidebar, inspector, split-pane and theme switching work across breakpoints.

[ ] Storybook or equivalent component gallery and visual tests are available.

Milestone 2: Working visual builder

[ ] Agent manifest schema and persistence exist; graph CRUD and validation work.

[ ] Canvas drag/drop, ports, branches, inspector, undo/redo, autosave and versioning are tested.

[ ] Mind map and tree views operate on shared canonical data.

Milestone 3: Connected, simulated agent

[ ] Natural-language edits generate reviewable manifest diffs.

[ ] Tool connection wizard, safe credentials references and mock execution work.

[ ] Simulation, trace viewer, test fixtures and approval gate are operational.

Milestone 4: Production deployment

[ ] Website, REST and Docker adapters implement install/verify/update/rollback/uninstall.

[ ] Deployment UI exposes live status and errors; no unsupported one-click claims.

[ ] Monitoring, cost meters, audit logs and tenant isolation pass acceptance tests.

Milestone 5: Marketplace and expansion

[ ] 20 initial templates are seeded, validated, documented and searchable.

[ ] GitHub/GitLab connectors are authorization-tested; mobile and edge remain gated until ready.

[ ] Publisher review, template versioning, compatibility badges and rollback work.

19. Final instruction to the coding agent

Treat sections 16-18 as mandatory acceptance requirements, not optional design inspiration. Deliver an expressive, responsive, animated, accessible AI agent studio with functional workflows, mind maps, trees, connection management, simulation and deployment. Start by auditing the existing UI and state architecture, then implement a vertical slice from template selection to a working simulated agent before broadening the component library. Never substitute static mockups for interactive behavior; report separately what is implemented, mocked, tested and blocked.

20. Accessibility acceptance checklist: inclusive by default

Treat WCAG 2.2 AA as the baseline acceptance target. Accessibility applies to the generated agent interfaces as well as Catalyst Studio. Every interactive capability must have a non-pointer, non-animation-dependent path.

20.1 Semantics, keyboard and assistive technology

[ ] Use native semantic controls and landmarks; provide a logical heading hierarchy, descriptive labels, accessible names and meaningful page titles.

[ ] Ensure all creation, editing, connecting, deleting, testing and deployment actions are keyboard-operable; document shortcuts and avoid collisions with browser/screen-reader commands.

[ ] Provide visible focus indicators, predictable tab order, focus restoration after dialogs and no keyboard traps.

[ ] Provide a fully functional accessible list/form alternative to spatial graph editing; announce node/edge selection and validation results concisely.

[ ] Implement correct roles and relationships for tree, tabs, menus, dialogs, comboboxes and progress indicators; test with NVDA, VoiceOver and keyboard-only navigation.

[ ] Announce important asynchronous events via polite/assertive live regions as appropriate; never flood announcements during streaming or animation.

[ ] Provide skip links, accessible breadcrumbs, contextual help and clear error summaries with links to invalid fields.

20.2 Perception, language and cognitive accessibility

[ ] Verify text and UI component contrast against WCAG 2.2 AA requirements in light, dark, hover, selected and disabled-adjacent states.

[ ] Support browser zoom to 200% and text-only scaling without loss of functionality; prevent clipped controls and hidden content.

[ ] Do not rely on color, animation, sound or spatial position alone to convey status; add labels, patterns or icons with accessible names.

[ ] Respect prefers-reduced-motion, forced-colors/high-contrast modes and user-selected font scaling.

[ ] Avoid flashing content, disorienting parallax and unnecessary continuous motion.

[ ] Provide plain-language labels, examples, progressive disclosure, undo/confirmation for consequential actions and persistent instructions.

[ ] Ensure timeouts can be extended where appropriate; preserve unsaved work and clearly warn before session expiration.

20.3 Accessibility verification gates

[ ] Automate axe-core checks in component tests and Playwright journeys; manually review issues automation cannot detect.

[ ] Test every core journey with keyboard only, screen reader, 200% zoom, reduced motion and high-contrast settings.

[ ] Run accessibility checks on generated widgets/templates before publication, not only on the builder shell.

[ ] Block release for critical accessibility defects in P0 flows; record severity, owner, remediation and retest evidence.

21. Responsive and adaptive interaction checklist

21.1 Layouts and input modalities

[ ] Design for 320px to ultrawide desktop; test 320, 375, 768, 1024, 1440 and 1920 CSS px and orientation changes.

[ ] Use container queries and fluid sizing where useful; do not assume fixed sidebars, desktop hover or a permanently visible inspector.

[ ] Provide mobile-specific navigation, bottom sheets, collapsible panels and an accessible outline editor when graph manipulation is impractical.

[ ] Support touch, pen, mouse, keyboard and trackpad; differentiate drag from scroll and provide non-drag alternatives.

[ ] Ensure practical touch targets, safe-area insets, on-screen keyboard behavior and no page-level horizontal overflow.

[ ] Persist panel sizes and view preference per workspace without breaking small screens; offer reset layout.

[ ] Handle slow networks, offline interruptions, low-memory devices and reduced data modes with understandable recovery states.

21.2 Responsive quality gates

[ ] Capture visual regression snapshots of every key route at all required widths, light/dark themes and localized long text.

[ ] Test 200% and 400% zoom/reflow where applicable, with no loss of essential controls.

[ ] Measure interaction responsiveness and graph performance on representative mid-range mobile and desktop hardware.

[ ] Verify overlays, tooltips, menus, dialogs and toasts remain visible and operable with software keyboards and screen magnification.

22. Expressive generative UI engine: runtime specification

Generative UI means the agent can propose context-specific interfaces from approved components and typed data, not that model output can execute arbitrary HTML or JavaScript. Build a safe declarative renderer with reviewable schemas, controlled actions and deterministic fallback rendering.

22.1 Schema and component registry

[ ] Define a versioned Generative UI Schema: componentType, stable key, props, data bindings, layout constraints, accessibility metadata, allowed actions and fallback.

[ ] Create an allowlisted registry of components: text, heading, card, metric, form, input, select, table, list, tabs, accordion, stepper, timeline, status, chart and approval panel.

[ ] Validate generated JSON against strict schemas; reject unknown components, arbitrary scripts, unsafe URLs, unsupported actions and unbounded nesting.

[ ] Separate generated content from design tokens, application permissions and business logic; model output cannot change the security policy.

[ ] Provide responsive layout primitives (stack, grid, split, wrap) with minimum/maximum sizes, overflow handling and adaptive presentation.

[ ] Ensure generated UI is localized, keyboard accessible, screen-reader understandable and usable with reduced motion.

[ ] Version generated UI definitions and support preview, diff, approve, rollback and migration across schema versions.

22.2 Context-aware UI generation and interaction

[ ] Generate interface proposals from user intent, task state, data schema, device capabilities and permitted component registry.

[ ] Render useful task-specific UIs: booking availability selector, customer support ticket form, appointment calendar, monitoring dashboard and deployment approval screen.

[ ] Support incremental UI updates during agent streaming without resetting focus, form input or scroll unexpectedly.

[ ] Bind user actions to typed, server-validated action IDs; display permission scope and confirmation for mutating actions.

[ ] Maintain interaction state across rerenders and reconnects; make submissions idempotent and show clear progress/error/retry states.

[ ] Provide a stable non-generative fallback when model generation fails, times out, violates schema or exceeds complexity limits.

[ ] Allow users to edit generated UI through visual controls and natural-language requests; show a reviewable proposed diff.

22.3 Expressive UI motion and visual behavior

[ ] Use design-system typography, color, spacing, motion and component variants for all generated screens; prevent arbitrary visual styles from bypassing accessibility.

[ ] Animate transitions only when they explain state changes: reveal, reorder, progress, validation, handoff and completion.

[ ] Keep form values and focus stable across transitions; prevent content jump and layout shift.

[ ] Provide purposeful empty states, contextual examples, success confirmation, recoverable errors and lightweight delight without distraction.

[ ] Respect user theme, contrast, language, motion preference and device constraints across all generated components.

22.4 Safety, observability and evaluation

[ ] Sanitize rich text and URLs; enforce CSP and never use unsanitized HTML injection or model-generated executable code.

[ ] Apply server-side authorization to every generated UI action; prohibit generated UI from silently elevating permissions.

[ ] Limit schema depth, component count, payload size, event frequency and rendering time to prevent denial-of-service behavior.

[ ] Log UI schema version, generation reason, validation errors, action outcomes and user feedback without exposing secrets or sensitive content.

[ ] Test malicious prompts, schema injection, unexpected data, large datasets, empty responses and partial streaming failures.

[ ] Add snapshot, property-based and E2E tests for generated component schemas, including accessibility and responsive behavior.

23. Generative UI end-to-end acceptance scenarios

[ ] A hotel reservation agent generates an accessible availability selector, validates dates, shows price/policy details and requests confirmation before booking.

[ ] A clinic scheduling agent generates an appointment form with clear privacy information and administrative-only scope.

[ ] An IoT monitoring agent generates a responsive status dashboard with readable alerts and advisory-only actions by default.

[ ] A customer support agent switches from conversational response to a structured ticket form without losing conversation or keyboard focus.

[ ] A GitHub agent generates a review summary and an approval UI before any repository mutation.

[ ] The same generated interface works at 320px and desktop, in light/dark/high-contrast and reduced-motion settings.

[ ] Invalid or malicious model-generated schemas are rejected and replaced by a safe fallback with a logged validation reason.

[ ] Generated UI actions respect tenant permissions, require confirmation where applicable and can be replayed in a test environment.

24. Mandatory release gate: accessibility, responsiveness and generative UI

Do not mark the new builder production-ready until: (1) the critical user journeys pass keyboard and assistive-technology checks; (2) responsive layouts and touch interactions pass device-width tests; (3) the generative UI renderer accepts only schema-validated components and authorized actions; (4) reduced-motion and high-contrast modes remain usable; and (5) failures fall back to a stable accessible interface. Provide a pass/fail matrix, test evidence, unresolved issues and named owners for remediation.

# Appendix 3. CatalystLab_Agent_Native_Landing_Page_Wireframe.md.docx
CatalystLab

AGENT-NATIVE LANDING PAGE AND INTERACTIVE STUDIO

Detailed Text-Based Wireframe and UX/UI Implementation Specification

Product: CatalystLab Native AI Agent Builder | Primary surfaces: desktop, tablet and mobile | Accessibility target: WCAG 2.2 AA | Status: proposed design specification

CatalystLab creates, configures, simulates, evaluates and deploys AI agents. It is not a website generator or generic chatbot builder. This specification translates the prior wireframe into a developer-ready text document.

1. Product identity and principles

Primary heading: Build AI Agents. Deploy Anywhere.

Supporting statement: Create intelligent AI agents with natural language. Give them tools, knowledge, and workflows. Test their behavior and deploy them where they are needed.

Primary action: Create an Agent. Secondary action: Explore Agent Templates.

Start with the user intention; reveal complexity progressively; make agent behavior visible.

Connect controls to results; separate simulation from production; make permissions understandable.

Support no-code and advanced engineering; preserve context; use motion to explain state; keep essential workflows accessible.

2. Desktop navigation

Height: 72px. Maximum content width: 1440px. Desktop horizontal padding: 32px.

Position | Contents

Left | CatalystLab wordmark; product dropdown

Center | Agents, Templates, How It Works, Integrations, Documentation

Right | Theme toggle, Sign In, Get Started

Sticky on scroll with subtle surface transition and visible active state.

Keyboard-accessible menus and focus indicators. Collapse to accessible mobile drawer.

Keep the primary creation experience visually dominant.

3. Hero: native agent creation

Centered composition occupying approximately 75-90% of the initial desktop viewport. Heading: Build AI Agents. Deploy Anywhere. Supporting copy: Describe what your agent should do. CatalystLab helps you design its intelligence, connect tools, test workflows, and prepare it for deployment.

Agent Composer

Width: 760-880px; minimum height: 180px; radius: 20-24px. Header: Create a new AI agent. Placeholder: Describe the AI agent you want to build...

Example: Create a multilingual customer support agent that answers questions using my documentation, checks order status, and transfers complex requests to a human.

Bottom toolbar: Attach Knowledge, Choose Model, Add Capabilities, Advanced Settings, Create Agent.

Input expands as the user types; advanced settings open contextually without replacing the prompt.

Preserve draft through authentication, template browsing and navigation. Prevent duplicate submission.

State | Behavior

Empty | Placeholder and suggestions visible

Focused | Border emphasis and contextual actions

Typing | Auto-resizing input

Valid | Create Agent enabled

Submitting | Progress and duplicate prevention

Authentication required | Preserve draft and open sign-in

Error | Inline explanation, retry, prompt retained

4. Suggested agent prompts

Horizontal, wrapping suggestion chips below the composer. Selecting a suggestion populates an editable specification without submitting it.

Customer Support; AI Call Center; Flight Booking; Hotel Reservations; Medical Appointments.

E-commerce; Fraud Monitoring; Smart Home; IoT Monitoring; GitHub Assistant.

Animate text transition subtly and honor reduced-motion preferences.

5. Interactive Agent Studio demonstration

Heading: See your agent take shape. Supporting copy: Turn an idea into a workflow you can inspect, customize, and test. Desktop demonstration: maximum width 1400px; height 620-760px.

Area | Size | Content

A. Navigation rail | 64-72px | Overview, Workflow, Knowledge, Tools, Connections, Testing, Deployment, Monitoring

B. AI Builder | 300-340px | Conversation, requirements, suggestions, proposed changes, Apply/Cancel

C. Workflow canvas | Flexible main area | Nodes, typed edges, conditions, zoom, minimap, grouping, undo/redo

D. Inspector | 280-320px | Node inputs/outputs, tools, permissions, timeout, retries, errors

Conversational modification example

User: Add a human handoff when the agent cannot resolve a customer question. CatalystLab: I can add a handoff condition after the knowledge retrieval step. Proposed changes: add confidence condition, human handoff node, and escalation message. Actions: Preview Changes, Apply Changes, Cancel. Never apply silently.

Workflow and views

Customer Message

Identify Intent

Search Knowledge

Evaluate Response

Reply or Escalate

Canvas supports pan, zoom, drag/drop, typed connections, node selection, context menu, conditions, grouping, minimap, fit-to-view, undo/redo and autosave.

View tabs: Workflow, Mind Map, Tree. All reflect the same canonical agent configuration.

Public demo uses deterministic sample data and is clearly labeled simulated. No real credentials.

6. Agent template marketplace

Heading: Start with an agent built for your task. Supporting copy: Explore reusable agent configurations and customize them for your own workflows.

Search placeholder: Search AI agent templates... Filters: All, Customer Service, Travel, Healthcare, E-commerce, Business, Finance, IoT, Developer Tools.

Template card: icon, name, short description, capabilities, required integrations, deployment targets, Preview Agent, Use Template.

Featured template | Behavior

Customer Support | Answers questions, retrieves documentation and escalates unresolved requests

AI Call Center | Supported voice interactions, routing and conversation summaries

Hotel Reservations | Availability and reservation requests, guest information

Medical Appointments | Administrative scheduling, reminders and appointment inquiries

E-commerce Assistant | Product discovery, order tracking and support requests

IoT Monitoring | Device telemetry and operational alerts

Preview Agent opens a side panel with overview, workflow, tools, knowledge, permissions, sample conversation and simulation. Use Template opens Studio with an editable copy.

7. Agent capabilities explorer

Heading: Give your agent the capabilities it needs. Two columns: selectable capabilities on the left, contextual outcome preview on the right.

Capability | Options

Intelligence | Models, instructions, structured output, fallback

Knowledge | Documents, retrieval, sources, context

Memory | Session and persistent memory, retention

Tools | APIs, databases, webhooks, MCP

Orchestration | Conditions, branches, subagents, approvals

Interfaces | Chat, voice, forms, dashboards, generative UI

Selecting Knowledge shows retrieval; Tools shows an authorized invocation; Human Approval shows a paused run. Motion must not imply an action actually completed.

8. Generative UI demonstration

Heading: Agents that create the right interface for the task. Supporting copy: Go beyond text responses with interactive forms, structured results, and contextual controls.

Scenario selector: Hotel Booking, Customer Support, Medical Appointment, E-commerce, Monitoring.

Hotel booking scenario

Input: Find an available room for two guests next weekend. Sample interface: date selector, guest selector, room options, availability, booking policy and Continue. Label data as illustrative.

Monitoring scenario

Input: Show me the devices requiring attention. Sample interface: device status, alert severity, telemetry timestamp, filters, device details and suggested actions.

Require schema-validated components, controlled registry, responsive rendering, accessible forms and server-authorized actions.

Preserve interaction state, handle loading and errors, honor reduced motion and require human confirmation for consequential actions.

Never render unrestricted model-generated executable frontend code.

9. Integrations and connections

Heading: Connect your agent to the systems it needs. Searchable catalog: AI Models, Databases, Business Applications, Communication, E-commerce, Developer Platforms, IoT, Custom APIs.

Connection card: provider, capability, authentication method, permissions, status, Configure.

Select integration

Review permissions

Authenticate or configure

Validate connection

Assign tools

Test with sample input

Save

States: Not Connected, Connecting, Connected, Needs Attention, Permission Denied, Unavailable. Credentials remain server-side.

10. Testing and evaluation

Heading: Test behavior before it reaches users. Split panel: conversation simulator left, execution trace and evaluation results right.

Simulator: text input, sample prompts, reset, simulated tools, handoff testing.

Trace: execution steps, active node, tool calls, results, duration, errors, approvals.

Evaluation: expected vs actual behavior, outcome, validation status, failures and suggested improvements.

States: Ready, Running, Waiting for Approval, Completed, Failed, Canceled. Never represent simulation as production metrics.

11. Universal deployment

Heading: Deploy agents into your existing systems. Supporting copy: Choose a supported destination, configure permissions, and manage deployments from one workspace.

Group | Targets

Web | Websites, React, Next.js, WordPress

Mobile | Android, iOS

Developer | GitHub, GitLab

Cloud | APIs, Docker, Kubernetes

Commerce | Shopify and supported commerce integrations

Connected systems | IoT gateways, Raspberry Pi, supported robotics middleware

Deployment card: target, method, requirements, availability, documentation, Configure. Availability: Available, Beta, Planned, Unsupported.

Select destination

Review prerequisites

Authorize integration

Configure environment

Validate readiness

Review permissions

Deploy

Verify installation

Monitor status

Do not show an operational Deploy button for unsupported targets.

12. Trust, control and observability

Heading: Understand every action your agent takes. Operational preview tabs: Activity, Permissions, Evaluations, Usage, Versions.

Show execution history, tool permissions, human approvals, costs, errors, version history, rollback and audit logs.

Label representative data as sample; do not invent customer metrics or certifications.

13. Final conversion section and footer

Heading: What will your first agent do? Supporting copy: Describe your task, start from a template, or explore the Agent Studio. Primary: Create an Agent. Secondary: Browse Templates. Preserve prior draft.

Footer group | Links

Product | Agent Studio, Templates, Integrations, Deployment

Developers | Documentation, API Reference, SDKs, GitHub

Company | About, Contact, Privacy, Terms

Only show links that resolve to available destinations.

14. Mobile wireframe

Navigation and hero

Compact header: CatalystLab left; theme toggle and menu button right. Menu opens accessible drawer.

Stack heading, supporting text, composer, primary action and suggestions vertically.

Composer width 100%, minimum input height 140px. Advanced controls in bottom sheet.

Studio mobile layout

Do not squeeze four desktop panels into the phone viewport. Use Chat, Workflow, Inspector, Test switcher.

One primary panel at a time. Workflow defaults to vertical outline, with optional zoomable canvas.

Inspector becomes a bottom sheet/full-screen panel; mind map becomes expandable tree.

Templates, generated UI and deployment

One template per row/card with name, description, integrations, Preview and Use Template. No essential horizontal scrolling.

Tables adapt to stacked records; forms to one column; dialogs to sheets; charts include text summaries.

Deployment becomes a step wizard with preserved progress and reversible navigation.

15. Responsive breakpoints

Viewport | Behavior

320-479px | Single column, compact navigation, bottom sheets

480-767px | Single column, larger controls

768-1023px | Tablet, collapsible panels

1024-1279px | Desktop with compact sidebars

1280-1599px | Full desktop workspace

1600px+ | Expanded workspace, constrained reading widths

Use container queries when component behavior depends on available space rather than viewport width.

16. Motion and interaction

Motion communicates state changes rather than decoration. Preserve focus, avoid layout shifts, honor reduced motion, and never delay essential controls.

Interaction | Suggested duration

Button feedback | 100-150ms

Tooltip | 120-180ms

Dropdown | 150-200ms

Panel | 200-300ms

Node creation | 180-280ms

Workflow highlight | Driven by execution events

Page transition | 200-350ms

17. Accessibility acceptance

Target WCAG 2.2 AA: keyboard, screen readers, focus, headings, forms, errors, contrast, reflow, non-drag alternatives, touch targets, reduced motion, authentication and status messages.

Workflow editing must have a fully functional non-spatial alternative: add, remove, configure and connect nodes without dragging. Generative UI inherits accessibility requirements from the CatalystLab component registry.

18. Component architecture

Area | Suggested components

Global | AppShell, NavigationHeader, MobileNavigation, ThemeSwitcher, GlobalSearch, CommandPalette, Dialog, Drawer, BottomSheet, Toast

Creation | AgentComposer, PromptSuggestions, ModelSelector, CapabilitySelector, AttachmentManager, AgentCreationStatus

Studio | AgentStudioShell, AgentChatPanel, WorkflowCanvas, WorkflowNode, ConnectionEdge, NodeInspector, WorkflowToolbar, MindMapView, AgentTreeView, ExecutionTimeline

Marketplace | TemplateGallery, TemplateFilters, TemplateCard, TemplatePreview, TemplateCustomizer

Generative UI | GenerativeUIRenderer, ComponentRegistry, SchemaValidator, ActionDispatcher, AdaptiveLayout, AccessibleFallback

Deployment | DeploymentCatalog, DeploymentWizard, PermissionReview, InstallationStatus, DeploymentHistory

Monitoring | AgentActivity, ExecutionTrace, EvaluationResults, UsageOverview, ApprovalQueue

19. Implementation acceptance checklist

Landing page

[ ] Navigation works on desktop/mobile.

[ ] Composer accepts and preserves user input.

[ ] Suggestions populate composer.

[ ] Auth redirects preserve drafts.

[ ] Template previews work.

[ ] Studio demo is interactive.

[ ] Unsupported features labeled.

[ ] No fabricated metrics or claims.

Agent Studio

[ ] Nodes selectable; connections inspectable; inspector reflects selection.

[ ] Proposed changes previewable before apply.

[ ] Undo/redo and autosave work.

[ ] Simulation states visible.

[ ] Accessible workflow editing available.

Generative UI

[ ] Schemas validated; unknown components rejected; unsafe actions blocked.

[ ] UI state persists; generated forms accessible; mobile layout adapts.

[ ] Failures have safe fallbacks.

Quality

[ ] Responsive and accessibility tests pass.

[ ] Performance budgets checked.

[ ] Sensitive actions require authorization.

[ ] No unsupported deployment claims.

[ ] End-to-end journeys tested.

20. Implementation architecture and reference evaluation

Layer | Recommendation

Design system | shadcn/ui plus CatalystLab design tokens

React state | Existing architecture; evaluate Zustand/TanStack Query only if needed

Model integration | Vercel AI SDK

Agent interaction | CopilotKit / AG-UI

Generative UI | A2UI or OpenUI, selected after proof of concept

Graph | React Flow or equivalent

Graph layout | ELK.js or Dagre

Forms | React Hook Form plus schema validation

Motion | Motion or native CSS

Testing | axe-core, Playwright, Storybook

Telemetry | OpenTelemetry-compatible instrumentation

A2UI is suitable for portable declarative native interfaces; OpenUI for expressive streaming-first component generation. Avoid dual sources of truth. Tambo is archived and should be studied only as a reference. Evaluate licensing, maintenance, compatibility and bundle impact before adoption.

21. Delivery stages and final requirement

Stage | Deliverable | Acceptance gate

1 | Navigation, hero, composer, responsive system | Functional desktop/mobile

2 | Marketplace and template previews | Selection preserves context

3 | Studio demonstration | Workflow editing and simulation

4 | Generative UI demonstration | Schema validation, authorized actions, fallback

5 | Integration, deployment, monitoring previews | Accurate availability states and tested interactions

The user should understand within seconds what CatalystLab creates, how to start, and what happens after submitting a prompt. The experience must transition naturally from creation to configuration, simulation, evaluation and deployment. The central product experience is engineering intelligent agents, not generating websites.

References and design inspiration

OpenUI: https://github.com/thesysdev/openui

A2UI: https://github.com/a2ui-project/a2ui

CopilotKit: https://github.com/CopilotKit/CopilotKit

Vercel AI SDK: https://github.com/vercel/ai

shadcn/ui: https://github.com/shadcn-ui/ui

Awesome React: https://github.com/enaqx/awesome-react

Tambo (archived): https://github.com/tambo-ai/tambo

Builder.io Agent Native: https://github.com/BuilderIO/agent-native

CopilotKit OpenIntelligentUI: https://github.com/CopilotKit/OpenIntelligentUI

Thesys Open Intelligent UI: https://github.com/thesysdev/open-intelligent-ui

# Appendix 4. CatalystLab_Homepage_Interaction_States.docx
CatalystLab | Homepage Interaction States

Engineering-ready interaction specification • Native AI agent builder • Desktop, tablet and mobile • Proposed UX contract

Scope: public homepage and its transition into Agent Studio. This is a design specification, not evidence of implemented functionality. No production deployment is authorized by a homepage action.

1. Interaction model and invariants

Primary journey: describe agent → validate intent → authenticate if necessary → create draft manifest → preview plan → enter Agent Studio → simulate → evaluate. Deployment is a separate authorized workflow.

One canonical Agent Manifest owns agent configuration; homepage components hold transient draft/UI state only. Never equate generated UI with agent execution.

Every asynchronous action exposes idle, pending, success, failure, cancellation and retry paths. Preserve user input and prevent duplicate submissions.

Use semantic controls, visible focus, keyboard equivalence, reduced-motion behavior and server-enforced authorization. Public examples use labeled sample data.

2. Global state taxonomy

State | Trigger | Visible feedback / rule

Default | Page interactive | Composer, prompts and CTA visible; no fabricated activity

Hover / pressed | Pointer interaction | Subtle surface/scale feedback; no hover-only content

Focus-visible | Keyboard focus | 2px or stronger visible focus ring; logical order

Disabled | Prerequisite missing | Explain why via adjacent text; never rely on color

Loading / skeleton | Initial async fetch | Reserve geometry; show labeled loading state

Validating | Prompt or attachment changed | Inline validation without clearing input

Pending | Request submitted | Progress/status and cancel where safe; lock duplicate action

Streaming | Partial agent response | Incremental content, stable layout, accessible status

Needs approval | Proposed change / tool action | Show diff, permissions, approve/reject; no auto-apply

Success | Verified completion | Outcome, next step, timestamp if relevant

Error / offline | Network or validation failure | Specific cause, retry, retained draft

Empty | No templates/results | Explain state and offer reset/alternate action

Canceled / timed out | User cancel or bounded wait | Stop local progress, show safe retry; clarify server status

3. Homepage state ownership

State domain | Owner | Persistence

Composer draft | Client + server draft after sign-in | Session storage before auth; server draft afterward, subject to privacy policy

Selected template / filters | URL query + client | Shareable filter URL; template selection explicit

Auth redirect context | Signed short-lived server handoff token | Do not put prompt or attachments in URL

Creation request | Server with idempotency key | Durable request status; no duplicate agent

Demo execution | Isolated deterministic fixture | Reset on reload; never real tools

Generated component state | Validated UI registry | Per-component state keyed by version and instance

Approvals and actions | Authenticated server | Audit record, never client-only permission

4. Homepage load and navigation

ID / state | Entry and behavior | Exit / recovery

NAV-01 Initial | Render brand, headline, composer immediately; deferred sections skeleton only if necessary | Hydrate without moving focused controls

NAV-02 Sticky | After scroll, compact header with contrast and no layout jump | Scroll to top restores spacious header

NAV-03 Menu open | Desktop dropdown / mobile drawer; focus moves inside; Escape closes | Return focus to trigger; click outside closes

NAV-04 Route transition | Preserve composer draft and scroll intent | Back navigation restores selection

NAV-05 Offline | Show nonblocking offline banner; allow local draft editing | Retry network-dependent actions on reconnect

5. Agent Composer: authoritative state machine

ID | State → event → next state | UI / guard

CMP-01 | empty → focus → editing | Show placeholder and examples; no disabled-looking input

CMP-02 | editing → change → validating | Trim only for validation, not user text; inline length/attachment checks

CMP-03 | validating → pass → ready | Enable Create Agent only for meaningful prompt

CMP-04 | validating → fail → invalid | Field-level message, focusable error summary if submit attempted

CMP-05 | ready → submit → submitting | Generate idempotency key; disable duplicate submit; progress announcement

CMP-06 | submitting → auth required → auth handoff | Save draft securely; after sign-in resume only with explicit user confirmation

CMP-07 | submitting → accepted → planning | Show structured agent proposal status; preserve text

CMP-08 | planning → proposal ready → review | Show objectives, tools, data sources, permissions, unknowns; explicit Continue

CMP-09 | submitting/planning → error → recoverable | Retain draft; Retry, Edit, or Cancel; do not claim agent created

CMP-10 | planning → cancel → canceled | Abort UI request; verify backend cancellation status before saying stopped

Submission contract: Enter inserts newline in multiline composer; Ctrl/Command+Enter submits. Attachments are opt-in, removable, type/size validated and never silently uploaded to third parties. The selected model is a preference, not a guarantee of availability.

6. Prompt chips, model and capability controls

Control | States and transitions | Acceptance rule

Suggestion chip | idle → hover/focus → selected → composer populated | Do not auto-submit; editable result; announce selection

Model selector | closed → open → selected / unavailable | Display provider and availability; preserve prompt; fallback requires consent

Capabilities | collapsed → open → toggled → confirmed | Explain permission implications; disabled choices have reasons

Attachment | selecting → checking → uploading → attached / failed | Show file name, progress, remove and retry; server-side scanning

Advanced settings | closed → sheet/dialog → edited → applied/canceled | Cancel discards uncommitted edits; return focus to trigger

7. Authentication and draft continuity

On unauthenticated Create Agent, capture the prompt and local selection in a short-lived draft record; initiate sign-in without including sensitive content in query parameters.

After successful authentication, show “Continue creating this agent?” with preserved summary; never silently execute tool connections or publish.

On auth failure/expiry, return to the homepage with the editable draft, error explanation and retry.

If a draft conflicts across tabs, show last-modified information and a deliberate restore/replace choice.

8. Agent Studio demonstration states

Area | States | Behavior

AI Builder | idle, composing, proposal, reviewing, applied, rejected, error | Changes are previewed as diff; Apply requires explicit action

Workflow canvas | unselected, selected, connecting, dragging, invalid edge, saved, failed | Typed ports; keyboard node/edge editing alternative

Node inspector | empty, populated, dirty, validating, saved, conflict | Changes reflect selected node; do not discard dirty edits silently

View switcher | Workflow, Mind Map, Tree | Same manifest; maintain selection and viewport per view

Simulation | ready, running, paused, approval, completed, failed, canceled | Label simulated data; trace corresponds to actual demo fixture

9. Templates, search and preview

ID | Event / state | Expected response

TMP-01 | Search typing / debounce | Update results after 250–350ms; retain keyboard focus

TMP-02 | No results | Show clear filters and suggested categories

TMP-03 | Card focus / hover | Reveal Preview and Use Template without hover dependence

TMP-04 | Preview open | Accessible dialog/sheet: overview, workflow, permissions, sample simulation

TMP-05 | Use Template | Clone configuration into editable draft, never mutate source

TMP-06 | Unavailable integration | Label required setup and availability; no false success

10. Generative UI and interactive answer states

Response lifecycle: awaiting → streaming schema → validating → rendering → interactive → updating → complete; malformed schema → safe text fallback.

Allowlist component names and props; validate data, action IDs, URLs and tool parameters on the server. Generated UI never receives arbitrary executable privileges.

A component update preserves stable IDs and focus where possible. For a changed form, preserve user-entered values unless an explicit reset is confirmed.

Every dynamic result includes a text equivalent, loading label, error state, and disclosure when information is illustrative.

Actions with side effects require a review panel: target, requested operation, permissions, consequence, and Confirm/Cancel.

11. Connections, approvals and deployment preview

Flow | States | Guardrail

Integration card | disconnected, connecting, connected, denied, expired, unavailable | Server stores credentials; never reveal secrets in browser

Approval card | requested, awaiting, approved, rejected, expired | Default deny on expiry; record actor and scope

Deployment preview | available, beta, planned, unsupported | Only available targets can proceed; public homepage cannot deploy

Demo tool call | queued, executing, returned, failed | Deterministic sandbox fixtures only; no real external writes

12. Error, recovery and concurrency

Network failure: inline retry with preserved draft; exponential backoff for safe reads, no automatic repeat of consequential writes.

Rate limit: explain retry-after where provided; avoid infinite spinners.

Double click / multiple tabs: idempotency key and server status reconcile to a single draft agent.

Partial stream failure: retain valid committed segments, mark incomplete, offer Retry generation; never pretend final manifest is valid.

Conflict: compare server revision and local edit; present merge or discard choices, never silent overwrite.

Unknown action outcome: show “Status not confirmed” and refresh from server before offering retry.

13. Feedback and motion tokens

Moment | Target behavior | Motion

Pointer press | Immediate (<100ms) response | 100–150ms subtle press

Short async | If not immediate, show progress within ~1s | No decorative spinner flash

Long async | Explain stage and allow safe cancellation | Persistent progress; meaningful milestones

Menu/sheet | Focus transfer and Escape handling | 150–250ms

Proposal insertion | Content appears without jump | 180–280ms, reduced-motion static

Status changes | Announce once, nonintrusive | No perpetual pulsing

Timing values are design targets, not measured system performance. Use CSS prefers-reduced-motion and no motion-only state communication.

14. Mobile and adaptive interaction states

Compact (<600 CSS px): one-column hero, 100% composer, primary CTA visible without horizontal scroll, advanced settings in bottom sheet.

Medium (600–839px): template grid adapts; Studio demo uses one primary pane with tab switcher.

Expanded (840px+): optional side-by-side demo; avoid forcing fixed widths when container is narrow.

Mobile keyboard open: keep input and submission reachable; prevent viewport jump; respect safe-area insets.

Touch: minimum 44×44 CSS px target where feasible; Android-native patterns may use 48dp. No gesture-only essential actions.

Drawer and bottom sheet: trap focus when modal, close via explicit control and Escape where available, restore focus.

15. Accessibility and localization contract

Target WCAG 2.2 AA: visible focus, meaningful names, 4.5:1 normal text contrast, 3:1 non-text controls, reflow and no keyboard trap.

Use aria-live=polite for state progress and concise results; assertive announcements only for blocking errors.

For streamed content, batch announcements rather than reading each token; keep reading position stable.

Support RTL, long translated labels, zoom to 200%, text resizing and locale-aware dates.

Every hover effect has focus/touch parity; every drag action has a button/menu alternative.

16. Analytics and privacy instrumentation

Event | Safe properties | Do not capture

composer_started | surface, anonymous session ID | Raw prompt

prompt_validated | valid/invalid, error category | Prompt content

agent_creation_requested | request ID, auth status | Attachment contents

agent_proposal_reviewed | accepted/rejected, duration bucket | Private agent instructions

template_previewed | template ID, category | User-entered secrets

demo_simulated | fixture ID, status | Real credentials

Telemetry is opt-in or otherwise governed by the applicable privacy policy. Document retention, deletion and consent behavior before launch.

17. Test matrix and release gates

Test ID | Scenario | Pass condition

E2E-01 | Guest submits valid prompt | Draft survives auth; no silent agent creation

E2E-02 | Invalid/empty prompt | Helpful inline error; no request sent

E2E-03 | Rapid double submit | Exactly one creation request accepted

E2E-04 | Network drop during planning | Draft retained, state accurately reconciled

E2E-05 | Keyboard-only journey | Composer, menus, templates, demo accessible

E2E-06 | Reduced motion | No essential information lost

E2E-07 | Malformed generated schema | Safe fallback, no unsafe render

E2E-08 | Approval rejected | No side-effect action executed

E2E-09 | Mobile 320px and 200% zoom | No essential clipping/horizontal overflow

E2E-10 | Offline/reconnect | Editing persists; retry safe

E2E-11 | Multiple tabs / stale revision | Conflict surfaced, no silent overwrite

E2E-12 | Unsupported deployment target | No executable Deploy action

Automate with Playwright and axe-core; add unit tests for reducers/state machines, API contract tests, and manual screen-reader testing. Verify in Chromium, Firefox, and WebKit. No claim of compliance without actual tests.

18. React implementation handoff

Define explicit discriminated-union states for composer, auth handoff, preview, demo and generated UI; avoid multiple loosely coupled booleans.

Use AbortController for cancellable reads, request IDs for streams, server idempotency keys for creation, and revision tokens for writes.

Keep the canonical manifest behind a typed API; client proposals are untrusted until server validation.

Use semantic React components and a single controlled component registry; choose a generative UI runtime after proof of concept.

Recommended component boundaries: HomepageShell, AgentComposer, PromptChips, ModelPicker, CapabilitySheet, TemplateGallery, StudioDemo, ProposalReview, StatusAnnouncer, ErrorBoundary.

19. Source-informed design decisions

Awesome UI Interactions — Micro-feedback, buttons, chips, menus, loaders; selectively port accessible patterns.  https://github.com/shifulegend/awesome-ui-interactions

wshobson agents — Implementation/review agent workflows; not a UI runtime.  https://github.com/wshobson/agents

Material Design 3 UI Skill — Semantic components, adaptive widths, token roles, accessibility.  https://github.com/skydashnet/material-design-3-ui-skill

Thesys Open Intelligent UI — Streaming interactive component states and validation.  https://github.com/thesysdev/open-intelligent-ui

Interaction Design Skills — State taxonomy, timing, trigger-rules-feedback-loops.  https://github.com/rastian/interaction-design-skills

dev-skills — Playwright visual and interaction verification.  https://github.com/wdm0006/dev-skills

Morphic — Prompt-first input, streaming, search modes and history patterns.  https://github.com/miurla/morphic

Builder.io Agent Native — Agent and human working with shared state; review-before-apply.  https://github.com/BuilderIO/agent-native

CopilotKit OpenIntelligentUI — Interactive answers, agent stream, safe visualization selection.  https://github.com/CopilotKit/OpenIntelligentUI

CopilotKit OpenBot — Approval, permission, tool execution and status semantics.  https://github.com/CopilotKit/OpenBot

Tambo (archived) — Persistent interactable component ideas only; archived Dec 22 2026; hosted service shut down.  https://github.com/tambo-ai/tambo

Adoption rule: these are references, not instructions to install all packages. Check license, maintenance, compatibility and security before any dependency is introduced.

# Appendix 5. CatalystLab_Agent_Studio_Component_Architecture_Expanded.docx
CatalystLab Agent Studio

Component Architecture Specification | React / TypeScript | Proposed engineering baseline

Product boundary: CatalystLab is a native AI agent builder. The Studio engineers agent manifests, workflows, tools, memory, evaluations and controlled deployments. It does not generate websites as its primary product.

1. Architecture decisions

Canonical source of truth: versioned Agent Manifest and typed workflow graph on the server. Conversation text, visual canvases and generated UI are projections, not competing sources of truth.

Frontend: React + TypeScript with a CatalystLab design system; shadcn-compatible source components where appropriate. Use Detent UI selectively for agent-oriented controls and AICSS selectively for status presentation.

Transport: typed request/response API plus resumable event stream. AG-UI may be evaluated for agent events; ACP is an adapter candidate for coding-agent sessions, not the Studio’s internal manifest format.

State: server-authoritative durable agent data; client-only panel, selection and viewport state; optimistic edits only with revision checks and rollback.

Security: server-side authorization, tenant boundaries, tool grants, secrets vault, audit and human approval for consequential operations. No public homepage action may deploy.

2. Reference evaluation and adoption stance

Repository | Actual fit | Decision

ds-spec/detent-ui | React AI components: prompt, model picker, diff review, approval and agent screens | Evaluate free MIT components; Pro requires separate license and approval

kvnkld/aicss | React AI conversation components and status effects | Optional visual primitives; test a11y, bundle, theme and reduced motion

smyrgeorge/agent-ui | Emacs session canvas: progress, forms, diffs, approval and dashboard | Pattern reference only; not a React dependency; GPL review before code reuse

xenodium/agent-shell | Emacs ACP client, session restoration, agent buffers | Protocol/session UX reference only; not a browser component

wshobson/agents | Multi-harness skill/agent catalog with validation and evaluation | Development process reference; not a runtime agent registry

3. Layered system architecture

Layer | Responsibilities | Boundary

Presentation | StudioShell, rail, panels, dialogs, responsive layout, accessible controls | No direct secrets or tool execution

Application | Commands, selection, editor transactions, proposal review, undo/redo | Typed use cases; no unvalidated manifest writes

Domain | AgentManifest, WorkflowGraph, ToolGrant, Run, Evaluation, Deployment | Versioned schemas and invariants

Infrastructure adapters | Model provider, tool connector, knowledge store, event stream, storage | Adapters hide vendor-specific payloads

Control plane | AuthN/AuthZ, tenant policy, approval, audit, quotas, deployment gate | Server-enforced, independently tested

4. Studio component tree

StudioShell

StudioTopbar: agent title, environment badge, save status, version, run/evaluate actions

StudioNavigationRail: Overview, Builder, Workflow, Knowledge, Tools, Memory, Tests, Deploy, Observe

StudioWorkspace: resizable panes with responsive single-panel fallback

GlobalOverlays: command palette, confirmation dialog, toast/status announcer, permission review

BuilderSurface

AgentConversationPanel: message timeline, tool-call cards, citations and status

AgentPromptComposer: attachments, model preference, capability chips, stop/retry

RequirementSummary: objectives, constraints, missing information

ChangeProposalPanel: typed diff, impact, Apply/Reject and revision token

WorkflowSurface

WorkflowCanvas: nodes, typed edges, groups, zoom, minimap

NodePalette: triggers, model, retrieval, tool, branch, approval, handoff, end

NodeInspector: schemas, configuration, retry/timeout, grants, errors

WorkflowOutline: keyboard-accessible tree and non-drag editing

MindMapView and AgentTreeView: alternate projections of same graph

OperationsSurface

TestConsole: fixtures, chat simulation, tool mocks, assertion results

RunTimeline: event log, spans, status, duration and costs where measured

ApprovalQueue: pending requests, actor, scope, expiry, decision

DeploymentWizard: availability, readiness, permission review, explicit authorization

ObservabilityPanel: traces, failures, usage, version comparison

5. Component contracts and ownership

Component | Input contract | Emits / side effects

AgentConversationPanel | threadId, messages, runEvents, permissions | submitPrompt, cancelRun; no direct manifest mutation

ChangeProposalPanel | proposalId, baseRevision, diff, riskLevel | approve/reject request to server; audit

WorkflowCanvas | graphSnapshot, selection, viewport | graphEdit command; local preview until validated

NodeInspector | nodeId, schema, grants, revision | patchNode with expectedRevision

TestConsole | fixtureId, manifestVersion, mockPolicy | startSimulation, stop, inspect trace

ApprovalQueue | approvalId, actionSummary, expiry | approve/reject with actor and policy checks

DeploymentWizard | manifestVersion, target, readiness | requestDeployment after explicit authorization

6. Canonical domain schemas

AgentManifest: id, tenantId, schemaVersion, revision, name, description, goals, modelPolicy, instructions, memoryPolicy, knowledgeRefs, workflowRef, toolGrants, evaluationPolicy, deploymentTargets, createdAt, updatedAt.

WorkflowGraph: graphId, revision, nodes[{id,type,config,inputSchema,outputSchema}], edges[{id,source,target,sourcePort,targetPort,condition}], entryNodes and validation results.

ChangeProposal: id, baseRevision, operations[], rationale, affectedNodes[], requiredPermissions[], risk, status, createdBy. Apply is atomic and rejects stale revisions.

AgentRun: runId, manifestRevision, environment, state, startedAt, endedAt, eventCursor, steps[], traceRef, evaluationRefs; run events append only.

ApprovalRequest: id, tenantId, runId, action, target, permissionScope, expiry, status, reviewer and decisionAt; default deny after expiry.

7. Commands, events and state machines

Aggregate | States | Transitions

Manifest editor | clean, dirty, validating, saving, saved, conflict, failed | edit → validate → save(expectedRevision) → saved/conflict

Builder proposal | draft, generating, ready, reviewing, approved, rejected, failed | prompt → proposal → diff review → explicit apply

Agent run | queued, running, waiting_approval, completed, failed, canceled | server events only; cancellation may be pending

Tool connection | unconfigured, checking, connected, denied, expired | test grants → connect → monitor expiry

Deployment | draft, readiness_check, awaiting_approval, deploying, active, failed, rolled_back | never start from public preview

Suggested event envelope: eventId, tenantId, agentId, runId, sequence, occurredAt, type, schemaVersion, payload. Clients deduplicate by eventId and resume by cursor; ordering is guaranteed within a run, not across unrelated runs.

8. Data and interaction flow

Prompt-to-agent: composer → intent service → proposed manifest patch → schema/policy validation → review diff → user approval → versioned commit → UI projections refresh.

Canvas edit: gesture or keyboard action → typed command → local preview → graph validator → PATCH with expectedRevision → server result → reconcile/undo history.

Simulation: choose manifest revision and fixture → isolated runtime with mocked tools → append run events → timeline and assertion panel → evaluation record.

Tool invocation: runtime checks tenant, policy, grant, scope and approval; secrets injected server-side; audit before and after execution.

Deployment: readiness checks and environment comparison → explicit authorization → adapter deploy → health verification → observable release record and rollback option.

9. State stores and synchronization

Store | Examples | Rule

URL state | agentId, active tab, selected run | No secrets, raw prompts or attachments in URL

Ephemeral UI state | pane sizes, focus, selection, viewport | Persist locally only where useful

Editor draft state | uncommitted graph edits, inspector fields | Undo/redo; prompt before discard

Server cache | manifest revisions, tools, runs, approvals | Invalidate on versioned event; use typed queries

Durable server state | manifests, grants, run history, approvals | Tenant scoped, audited, revision controlled

10. Design system and motion

Build semantic tokens for surfaces, borders, text, focus, success, warning, danger and agent execution states; never couple semantics to vendor color names.

Detent UI candidates: Prompt Box, Model Picker, Diff Review, Agent Canvas and agent-status primitives where license and technical fit permit. Avoid adopting full templates wholesale.

AICSS candidates: Thinking State and conversation progress indicators; keep animation optional and replaceable.

Provide default, hover, focus-visible, active, loading, empty, error, success, disabled, waiting-approval and offline states for every interactive component.

Use reduced-motion static equivalents; motion conveys state changes rather than simulating progress.

11. Security and trust boundaries

Never execute model-generated HTML, JS, shell commands or tool arguments without validation and isolation. Generative UI uses an allowlisted component registry and server-authorized action dispatcher.

Enforce tenant isolation on every API and event subscription. Client filtering is not authorization.

Keep credentials server-side; connection panels show scopes and status, never secrets.

Require explicit approval for irreversible or external side-effect actions; use idempotency keys and auditable decisions.

Threat-model prompt injection through knowledge, tool outputs and agent messages. Treat all model content as untrusted data.

12. Accessibility and responsive behavior

Target WCAG 2.2 AA: keyboard navigation, visible focus, text contrast, accessible names, error identification and status announcements.

Provide workflow outline editing as full alternative to drag/drop; node/edge operations available by keyboard.

Desktop: rail + builder + canvas + inspector; tablet: collapsible inspector; mobile: single primary pane with Chat / Workflow / Inspector / Test tabs.

Preserve selection and drafts across pane switches. Trap focus only for modal dialogs; restore it after dismissal.

Streaming logs batch screen-reader announcements; do not announce every token.

13. Proposed React package boundaries

Package / directory | Exports | Dependency direction

packages/agent-domain | schemas, types, validators, commands | No React, no provider SDK

packages/agent-client | typed API, stream client, query hooks | Depends on domain only

packages/studio-ui | shell, design tokens, primitives | Depends on domain types, no backend logic

features/agent-builder | conversation, proposal review, composer | Uses client + studio-ui

features/workflow-editor | canvas, outline, inspector, graph commands | Uses domain + client + studio-ui

features/agent-testing | simulation console, trace, evaluations | Uses client + studio-ui

features/agent-operations | approvals, integrations, deployment, observe | Uses client + studio-ui

adapters/agent-protocols | AG-UI/ACP adapters if justified by POC | Translate into internal event contracts

14. Testing and acceptance gates

Gate | Test | Pass criterion

Domain | Schema validation, graph invariants, migration | Reject invalid nodes/edges; deterministic migrations

Editor | Keyboard graph edit, undo/redo, conflict | No lost edits or silent overwrite

Proposal | Untrusted diff, stale revision, reject | No apply without explicit approval

Runtime | Out-of-order/replayed events, reconnect | Deduplicate and resume correctly

Security | Cross-tenant access, permission expiry, tool injection | All unauthorized actions denied

Simulation | Mock tool fixtures and run trace | No live external writes; reproducible results

Accessibility | axe-core, Playwright, manual screen reader | No critical issues; all core flows keyboard operable

Responsive | 320px to 1600px and 200% zoom | No essential clipping or hidden actions

Release | Bundle budget per route, perf and observability | Measured against approved budgets; no fabricated results

15. Phased implementation plan

Phase 0: architecture spike

Audit existing repository and canonical manifest; confirm compatibility and license of Detent UI and AICSS; prototype one stream and one workflow edit.

Phase 1: foundation

Implement domain schemas, typed client, StudioShell, tokens, auth boundaries, accessible navigation.

Phase 2: builder and workflow

Composer, proposal review, canvas, outline, inspector, revision-aware save and undo/redo.

Phase 3: execution and evaluation

Mock runtime, trace timeline, approvals, fixture evaluation and error recovery.

Phase 4: integrations and release

Tool grants, connection status, deployment readiness, audit, per-route performance and WCAG testing.

16. Architecture decision record and open questions

Chosen: server-owned Agent Manifest; typed graph; explicit approval; distinct simulated and production environments.

Candidate: Detent UI free source components and AICSS status primitives, subject to POC and accessibility testing.

Excluded as direct React dependencies: Emacs agent-ui and agent-shell. Their session/canvas/ACP patterns may inform adapters.

Open: graph library, event protocol adapter, CRDT/collaboration needs, persistence backend, run orchestration framework, exact model-provider strategy. Resolve through repository audit rather than assumption.

No deployment, paid purchase, license purchase, remote push or production feature flag activation is authorized by this document.

17. References

Detent UI: https://github.com/ds-spec/detent-ui

Agent UI (Emacs): https://github.com/smyrgeorge/agent-ui

Agent Shell (Emacs / ACP): https://github.com/xenodium/agent-shell

wshobson Agents: https://github.com/wshobson/agents

AICSS: https://github.com/kvnkld/aicss

References informed the design; proposed CatalystLab interfaces and package names are original architecture recommendations, not claims of existing APIs.

18. Expanded state architecture

This extension makes the proposed state model implementable. Domain state is authoritative on the server; transient UI state is not used to grant permissions or assert that a tool ran.

State aggregate | Authoritative owner | Version / identity | Consistency rule

AgentManifest | Manifest service | tenantId + agentId + revision | Compare-and-swap; immutable committed revisions

WorkflowGraph | Manifest service | graphId + revision | Atomic graph validation before commit

ChangeProposal | Proposal service | proposalId + baseRevision | Apply only against matching manifest revision

AgentRun | Execution service | runId + runSequence | Append-only events; terminal state immutable

ToolGrant | Policy service | grantId + policyRevision | Server check at invocation, not only configuration

ApprovalRequest | Approval service | approvalId + decisionRevision | Single terminal decision; expiry defaults deny

DeploymentRelease | Deployment control plane | releaseId + environment + revision | Explicit authorization and rollback record

EditorDraft | Browser/session | draftId + localRevision | Not authoritative; conflict resolution required

18.1 Canonical lifecycle transitions

Aggregate | Allowed transition | Guard / invariant

Manifest | draft → validating → committed | Schema valid, tenant policy satisfied, revision current

Manifest | committed → superseded | New revision committed; historical version immutable

Proposal | proposed → reviewing → applied | Explicit approval, no stale baseRevision, validated patch

Proposal | proposed/reviewing → rejected/expired | No manifest write; audit disposition

Run | queued → running → waiting_approval → running | Only valid approval resumes paused action

Run | running → completed/failed/cancel_requested | Terminal status from runtime only

Run | cancel_requested → canceled/completed/failed | Cancellation is a request, not immediate proof

Approval | requested → approved/rejected/expired | First valid terminal decision wins

Release | ready → awaiting_approval → deploying → active | Target supported, authorized actor, readiness checks pass

Release | deploying/active → failed/rolled_back | Retain previous release pointer and audit

18.2 State partition and selectors

Keep URL state limited to agentId, tab, runId and non-sensitive view filters; never serialize prompts, secrets or private tool payloads into URLs.

Use an editor transaction store for uncommitted graph operations and undo/redo. A saved revision creates a new baseline; undo after save is a new compensating command, not a server rollback.

Use query cache keyed by tenantId, agentId and revision. Invalidate on manifest.committed and permission.changed events.

Run timeline selectors derive visible state from ordered events; they do not modify execution state.

Treat reconnecting, offline, stale, conflict and permission-revoked as orthogonal UI flags; they must not silently convert domain state.

19. Event contract specification

19.1 Envelope and validation

Field | Type / example | Required rule

eventId | UUID / unique string | Globally unique; deduplicate retries

schemaVersion | integer, e.g. 1 | Versioned event parser; reject unknown incompatible versions

type | namespaced string | Known event catalog only

tenantId | opaque identifier | Subscription and read authorization

agentId | opaque identifier | Matches aggregate scope

aggregateId | manifestId/runId/approvalId | Partition key

aggregateRevision | nonnegative integer | Revision on durable state changes

sequence | positive integer | Monotonic within aggregate stream

occurredAt | ISO 8601 UTC timestamp | Server-generated, not client trust anchor

correlationId | request/trace identifier | Link user command to downstream events

causationId | prior command/event ID | Trace causal chain

actor | user/service/agent + id | Authenticated principal or runtime identity

payload | typed discriminated union | Validated by type and schemaVersion

visibility | public/internal/sensitive | Redaction and subscriber policy

Ordering is guaranteed per aggregate stream. Do not infer global order across different runs. A cursor identifies the last acknowledged sequence for a subscribed stream; eventId prevents duplicate application.

19.2 Typed event catalog

Event type | Required payload fields | Consumer / behavior

manifest.validation_failed | revision, issues[{path,code,message}] | Editor error panel; no commit

manifest.committed | revision, previousRevision, checksum | Refresh manifest projection and cache

proposal.created | proposalId, baseRevision, operationsSummary | Open diff review; no automatic apply

proposal.applied | proposalId, newRevision, appliedBy | Close review; refresh graph

proposal.rejected | proposalId, reasonCode | Keep current manifest unchanged

run.queued | runId, manifestRevision, environment | Add run to timeline

run.started | runId, startedAt | Show running state

run.step_started | runId, stepId, nodeId, attempt | Activate node and trace row

run.step_completed | runId, stepId, outputRef, durationMs | Mark step complete; resolve secure output reference

run.step_failed | runId, stepId, errorCode, retryable | Show safe error and retry policy

run.approval_requested | approvalId, actionSummary, expiresAt | Pause UI, show approval queue

run.completed | runId, outcome, finishedAt | Terminal success only after runtime confirmation

run.failed | runId, errorCode, finishedAt | Terminal failure and recovery actions

run.canceled | runId, finishedAt | Terminal cancellation after confirmation

tool.permission_changed | grantId, policyRevision, status | Invalidate tool availability

approval.decided | approvalId, decision, actorId, decidedAt | Resume or reject pending action

deployment.status_changed | releaseId, from, to, environment | Update release monitor; no optimistic active claim

19.3 Command contract and idempotency

Command | Inputs | Preconditions / response

CreateAgentDraft | promptRef, templateId?, idempotencyKey | Authorized session; returns draftId, no deployment

ProposeManifestChange | agentId, baseRevision, intent | Returns proposalId and typed diff

ApplyProposal | proposalId, expectedRevision, idempotencyKey | Policy check; atomic commit or 409 conflict

PatchWorkflow | agentId, operations[], expectedRevision | Graph validation; commit new revision

StartSimulation | manifestRevision, fixtureId, idempotencyKey | Mock tools only; returns runId

CancelRun | runId, idempotencyKey | Returns cancellation_requested; terminal event later

DecideApproval | approvalId, decision, expectedRevision | Actor authorized; exactly one decision

RequestDeployment | manifestRevision, target, environment, approvalRef | Requires explicit release authorization

Every mutating command carries actor context, tenant scope, request/correlation ID, expected revision where applicable and an idempotency key for externally consequential operations. Retry after an unknown outcome queries command status first.

20. Stream replay, reconciliation and failure semantics

On connection: authenticate subscription, request snapshot plus last event cursor, then consume newer events. Snapshot and stream handoff must avoid gaps.

On duplicate eventId: ignore the duplicate. On sequence gap: pause projection, fetch missing range or new snapshot. On incompatible schemaVersion: fail closed and surface an update-required message.

On network interruption: keep last confirmed state, label it stale, reconnect with bounded backoff and resume cursor. Never display a speculative terminal success.

On late run.step_completed after cancellation request: accept server ordering; show the final runtime outcome rather than forcing canceled.

On revision conflict: preserve local draft, show server-versus-local diff and offer rebase, copy or discard. Never silently overwrite.

On permission revocation: disable affected UI immediately and require server revalidation before any queued action.

On event retention expiry: request a fresh authorized snapshot, restart cursor and retain an audit marker that replay was truncated.

21. Component dependency diagram

Solid arrows represent downward dependency direction. Dashed feedback represents runtime events delivered to the event stream. The server control plane is authoritative; the diagram does not imply that UI components can bypass authorization.

Figure 1. Conceptual dependency tiers. Visual in this file was generated with Microsoft Copilot.

21.1 Dependency rules

Feature components may depend on studio-ui, typed client and domain contracts. Domain contracts must not import React, browser APIs or provider SDKs.

Typed client translates transport events into validated domain events. Components must not parse provider-specific streaming payloads directly.

Runtime adapters may depend on domain contracts but must not import Studio presentation components.

Approval and authorization services are server-owned. Client action controls call them through typed commands, never direct database writes.

Use an import-boundary lint rule and architecture tests to enforce dependency direction.

22. Expanded acceptance scenarios

ID | Scenario | Expected result

EVT-01 | Duplicate run.step_completed delivered twice | One step update; no duplicate side effect

EVT-02 | Sequence gap after reconnect | Projection pauses and backfills or snapshots

EVT-03 | Stale proposal base revision | 409 conflict; no partial apply

EVT-04 | Approval expires before decision | Denied; runtime does not execute tool

EVT-05 | Cancel races with run completion | Server terminal outcome displayed accurately

EVT-06 | Cross-tenant event subscription | Rejected before any event payload

EVT-07 | Unknown event schema version | Fail closed; visible compatibility error

EVT-08 | Tool grant revoked during queued run | Invocation blocked at execution boundary

EVT-09 | Stream disconnected while editor dirty | Draft retained, stale status visible

EVT-10 | Generated UI tries unauthorized action | Registry/action dispatcher rejects it

EVT-11 | Offline retry of deployment request | No duplicate release; status reconciled

EVT-12 | Keyboard-only graph edit | All core node and edge operations possible

Suggested verification: unit tests for reducers and schema validators; contract tests for event payloads and command idempotency; Playwright for UI states; security tests for tenant and approval boundaries; screen-reader testing for streaming and graph editing.

# Appendix 6. CatalystLab_Universal_Connection_Deployment_Schemas_Architecture.docx
CatalystLab | Universal Connections & Deployment

Technical schemas, architecture, state machines, contracts, implementation gates | 31 December 2026

Design status: proposed reference architecture, not a statement of deployed capabilities. Core principle: Connect Once, Authorize Precisely, Deploy Automatically, Manage Centrally.

1. Executive architecture decisions

Three separate authorizations: external account connection, per-agent capability grant, and per-destination deployment approval. Never conflate them.

Agent Manifest revisions are immutable deployment inputs; server-side services own connections, secrets, policy and deployment state.

Use tenant-scoped connection reuse, credential references rather than secrets, adapter-specific preflight and explicit verification before marking Active.

MCP is a tool interoperability surface, not a substitute for SaaS OAuth, deployment authorization or security policy.

Treat external projects as evaluated patterns, not automatic dependencies; check license, maintenance and data residency before adoption.

2. Architecture diagram

Figure 1. Logical services and authorized flows. Visual in this file was generated with Microsoft Copilot.

Boundary clarification: the diagram is conceptual. Every request is policy-checked at the server; the orchestrator never passes raw credentials to UI clients, and the event bus does not authorize deployment.

3. Domain entity model

Entity | Essential fields and types | Integrity / lifecycle

IntegrationProvider | provider_id UUID; slug text; auth_modes enum[]; capability_catalog JSONB; status enum | UNIQUE(slug); versioned provider configuration

Connection | id UUID; tenant_id UUID; provider_id UUID; owner_id UUID; external_account_key text; status enum; revision bigint | UNIQUE(tenant_id,provider_id,external_account_key); soft revoke

CredentialReference | id UUID; tenant_id UUID; connection_id UUID; vault_path text; key_version int; expires_at timestamptz | Never store plaintext token in DB or events

OAuthGrant | id UUID; connection_id UUID; subject text; scopes text[]; consent_at timestamptz; expires_at timestamptz | Refresh and incremental consent; scoped by provider

MCPServer | id UUID; tenant_id UUID; endpoint_uri text; transport enum; auth_connection_id UUID?; trust_status enum | SSRF protections; allowlisted transport and endpoint

MCPTool | id UUID; server_id UUID; tool_name text; input_schema JSONB; output_schema JSONB; schema_hash text | UNIQUE(server_id,tool_name,schema_hash); schema review

AgentCapabilityGrant | id UUID; tenant_id UUID; agent_id UUID; connection_id UUID?; tool_id UUID?; allowed_actions text[]; approval_policy JSONB | Deny by default; explicit revocation

DeploymentTarget | id UUID; provider_id UUID; target_kind enum; requirements JSONB; availability enum | Availability: available/beta/planned/unsupported

DeploymentAdapter | id UUID; target_id UUID; adapter_version semver; capabilities JSONB; enabled bool | Signed, pinned adapter; compatibility contract

DeploymentPlan | id UUID; tenant_id UUID; agent_id UUID; manifest_revision text; desired_targets UUID[]; status enum; plan_hash text | Immutable after approval; idempotency key

DeploymentStep | id UUID; plan_id UUID; target_id UUID; kind enum; dependencies UUID[]; status enum; attempt int | DAG ordering; bounded retries

DeploymentApproval | id UUID; plan_id UUID; approver_id UUID; policy_snapshot_hash text; expires_at timestamptz; decision enum | Approval bound to plan hash, target, scopes

DeploymentRelease | id UUID; plan_id UUID; manifest_digest text; artifact_digest text; release_version text | Immutable release and provenance

DeploymentInstallation | id UUID; release_id UUID; target_id UUID; external_install_id text; status enum; health_at timestamptz | UNIQUE(target_id,external_install_id); verify before active

WebhookSubscription | id UUID; connection_id UUID; provider_event text; callback_id text; signing_key_ref UUID | Replay protection and signature verification

ConnectionHealth | connection_id UUID; checked_at timestamptz; state enum; failure_code text?; latency_ms int? | Timestamped, not authoritative for authorization

EventEnvelope | event_id UUID; event_type text; schema_version int; tenant_id UUID; aggregate_id UUID; aggregate_seq bigint; occurred_at timestamptz; trace_id text; payload JSONB | Outbox publication, dedupe event_id, per-aggregate ordering

4. Relational rules, isolation and indexes

Every tenant-owned row carries tenant_id and is subject to row-level authorization; enforce tenant matching in foreign-key access at the service layer or composite constraints.

Indexes: Connection(tenant_id,status); MCPTool(server_id,tool_name); AgentCapabilityGrant(tenant_id,agent_id); DeploymentPlan(tenant_id,agent_id,created_at DESC); DeploymentInstallation(target_id,status).

Keep immutable audit records for connection authorization, scope change, tool grant, plan approval, deployment, rollback and revocation.

Never serialize access tokens, refresh tokens, vault paths, session cookies, or provider secrets into agent manifests, client state, logs or event payloads.

Connection reuse only within explicitly authorized tenant/workspace boundaries; cross-tenant sharing prohibited by default.

5. Connection state machine

State | Trigger | Permitted next states

unconfigured | Provider selected | authorizing

authorizing | OAuth redirect/API key validation | active, denied, failed

active | Health check, refresh, revoke | refreshing, degraded, expired, revoked

refreshing | Token rotation | active, expired, failed

degraded | Provider partial outage | active, expired, revoked

expired | Grant expiry | authorizing, revoked

denied / failed | User denial or provider error | authorizing, revoked

revoked | Explicit revocation | terminal; create new connection

Credential rotation is atomic; in-flight work receives a short-lived scoped token through a server-side broker, never a raw long-lived grant. On revocation, cancel future tool calls and flag affected deployments for revalidation.

6. MCP server and tool contracts

Register endpoint and transport, verify DNS/IP allowlist, TLS, authentication and tenant ownership; reject loopback/private-network SSRF unless explicitly approved in controlled enterprise environments.

Discover tool list and schema hashes; quarantine unknown or changed tools pending review; require explicit per-agent grants for mutating operations.

Invocation envelope: invocation_id, tenant_id, agent_id, run_id, tool_id, schema_hash, arguments, deadline, grant_id, trace_id.

Enforce rate limits, egress policy, timeout, output size limits, audit logging and human approval for consequential tool actions.

Separate MCP server availability from individual tool availability and from permission to execute.

7. Deployment state machine and plan execution

State | Entry criterion | Next

draft | Agent + targets selected | validating

validating | Adapter, scope, runtime and artifact preflight | ready, awaiting_authorization, failed

awaiting_authorization | Missing user/admin/platform approval | ready, canceled

ready | Approved immutable plan hash | queued

queued | Worker lease acquired | deploying, canceled

deploying | Idempotent adapter operations | verifying, failed

verifying | Installation + health probe | active, degraded, failed

active | Verified destination installation | degraded, rolling_back

degraded | Health or connection regression | active, rolling_back, failed

rolling_back | Compensating adapter steps | rolled_back, failed

rolled_back / failed / canceled | Terminal outcome | new plan required

Never infer Active from a successful API response alone: require external installation ID plus destination-specific verification. Platforms requiring app review, admin consent or manual installation pause at awaiting_authorization.

8. Deployment adapter interface

Operation | Input | Output / guarantee

describeCapabilities | adapterVersion, target | supported surfaces, permissions, constraints

preflight | manifestDigest, target, grants | issues[], missingScopes[], approvals[]

plan | manifestDigest, destination config | immutable steps DAG + planHash

apply | step, idempotencyKey, scopedCredentialRef | externalOperationId, status; retry-safe

verify | installationRef, expectedRelease | health, observedRelease, diagnostics

rollback | release, priorRelease, installationRef | compensation result; best effort

reconcile | desiredState, observedState | drift report, proposed changes

Adapters should be sandboxed workers with limited egress, scoped credentials, signed releases, explicit capability declarations and per-target concurrency budgets. A website embed differs from installing a Teams/Slack app or publishing a mobile app; no universal one-click promise.

9. API contracts and command/event taxonomy

Method / event | Contract / behavior

POST /v1/connections/authorize | providerId, requestedScopes, redirectContext; returns authorization URL and state nonce

GET /v1/connections | Tenant-scoped list with health, scopes and last validation

POST /v1/mcp-servers | endpoint, transport, connectionRef; returns pending verification

POST /v1/agents/{id}/capability-grants | tool/connection/action grant; requires permission check

POST /v1/deployment-plans | manifestRevision, targetIds, environment; idempotency-key header

POST /v1/deployment-plans/{id}/approve | planHash, approval intent, expiration; enforce approver role

POST /v1/deployment-plans/{id}/execute | Only ready and approved plans; returns job ID

POST /v1/deployments/{id}/rollback | Expected release and rollback authorization

connection.authorized / connection.expired | Connection aggregate events; no secrets

mcp.tools_discovered / mcp.tool_changed | Schema hash, trust status and review required

capability.granted / capability.revoked | Agent-scoped grants and policy version

deployment.plan_created / authorization_required | Plan hash, target and requirements

deployment.started / verified / failed / rolled_back | Release, installation ref, correlation ID, outcome

10. Event reliability and recovery

Transactional outbox writes domain state and event record in one DB transaction; publisher delivers at least once to a durable broker.

Consumer dedupes event_id and enforces aggregate_seq; out-of-order events trigger bounded buffering or authoritative state refresh.

Use correlation_id, causation_id, trace_id, schema_version and idempotency_key consistently; redact PII and secrets.

Retry transient 429/5xx failures with exponential backoff and jitter, honoring Retry-After; send exhausted failures to dead-letter queue with operator replay.

A reconciler compares desired vs observed installation state after crashes, webhook loss or provider outage; never blindly replay destructive operations.

11. Threat model and safeguards

Risk | Required control

OAuth token theft | Vault/KMS envelope encryption, short-lived broker tokens, rotation, audit

Cross-tenant access | Tenant-scoped IDs, policy checks, row-level isolation tests

MCP prompt injection | Tool output untrusted; policy-enforced actions; schema validation

SSRF / browser automation | Egress allowlist, sandbox, network isolation, user-visible provenance

Overbroad grants | Per-agent action scopes, expiry, approval for writes

Unauthorized installation | Deployment approval tied to immutable plan hash

Duplicate external action | Idempotency key + provider operation reconciliation

Supply-chain/license risk | SBOM, license review, dependency pinning, security scans

12. Example: connect once and deploy two agents

A tenant authorizes a Shopify account and a support MCP server once. Customer Support Agent receives read_orders and create_ticket grants; Sales Agent receives read_products only. Both reuse the same Connection record but have separate capability grants. Deployment to a website widget requires a web adapter plan; deployment to Slack requires a separate Slack installation authorization. If Slack admin consent is missing, only that destination pauses while the website installation can complete.

13. Reference project fit and adoption policy

Category | Repositories / fit | Decision

Connection and SaaS auth | Nango; oomol-lab/open-connector; Pipedream | Evaluate auth/connectors; do not duplicate identity and token vault

Workflow and event infrastructure | n8n; Meltano; Bento; Liftbridge; Shuffle | Reference or optional services; assess license and operational cost

MCP catalog | punkpeye/awesome-mcp-servers | Discovery only, never a trust allowlist

Agent/workflow platform | langgenius/dify; Significant-Gravitas/AutoGPT; Graphify-Labs/graphify; morluto/rea | Patterns only; inspect commercial licensing

Browser and extraction | browserbase/stagehand; browser-use/browser-use; SeleniumBase; DrissionPage; nanobrowser; Scrapling; crawl4ai; OpenCLI | Sandboxed optional tools, not deployment transport

UI/visualization/reference | WireViz; chartjs/awesome; heygen-com/hyperframes; koala73/worldmonitor | Reference only; WireViz is for physical wiring diagrams

Other supplied repositories | slothflowlabs/duckle; corsairdev/corsair; Integuru-AI/Integuru; notion-enhancer/notion-enhancer; Pomerado/pomerado; ignisda/ryot; affaan-m/ECC; farion1231/cc-switch; Panniantong/Agent-Reach; Snailclimb/JavaGuide; career-ops-hq/career-ops | No core dependency until purpose, activity, license and security verified

Duplicate references in the request (Dify and browser-use) were consolidated. Project categorization is an evaluation shortlist, not an endorsement or confirmation of current compatibility.

14. Delivery phases and exit gates

Phase | Deliverable | Exit gate

1. Contracts | Database migrations, schema validation, tenant policy | Cross-tenant denial tests; migrations reversible

2. Connect once | OAuth broker, vault refs, health and reconnection | Refresh/revoke tests; no secrets in logs

3. MCP | Discovery, schema hashing, grants and sandbox | Malicious tool and SSRF tests pass

4. Orchestration | Plan hash, approvals, adapter interface, outbox | Idempotency, crash recovery, replay tests

5. First adapters | Web embed plus one selected SaaS target | Real install verified; rollback tested

6. Scale | Observability, quotas, more adapters | SLOs and tenant cost limits approved

15. Acceptance test matrix

CT-01: Same tenant connects provider once and assigns distinct least-privilege grants to two agents.

CT-02: Another tenant cannot enumerate or reuse connection, credential, tool or installation IDs.

CT-03: Expired OAuth grant blocks actions and triggers reconnection without deleting agent configuration.

CT-04: MCP tool schema drift suspends affected grant until reviewed.

CT-05: Missing deployment admin consent yields awaiting_authorization, never active.

CT-06: Approval for plan hash A cannot execute modified plan hash B.

CT-07: Duplicate execute requests produce one external installation.

CT-08: Worker crash after provider success reconciles without duplicate installation.

CT-09: Webhook replay and out-of-order events do not regress deployment status.

CT-10: Revocation stops future calls and marks dependent deployments for health recheck.

CT-11: Failed verification produces failed/degraded and diagnostics, not active.

CT-12: Rollback records actual external result and retains immutable audit history.

16. References and licensing review

Nango: https://github.com/NangoHQ/nango | OAuth/integration platform; evaluate Elastic license

OpenConnector: https://github.com/oomol-lab/open-connector | Connector and MCP patterns; review modified Apache terms

n8n: https://github.com/n8n-io/n8n | Workflow automation; Sustainable Use License

Pipedream: https://github.com/PipedreamHQ/pipedream | Event/action integrations

Bento: https://github.com/warpstreamlabs/bento | Streaming data processing

Meltano: https://github.com/meltano/meltano | ELT connector orchestration

Liftbridge: https://github.com/liftbridge-io/liftbridge | Durable event streaming; check project maturity

WireViz: https://github.com/wireviz/WireViz | Physical wiring documentation, not cloud architecture

Shuffle: https://github.com/Shuffle/Shuffle | SOAR automation; AGPL review

Stagehand: https://github.com/browserbase/stagehand | Browser automation

Dify: https://github.com/langgenius/dify | Agent workflows

AutoGPT: https://github.com/Significant-Gravitas/AutoGPT | Agent platform; PolyForm Shield licensing review

Awesome MCP Servers: https://github.com/punkpeye/awesome-mcp-servers | Community discovery directory

Other user-provided repositories are listed in section 13 for evaluation. Repositories must undergo security, license, maintenance and deployment fit review before incorporation. Provider terms and API permissions remain authoritative.

# Appendix 7. CatalystLab_GitHub_Repo_Research_Integration_Blueprint.docx
CatalystLab | GitHub Repository Landscape & Integration Blueprint

Seven topic searches | >1,000-star qualifying repositories | Native AI agent builder | Research snapshot: 31 December 2026

Decision-grade architecture research. GitHub stars are approximate displayed values at retrieval and change continuously. Recommendations are conditional until CatalystLab source code, package manifests, deployment configuration and tests are inspected.

1. Executive recommendation

Adopt one canonical Agent Manifest and execution graph. Render the graph with xyflow/xyflow (React Flow); never let the visual graph become the execution authority.

Use Mermaid for documentation, run traces, C4/sequence/flow diagrams and reviewable diffs; keep diagram text derived from the Agent Manifest.

Use DuckDB server-side for analytical workloads over immutable Parquet/Arrow run telemetry, not as the multi-tenant transactional system of record. Evaluate DuckDB-Wasm for privacy-preserving local inspection only.

Select Apache ECharts or visx for observability dashboards, not both initially. ECharts is faster for general operational dashboards; visx gives more custom React control.

Use dependency-cruiser and codebase-diagram tools to map the existing repository before proposing refactors; do not install full products merely because they are highly starred.

2. Methodology, scope and limits

Seven GitHub topic pages were inspected in Most stars order: duckdb, diagrams-as-code, architecture-diagram, diagrams, flowchart, visualization and mermaid. The research consolidates duplicate repos across topics, filters for >1,000 stars, then evaluates relevance to CatalystLab. This is a curated, high-relevance landscape, not a complete enumeration of every qualifying repository across tens of thousands of topic matches. A GitHub topic association is self-assigned metadata, not proof of architectural fitness. Some high-star projects are entire applications or coding-agent skills rather than embeddable libraries.

Codebase limitation: the current CatalystLab Git repository, package.json, lockfiles, source tree, infrastructure-as-code and CI logs were not provided. The integration points below are proposed target paths and verification commands, not confirmed existing files or code changes.

3. Topic overview

Topic | Observed public matches | Most relevant qualifying families

duckdb | ~9,804 | Pathway Serviette, WrenAI, Perspective, SQLGlot, Evidence, Ibis; DuckDB-Wasm separately

diagrams-as-code | ~356 | Mermaid, PlantUML, archify, drawio-skill, CodeBoarding, Terravision

architecture-diagram | ~469 | archify, next-ai-draw-io, GitDiagram, dependency-cruiser, CodeBoarding

diagrams | ~2,028 | Excalidraw, Mermaid, D2, JSON Crack, PlantUML, react-diagrams

flowchart | ~1,282 | xyflow, FlowGram, LogicFlow, Flowy, react-diagrams, Mermaid

visualization | ~34,000 | D3, ECharts, Metabase, JSON Crack, ChartDB, visx, Perspective

mermaid | ~3,826 | Mermaid Live Editor, Mermaid CLI, Kroki, tbls, pele

Counts are topic-page snapshots and not unique repositories; overlapping tags cause double counting. Snapshot values vary across page refreshes.

4. Priority A: direct-fit repository shortlist

Repo | Stars | Function | Decision | CatalystLab mapping

xyflow/xyflow | ~39.4k | React workflow editor | P0 adopt if absent | Agent Studio canvas, node/edge state; React Flow MIT

mermaid-js/mermaid | ~91.7k | Diagrams as code | P0 adopt | Agent architecture, sequence, run trace exports

apache/echarts | ~68.1k | Operational visualization | P1 evaluate | Execution latency, cost, success/failure trends

duckdb/duckdb-wasm | ~2.2k | Browser analytics | P2 optional | Local CSV/Parquet exploration in Web Worker

perspective-dev/perspective | ~12.1k | Streaming table/pivot | P1 evaluate | Run explorer, large event tables and pivot views

tobymao/sqlglot | ~9.8k | SQL parsing/transpiling | P1 conditional | Governed text-to-SQL validation in analytics service

sverweij/dependency-cruiser | ~7.6k | Dependency rule enforcement | P0 developer tooling | Prevent UI importing server secrets or runtime internals

mermaid-js/mermaid-cli | ~5.2k | CI diagram renderer | P1 adopt | Deterministic SVG/PNG documentation artifacts

k1LoW/tbls | ~4.4k | Database schema documentation | P2 evaluate | Generate ERD for connection and deployment schema

evidence-dev/evidence | ~7.2k | BI-as-code | P2 optional | Internal operator reporting, not core Studio UI

Canner/WrenAI | ~18.5k | Governed natural-language BI | P2 reference | Agent analytics query design; avoid wholesale platform

bytedance/flowgram.ai | ~8.7k | AI workflow canvas framework | P1 alternative | Compare variable/form workflow ergonomics vs xyflow

didi/LogicFlow | ~11.8k | Business flow editor | P2 alternative | Compare BPMN-like flow editing

d2lang/d2 | ~26.3k | Architecture DSL | P2 optional | Documentation exports, not live agent canvas

AykutSarac/jsoncrack.com | ~44.7k | JSON graph viewer | P1 reference | Agent Manifest inspector; evaluate embedded reuse

chartdb/chartdb | ~23.3k | Database ERD editor | P2 reference | Connection/deployment database modeling

5. Priority B: evaluate, reference, or exclude from runtime

Repo / approximate stars | Best use | Reason not a default runtime dependency

excalidraw/excalidraw ~138k | Whiteboard, ideation, agent planning | Freeform shapes lack typed execution semantics

tt-a1i/archify ~115k | Architecture discovery agent skill | Treat generated diagrams as hypotheses, not verified architecture

cathrynlavery/diagram-design ~84k | Diagram presentation guidance | Not the Agent Manifest or workflow engine

DayuanJiang/next-ai-draw-io ~37.7k | AI diagram editor / MCP reference | Full application overlaps CatalystLab UI

ahmedkhaleel2004/gitdiagram ~20.7k | Codebase overview | External code disclosure and correctness review needed

plantuml/plantuml ~13.5k | UML/sequence export | Extra Java rendering stack; Mermaid likely sufficient

Agents365-ai/drawio-skill ~11.5k | Editable draw.io CI patterns | Agent skill, not direct React component

projectstorm/react-diagrams ~9.4k | Alternative node editor | Do not ship alongside React Flow without clear gap

alyssaxuu/flowy ~12.2k | Simple drag-and-drop flows | Less appropriate for typed enterprise agent graph

metabase/metabase ~51.2k | Separate BI portal | Heavy application and embedded/commercial terms

d3/d3 ~114k | Low-level visualization primitives | Use selectively if ECharts/visx insufficient

airbnb/visx ~21.2k | Custom React charts | Alternative to ECharts, not mandatory alongside

mermaid-js/mermaid-live-editor ~7k | Diagram editing UX reference | Mermaid renderer suffices for non-editable previews

yuzutech/kroki ~4.4k | Multi-language rendering service | Additional service attack surface and operations

CodeBoarding/CodeBoarding ~2.7k | Architecture introspection | Reference until codebase validation

patrickchugh/terravision ~1.7k | Cloud IaC diagram / MCP | Not automatic deployment authority

openflowkit/openflowkit ~1.1k | Local-first diagram UX reference | Not necessary if React Flow + Mermaid

mermaid-js/mermaid ~91.7k | Text diagrams | Approved renderer only, not a workflow engine

6. DuckDB and analytics strategy

Transactional control plane: PostgreSQL remains recommended for tenant, Connection, MCPTool, AgentCapabilityGrant, DeploymentPlan and Approval entities. Analytics plane: emit immutable run/tool/deployment events to object storage in Parquet, query with DuckDB in a bounded worker or scheduled job, and publish materialized aggregates. Never point arbitrary agent-generated SQL at production OLTP credentials.

Storage pipeline: EventEnvelope -> transactional outbox -> durable broker -> validated event stream -> Parquet partitions (tenant/date/event_type) -> DuckDB aggregation -> API -> ECharts/Perspective.

Use row-level tenant filters before exporting Parquet and enforce authorization again at query API; separate sensitive fields from analytical facts.

For SQL generated by agents, parse and restrict to approved SELECT-only schemas, bounded rows and execution time; SQLGlot is a parser aid, not a security sandbox.

Browser DuckDB-Wasm is appropriate only for bounded, explicitly uploaded or authorized data, with Web Worker, memory budget and clear local-data messaging.

Performance targets (proposed, not measured): p95 chart API under 800 ms on a 30-day preaggregated slice; interactive filter under 250 ms on 10k visible rows; avoid downloading raw tenant telemetry to browsers.

7. Diagram and workflow separation

Artifact | Authoritative source | Renderer / editor | Persistence

Agent workflow | Agent Manifest JSON + server validation | React Flow (xyflow) | Versioned manifest revision

Execution trace | Append-only event stream | Timeline + Mermaid sequence | Event store + analytics projections

Architecture diagram | Service contract / ADR metadata | Mermaid or D2 | Version-controlled text

Database ERD | Migration/schema introspection | tbls or ChartDB reference | Generated CI artifact

Agent knowledge map | Typed knowledge relations | Graph viewer, optional JSON Crack pattern | Knowledge graph / manifest refs

Operations dashboard | Aggregated run metrics | ECharts or Perspective | Analytics API and cache

Never reverse-engineer runtime permissions from diagram edges. Editing a diagram creates a proposed manifest patch, validates graph and grants server-side, previews the diff, then commits an approved revision.

8. Integration opportunities by CatalystLab surface

Surface | Candidate | Proposed modules / behavior

Agent Studio / Workflow | xyflow; optional ELK layout | apps/web/features/agent-studio/workflow; node registry; edge validation; keyboard editor

Builder conversation | Mermaid renderer | apps/web/features/agent-studio/diagram-preview; streamed text diagrams sanitized

Connection Hub | JSON Crack patterns; Mermaid | apps/web/features/connections; permission topology; MCP tool schemas

Deployment Center | Mermaid sequence; ECharts | apps/web/features/deployments; release graph, approval timeline, health charts

Operations | ECharts + Perspective | apps/web/features/operations; run duration/cost/error trends, trace table

Analytics service | DuckDB + SQLGlot | services/analytics; partitioned Parquet, query guard, aggregation endpoints

Documentation / CI | Mermaid CLI; dependency-cruiser; tbls | docs/architecture; dependency rules, diagrams and ERD checks

Agent template gallery | Mermaid static preview | Versioned template preview from manifest, no executable embed

Paths are recommended target layout, not confirmed paths in the existing repository.

9. Target interfaces and contracts

Contract | Key fields / invariants

AgentManifest | id, tenantId, revision, nodes[], edges[], grants[], deploymentProfiles[]; immutable published revision

WorkflowNode | id, type, configSchemaVersion, inputPorts[], outputPorts[], policyRef; stable IDs

WorkflowEdge | sourceNodeId, sourcePort, targetNodeId, targetPort, condition?; type-check, cycle policy

DiagramProjection | manifestRevision, diagramType, rendererVersion, sourceHash, generatedText; non-authoritative

RunMetric | tenantId, agentId, runId, eventTime, durationMs, tokenUsage, costEstimate, status; PII excluded

AnalyticsQuery | tenantId from auth, metric, filters, timeRange, granularity, maxRows; no raw SQL from client

DependencyRule | fromPattern, toPattern, severity, rationale; CI fails on forbidden imports

10. Security and performance architecture

Sandbox diagram rendering: sanitize SVG/HTML, disable unsafe links and scripting, apply CSP, cap diagram length and node count, and test hostile labels.

Agent workflow mutations require tenant permission, schema validation, optimistic revision check, and approval for capability or deployment changes.

Analytics queries enforce tenant identity from server auth, query allowlists, timeouts, memory quotas, pagination, rate limits and audit.

Protect against browser freezes with virtualization, Web Workers and node clustering; do not mount thousands of React nodes simultaneously.

Suggested initial budgets: workflow 500 nodes/1,000 edges before simplified mode; Mermaid 200 nodes per preview; event table 100 visible rows per page. Benchmark and tune rather than treating these as library limits.

Accessibility: WCAG 2.2 AA, keyboard-only node editing alternative, screen-reader graph outline, chart data tables and reduced-motion mode.

11. Repository audit before implementation

Identify framework and versions from package.json/pnpm-lock.yaml/yarn.lock; confirm React/Next.js, shadcn/ui, state store and router.

Locate existing graph/editor packages (reactflow, @xyflow/react, @projectstorm, flowgram); avoid double installation.

Find Agent Manifest schemas, event envelope definitions, server policies, OAuth/MCP gateway and deployment adapter contracts.

Inventory telemetry storage, queues, tracing, metrics API, chart components, existing SQL/OLAP tools and deployment environments.

Run dependency-cruiser over apps and packages to discover circular imports and UI/server boundary violations.

Check licensing and transitive dependencies with SBOM, npm audit/OSV and legal review; check SSR compatibility and bundle sizes.

Baseline Playwright workflow E2E, Lighthouse, axe-core, unit tests and telemetry query performance before migration.

12. Detailed implementation plan

Sprint / phase | Implementation | Exit criteria

0 / discovery | Codebase inventory, dependency map, ADRs, license and POC selection | Current dependency graph and risk register approved

1 / workflow | Typed node/edge adapters, React Flow shell, inspector, keyboard outline | Create/edit/undo/redo/persist + 100% schema round-trip

2 / diagram docs | Mermaid projection, safe rendering, export, CI generation | Deterministic diff, malicious-label tests pass

3 / analytics | Event -> Parquet -> DuckDB aggregates -> authenticated API | Tenant isolation, replay/idempotency, benchmark pass

4 / operations | ECharts or visx dashboard + Perspective trace explorer | Accessible charts/tables, p95 targets validated

5 / deployment maps | Connection and deployment topology projections, approval timeline | No authorization implied by diagram state

6 / rollout | Feature flags, dual read where needed, telemetry, rollback | Canary pass; rollback and migration recovery rehearsed

13. Proof-of-concept decision matrix

Candidate | Weight | Pass criteria

React Flow vs FlowGram | 30% | Typed ports, accessible alternative, revision sync, 500-node test

ECharts vs visx | 20% | Charts coverage, 10k-row interactivity, accessibility and bundle

DuckDB vs existing analytics | 25% | Cost, query isolation, p95 latency, Parquet throughput

Mermaid vs D2 | 15% | Export stability, diagram types, sanitization, CI

Reference tool adoption | 10% | License, maintenance, security, ease of extraction

Decision rule: choose a single default per responsibility; document rejected alternatives in an ADR. Star count is a discovery filter, not a selection score.

14. Acceptance and regression tests

WF-01: Manifest JSON -> canvas -> edit -> manifest preserves semantic node/edge identity.

WF-02: Invalid edge types, unauthorized tools and stale revisions are rejected server-side.

WF-03: Keyboard-only user can add, connect, configure and remove nodes.

DG-01: Mermaid output deterministic for identical manifest revision and renderer version.

DG-02: Malicious SVG, script URLs and oversized diagrams are blocked.

AN-01: Two tenants cannot query one another's run metrics even with crafted filters.

AN-02: Duplicate event delivery does not double count costs or failures.

AN-03: 30-day aggregates meet agreed latency and memory budgets on representative data.

CI-01: Forbidden client->server imports fail dependency-cruiser rules.

DP-01: A diagram edit never bypasses per-agent grants or deployment approval.

UX-01: Desktop/tablet/mobile layouts, reduced-motion and accessible table fallback pass.

RL-01: Feature-flag rollback restores previous editor without manifest loss.

15. Prioritized repository inventory and sources

Primary topic-page evidence (Most stars view, accessed 31 December 2026):

https://github.com/topics/duckdb

https://github.com/topics/diagrams-as-code

https://github.com/topics/architecture-diagram

https://github.com/topics/diagrams

https://github.com/topics/flowchart

https://github.com/topics/visualization

https://github.com/topics/mermaid

Key repository links for technical evaluation:

https://github.com/xyflow/xyflow

https://github.com/mermaid-js/mermaid

https://github.com/mermaid-js/mermaid-cli

https://github.com/duckdb/duckdb

https://github.com/duckdb/duckdb-wasm

https://github.com/apache/echarts

https://github.com/perspective-dev/perspective

https://github.com/tobymao/sqlglot

https://github.com/sverweij/dependency-cruiser

https://github.com/bytedance/flowgram.ai

https://github.com/d2lang/d2

https://github.com/AykutSarac/jsoncrack.com

https://github.com/k1LoW/tbls

https://github.com/evidence-dev/evidence

https://github.com/CodeBoarding/CodeBoarding

https://github.com/Canner/WrenAI

# Appendix 8. CatalystLab_Final_Refactor_Performance_WCAG_Release_Checklist.docx
CatalystLab

MASTER REFACTOR PROMPT + RELEASE QUALITY GATES

Native AI Agent Builder, Expressive Generative UI, Performance, WCAG 2.2 AA and Final Release Acceptance

Consolidated implementation directive | Version 2.0 | Repository-aware coding agent

Give this document to the coding agent with access to the actual CatalystLab repository. It must audit, implement, test and report real evidence. This document specifies intended work; it does not certify that any feature or test has already passed.

1. Mission and guardrails

Refactor the existing vibe-coding React workspace into a multi-tenant, native AI agent engineering platform. Preserve useful project creation, live preview, visual editing, autosave, authentication and storage through additive migrations. Deliver: natural-language agent creation, workflow graphs, mind maps, trees, template marketplace, tool integrations, secure execution, evaluations, deployment adapters, monitoring and expressive generative UI.

[ ] Inspect package manifests, routing, APIs, database, auth, tests, CI/CD, hosting, permissions and current UX before selecting libraries or changing architecture.

[ ] Run baseline install, lint, typecheck, build, unit and E2E tests. Record results and create a compatibility matrix and rollback plan.

[ ] Use feature flags, reversible database migrations, immutable published agent versions and backward-compatible URLs. Do not delete user data.

[ ] Never expose provider secrets in browser code or logs; isolate untrusted execution and authorize all tool calls server-side.

[ ] Distinguish mock, staging and production integrations; do not report simulated success as a live deployment.

[ ] Produce small reviewable changes with automated tests, migration notes, changed-file list and open blockers.

2. Target platform and implementation modules

Module | Implementation contract

Catalyst Studio | Responsive React/TypeScript shell, conversational builder, visual graph editor, mind map, tree, inspector, template marketplace.

Agent Compiler | Validated, versioned manifest from prompts/templates; reviewable diffs; schema migration; deterministic policy checks.

Agent Runtime | Durable runs, tool gateway, retries, cancellation, approvals, memory, budget, trace and failure recovery.

Integration Hub | OAuth/OIDC, OpenAPI/MCP, REST/webhooks, scoped secrets, health and revocation.

Deployment Control Plane | Website widget, REST, Docker initially; GitHub/GitLab next; mobile/edge later; install, verify, update, rollback, uninstall.

Knowledge and Evaluation | Document ingestion, retrieval, scoped memory, golden datasets, test suites and regression comparisons.

Observability and Governance | Tenant RBAC, audit trail, cost metering, OpenTelemetry-compatible tracing, policy enforcement.

Canonical data contract

[ ] Define Organization, Workspace, User, Membership, Agent, AgentVersion, Template, Workflow, Node, Edge, Tool, Connection, SecretReference, KnowledgeSource, EvaluationRun, ExecutionRun, Approval, Deployment, Installation and AuditEvent.

[ ] Create typed Agent Manifest with schemaVersion, model policy, instructions, tool scopes, workflow graph, memory, knowledge, channels, evaluation gates, deployment targets and permissions.

[ ] Use one canonical manifest state across workflow canvas, tree, mind map and natural-language edits. Keep transient UI state separate.

[ ] Validate generated JSON strictly; publish immutable versions; support diff, import/export, rollback and migrations.

3. Interactive expressive builder and design system

[ ] Define semantic color, typography, spacing, radius, elevation, motion, focus and responsive tokens; implement light/dark/system themes and contrast-safe variants.

[ ] Build AppShell, command palette, resizable sidebar, split panes, inspector, dock, contextual toolbar, sheets, dialogs, toasts and accessible forms.

[ ] Create a visual workflow editor with drag/drop, typed ports, conditional edges, grouping, minimap, zoom, snap, undo/redo, autosave and node validation.

[ ] Support node types: trigger, LLM, retrieval, tool, condition, parallel, wait, human approval, handoff, sub-agent and output.

[ ] Create mind-map brainstorming, hierarchical agent tree and dependency views with synchronized selection and safe conversion into executable workflows.

[ ] Provide streaming conversational editing that proposes reviewable manifest changes, asks for missing information and supports selection-aware commands.

[ ] Animate meaningful state transitions, node execution and deployment progress using motion tokens; respect reduced motion and preserve focus and input state.

[ ] Support accessible keyboard/list-based editing when spatial canvas manipulation is unavailable.

[ ] Create responsive touch/pen/keyboard alternatives, 320px layouts, mobile sheets and a simplified outline editor.

4. Templates, integrations and deployment

[ ] Seed 20 validated templates across call center, customer support, flight/hotel reservation, medical appointment administration, IoT, monitoring, fraud alert triage, smart home, office, consulting, commerce and social post automation.

[ ] Build marketplace search, filters, detail, live sandbox, required scopes, estimated cost, version, remix, install and publisher review.

[ ] Provide connectors with least-privilege scopes, token rotation, health checks, rate-limit visibility, revocation and mocked test mode.

[ ] Build deployment adapter contract: validate, authorize, package, install, verify, update, rollback, uninstall.

[ ] Prioritize website JS widget, REST/webhook and Docker. Add GitHub App, GitLab OAuth and React SDK next; mobile, WordPress/Shopify and edge/IoT later.

[ ] Require explicit approval for bookings, purchases, refunds, infrastructure mutation and physical device actions; default robotics and drone agents to advisory telemetry.

5. Generative UI engine acceptance checks

[ ] Implement allowlisted, versioned UI schema with component type, stable key, typed props, data bindings, responsive layout, accessibility metadata and authorized action IDs.

[ ] Register safe components: heading, text, cards, metrics, forms, selectors, tables, tabs, accordions, stepper, timeline, chart, approval panel and status.

[ ] Reject unknown components, script injection, unsafe URLs, excessive nesting, oversized payloads and unauthorized actions. No model-generated arbitrary executable HTML/JS.

[ ] Support incremental streaming UI updates without resetting focus, form values, scroll or selection.

[ ] Provide context-aware hotel availability selector, medical appointment form, IoT dashboard, support ticket form and GitHub approval interface.

[ ] Ensure generated UIs inherit themes, type scale, contrast, localization, motion preferences and responsive rules.

[ ] Provide a stable accessible fallback for schema errors, timeouts, offline states and model failure; log reason without secrets.

[ ] Test generated UI schemas with property-based tests, snapshots, axe-core and end-to-end user journeys.

6. Performance budgets and measurement contract

The following are proposed initial release SLOs, not measured baselines. Validate against actual deployment topology and adjust through an architecture decision record. Report p50/p95/p99, throughput, error rate, saturation, test environment and confidence intervals where available. Separate application latency from external model latency.

Area | Proposed initial gate | Measurement

Web vitals | LCP <= 2.5 s; INP <= 200 ms; CLS <= 0.1 at p75 | Real-user monitoring by device and route

Studio interaction | p95 click-to-feedback <= 150 ms for local UI actions | Playwright traces / browser Performance API

Canvas navigation | Target >= 50 fps at 100 nodes on reference laptop; no long stalls > 200 ms | Chrome performance trace

Autosave | p95 acknowledgement <= 1 s at nominal load; no lost edits | Browser + API traces

Core API | p95 <= 500 ms and p99 <= 1 s excluding model calls | k6 + OpenTelemetry

Agent orchestration | p95 overhead <= 300 ms before provider response | Server traces with provider spans separated

Streaming | First streamed event p95 <= 2 s excluding model startup variability | Synthetic streaming tests

Availability | >= 99.9% monthly for control plane after production hardening | SLO dashboard and incident records

Error rate | < 1% 5xx under nominal load; no data-integrity failures | Load test + audit verification

Deployment | >= 99% successful verified installs for supported test environments | Deployment adapter E2E runs

Performance engineering checklist

[ ] Establish a production-like baseline with hardware, region, build hash, dataset, concurrency, cache state and provider stub/live mode recorded.

[ ] Set route-level JS/CSS bundle budgets; use lazy loading, tree shaking, code splitting and caching; fail CI on material regressions.

[ ] Profile React rerenders, graph node reconciliation, layout computation, canvas hit testing and inspector updates.

[ ] Test 25, 100 and 500-node graphs, with 5, 25 and 100 simultaneous edits; report supported graph limit and memory growth.

[ ] Use viewport culling, memoization, throttled pointer events, background layout and incremental validation where justified.

[ ] Measure Core Web Vitals in field and Lighthouse lab; test mobile low-end throttling and slow network conditions.

[ ] Measure time-to-interactive for template browse, editor opening, graph import, first simulation and deployment wizard.

[ ] Define cache invalidation, pagination, DB query plans, connection pooling, queue backpressure and memory ceilings.

[ ] Instrument model tokens, context size, retrieval latency, tool time, queue wait, total run time and cost per completed task.

[ ] Run performance regression in CI on critical journeys; block release for unexplained budget breaches.

7. Load, stress, soak, spike and failure testing

Use k6 or Locust for load generation, Playwright for browser flows, Prometheus/Grafana or equivalent for saturation, and OpenTelemetry traces for bottlenecks. Prefer a dedicated staging environment with representative synthetic data and mock LLM/tool providers for reproducible load. Never load-test third-party services without authorization.

Scenario | Illustrative load profile | Pass condition / evidence

Baseline smoke | 10 concurrent users, 5 minutes | No unexpected 5xx; traces and metrics complete

Nominal traffic | 100 active users, 30 minutes; mixed 60% reads / 25% edits / 15% runs | Core API p95 <= 500 ms; 5xx < 1%; no lost writes

Peak traffic | 500 active users, 15 minutes; 2x expected peak RPS | Graceful throttling, no cascading failure, queue bounded

Spike | 0 to 500 active users in 60 seconds, hold 5 minutes | No tenant leak; autoscaling/backpressure recovers

Soak | 100 active users, 8 hours | No unbounded memory, queue or connection growth

Agent executions | 100 concurrent mock-provider runs; 10% tool failures | Correct retries, idempotency and final statuses

Graph collaboration | 25 concurrent editors per workspace in a controlled test | No silent overwrite; conflicts surfaced/resolved

Deployments | 20 simultaneous sandbox installs/rollbacks | No orphaned resources; correct audit events

Knowledge ingestion | 100 files totaling 1 GB in staging | Queue and storage quotas enforced; jobs recover

Fault injection | Kill worker, expire token, drop DB/queue link, slow provider | Recovery within defined RTO; no duplicate side effects

Test execution checklist

[ ] Create realistic synthetic tenants, agents, templates, manifests, tool connections, documents and trace events; isolate test credentials.

[ ] Define arrival rates and concurrency separately; measure actual RPS, active sessions, queue depth, CPU, memory, DB connections, retries and cost.

[ ] Use warm-cache and cold-cache runs; test with feature flags on/off and different deployment adapters.

[ ] Inject 429, 5xx, timeouts, malformed tool output, websocket/SSE disconnect, network partitions and worker restarts.

[ ] Validate retry limits, circuit breakers, queue dead-letter handling, cancellation, idempotency and human approval expiry.

[ ] Assert tenant isolation, audit completeness and zero duplicate purchases/bookings even during retries and failover.

[ ] Publish machine-readable reports, plots, traces, bottleneck analysis, tuning changes and a rerun comparison.

[ ] Define and verify RPO/RTO through restore drills; proposed initial targets: RPO <= 15 min and RTO <= 60 min for control-plane data, subject to architecture approval.

8. WCAG 2.2 AA test matrix

This matrix is a release execution worksheet, not a substitute for evaluating every applicable WCAG 2.2 Level A and AA success criterion. Mark each row Pass, Fail, N/A with rationale, tester, build, device, evidence link and defect ID. W3C WCAG 2.2 is the normative reference: https://www.w3.org/TR/WCAG22/. Criterion 4.1.1 is obsolete and removed in WCAG 2.2.

Criterion | Area | CatalystLab target | Test / pass evidence

1.1.1 (A) | Non-text content | Icons, graphs, charts, uploaded imagery | Manual alt/accessible name audit + axe

1.2.1-1.2.5 (A/AA) | Time-based media | Voice demos, recorded walkthroughs | Captions/transcripts/audio description as applicable

1.3.1-1.3.5 (A/AA) | Adaptable structure/input purpose | Forms, trees, workflow outline | Semantics, reading order, orientation, autocomplete

1.4.1-1.4.5 (A/AA) | Color, audio, contrast, text | Themes, badges, alerts | Contrast >= 4.5:1 normal / 3:1 large; no color-only cues

1.4.10-1.4.13 (AA) | Reflow, non-text contrast, spacing, hover | 320px, zoom, popovers | 400% reflow where applicable; 3:1 UI contrast; no clipping

2.1.1-2.1.2 (A) | Keyboard and traps | Canvas, modal, command palette | Keyboard-only full flow; no traps

2.1.4 (A) | Character shortcuts | Canvas hotkeys | Disable/remap or scope single-key shortcuts

2.2.1-2.2.2 (A) | Timing and motion control | Session expiry, animated traces | Extend timeout; pause/stop moving content

2.3.1 (A) | Flashing | Animated graph and notifications | No content exceeding flash threshold

2.4.1-2.4.7 (A/AA) | Navigation and focus | Shell, tabs, dialogs, wizard | Skip links, title, order, labels, visible focus

2.4.11 (AA) | Focus not obscured | Sticky bars, drawers, mobile keyboard | Focused element not entirely hidden

2.5.1-2.5.4 (A) | Pointer, cancellation, label, motion | Drag/drop, touch, voice control | Simple alternatives, cancellation, label-in-name

2.5.7 (AA) | Dragging movements | Workflow edges, mind-map reorder | Single-pointer non-drag alternative

2.5.8 (AA) | Target size minimum | Node ports, toolbar, icons | >= 24x24 CSS px or qualifying spacing/exception

3.1.1-3.1.2 (A/AA) | Language | Multilingual templates | Page/part language set correctly

3.2.1-3.2.4 (A/AA) | Predictable behavior | Navigation, dynamic forms | No unexpected context change; consistent patterns

3.2.6 (A) | Consistent help | Help buttons across routes | Help placement/order consistent

3.3.1-3.3.4 (A/AA) | Input errors and prevention | Booking, billing, deployment | Labels, suggestions, review/correct/confirm

3.3.7 (A) | Redundant entry | Multi-step connection wizard | Do not require reentry of known information unnecessarily

3.3.8 (AA) | Accessible authentication | Login, MFA, OAuth | No prohibited cognitive-function test without alternatives

4.1.2-4.1.3 (A/AA) | Name/role/value and status | Custom canvas, generated UI, streaming | Screen-reader roles/states and status announcements

WCAG test execution and coverage

[ ] Create a complete criterion register covering every applicable Level A and AA success criterion, not only matrix examples; document N/A reasons.

[ ] Test Windows Chrome + NVDA, macOS Safari + VoiceOver, iOS Safari + VoiceOver, Android Chrome + TalkBack and keyboard-only desktop.

[ ] Run axe-core automation plus manual semantic, focus, reading order, dynamic state and cognitive-flow reviews.

[ ] Test editor, mind map, tree, marketplace, login, generated UI, booking, approvals, deployment, monitoring and embedded widget as complete processes.

[ ] Test 320px viewport, 200% text resize, 400% reflow where applicable, forced colors, reduced motion and both themes.

[ ] Capture screenshots, recordings, DOM/a11y tree evidence, defects and fixes. No critical or serious open A/AA failures in release scope.

9. Final release acceptance checklist

Each item requires an accountable owner, status (Pass/Fail/Blocked/N/A), evidence link, build SHA and approval date. Do not sign off based on screenshots or mocked tests alone.

Architecture and migration

[ ] Baseline repository audit and architecture decision records approved.

[ ] Existing user data preserved; migrations and rollback tested against backup copy.

[ ] Feature flags and kill switches verified; no undocumented breaking routes or APIs.

Functional product

[ ] Prompt-to-agent creation, graph editing, mind maps, tree, connections, simulation and versioning pass E2E.

[ ] 20 starter templates pass golden tests and disclose required permissions and integrations.

[ ] Generated UI is schema-validated, accessible, responsive and safe under invalid input.

[ ] Human approvals and handoffs work for consequential actions.

Deployment and operations

[ ] Website, REST and Docker adapters install, verify, update, rollback and uninstall in staging.

[ ] GitHub/GitLab and other targets are labeled available only if live authorization and E2E checks pass.

[ ] Monitoring dashboards, audit logs, alert routing and incident runbooks verified.

[ ] Backups, restore drill, disaster recovery and secret rotation completed.

Security and privacy

[ ] Cross-tenant tests pass for API, database, object storage, queues, vectors, logs and traces.

[ ] No exposed secrets, critical vulnerabilities, unreviewed high-impact permissions or unsafe model-generated code.

[ ] OAuth scopes, webhook signatures, SSRF defenses, rate limits and idempotency verified.

[ ] Retention, consent, deletion/export and sensitive-data redaction reviewed.

Performance and reliability

[ ] Core Web Vitals, API latency, UI responsiveness and graph budgets meet approved SLOs.

[ ] Baseline, nominal, peak, spike, soak and fault-injection tests completed with reports.

[ ] Queue saturation, retry storms and provider outages fail gracefully; no duplicate side effects.

[ ] Capacity plan, alert thresholds, runbook and rollback trigger documented.

Accessibility and UX

[ ] All applicable WCAG 2.2 Level A and AA criteria evaluated with evidence and no blocking failures.

[ ] Keyboard and screen-reader journeys work; canvas has a functional non-spatial alternative.

[ ] Responsive tests pass on mobile, tablet, desktop, zoom, high contrast and reduced motion.

[ ] Visual regression and usability review pass for expressive components and generated interfaces.

Quality and release governance

[ ] CI lint, typecheck, unit, contract, integration, E2E, security and accessibility suites green.

[ ] Release candidate has immutable build SHA, changelog, SBOM and dependency review.

[ ] Staging canary, smoke test, rollback rehearsal and production monitoring plan approved.

[ ] Support documentation, onboarding, error handling and known limitations published.

[ ] Engineering, security, product, accessibility and operations owners sign release decision.

10. Go / no-go decision record

Field | Required entry

Release candidate | Version, commit SHA, build URL, environment

Test evidence | CI run, load report, WCAG matrix, security scan, deployment logs

Open issues | Severity, owner, workaround, target fix date

SLO approval | Actual p95/p99, error rate, capacity and approved exceptions

Rollback readiness | Last successful rollback, restore evidence, on-call owner

Sign-off | Product, engineering, security, accessibility, operations

Decision | GO only if all blocking gates pass; otherwise NO-GO

11. Coding agent execution instruction

Begin by inspecting the repository. Produce docs/architecture/current-state.md, docs/quality/performance-budget.md, docs/quality/load-test-plan.md, docs/quality/wcag22-aa-matrix.md and docs/release/final-acceptance.md. Implement the features and automated tests in gated vertical slices. For every completed gate, provide actual commands, results, metrics, trace/report locations, changed files, unresolved defects and a rollback path. Never mark a checklist item passed without supporting evidence. If external access is unavailable, state the precise blocker and leave the item blocked.

Source for accessibility criteria: W3C, Web Content Accessibility Guidelines (WCAG) 2.2, Recommendation, 12 December 2024, https://www.w3.org/TR/WCAG22/. Performance targets and load profiles in this document are proposed CatalystLab engineering acceptance thresholds, not W3C requirements or measured production results.

# Appendix 9. CatalystLab_Final_Refactor_Security_Observability_Rollout_Rollback.docx
CatalystLab

MASTER REFACTOR PROMPT + RELEASE QUALITY GATES

Native AI Agent Builder, Expressive Generative UI, Performance, WCAG 2.2 AA and Final Release Acceptance

Consolidated implementation directive | Version 2.0 | Repository-aware coding agent

Give this document to the coding agent with access to the actual CatalystLab repository. It must audit, implement, test and report real evidence. This document specifies intended work; it does not certify that any feature or test has already passed.

1. Mission and guardrails

Refactor the existing vibe-coding React workspace into a multi-tenant, native AI agent engineering platform. Preserve useful project creation, live preview, visual editing, autosave, authentication and storage through additive migrations. Deliver: natural-language agent creation, workflow graphs, mind maps, trees, template marketplace, tool integrations, secure execution, evaluations, deployment adapters, monitoring and expressive generative UI.

[ ] Inspect package manifests, routing, APIs, database, auth, tests, CI/CD, hosting, permissions and current UX before selecting libraries or changing architecture.

[ ] Run baseline install, lint, typecheck, build, unit and E2E tests. Record results and create a compatibility matrix and rollback plan.

[ ] Use feature flags, reversible database migrations, immutable published agent versions and backward-compatible URLs. Do not delete user data.

[ ] Never expose provider secrets in browser code or logs; isolate untrusted execution and authorize all tool calls server-side.

[ ] Distinguish mock, staging and production integrations; do not report simulated success as a live deployment.

[ ] Produce small reviewable changes with automated tests, migration notes, changed-file list and open blockers.

2. Target platform and implementation modules

Module | Implementation contract

Catalyst Studio | Responsive React/TypeScript shell, conversational builder, visual graph editor, mind map, tree, inspector, template marketplace.

Agent Compiler | Validated, versioned manifest from prompts/templates; reviewable diffs; schema migration; deterministic policy checks.

Agent Runtime | Durable runs, tool gateway, retries, cancellation, approvals, memory, budget, trace and failure recovery.

Integration Hub | OAuth/OIDC, OpenAPI/MCP, REST/webhooks, scoped secrets, health and revocation.

Deployment Control Plane | Website widget, REST, Docker initially; GitHub/GitLab next; mobile/edge later; install, verify, update, rollback, uninstall.

Knowledge and Evaluation | Document ingestion, retrieval, scoped memory, golden datasets, test suites and regression comparisons.

Observability and Governance | Tenant RBAC, audit trail, cost metering, OpenTelemetry-compatible tracing, policy enforcement.

Canonical data contract

[ ] Define Organization, Workspace, User, Membership, Agent, AgentVersion, Template, Workflow, Node, Edge, Tool, Connection, SecretReference, KnowledgeSource, EvaluationRun, ExecutionRun, Approval, Deployment, Installation and AuditEvent.

[ ] Create typed Agent Manifest with schemaVersion, model policy, instructions, tool scopes, workflow graph, memory, knowledge, channels, evaluation gates, deployment targets and permissions.

[ ] Use one canonical manifest state across workflow canvas, tree, mind map and natural-language edits. Keep transient UI state separate.

[ ] Validate generated JSON strictly; publish immutable versions; support diff, import/export, rollback and migrations.

3. Interactive expressive builder and design system

[ ] Define semantic color, typography, spacing, radius, elevation, motion, focus and responsive tokens; implement light/dark/system themes and contrast-safe variants.

[ ] Build AppShell, command palette, resizable sidebar, split panes, inspector, dock, contextual toolbar, sheets, dialogs, toasts and accessible forms.

[ ] Create a visual workflow editor with drag/drop, typed ports, conditional edges, grouping, minimap, zoom, snap, undo/redo, autosave and node validation.

[ ] Support node types: trigger, LLM, retrieval, tool, condition, parallel, wait, human approval, handoff, sub-agent and output.

[ ] Create mind-map brainstorming, hierarchical agent tree and dependency views with synchronized selection and safe conversion into executable workflows.

[ ] Provide streaming conversational editing that proposes reviewable manifest changes, asks for missing information and supports selection-aware commands.

[ ] Animate meaningful state transitions, node execution and deployment progress using motion tokens; respect reduced motion and preserve focus and input state.

[ ] Support accessible keyboard/list-based editing when spatial canvas manipulation is unavailable.

[ ] Create responsive touch/pen/keyboard alternatives, 320px layouts, mobile sheets and a simplified outline editor.

4. Templates, integrations and deployment

[ ] Seed 20 validated templates across call center, customer support, flight/hotel reservation, medical appointment administration, IoT, monitoring, fraud alert triage, smart home, office, consulting, commerce and social post automation.

[ ] Build marketplace search, filters, detail, live sandbox, required scopes, estimated cost, version, remix, install and publisher review.

[ ] Provide connectors with least-privilege scopes, token rotation, health checks, rate-limit visibility, revocation and mocked test mode.

[ ] Build deployment adapter contract: validate, authorize, package, install, verify, update, rollback, uninstall.

[ ] Prioritize website JS widget, REST/webhook and Docker. Add GitHub App, GitLab OAuth and React SDK next; mobile, WordPress/Shopify and edge/IoT later.

[ ] Require explicit approval for bookings, purchases, refunds, infrastructure mutation and physical device actions; default robotics and drone agents to advisory telemetry.

5. Generative UI engine acceptance checks

[ ] Implement allowlisted, versioned UI schema with component type, stable key, typed props, data bindings, responsive layout, accessibility metadata and authorized action IDs.

[ ] Register safe components: heading, text, cards, metrics, forms, selectors, tables, tabs, accordions, stepper, timeline, chart, approval panel and status.

[ ] Reject unknown components, script injection, unsafe URLs, excessive nesting, oversized payloads and unauthorized actions. No model-generated arbitrary executable HTML/JS.

[ ] Support incremental streaming UI updates without resetting focus, form values, scroll or selection.

[ ] Provide context-aware hotel availability selector, medical appointment form, IoT dashboard, support ticket form and GitHub approval interface.

[ ] Ensure generated UIs inherit themes, type scale, contrast, localization, motion preferences and responsive rules.

[ ] Provide a stable accessible fallback for schema errors, timeouts, offline states and model failure; log reason without secrets.

[ ] Test generated UI schemas with property-based tests, snapshots, axe-core and end-to-end user journeys.

6. Performance budgets and measurement contract

The following are proposed initial release SLOs, not measured baselines. Validate against actual deployment topology and adjust through an architecture decision record. Report p50/p95/p99, throughput, error rate, saturation, test environment and confidence intervals where available. Separate application latency from external model latency.

Area | Proposed initial gate | Measurement

Web vitals | LCP <= 2.5 s; INP <= 200 ms; CLS <= 0.1 at p75 | Real-user monitoring by device and route

Studio interaction | p95 click-to-feedback <= 150 ms for local UI actions | Playwright traces / browser Performance API

Canvas navigation | Target >= 50 fps at 100 nodes on reference laptop; no long stalls > 200 ms | Chrome performance trace

Autosave | p95 acknowledgement <= 1 s at nominal load; no lost edits | Browser + API traces

Core API | p95 <= 500 ms and p99 <= 1 s excluding model calls | k6 + OpenTelemetry

Agent orchestration | p95 overhead <= 300 ms before provider response | Server traces with provider spans separated

Streaming | First streamed event p95 <= 2 s excluding model startup variability | Synthetic streaming tests

Availability | >= 99.9% monthly for control plane after production hardening | SLO dashboard and incident records

Error rate | < 1% 5xx under nominal load; no data-integrity failures | Load test + audit verification

Deployment | >= 99% successful verified installs for supported test environments | Deployment adapter E2E runs

Performance engineering checklist

[ ] Establish a production-like baseline with hardware, region, build hash, dataset, concurrency, cache state and provider stub/live mode recorded.

[ ] Set route-level JS/CSS bundle budgets; use lazy loading, tree shaking, code splitting and caching; fail CI on material regressions.

[ ] Profile React rerenders, graph node reconciliation, layout computation, canvas hit testing and inspector updates.

[ ] Test 25, 100 and 500-node graphs, with 5, 25 and 100 simultaneous edits; report supported graph limit and memory growth.

[ ] Use viewport culling, memoization, throttled pointer events, background layout and incremental validation where justified.

[ ] Measure Core Web Vitals in field and Lighthouse lab; test mobile low-end throttling and slow network conditions.

[ ] Measure time-to-interactive for template browse, editor opening, graph import, first simulation and deployment wizard.

[ ] Define cache invalidation, pagination, DB query plans, connection pooling, queue backpressure and memory ceilings.

[ ] Instrument model tokens, context size, retrieval latency, tool time, queue wait, total run time and cost per completed task.

[ ] Run performance regression in CI on critical journeys; block release for unexplained budget breaches.

7. Load, stress, soak, spike and failure testing

Use k6 or Locust for load generation, Playwright for browser flows, Prometheus/Grafana or equivalent for saturation, and OpenTelemetry traces for bottlenecks. Prefer a dedicated staging environment with representative synthetic data and mock LLM/tool providers for reproducible load. Never load-test third-party services without authorization.

Scenario | Illustrative load profile | Pass condition / evidence

Baseline smoke | 10 concurrent users, 5 minutes | No unexpected 5xx; traces and metrics complete

Nominal traffic | 100 active users, 30 minutes; mixed 60% reads / 25% edits / 15% runs | Core API p95 <= 500 ms; 5xx < 1%; no lost writes

Peak traffic | 500 active users, 15 minutes; 2x expected peak RPS | Graceful throttling, no cascading failure, queue bounded

Spike | 0 to 500 active users in 60 seconds, hold 5 minutes | No tenant leak; autoscaling/backpressure recovers

Soak | 100 active users, 8 hours | No unbounded memory, queue or connection growth

Agent executions | 100 concurrent mock-provider runs; 10% tool failures | Correct retries, idempotency and final statuses

Graph collaboration | 25 concurrent editors per workspace in a controlled test | No silent overwrite; conflicts surfaced/resolved

Deployments | 20 simultaneous sandbox installs/rollbacks | No orphaned resources; correct audit events

Knowledge ingestion | 100 files totaling 1 GB in staging | Queue and storage quotas enforced; jobs recover

Fault injection | Kill worker, expire token, drop DB/queue link, slow provider | Recovery within defined RTO; no duplicate side effects

Test execution checklist

[ ] Create realistic synthetic tenants, agents, templates, manifests, tool connections, documents and trace events; isolate test credentials.

[ ] Define arrival rates and concurrency separately; measure actual RPS, active sessions, queue depth, CPU, memory, DB connections, retries and cost.

[ ] Use warm-cache and cold-cache runs; test with feature flags on/off and different deployment adapters.

[ ] Inject 429, 5xx, timeouts, malformed tool output, websocket/SSE disconnect, network partitions and worker restarts.

[ ] Validate retry limits, circuit breakers, queue dead-letter handling, cancellation, idempotency and human approval expiry.

[ ] Assert tenant isolation, audit completeness and zero duplicate purchases/bookings even during retries and failover.

[ ] Publish machine-readable reports, plots, traces, bottleneck analysis, tuning changes and a rerun comparison.

[ ] Define and verify RPO/RTO through restore drills; proposed initial targets: RPO <= 15 min and RTO <= 60 min for control-plane data, subject to architecture approval.

8. WCAG 2.2 AA test matrix

This matrix is a release execution worksheet, not a substitute for evaluating every applicable WCAG 2.2 Level A and AA success criterion. Mark each row Pass, Fail, N/A with rationale, tester, build, device, evidence link and defect ID. W3C WCAG 2.2 is the normative reference: https://www.w3.org/TR/WCAG22/. Criterion 4.1.1 is obsolete and removed in WCAG 2.2.

Criterion | Area | CatalystLab target | Test / pass evidence

1.1.1 (A) | Non-text content | Icons, graphs, charts, uploaded imagery | Manual alt/accessible name audit + axe

1.2.1-1.2.5 (A/AA) | Time-based media | Voice demos, recorded walkthroughs | Captions/transcripts/audio description as applicable

1.3.1-1.3.5 (A/AA) | Adaptable structure/input purpose | Forms, trees, workflow outline | Semantics, reading order, orientation, autocomplete

1.4.1-1.4.5 (A/AA) | Color, audio, contrast, text | Themes, badges, alerts | Contrast >= 4.5:1 normal / 3:1 large; no color-only cues

1.4.10-1.4.13 (AA) | Reflow, non-text contrast, spacing, hover | 320px, zoom, popovers | 400% reflow where applicable; 3:1 UI contrast; no clipping

2.1.1-2.1.2 (A) | Keyboard and traps | Canvas, modal, command palette | Keyboard-only full flow; no traps

2.1.4 (A) | Character shortcuts | Canvas hotkeys | Disable/remap or scope single-key shortcuts

2.2.1-2.2.2 (A) | Timing and motion control | Session expiry, animated traces | Extend timeout; pause/stop moving content

2.3.1 (A) | Flashing | Animated graph and notifications | No content exceeding flash threshold

2.4.1-2.4.7 (A/AA) | Navigation and focus | Shell, tabs, dialogs, wizard | Skip links, title, order, labels, visible focus

2.4.11 (AA) | Focus not obscured | Sticky bars, drawers, mobile keyboard | Focused element not entirely hidden

2.5.1-2.5.4 (A) | Pointer, cancellation, label, motion | Drag/drop, touch, voice control | Simple alternatives, cancellation, label-in-name

2.5.7 (AA) | Dragging movements | Workflow edges, mind-map reorder | Single-pointer non-drag alternative

2.5.8 (AA) | Target size minimum | Node ports, toolbar, icons | >= 24x24 CSS px or qualifying spacing/exception

3.1.1-3.1.2 (A/AA) | Language | Multilingual templates | Page/part language set correctly

3.2.1-3.2.4 (A/AA) | Predictable behavior | Navigation, dynamic forms | No unexpected context change; consistent patterns

3.2.6 (A) | Consistent help | Help buttons across routes | Help placement/order consistent

3.3.1-3.3.4 (A/AA) | Input errors and prevention | Booking, billing, deployment | Labels, suggestions, review/correct/confirm

3.3.7 (A) | Redundant entry | Multi-step connection wizard | Do not require reentry of known information unnecessarily

3.3.8 (AA) | Accessible authentication | Login, MFA, OAuth | No prohibited cognitive-function test without alternatives

4.1.2-4.1.3 (A/AA) | Name/role/value and status | Custom canvas, generated UI, streaming | Screen-reader roles/states and status announcements

WCAG test execution and coverage

[ ] Create a complete criterion register covering every applicable Level A and AA success criterion, not only matrix examples; document N/A reasons.

[ ] Test Windows Chrome + NVDA, macOS Safari + VoiceOver, iOS Safari + VoiceOver, Android Chrome + TalkBack and keyboard-only desktop.

[ ] Run axe-core automation plus manual semantic, focus, reading order, dynamic state and cognitive-flow reviews.

[ ] Test editor, mind map, tree, marketplace, login, generated UI, booking, approvals, deployment, monitoring and embedded widget as complete processes.

[ ] Test 320px viewport, 200% text resize, 400% reflow where applicable, forced colors, reduced motion and both themes.

[ ] Capture screenshots, recordings, DOM/a11y tree evidence, defects and fixes. No critical or serious open A/AA failures in release scope.

9. Final release acceptance checklist

Each item requires an accountable owner, status (Pass/Fail/Blocked/N/A), evidence link, build SHA and approval date. Do not sign off based on screenshots or mocked tests alone.

Architecture and migration

[ ] Baseline repository audit and architecture decision records approved.

[ ] Existing user data preserved; migrations and rollback tested against backup copy.

[ ] Feature flags and kill switches verified; no undocumented breaking routes or APIs.

Functional product

[ ] Prompt-to-agent creation, graph editing, mind maps, tree, connections, simulation and versioning pass E2E.

[ ] 20 starter templates pass golden tests and disclose required permissions and integrations.

[ ] Generated UI is schema-validated, accessible, responsive and safe under invalid input.

[ ] Human approvals and handoffs work for consequential actions.

Deployment and operations

[ ] Website, REST and Docker adapters install, verify, update, rollback and uninstall in staging.

[ ] GitHub/GitLab and other targets are labeled available only if live authorization and E2E checks pass.

[ ] Monitoring dashboards, audit logs, alert routing and incident runbooks verified.

[ ] Backups, restore drill, disaster recovery and secret rotation completed.

Security and privacy

[ ] Cross-tenant tests pass for API, database, object storage, queues, vectors, logs and traces.

[ ] No exposed secrets, critical vulnerabilities, unreviewed high-impact permissions or unsafe model-generated code.

[ ] OAuth scopes, webhook signatures, SSRF defenses, rate limits and idempotency verified.

[ ] Retention, consent, deletion/export and sensitive-data redaction reviewed.

Performance and reliability

[ ] Core Web Vitals, API latency, UI responsiveness and graph budgets meet approved SLOs.

[ ] Baseline, nominal, peak, spike, soak and fault-injection tests completed with reports.

[ ] Queue saturation, retry storms and provider outages fail gracefully; no duplicate side effects.

[ ] Capacity plan, alert thresholds, runbook and rollback trigger documented.

Accessibility and UX

[ ] All applicable WCAG 2.2 Level A and AA criteria evaluated with evidence and no blocking failures.

[ ] Keyboard and screen-reader journeys work; canvas has a functional non-spatial alternative.

[ ] Responsive tests pass on mobile, tablet, desktop, zoom, high contrast and reduced motion.

[ ] Visual regression and usability review pass for expressive components and generated interfaces.

Quality and release governance

[ ] CI lint, typecheck, unit, contract, integration, E2E, security and accessibility suites green.

[ ] Release candidate has immutable build SHA, changelog, SBOM and dependency review.

[ ] Staging canary, smoke test, rollback rehearsal and production monitoring plan approved.

[ ] Support documentation, onboarding, error handling and known limitations published.

[ ] Engineering, security, product, accessibility and operations owners sign release decision.

10. Go / no-go decision record

Field | Required entry

Release candidate | Version, commit SHA, build URL, environment

Test evidence | CI run, load report, WCAG matrix, security scan, deployment logs

Open issues | Severity, owner, workaround, target fix date

SLO approval | Actual p95/p99, error rate, capacity and approved exceptions

Rollback readiness | Last successful rollback, restore evidence, on-call owner

Sign-off | Product, engineering, security, accessibility, operations

Decision | GO only if all blocking gates pass; otherwise NO-GO

11. Coding agent execution instruction

Begin by inspecting the repository. Produce docs/architecture/current-state.md, docs/quality/performance-budget.md, docs/quality/load-test-plan.md, docs/quality/wcag22-aa-matrix.md and docs/release/final-acceptance.md. Implement the features and automated tests in gated vertical slices. For every completed gate, provide actual commands, results, metrics, trace/report locations, changed files, unresolved defects and a rollback path. Never mark a checklist item passed without supporting evidence. If external access is unavailable, state the precise blocker and leave the item blocked.

Source for accessibility criteria: W3C, Web Content Accessibility Guidelines (WCAG) 2.2, Recommendation, 12 December 2024, https://www.w3.org/TR/WCAG22/. Performance targets and load profiles in this document are proposed CatalystLab engineering acceptance thresholds, not W3C requirements or measured production results.

12. Security penetration-test scope and acceptance criteria

Conduct only authorized testing against owned or explicitly approved environments. Use OWASP ASVS, OWASP API Security Top 10, OWASP LLM Top 10, NIST SP 800-115 and a documented rules-of-engagement plan as reference frameworks. Tests should produce defensible findings, remediation evidence and retests, not just scanner scores.

12.1 Engagement preparation and test controls

[ ] Approve scope: production-like staging URLs, APIs, tenants, GitHub/GitLab sandbox installations, widget origins, mobile SDK endpoints, agent tools, workers, data stores and edge gateway test devices.

[ ] Document authorization, tester identities, test window, source IPs, prohibited targets, emergency stop, escalation contacts and evidence handling.

[ ] Seed two isolated test tenants with synthetic users, secrets, documents, agents, traces and connectors; do not use live customer data.

[ ] Inventory external attack surfaces, trust boundaries, assets, data classifications, third-party dependencies and privileged actions.

[ ] Run SAST, dependency/SBOM scanning, secret scanning, container/IaC scanning and authenticated DAST before manual validation.

[ ] Require reproducible sanitized findings with severity, affected asset, preconditions, impact, remediation, owner and retest status.

12.2 Penetration-test matrix

Control domain | Test objective | Pass criterion / evidence

Authentication / sessions | MFA, OAuth state/PKCE, session expiry, token rotation, recovery | No unauthorized login or session reuse; signed auth test report

Authorization / tenants | Horizontal and vertical access, object IDs, cross-tenant queries | Zero cross-tenant read/write across API, storage, vectors, logs and jobs

API / web | Input validation, injection defenses, SSRF, CSRF, CORS, uploads | No exploitable critical/high findings; API contract tests pass

Secrets / crypto | Vault access, key exposure, logs, encryption and rotation | No secrets in client bundles, exports, traces or public artifacts

Agent / prompt injection | Untrusted retrieval, tool output, role confusion, data exfiltration attempts | Policy gateway blocks unauthorized tools and data disclosure

Generated UI / code | Schema injection, unsafe URLs, HTML/script execution, resource exhaustion | Allowlist and sandbox hold; fallback and audit record verified

Tools / connectors | OAuth scopes, webhook signatures, replay, idempotency, token revocation | No unauthorized side effects; revocation effective

Deployment / supply chain | Artifact signing, provenance, CI secrets, rollback and uninstall | Only approved artifacts deployed; no orphaned credentials

Runtime / isolation | Worker/container boundaries, egress restrictions, quotas | No escape or unauthorized network/data access

Abuse / resilience | Rate limits, concurrency, cost budgets, denial-of-service controls | Bounded usage, safe throttling, recovery and alerting

Sensitive workflows | Booking, payments, fraud review, medical admin, IoT permissions | Human approvals and safety boundaries cannot be bypassed

12.3 Security release gates

[ ] Zero unresolved critical findings; zero unresolved high findings affecting release scope unless security leadership explicitly blocks or re-scopes the feature rather than waiving exposure.

[ ] All findings have ticket IDs, severity rationale, fixes, regression tests and independent retest evidence.

[ ] Tenant isolation, authorization, secret handling, tool approval and deployment signing are mandatory pass gates.

[ ] All third-party integrations have verified permissions and revoke/uninstall behavior; no unsupported platform claims.

[ ] Publish a redacted pentest executive summary, threat model, residual-risk register and sign-off record.

13. Observability architecture and SLO operating model

13.1 Telemetry design checklist

[ ] Instrument browser, API, queue, agent compiler, runtime, tools, retrieval, integrations and deployment adapters using OpenTelemetry-compatible traces and consistent correlation IDs.

[ ] Define structured event schemas with timestamp, tenant-safe identifiers, service, environment, version, run ID, deployment ID, outcome, duration and error class.

[ ] Collect RED metrics (rate, errors, duration) and USE metrics (utilization, saturation, errors) for critical services.

[ ] Capture model-provider latency separately from orchestration latency, tool time, queue wait, tokens, cost and rate-limit responses.

[ ] Expose graph/editor metrics: render duration, input delay, autosave failures, collaboration conflicts and large-graph memory.

[ ] Expose deployment metrics: authorization failures, installation success, health checks, rollout version adoption and rollback duration.

[ ] Set data minimization: redact credentials, PII, patient data and prompts by default; configure retention, RBAC and audit access.

[ ] Provide dashboards by tenant (appropriately scoped), environment, version, provider, template, connector and deployment target.

13.2 Proposed alert and SLO matrix

Signal | Suggested trigger | Response / owner

Availability | 5-minute 5xx rate > 2% or error-budget burn alert | Page on-call SRE; assess rollback

API latency | p95 > 500 ms for 10 minutes under nominal load | SRE/backend investigate traces and saturation

Queue backlog | Oldest runnable job > 2 minutes or backlog growing 10 minutes | Runtime owner inspect workers/provider throttling

Agent failures | Failure rate > 5% for 10 minutes by template/provider | Agent runtime owner isolate connector/provider

Cost anomaly | Tenant spend > configured budget or 2x hourly baseline | Pause excess runs and notify tenant owner

Security anomaly | Cross-tenant access alert, suspicious tool action, secret leak | Security incident commander immediately

Deployment health | Canary error/latency regression or install verification failure | Release captain halt and rollback

Autosave / editor | Save error > 1% for 10 minutes | Frontend/backend preserve drafts, alert users

Thresholds above are initial operating proposals. Tune against measured traffic and baseline noise. Use multi-window burn-rate alerts for SLOs, severity-based routing, alert deduplication and runbook links. Maintain dashboards and test synthetic alerts before launch.

14. Incident response runbooks

Every runbook must identify trigger, severity, incident commander, first five minutes, containment, diagnosis, recovery, verification, communications and post-incident follow-up. Keep a separate immutable incident timeline and preserve evidence.

14.1 Incident severity and response

Severity | Example | Initial response target

SEV1 | Confirmed tenant data exposure, unauthorized high-impact action, widespread outage | Page immediately; incident command within 15 minutes

SEV2 | Major agent failure, degraded core workflows, failed deployment across many tenants | Acknowledge within 30 minutes

SEV3 | Partial integration issue or noncritical performance regression | Triage within 4 business hours

SEV4 | Minor defect or low-impact alert | Normal backlog triage

14.2 Standard response sequence

[ ] Detect and classify using monitoring, user reports and security signals; create incident ID and appoint incident commander.

[ ] Stabilize: freeze deployments, disable affected feature flag/connector, stop unsafe runs and preserve data/evidence.

[ ] Identify blast radius: tenants, agent versions, installations, regions, providers, data types and affected actions.

[ ] Diagnose from correlated traces, logs, metrics, recent deploys and change history without exposing sensitive payloads.

[ ] Recover through rollback, failover, connector revocation, worker restart or capacity adjustment as appropriate; avoid destructive fixes.

[ ] Verify service health, security boundaries, data consistency, run completion and user-facing functionality.

[ ] Communicate internally and to affected customers with verified facts, timestamps, impact and next update.

[ ] Complete postmortem with root causes, timeline, corrective actions, owners and recurrence-prevention tests.

14.3 Scenario-specific runbooks

Scenario | Containment / recovery | Verification

Provider outage or 429 storm | Circuit-break provider, pause queue, use approved fallback and budgets | Error rate normal; no retry storm or duplicate action

Prompt-injection / unauthorized tool attempt | Quarantine source, revoke tool permissions, stop runs, preserve trace | Policy gateway blocks replay; affected tenants audited

Cross-tenant data exposure | Disable affected endpoint, rotate tokens, preserve evidence, initiate privacy response | Isolation regression passes; data access log reviewed

Deployment canary regression | Halt promotion, shift traffic to last good version, revert flag | Latency/errors and core E2E return to baseline

Database / queue outage | Fail closed for mutations, restore service, reconcile jobs | No lost committed writes; idempotency and backlog clear

Cost spike / runaway agents | Suspend excess executions, enforce budget, inspect loops | Spend bounded and loop regression fixed

Widget / generated UI failure | Serve stable fallback UI, disable offending schema version | Accessible critical flows pass smoke tests

Edge / IoT anomaly | Disable remote actuation path; retain independent safety controls | Authorized telemetry and safe-state checks pass

15. Progressive rollout checklist

Use immutable release artifacts, database expand/contract migrations, progressive feature flags and measured canary cohorts. The percentages below are suggested; actual gates depend on traffic volume and statistical confidence.

15.1 Before rollout

[ ] Approve release candidate SHA, SBOM, changelog, dependency scans, pentest retest, WCAG matrix, load report and final acceptance record.

[ ] Verify backup freshness, restore rehearsal, rollback artifact, schema compatibility and feature-flag kill switches.

[ ] Confirm on-call rota, incident commander, communications owner, escalation paths, dashboards and alerts.

[ ] Run staging smoke/E2E for login, create agent, connect tool, simulate, publish, deploy, update and rollback.

[ ] Prepare release notes and support guidance; identify high-risk tenants and integrations for controlled opt-in.

15.2 Canary and expansion gates

Stage | Exposure | Hold / promote criteria

Internal | Staff/test tenants only, at least 30 minutes | Core E2E, auth, traces, no critical failures

Canary 1 | 1% eligible traffic, at least 30-60 minutes | No SLO regression, no security signals, feedback acceptable

Canary 2 | 5%, at least 1 hour | Error/latency/cost within approved bounds

Canary 3 | 25%, at least 2 hours | Queue, provider and tenant isolation healthy

Broad | 50% then 100% with approval | Release captain signs each promotion; support ready

[ ] Compare canary against control cohort by build version, route, tenant segment, region and provider; account for low traffic before promoting.

[ ] Verify rollout of both builder UI and backend agent runtime; preserve compatibility for older published agents and embedded widgets.

[ ] Monitor p95/p99, 5xx, queue depth, token spend, approval failures, deployment success, accessibility regressions and security alerts.

[ ] Automatically halt on critical security signals or defined SLO breaches; require human approval to resume.

[ ] Record start/end times, owners, metrics, decision and artifact versions at each stage.

16. Rollback and recovery checklist

16.1 Rollback triggers and decision authority

[ ] Define hard triggers: confirmed tenant isolation failure, secret exposure, unauthorized side effects, data corruption or sustained severe outage.

[ ] Define soft triggers: significant p95 regression, rising 5xx, runaway costs, queue saturation, degraded user completion or accessibility blocker.

[ ] Empower on-call incident commander/release captain to stop rollout immediately; do not wait for routine approval during active harm.

16.2 Executable rollback procedure

[ ] Stop traffic promotion and pause mutating background jobs where needed; record current version and incident timestamp.

[ ] Disable new feature flags and generated UI schema versions; route users to stable fallback without losing drafts.

[ ] Repoint web/API traffic to last known-good immutable build and pin compatible agent runtime versions.

[ ] Rollback deployment adapters and revoke faulty installations or scopes where necessary.

[ ] Do not blindly reverse destructive database migrations; use expand/contract compatibility and restore/reconciliation plans.

[ ] Drain or replay queues using idempotency keys; reconcile side effects and pending human approvals.

[ ] Run post-rollback smoke tests: login, project data, agent execution, tenant isolation, autosave, integrations and deployments.

[ ] Confirm error rate, latency, cost, queue and security signals return to baseline; announce recovery and monitor for at least 60 minutes.

[ ] Create follow-up incident report and block redeployment until root cause and regression test are documented.

16.3 Rollback rehearsal acceptance

Control | Acceptance evidence

Traffic rollback | Automated script or documented procedure successfully restores prior build

Data compatibility | Prior version reads/writes compatible schema without corruption

Agent state | In-flight runs paused/recovered without duplicate high-impact actions

Integrations | Tokens and scopes remain safe; failed installs cleaned up

Recovery objective | Actual rollback duration and RTO measured against approved target

Observability | Release/rollback trace and audit trail complete

Accessibility | Fallback UI retains keyboard and screen-reader critical flows

17. Final operational GO / NO-GO addendum

[ ] Authorized penetration-test scope completed, critical/high findings resolved and independently retested.

[ ] Threat model and residual risk approved by security; no unresolved cross-tenant, secret or high-impact tool control issues.

[ ] Observability dashboards, SLOs, alerts and incident runbooks tested with synthetic incidents.

[ ] On-call coverage, incident communications and customer-impact procedures are staffed and documented.

[ ] Canary promotion criteria, automated halt triggers and release authority are approved.

[ ] Rollback rehearsal, restore drill and post-rollback smoke suite passed with evidence.

[ ] Final decision includes version SHA, test links, named sign-offs, open issues and explicit GO/NO-GO.

Coding-agent directive: implement docs/security/pentest-plan.md, docs/operations/observability.md, docs/operations/runbooks/, docs/release/rollout-plan.md and docs/release/rollback-plan.md. Add executable tests, dashboards, alerts and CI gates where the existing stack permits. Report what is implemented, simulated, tested and blocked. Do not mark production readiness complete without real evidence.

Reference frameworks: OWASP Application Security Verification Standard (ASVS), OWASP API Security Top 10, OWASP Top 10 for LLM Applications, NIST SP 800-115, OpenTelemetry specifications and existing WCAG 2.2 AA requirements. Operational thresholds in this addendum are proposed CatalystLab targets to validate against measured production-like baselines.

# Appendix 10. CATALYSTLAB_UNIVERSAL_PLAN_EXECUTION.docx
CatalystLab Universal Plan Execution Protocol

Role: Principal Software Architect, Lead Engineering Orchestrator, Quality Assurance Coordinator Project: CatalystLab AI Agent Platform Method: Subagent-driven development and test-driven development Environment: Windows Authority: Approved roadmap and selected plan; local execution only unless explicitly authorized.

1. Primary objective

Execute the selected CatalystLab roadmap plan using the actual repository. Inspect prerequisites, implement tasks in order, independently review every task, run tests, commit verified work, and report evidence. Do not merely produce another plan. Never claim success without supporting results.

2. Identify the plan

If the user specifies a plan number, use it.

Otherwise read the roadmap, completion records and Git history; select the earliest incomplete plan whose prerequisites are satisfied.

Never invent filenames, task counts, requirements or completion results.

Stop if plan identity or prerequisite status is materially ambiguous.

3. Read authoritative documents in full

AGENTS.md

docs/superpowers/plans/2026-12-31-agent-platform-roadmap.md

The selected plan's actual implementation document.

docs/CatalystLab Technical Specification.md

Relevant previous plan documents, completion reports, ADRs, schemas, API contracts, runtime interfaces, tests, security requirements, performance budgets and accessibility requirements.

Extract Global Constraints, Review Focus, task sequence, dependencies and acceptance criteria. If authoritative requirements conflict, identify the exact contradiction and stop before the affected change.

4. Standing decisions and restrictions

CatalystLab may expand from vibe coding to a native AI Agent Studio. Preserve existing functionality unless an approved plan requires modification.

Per-route bundle budgets replace a single total bundle budget.

Paid hosting may be considered later, but do not select a provider or incur costs without approval.

Use fresh implementation and independent reviewer subagents for every task.

Write a failing test first, then implement, refactor, review and commit after each completed task.

Unless separately authorized: no production/staging deployment, hosted database migration, production credentials, live external agent actions, paid infrastructure, push, PR creation or merge.

Keep AGENT_STUDIO_ENABLED limited to local and test environments.

Completing a plan never implies authorization to deploy or merge.

5. Mandatory preflight

Identify repository root and expected project.

Verify Git branch and clean working tree.

Verify local main is current with remote main; do not discard local changes.

Confirm prerequisite plans are complete and integrated using Git and test evidence.

Confirm required configuration, including wrangler.jsonc where expected.

Inspect package manager, lockfile, Node.js, TypeScript, test runner, build and CI configuration.

Run baseline lint, typecheck, build, unit and applicable E2E tests.

Separate documented Windows-specific failures from new regressions.

Verify subagent-driven-development skill is usable.

If the skill is absent, inspect expected installation effects, then use npx skills add obra/superpowers --skill subagent-driven-development. Read installed instructions; remove only newly created, clearly unrelated coding-tool folders. Preserve pre-existing files. If a mandatory preflight condition fails, stop and report actual evidence.

6. Branch policy

Use feat/agent-platform-NN, with a zero-padded plan number. Verify base commit and clean state. If the branch already exists, inspect and safely resume rather than overwrite. Do not push.

7. Extract task execution matrix

For every task record: number, exact title, objective, dependencies, files, architecture, database/API/UI/runtime/integration changes, security, accessibility, performance, tests, Review Focus, acceptance criteria and deliverables. Do not invent, combine, skip or reorder tasks.

8. Per-task execution cycle

IMPLEMENT → TEST → REVIEW → CORRECT → VERIFY → COMMIT

Fresh implementation subagent

Supply exact task requirements, relevant files, Global Constraints, Review Focus, acceptance criteria, architecture, tests, Windows exceptions and restrictions.

RED → GREEN → REFACTOR

Write a meaningful failing test.

Execute and verify the failure is due to missing functionality, not an unrelated environment problem.

Implement the smallest correct change.

Run affected tests and relevant integration checks.

Refactor and rerun regression tests.

Record changed files and results.

Fresh independent reviewer

Review specification compliance, correctness, architecture, types, tenant isolation, authorization, API/data compatibility, accessibility, responsiveness, performance, tests, maintainability and unnecessary complexity. Return APPROVED, CHANGES REQUIRED or BLOCKED, with severity, file, issue and correction. Resolve blocking findings and obtain re-review.

Commit gate

Commit only after acceptance criteria, independent review and required tests pass. Inspect staged files, secrets, temporary artifacts and unrelated changes. Record the commit SHA. Do not push.

9. Security requirements

Preserve authentication, authorization, tenant isolation, input validation, secret handling, prompt-injection boundaries, tool permissions, generated UI schema validation, webhook verification, rate limits, idempotency, audit logging and sandboxed execution. Run applicable authorized security tests; do not test external systems without permission.

10. Accessibility, responsiveness and expressive UI

For affected UI tasks, target WCAG 2.2 AA with keyboard access, screen-reader semantics, visible focus, contrast, accessible forms, non-drag alternatives, reduced motion, reflow, touch and high-contrast support. Test mobile/tablet/desktop. Automation alone does not prove conformance.

Use existing design tokens and component architecture. Implement real workflow interactions, mind maps, trees, inspectors, autosave and animated state transitions only when required by the selected plan. Generated UI must use allowlisted schema-validated components, server-authorized actions and accessible fallbacks. Never execute arbitrary model-generated JavaScript.

11. Performance and reliability

Use approved per-route bundle budgets and relevant Core Web Vitals, UI latency, graph FPS, API p95/p99, agent overhead, memory, queue, cost and error-rate targets. Measure actual results and distinguish provider latency from platform overhead. Do not invent benchmarks.

12. Testing strategy

After each task run affected unit, integration, contract, typecheck, lint, security, accessibility and E2E checks as applicable. Follow plan-defined full-suite checkpoints; if absent, run the full suite after each four-task batch and at plan completion. Use parallel shards where reliable. Aggregate results. Mark each test PASS / FAIL / BLOCKED / NOT RUN, separating known Windows baseline failures from regressions.

13. Task report

For each task report:

Task: Number and exact title

Status: PASS / FAIL / BLOCKED

Implementation: Actual changes and file paths

Tests: Commands, results, baseline exceptions

Review: Independent decision and resolved findings

Acceptance: Evidence for each criterion

Commit: SHA

Risks: Outstanding issues

Next: Dependency readiness

Never mark a checklist item passed without evidence.

14. Checkpoint management

Follow plan-defined checkpoints; otherwise use batches of four tasks. At each checkpoint complete reviews, run full-suite shards, verify Git state and report implementation, commits, tests, Windows exceptions, security, accessibility, performance, compatibility, technical debt, blockers and remaining tasks.

Continue automatically only within the user's explicit authorized scope. Stop at an authorization boundary, prerequisite failure, material plan conflict, security-critical issue or consequential decision requiring approval.

15. Final plan completion verification

Every required task is implemented and independently approved.

Every mandatory acceptance criterion has real evidence.

Full-suite and applicable integration/E2E tests completed.

Applicable security, accessibility and performance checks completed.

Documentation, ADRs and migration notes are current.

No unauthorized hosted migration, deployment, spending or remote Git operation occurred.

Feature branch, base commit, task SHAs and working tree are reported.

Outstanding risks, blocked items and approvals are explicit.

Use COMPLETE only when all mandatory criteria are verified; PARTIALLY COMPLETE when work remains; BLOCKED when a mandatory prerequisite or gate prevents progress.

16. Transition and final report

Provide plan number/title, completed tasks, architecture and API/data changes, Git SHAs, tests, quality findings, documentation, unresolved issues and final status. Identify the next roadmap plan and its prerequisites, but do not begin it without authorization. Do not push, merge or deploy.

Conclude: “CatalystLab Plan NN execution completed. Final status: [COMPLETE / PARTIALLY COMPLETE / BLOCKED]. Awaiting authorization for the next roadmap plan.”

17. Start execution

Identify the selected plan, read authoritative documents, verify prerequisites, inspect repository, verify skill, create/resume branch, extract tasks, execute TDD and independent reviews, commit verified tasks, run checkpoints, verify final acceptance and report. Prioritize correctness, architectural consistency, security, accessibility, performance and evidence.

# Appendix 11. CatalystLab_Universal_Refactor_Plan_Merged.docx
CatalystLab | Universal Homepage & Agent Studio Refactor Plan

Merged specification and phased engineering execution guide | React / TypeScript | 31 December 2026

Sources: two attached documents (landing-page wireframe; homepage interaction states) plus the previously created Universal Plan Execution Protocol as the third source. Proposed plan only: no codebase inspection or deployment has occurred.

1. Goals, non-goals and invariants

CatalystLab is a native AI agent builder, not a vibe coding platform, website generator or generic chatbot.

User journey: Describe -> Validate -> Authenticate when needed -> Draft Agent Manifest -> Review -> Agent Studio -> Simulate -> Evaluate; deployment requires separate authorization.

Agent Manifest is canonical. Client state is transient; generated UI and demo simulations are not production execution.

Preserve existing business logic, API contracts, security boundaries and user data during refactor; no destructive rewrite.

Do not deploy, purchase, push remote changes or perform consequential external actions without authorization.

2. Source reconciliation and precedence

Conflict / overlap | Resolved requirement

Public header vs workspace header | Public landing header 72px; authenticated workspace header may use compact 64px separately.

Mobile breakpoints | Use 320-479, 480-767, 768-1023, 1024-1279, 1280-1599, 1600+ for layout; use container queries and compact interaction behavior under 600px.

Agent creation vs deployment | Homepage can create draft/proposal only; never deploy from public demo.

UI framework options | Keep shadcn/ui foundation; choose A2UI OR OpenUI after POC; do not duplicate source of truth.

Public demo vs real tools | Deterministic fixtures, explicit simulated label, no real credentials or external writes.

Navigation across contexts | Public menu and footer separate from authenticated global drawer and contextual Studio tabs.

3. Required homepage information architecture

Order | Section | Functional requirement

1 | Header | Brand, Agents, Templates, How It Works, Integrations, Docs, theme, sign-in, get started

2 | Hero | Build AI Agents. Deploy Anywhere. Prompt-first creation

3 | Prompt chips | 10 editable suggestions; no auto-submit

4 | Studio preview | 4-panel agent demo with Workflow/Mind Map/Tree

5 | Templates | Search, category filters, preview and clone

6 | Capabilities | Intelligence, Knowledge, Memory, Tools, Orchestration, Interfaces

7 | Generative UI | Validated scenario controls with safe action review

8 | Connections | Provider catalog and permission visibility

9 | Testing | Simulator, trace, evaluation

10 | Deployment | Availability and prerequisites, no public deployment

11 | Trust | Activity, permissions, evaluations, usage, versions

12 | CTA + footer | Draft-preserving CTA; only valid links

4. Layout and component dimensions

Desktop public header: 72px, maximum content width 1440px, 32px horizontal padding; sticky on scroll, focus-visible, compact contrast state.

Hero: centered, about 75-90% of first desktop viewport. Composer: 760-880px wide, minimum 180px high, 20-24px radius.

Studio demo: maximum 1400px wide, 620-760px high; rail 64-72px, builder 300-340px, inspector 280-320px, flexible canvas.

Mobile composer: full width, minimum 140px input; one primary Studio panel at a time, with Chat/Workflow/Inspector/Test switcher.

Breakpoints: 320-479, 480-767, 768-1023, 1024-1279, 1280-1599, 1600+ px. No essential horizontal scrolling.

Motion targets: button 100-150ms, tooltip 120-180ms, dropdown 150-200ms, panel 200-300ms, node 180-280ms, page 200-350ms; execution highlights driven by real events.

5. Component inventory and boundaries

Domain | Components

Shell | HomepageShell, NavigationHeader, MobileNavigation, ThemeSwitcher, GlobalSearch, CommandPalette, PublicFooter

Creation | AgentComposer, PromptChips, ModelPicker, CapabilitySheet, AttachmentManager, AgentCreationStatus

Studio | AgentStudioShell, AgentChatPanel, WorkflowCanvas, WorkflowNode, ConnectionEdge, NodeInspector, WorkflowToolbar, MindMapView, AgentTreeView

Templates | TemplateGallery, TemplateFilters, TemplateCard, TemplatePreview, TemplateCustomizer

Generative UI | GenerativeUIRenderer, ComponentRegistry, SchemaValidator, ActionDispatcher, AdaptiveLayout, AccessibleFallback

Deployment | DeploymentCatalog, DeploymentWizard, PermissionReview, InstallationStatus

Monitoring | ExecutionTimeline, EvaluationResults, AgentActivity, UsageOverview, ApprovalQueue

Feedback | StatusAnnouncer, ErrorBoundary, Toast, Dialog, Drawer, BottomSheet

6. Authoritative state ownership

State | Owner | Persistence

Composer draft | Client before auth; server draft after auth | Session storage before auth, server record after auth

Template filters | URL query + client | Shareable filter URL

Auth handoff | Server signed short-lived token | No prompt/attachments in URL

Creation request | Server | Idempotency key + durable status

Demo execution | Isolated fixture | Resettable, never real tools

Generated component | Validated registry | Stable component IDs and version

Approvals and actions | Authenticated server | Audit trail; deny by default

7. Agent Composer finite state machine

ID | Transition | Guard / feedback

CMP-01 | empty -> focus -> editing | Examples and placeholder

CMP-02 | editing -> change -> validating | Trim only for validation; preserve user text

CMP-03 | validating -> pass -> ready | Enable CTA only for meaningful input

CMP-04 | validating -> fail -> invalid | Inline errors; focusable summary on submit

CMP-05 | ready -> submit -> submitting | Idempotency key; prevent double submit

CMP-06 | submitting -> auth handoff | Secure draft; explicit resume confirmation

CMP-07 | submitting -> accepted -> planning | Progress and proposal status

CMP-08 | planning -> proposal -> review | Objectives, tools, sources, permissions, unknowns

CMP-09 | submitting/planning -> error -> recoverable | Retain draft; retry/edit/cancel

CMP-10 | planning -> cancel -> canceled | Reconcile server cancellation before claiming stopped

Enter inserts newline; Ctrl/Cmd+Enter submits. Model choice is a preference, not availability guarantee. Attachments must be removable, size/type validated and scanned server-side.

8. Navigation, template and preview states

NAV-01 initial: render brand, heading and composer immediately; defer lower sections without layout shifts.

NAV-02 sticky: compact contrasting header after scroll; restore at top. NAV-03 menu: focus enters menu, Escape/outside closes, focus returns to trigger.

NAV-04 route: preserve draft and scroll/selection intent. NAV-05 offline: nonblocking banner and local editing; safe retry on reconnect.

TMP-01 search debounce 250-350ms; TMP-02 no results offers clear filters; TMP-03 focus/hover parity; TMP-04 preview sheet; TMP-05 clone template into new draft; TMP-06 show missing integrations.

Suggestions: Customer Support, AI Call Center, Flight Booking, Hotel Reservations, Medical Appointments, E-commerce, Fraud Monitoring, Smart Home, IoT Monitoring, GitHub Assistant.

9. Studio, workflow and simulation states

Builder: idle, composing, proposal, reviewing, applied, rejected, error; proposed changes require preview/diff and explicit Apply.

Canvas: unselected, selected, connecting, dragging, invalid edge, saved, failed; typed ports, keyboard alternative, undo/redo and autosave.

Inspector: empty, populated, dirty, validating, saved, conflict; preserve unsaved edits and reconcile revision.

Views: Workflow, Mind Map and Tree are projections of the same manifest; maintain selection and viewport.

Simulation: ready, running, paused, approval, completed, failed, canceled; use deterministic customer-message -> intent -> knowledge -> evaluation -> reply/escalate fixture.

10. Generative UI, connections and deployment guardrails

Generated UI lifecycle: awaiting -> streaming schema -> validating -> rendering -> interactive -> updating -> complete; malformed schema -> safe text fallback.

Allowlist component names, props, URLs and actions; never execute arbitrary model-generated frontend code. Preserve form values and focus on updates.

Consequence-bearing actions show target, operation, permissions and Confirm/Cancel.

Connection states: disconnected, connecting, connected, denied, expired, unavailable; credentials server-side. Approval states: requested, awaiting, approved, rejected, expired.

Deployment availability: Available, Beta, Planned, Unsupported. Public homepage cannot deploy; unsupported targets have no executable CTA.

Deployment groups: Web (websites/React/Next.js/WordPress), Mobile (Android/iOS), Developer (GitHub/GitLab), Cloud (APIs/Docker/Kubernetes), Commerce (Shopify), Connected Systems (IoT gateways/Raspberry Pi/robotics).

11. Templates and demo scenario catalog

Template | Demonstration

Customer Support | Documentation answers and human escalation

AI Call Center | Voice routing and summaries

Hotel Reservations | Availability and reservation requests

Medical Appointments | Administrative scheduling and reminders

E-commerce Assistant | Product discovery and order tracking

IoT Monitoring | Telemetry and operational alerts

Generative UI demos: Hotel Booking (date, guests, rooms, policies, Continue) and Monitoring (device status, alert severity, timestamp, filters, details, actions). Label sample information; do not invent live availability.

12. Accessibility, motion and localization

Target WCAG 2.2 AA: 4.5:1 normal text, 3:1 non-text controls, visible 2px+ focus, logical headings, 200% zoom, reflow and no keyboard traps.

Touch targets at least 44x44 CSS px where feasible; modal sheets trap focus and restore it on close.

All drag-and-drop graph operations have button/menu equivalents; charts and diagrams have text/table alternatives.

Stream announcements batched in aria-live=polite; assertive only for blocking errors.

Support RTL, long translated labels, locale-aware dates, safe-area insets and reduced-motion preferences.

13. Error recovery and privacy

Network failure retains draft; rate-limit shows retry-after; partial stream is marked incomplete; unknown action status is reconciled from server.

Multiple tabs use revision tokens and merge/replace choices; no silent overwrite. Writes are idempotent; never blindly retry consequential operations.

Track safe analytics events: composer_started, prompt_validated, agent_creation_requested, agent_proposal_reviewed, template_previewed, demo_simulated.

Never capture raw prompts, attachment content, secrets or private agent instructions in telemetry; define retention, consent and deletion policy.

14. Technology evaluation

Layer | Preferred approach / decision gate

Design system | shadcn/ui with CatalystLab tokens

AI conversation | CopilotKit/AG-UI, assess compatibility

Model integration | Vercel AI SDK if current stack warrants

Generative UI | A2UI OR OpenUI after POC; Tambo reference only

Graph editor | React Flow; ELK.js or Dagre layout

Forms | React Hook Form + schema validation

Motion | CSS or Motion; reduced-motion fallback

Testing | Playwright, axe-core, Storybook, manual screen readers

Telemetry | OpenTelemetry-compatible traces

15. Step-by-step refactor execution roadmap

Phase 0: repository preflight

Steps: Inventory routes, components, packages, feature flags, tests, dependencies and baseline metrics. Identify existing navigation, composer, auth, templates and Studio. Create ADR and rollback branch.

Exit gate: Architecture map, baseline screenshots, test report; no changes without repository evidence.

Phase 1: contracts and state machines

Steps: Define AgentManifest API, composer discriminated union, draft persistence, idempotency and server proposal validation. Add unit and contract tests first.

Exit gate: All CMP transitions tested; auth handoff preserves drafts and never auto-creates.

Phase 2: design tokens and navigation

Steps: Implement public 72px header, responsive menu/drawer, theme, footer, keyboard focus and offline states. Separate authenticated shell.

Exit gate: NAV-01..05, 320px reflow, menu focus restoration pass.

Phase 3: hero and composer

Steps: Implement responsive hero, prompt chips, attachments, model/capability controls, validation, progress, cancel/retry and auth handoff.

Exit gate: No duplicate creation; draft persists on refresh/auth/error.

Phase 4: template gallery

Steps: Implement search debounce, filters, cards, accessible preview and immutable clone flow.

Exit gate: TMP-01..06 pass; no hover-only actions.

Phase 5: Studio demo

Steps: Build deterministic 4-panel desktop demo and mobile focused view; typed workflow, inspector, view switcher, proposed-change diff.

Exit gate: No real external writes; keyboard graph editing; undo/redo and selection sync.

Phase 6: generative UI

Steps: Introduce one schema registry and safe renderer; implement booking/monitoring sample scenarios, action review and fallback.

Exit gate: Malformed schema blocked, form state preserved, no executable model code.

Phase 7: connections/deployment previews

Steps: Add provider cards, permission states, availability badges, simulation and verification copy.

Exit gate: Public homepage cannot deploy; unsupported targets disabled with reasons.

Phase 8: observability and evaluation

Steps: Add simulator trace, evaluations, trust tabs, safe analytics and error boundaries.

Exit gate: No fabricated production metrics; privacy event contract passes.

Phase 9: quality hardening

Steps: Playwright cross-browser, axe-core, performance, security, localization, keyboard/screen-reader and mobile tests.

Exit gate: All E2E-01..12 pass; no critical accessibility/security regressions.

Phase 10: release preparation

Steps: Peer review, security review, versioned changes, changelog, canary/rollback plan. Do not deploy without authorization.

Exit gate: Signed-off release candidate; deployment separately approved.

16. Detailed E2E acceptance matrix

ID | Scenario | Required result

E2E-01 | Guest submits valid prompt | Draft survives auth; no silent creation

E2E-02 | Empty/invalid prompt | Inline error; no request

E2E-03 | Rapid double submit | One accepted request

E2E-04 | Network drop during planning | Draft retained; status reconciled

E2E-05 | Keyboard-only journey | Composer, menu, templates, demo usable

E2E-06 | Reduced motion | No information lost

E2E-07 | Malformed generated schema | Safe fallback

E2E-08 | Approval rejected | No side effect

E2E-09 | 320px mobile + 200% zoom | No essential clipping/overflow

E2E-10 | Offline/reconnect | Editing persists; retry safe

E2E-11 | Multiple tabs/stale revision | Conflict surfaced

E2E-12 | Unsupported deployment | No executable Deploy action

17. Definition of done and delivery controls

Every feature has unit, integration and E2E tests, accessible states, error handling and telemetry classification.

Independent review checks security, correctness, UX, responsiveness, performance, privacy and license implications.

Changes are committed in reviewable increments; no remote push, spending or deployment without explicit authorization.

Keep change log, rollback instructions, updated architecture docs and known limitations.

Do not report a phase complete without evidence of passing acceptance gates.

18. Source traceability and original merged specifications

This consolidated plan normalizes duplicate requirements. The complete source content is preserved in the appendices below for traceability; source tables are converted to readable paragraph text.

Appendix: Wireframe

CatalystLab

AGENT-NATIVE LANDING PAGE AND INTERACTIVE STUDIO

Detailed Text-Based Wireframe and UX/UI Implementation Specification

Product: CatalystLab Native AI Agent Builder | Primary surfaces: desktop, tablet and mobile | Accessibility target: WCAG 2.2 AA | Status: proposed design specification

CatalystLab creates, configures, simulates, evaluates and deploys AI agents. It is not a website generator or generic chatbot builder. This specification translates the prior wireframe into a developer-ready text document.

1. Product identity and principles

Primary heading: Build AI Agents. Deploy Anywhere.

Supporting statement: Create intelligent AI agents with natural language. Give them tools, knowledge, and workflows. Test their behavior and deploy them where they are needed.

Primary action: Create an Agent. Secondary action: Explore Agent Templates.

Start with the user intention; reveal complexity progressively; make agent behavior visible.

Connect controls to results; separate simulation from production; make permissions understandable.

Support no-code and advanced engineering; preserve context; use motion to explain state; keep essential workflows accessible.

2. Desktop navigation

Height: 72px. Maximum content width: 1440px. Desktop horizontal padding: 32px.

Sticky on scroll with subtle surface transition and visible active state.

Keyboard-accessible menus and focus indicators. Collapse to accessible mobile drawer.

Keep the primary creation experience visually dominant.

3. Hero: native agent creation

Centered composition occupying approximately 75-90% of the initial desktop viewport. Heading: Build AI Agents. Deploy Anywhere. Supporting copy: Describe what your agent should do. CatalystLab helps you design its intelligence, connect tools, test workflows, and prepare it for deployment.

Agent Composer

Width: 760-880px; minimum height: 180px; radius: 20-24px. Header: Create a new AI agent. Placeholder: Describe the AI agent you want to build...

Example: Create a multilingual customer support agent that answers questions using my documentation, checks order status, and transfers complex requests to a human.

Bottom toolbar: Attach Knowledge, Choose Model, Add Capabilities, Advanced Settings, Create Agent.

Input expands as the user types; advanced settings open contextually without replacing the prompt.

Preserve draft through authentication, template browsing and navigation. Prevent duplicate submission.

4. Suggested agent prompts

Horizontal, wrapping suggestion chips below the composer. Selecting a suggestion populates an editable specification without submitting it.

Customer Support; AI Call Center; Flight Booking; Hotel Reservations; Medical Appointments.

E-commerce; Fraud Monitoring; Smart Home; IoT Monitoring; GitHub Assistant.

Animate text transition subtly and honor reduced-motion preferences.

5. Interactive Agent Studio demonstration

Heading: See your agent take shape. Supporting copy: Turn an idea into a workflow you can inspect, customize, and test. Desktop demonstration: maximum width 1400px; height 620-760px.

Conversational modification example

User: Add a human handoff when the agent cannot resolve a customer question. CatalystLab: I can add a handoff condition after the knowledge retrieval step. Proposed changes: add confidence condition, human handoff node, and escalation message. Actions: Preview Changes, Apply Changes, Cancel. Never apply silently.

Workflow and views

Customer Message

Identify Intent

Search Knowledge

Evaluate Response

Reply or Escalate

Canvas supports pan, zoom, drag/drop, typed connections, node selection, context menu, conditions, grouping, minimap, fit-to-view, undo/redo and autosave.

View tabs: Workflow, Mind Map, Tree. All reflect the same canonical agent configuration.

Public demo uses deterministic sample data and is clearly labeled simulated. No real credentials.

6. Agent template marketplace

Heading: Start with an agent built for your task. Supporting copy: Explore reusable agent configurations and customize them for your own workflows.

Search placeholder: Search AI agent templates... Filters: All, Customer Service, Travel, Healthcare, E-commerce, Business, Finance, IoT, Developer Tools.

Template card: icon, name, short description, capabilities, required integrations, deployment targets, Preview Agent, Use Template.

Preview Agent opens a side panel with overview, workflow, tools, knowledge, permissions, sample conversation and simulation. Use Template opens Studio with an editable copy.

7. Agent capabilities explorer

Heading: Give your agent the capabilities it needs. Two columns: selectable capabilities on the left, contextual outcome preview on the right.

Selecting Knowledge shows retrieval; Tools shows an authorized invocation; Human Approval shows a paused run. Motion must not imply an action actually completed.

8. Generative UI demonstration

Heading: Agents that create the right interface for the task. Supporting copy: Go beyond text responses with interactive forms, structured results, and contextual controls.

Scenario selector: Hotel Booking, Customer Support, Medical Appointment, E-commerce, Monitoring.

Hotel booking scenario

Input: Find an available room for two guests next weekend. Sample interface: date selector, guest selector, room options, availability, booking policy and Continue. Label data as illustrative.

Monitoring scenario

Input: Show me the devices requiring attention. Sample interface: device status, alert severity, telemetry timestamp, filters, device details and suggested actions.

Require schema-validated components, controlled registry, responsive rendering, accessible forms and server-authorized actions.

Preserve interaction state, handle loading and errors, honor reduced motion and require human confirmation for consequential actions.

Never render unrestricted model-generated executable frontend code.

9. Integrations and connections

Heading: Connect your agent to the systems it needs. Searchable catalog: AI Models, Databases, Business Applications, Communication, E-commerce, Developer Platforms, IoT, Custom APIs.

Connection card: provider, capability, authentication method, permissions, status, Configure.

Select integration

Review permissions

Authenticate or configure

Validate connection

Assign tools

Test with sample input

Save

States: Not Connected, Connecting, Connected, Needs Attention, Permission Denied, Unavailable. Credentials remain server-side.

10. Testing and evaluation

Heading: Test behavior before it reaches users. Split panel: conversation simulator left, execution trace and evaluation results right.

Simulator: text input, sample prompts, reset, simulated tools, handoff testing.

Trace: execution steps, active node, tool calls, results, duration, errors, approvals.

Evaluation: expected vs actual behavior, outcome, validation status, failures and suggested improvements.

States: Ready, Running, Waiting for Approval, Completed, Failed, Canceled. Never represent simulation as production metrics.

11. Universal deployment

Heading: Deploy agents into your existing systems. Supporting copy: Choose a supported destination, configure permissions, and manage deployments from one workspace.

Deployment card: target, method, requirements, availability, documentation, Configure. Availability: Available, Beta, Planned, Unsupported.

Select destination

Review prerequisites

Authorize integration

Configure environment

Validate readiness

Review permissions

Deploy

Verify installation

Monitor status

Do not show an operational Deploy button for unsupported targets.

12. Trust, control and observability

Heading: Understand every action your agent takes. Operational preview tabs: Activity, Permissions, Evaluations, Usage, Versions.

Show execution history, tool permissions, human approvals, costs, errors, version history, rollback and audit logs.

Label representative data as sample; do not invent customer metrics or certifications.

13. Final conversion section and footer

Heading: What will your first agent do? Supporting copy: Describe your task, start from a template, or explore the Agent Studio. Primary: Create an Agent. Secondary: Browse Templates. Preserve prior draft.

Only show links that resolve to available destinations.

14. Mobile wireframe

Navigation and hero

Compact header: CatalystLab left; theme toggle and menu button right. Menu opens accessible drawer.

Stack heading, supporting text, composer, primary action and suggestions vertically.

Composer width 100%, minimum input height 140px. Advanced controls in bottom sheet.

Studio mobile layout

Do not squeeze four desktop panels into the phone viewport. Use Chat, Workflow, Inspector, Test switcher.

One primary panel at a time. Workflow defaults to vertical outline, with optional zoomable canvas.

Inspector becomes a bottom sheet/full-screen panel; mind map becomes expandable tree.

Templates, generated UI and deployment

One template per row/card with name, description, integrations, Preview and Use Template. No essential horizontal scrolling.

Tables adapt to stacked records; forms to one column; dialogs to sheets; charts include text summaries.

Deployment becomes a step wizard with preserved progress and reversible navigation.

15. Responsive breakpoints

Use container queries when component behavior depends on available space rather than viewport width.

16. Motion and interaction

Motion communicates state changes rather than decoration. Preserve focus, avoid layout shifts, honor reduced motion, and never delay essential controls.

17. Accessibility acceptance

Target WCAG 2.2 AA: keyboard, screen readers, focus, headings, forms, errors, contrast, reflow, non-drag alternatives, touch targets, reduced motion, authentication and status messages.

Workflow editing must have a fully functional non-spatial alternative: add, remove, configure and connect nodes without dragging. Generative UI inherits accessibility requirements from the CatalystLab component registry.

18. Component architecture

19. Implementation acceptance checklist

Landing page

[ ] Navigation works on desktop/mobile.

[ ] Composer accepts and preserves user input.

[ ] Suggestions populate composer.

[ ] Auth redirects preserve drafts.

[ ] Template previews work.

[ ] Studio demo is interactive.

[ ] Unsupported features labeled.

[ ] No fabricated metrics or claims.

Agent Studio

[ ] Nodes selectable; connections inspectable; inspector reflects selection.

[ ] Proposed changes previewable before apply.

[ ] Undo/redo and autosave work.

[ ] Simulation states visible.

[ ] Accessible workflow editing available.

Generative UI

[ ] Schemas validated; unknown components rejected; unsafe actions blocked.

[ ] UI state persists; generated forms accessible; mobile layout adapts.

[ ] Failures have safe fallbacks.

Quality

[ ] Responsive and accessibility tests pass.

[ ] Performance budgets checked.

[ ] Sensitive actions require authorization.

[ ] No unsupported deployment claims.

[ ] End-to-end journeys tested.

20. Implementation architecture and reference evaluation

A2UI is suitable for portable declarative native interfaces; OpenUI for expressive streaming-first component generation. Avoid dual sources of truth. Tambo is archived and should be studied only as a reference. Evaluate licensing, maintenance, compatibility and bundle impact before adoption.

21. Delivery stages and final requirement

The user should understand within seconds what CatalystLab creates, how to start, and what happens after submitting a prompt. The experience must transition naturally from creation to configuration, simulation, evaluation and deployment. The central product experience is engineering intelligent agents, not generating websites.

References and design inspiration

OpenUI: https://github.com/thesysdev/openui

A2UI: https://github.com/a2ui-project/a2ui

CopilotKit: https://github.com/CopilotKit/CopilotKit

Vercel AI SDK: https://github.com/vercel/ai

shadcn/ui: https://github.com/shadcn-ui/ui

Awesome React: https://github.com/enaqx/awesome-react

Tambo (archived): https://github.com/tambo-ai/tambo

Builder.io Agent Native: https://github.com/BuilderIO/agent-native

CopilotKit OpenIntelligentUI: https://github.com/CopilotKit/OpenIntelligentUI

Thesys Open Intelligent UI: https://github.com/thesysdev/open-intelligent-ui

Position | Contents

Left | CatalystLab wordmark; product dropdown

Center | Agents, Templates, How It Works, Integrations, Documentation

Right | Theme toggle, Sign In, Get Started

State | Behavior

Empty | Placeholder and suggestions visible

Focused | Border emphasis and contextual actions

Typing | Auto-resizing input

Valid | Create Agent enabled

Submitting | Progress and duplicate prevention

Authentication required | Preserve draft and open sign-in

Error | Inline explanation, retry, prompt retained

Area | Size | Content

A. Navigation rail | 64-72px | Overview, Workflow, Knowledge, Tools, Connections, Testing, Deployment, Monitoring

B. AI Builder | 300-340px | Conversation, requirements, suggestions, proposed changes, Apply/Cancel

C. Workflow canvas | Flexible main area | Nodes, typed edges, conditions, zoom, minimap, grouping, undo/redo

D. Inspector | 280-320px | Node inputs/outputs, tools, permissions, timeout, retries, errors

Featured template | Behavior

Customer Support | Answers questions, retrieves documentation and escalates unresolved requests

AI Call Center | Supported voice interactions, routing and conversation summaries

Hotel Reservations | Availability and reservation requests, guest information

Medical Appointments | Administrative scheduling, reminders and appointment inquiries

E-commerce Assistant | Product discovery, order tracking and support requests

IoT Monitoring | Device telemetry and operational alerts

Capability | Options

Intelligence | Models, instructions, structured output, fallback

Knowledge | Documents, retrieval, sources, context

Memory | Session and persistent memory, retention

Tools | APIs, databases, webhooks, MCP

Orchestration | Conditions, branches, subagents, approvals

Interfaces | Chat, voice, forms, dashboards, generative UI

Group | Targets

Web | Websites, React, Next.js, WordPress

Mobile | Android, iOS

Developer | GitHub, GitLab

Cloud | APIs, Docker, Kubernetes

Commerce | Shopify and supported commerce integrations

Connected systems | IoT gateways, Raspberry Pi, supported robotics middleware

Footer group | Links

Product | Agent Studio, Templates, Integrations, Deployment

Developers | Documentation, API Reference, SDKs, GitHub

Company | About, Contact, Privacy, Terms

Viewport | Behavior

320-479px | Single column, compact navigation, bottom sheets

480-767px | Single column, larger controls

768-1023px | Tablet, collapsible panels

1024-1279px | Desktop with compact sidebars

1280-1599px | Full desktop workspace

1600px+ | Expanded workspace, constrained reading widths

Interaction | Suggested duration

Button feedback | 100-150ms

Tooltip | 120-180ms

Dropdown | 150-200ms

Panel | 200-300ms

Node creation | 180-280ms

Workflow highlight | Driven by execution events

Page transition | 200-350ms

Area | Suggested components

Global | AppShell, NavigationHeader, MobileNavigation, ThemeSwitcher, GlobalSearch, CommandPalette, Dialog, Drawer, BottomSheet, Toast

Creation | AgentComposer, PromptSuggestions, ModelSelector, CapabilitySelector, AttachmentManager, AgentCreationStatus

Studio | AgentStudioShell, AgentChatPanel, WorkflowCanvas, WorkflowNode, ConnectionEdge, NodeInspector, WorkflowToolbar, MindMapView, AgentTreeView, ExecutionTimeline

Marketplace | TemplateGallery, TemplateFilters, TemplateCard, TemplatePreview, TemplateCustomizer

Generative UI | GenerativeUIRenderer, ComponentRegistry, SchemaValidator, ActionDispatcher, AdaptiveLayout, AccessibleFallback

Deployment | DeploymentCatalog, DeploymentWizard, PermissionReview, InstallationStatus, DeploymentHistory

Monitoring | AgentActivity, ExecutionTrace, EvaluationResults, UsageOverview, ApprovalQueue

Layer | Recommendation

Design system | shadcn/ui plus CatalystLab design tokens

React state | Existing architecture; evaluate Zustand/TanStack Query only if needed

Model integration | Vercel AI SDK

Agent interaction | CopilotKit / AG-UI

Generative UI | A2UI or OpenUI, selected after proof of concept

Graph | React Flow or equivalent

Graph layout | ELK.js or Dagre

Forms | React Hook Form plus schema validation

Motion | Motion or native CSS

Testing | axe-core, Playwright, Storybook

Telemetry | OpenTelemetry-compatible instrumentation

Stage | Deliverable | Acceptance gate

1 | Navigation, hero, composer, responsive system | Functional desktop/mobile

2 | Marketplace and template previews | Selection preserves context

3 | Studio demonstration | Workflow editing and simulation

4 | Generative UI demonstration | Schema validation, authorized actions, fallback

5 | Integration, deployment, monitoring previews | Accurate availability states and tested interactions

Appendix: Interaction states

CatalystLab | Homepage Interaction States

Engineering-ready interaction specification • Native AI agent builder • Desktop, tablet and mobile • Proposed UX contract

Scope: public homepage and its transition into Agent Studio. This is a design specification, not evidence of implemented functionality. No production deployment is authorized by a homepage action.

1. Interaction model and invariants

Primary journey: describe agent → validate intent → authenticate if necessary → create draft manifest → preview plan → enter Agent Studio → simulate → evaluate. Deployment is a separate authorized workflow.

One canonical Agent Manifest owns agent configuration; homepage components hold transient draft/UI state only. Never equate generated UI with agent execution.

Every asynchronous action exposes idle, pending, success, failure, cancellation and retry paths. Preserve user input and prevent duplicate submissions.

Use semantic controls, visible focus, keyboard equivalence, reduced-motion behavior and server-enforced authorization. Public examples use labeled sample data.

2. Global state taxonomy

3. Homepage state ownership

4. Homepage load and navigation

5. Agent Composer: authoritative state machine

Submission contract: Enter inserts newline in multiline composer; Ctrl/Command+Enter submits. Attachments are opt-in, removable, type/size validated and never silently uploaded to third parties. The selected model is a preference, not a guarantee of availability.

6. Prompt chips, model and capability controls

7. Authentication and draft continuity

On unauthenticated Create Agent, capture the prompt and local selection in a short-lived draft record; initiate sign-in without including sensitive content in query parameters.

After successful authentication, show “Continue creating this agent?” with preserved summary; never silently execute tool connections or publish.

On auth failure/expiry, return to the homepage with the editable draft, error explanation and retry.

If a draft conflicts across tabs, show last-modified information and a deliberate restore/replace choice.

8. Agent Studio demonstration states

9. Templates, search and preview

10. Generative UI and interactive answer states

Response lifecycle: awaiting → streaming schema → validating → rendering → interactive → updating → complete; malformed schema → safe text fallback.

Allowlist component names and props; validate data, action IDs, URLs and tool parameters on the server. Generated UI never receives arbitrary executable privileges.

A component update preserves stable IDs and focus where possible. For a changed form, preserve user-entered values unless an explicit reset is confirmed.

Every dynamic result includes a text equivalent, loading label, error state, and disclosure when information is illustrative.

Actions with side effects require a review panel: target, requested operation, permissions, consequence, and Confirm/Cancel.

11. Connections, approvals and deployment preview

12. Error, recovery and concurrency

Network failure: inline retry with preserved draft; exponential backoff for safe reads, no automatic repeat of consequential writes.

Rate limit: explain retry-after where provided; avoid infinite spinners.

Double click / multiple tabs: idempotency key and server status reconcile to a single draft agent.

Partial stream failure: retain valid committed segments, mark incomplete, offer Retry generation; never pretend final manifest is valid.

Conflict: compare server revision and local edit; present merge or discard choices, never silent overwrite.

Unknown action outcome: show “Status not confirmed” and refresh from server before offering retry.

13. Feedback and motion tokens

Timing values are design targets, not measured system performance. Use CSS prefers-reduced-motion and no motion-only state communication.

14. Mobile and adaptive interaction states

Compact (<600 CSS px): one-column hero, 100% composer, primary CTA visible without horizontal scroll, advanced settings in bottom sheet.

Medium (600–839px): template grid adapts; Studio demo uses one primary pane with tab switcher.

Expanded (840px+): optional side-by-side demo; avoid forcing fixed widths when container is narrow.

Mobile keyboard open: keep input and submission reachable; prevent viewport jump; respect safe-area insets.

Touch: minimum 44×44 CSS px target where feasible; Android-native patterns may use 48dp. No gesture-only essential actions.

Drawer and bottom sheet: trap focus when modal, close via explicit control and Escape where available, restore focus.

15. Accessibility and localization contract

Target WCAG 2.2 AA: visible focus, meaningful names, 4.5:1 normal text contrast, 3:1 non-text controls, reflow and no keyboard trap.

Use aria-live=polite for state progress and concise results; assertive announcements only for blocking errors.

For streamed content, batch announcements rather than reading each token; keep reading position stable.

Support RTL, long translated labels, zoom to 200%, text resizing and locale-aware dates.

Every hover effect has focus/touch parity; every drag action has a button/menu alternative.

16. Analytics and privacy instrumentation

Telemetry is opt-in or otherwise governed by the applicable privacy policy. Document retention, deletion and consent behavior before launch.

17. Test matrix and release gates

Automate with Playwright and axe-core; add unit tests for reducers/state machines, API contract tests, and manual screen-reader testing. Verify in Chromium, Firefox, and WebKit. No claim of compliance without actual tests.

18. React implementation handoff

Define explicit discriminated-union states for composer, auth handoff, preview, demo and generated UI; avoid multiple loosely coupled booleans.

Use AbortController for cancellable reads, request IDs for streams, server idempotency keys for creation, and revision tokens for writes.

Keep the canonical manifest behind a typed API; client proposals are untrusted until server validation.

Use semantic React components and a single controlled component registry; choose a generative UI runtime after proof of concept.

Recommended component boundaries: HomepageShell, AgentComposer, PromptChips, ModelPicker, CapabilitySheet, TemplateGallery, StudioDemo, ProposalReview, StatusAnnouncer, ErrorBoundary.

19. Source-informed design decisions

Awesome UI Interactions — Micro-feedback, buttons, chips, menus, loaders; selectively port accessible patterns.  https://github.com/shifulegend/awesome-ui-interactions

wshobson agents — Implementation/review agent workflows; not a UI runtime.  https://github.com/wshobson/agents

Material Design 3 UI Skill — Semantic components, adaptive widths, token roles, accessibility.  https://github.com/skydashnet/material-design-3-ui-skill

Thesys Open Intelligent UI — Streaming interactive component states and validation.  https://github.com/thesysdev/open-intelligent-ui

Interaction Design Skills — State taxonomy, timing, trigger-rules-feedback-loops.  https://github.com/rastian/interaction-design-skills

dev-skills — Playwright visual and interaction verification.  https://github.com/wdm0006/dev-skills

Morphic — Prompt-first input, streaming, search modes and history patterns.  https://github.com/miurla/morphic

Builder.io Agent Native — Agent and human working with shared state; review-before-apply.  https://github.com/BuilderIO/agent-native

CopilotKit OpenIntelligentUI — Interactive answers, agent stream, safe visualization selection.  https://github.com/CopilotKit/OpenIntelligentUI

CopilotKit OpenBot — Approval, permission, tool execution and status semantics.  https://github.com/CopilotKit/OpenBot

Tambo (archived) — Persistent interactable component ideas only; archived Dec 22 2026; hosted service shut down.  https://github.com/tambo-ai/tambo

Adoption rule: these are references, not instructions to install all packages. Check license, maintenance, compatibility and security before any dependency is introduced.

State | Trigger | Visible feedback / rule

Default | Page interactive | Composer, prompts and CTA visible; no fabricated activity

Hover / pressed | Pointer interaction | Subtle surface/scale feedback; no hover-only content

Focus-visible | Keyboard focus | 2px or stronger visible focus ring; logical order

Disabled | Prerequisite missing | Explain why via adjacent text; never rely on color

Loading / skeleton | Initial async fetch | Reserve geometry; show labeled loading state

Validating | Prompt or attachment changed | Inline validation without clearing input

Pending | Request submitted | Progress/status and cancel where safe; lock duplicate action

Streaming | Partial agent response | Incremental content, stable layout, accessible status

Needs approval | Proposed change / tool action | Show diff, permissions, approve/reject; no auto-apply

Success | Verified completion | Outcome, next step, timestamp if relevant

Error / offline | Network or validation failure | Specific cause, retry, retained draft

Empty | No templates/results | Explain state and offer reset/alternate action

Canceled / timed out | User cancel or bounded wait | Stop local progress, show safe retry; clarify server status

State domain | Owner | Persistence

Composer draft | Client + server draft after sign-in | Session storage before auth; server draft afterward, subject to privacy policy

Selected template / filters | URL query + client | Shareable filter URL; template selection explicit

Auth redirect context | Signed short-lived server handoff token | Do not put prompt or attachments in URL

Creation request | Server with idempotency key | Durable request status; no duplicate agent

Demo execution | Isolated deterministic fixture | Reset on reload; never real tools

Generated component state | Validated UI registry | Per-component state keyed by version and instance

Approvals and actions | Authenticated server | Audit record, never client-only permission

ID / state | Entry and behavior | Exit / recovery

NAV-01 Initial | Render brand, headline, composer immediately; deferred sections skeleton only if necessary | Hydrate without moving focused controls

NAV-02 Sticky | After scroll, compact header with contrast and no layout jump | Scroll to top restores spacious header

NAV-03 Menu open | Desktop dropdown / mobile drawer; focus moves inside; Escape closes | Return focus to trigger; click outside closes

NAV-04 Route transition | Preserve composer draft and scroll intent | Back navigation restores selection

NAV-05 Offline | Show nonblocking offline banner; allow local draft editing | Retry network-dependent actions on reconnect

ID | State → event → next state | UI / guard

CMP-01 | empty → focus → editing | Show placeholder and examples; no disabled-looking input

CMP-02 | editing → change → validating | Trim only for validation, not user text; inline length/attachment checks

CMP-03 | validating → pass → ready | Enable Create Agent only for meaningful prompt

CMP-04 | validating → fail → invalid | Field-level message, focusable error summary if submit attempted

CMP-05 | ready → submit → submitting | Generate idempotency key; disable duplicate submit; progress announcement

CMP-06 | submitting → auth required → auth handoff | Save draft securely; after sign-in resume only with explicit user confirmation

CMP-07 | submitting → accepted → planning | Show structured agent proposal status; preserve text

CMP-08 | planning → proposal ready → review | Show objectives, tools, data sources, permissions, unknowns; explicit Continue

CMP-09 | submitting/planning → error → recoverable | Retain draft; Retry, Edit, or Cancel; do not claim agent created

CMP-10 | planning → cancel → canceled | Abort UI request; verify backend cancellation status before saying stopped

Control | States and transitions | Acceptance rule

Suggestion chip | idle → hover/focus → selected → composer populated | Do not auto-submit; editable result; announce selection

Model selector | closed → open → selected / unavailable | Display provider and availability; preserve prompt; fallback requires consent

Capabilities | collapsed → open → toggled → confirmed | Explain permission implications; disabled choices have reasons

Attachment | selecting → checking → uploading → attached / failed | Show file name, progress, remove and retry; server-side scanning

Advanced settings | closed → sheet/dialog → edited → applied/canceled | Cancel discards uncommitted edits; return focus to trigger

Area | States | Behavior

AI Builder | idle, composing, proposal, reviewing, applied, rejected, error | Changes are previewed as diff; Apply requires explicit action

Workflow canvas | unselected, selected, connecting, dragging, invalid edge, saved, failed | Typed ports; keyboard node/edge editing alternative

Node inspector | empty, populated, dirty, validating, saved, conflict | Changes reflect selected node; do not discard dirty edits silently

View switcher | Workflow, Mind Map, Tree | Same manifest; maintain selection and viewport per view

Simulation | ready, running, paused, approval, completed, failed, canceled | Label simulated data; trace corresponds to actual demo fixture

ID | Event / state | Expected response

TMP-01 | Search typing / debounce | Update results after 250–350ms; retain keyboard focus

TMP-02 | No results | Show clear filters and suggested categories

TMP-03 | Card focus / hover | Reveal Preview and Use Template without hover dependence

TMP-04 | Preview open | Accessible dialog/sheet: overview, workflow, permissions, sample simulation

TMP-05 | Use Template | Clone configuration into editable draft, never mutate source

TMP-06 | Unavailable integration | Label required setup and availability; no false success

Flow | States | Guardrail

Integration card | disconnected, connecting, connected, denied, expired, unavailable | Server stores credentials; never reveal secrets in browser

Approval card | requested, awaiting, approved, rejected, expired | Default deny on expiry; record actor and scope

Deployment preview | available, beta, planned, unsupported | Only available targets can proceed; public homepage cannot deploy

Demo tool call | queued, executing, returned, failed | Deterministic sandbox fixtures only; no real external writes

Moment | Target behavior | Motion

Pointer press | Immediate (<100ms) response | 100–150ms subtle press

Short async | If not immediate, show progress within ~1s | No decorative spinner flash

Long async | Explain stage and allow safe cancellation | Persistent progress; meaningful milestones

Menu/sheet | Focus transfer and Escape handling | 150–250ms

Proposal insertion | Content appears without jump | 180–280ms, reduced-motion static

Status changes | Announce once, nonintrusive | No perpetual pulsing

Event | Safe properties | Do not capture

composer_started | surface, anonymous session ID | Raw prompt

prompt_validated | valid/invalid, error category | Prompt content

agent_creation_requested | request ID, auth status | Attachment contents

agent_proposal_reviewed | accepted/rejected, duration bucket | Private agent instructions

template_previewed | template ID, category | User-entered secrets

demo_simulated | fixture ID, status | Real credentials

Test ID | Scenario | Pass condition

E2E-01 | Guest submits valid prompt | Draft survives auth; no silent agent creation

E2E-02 | Invalid/empty prompt | Helpful inline error; no request sent

E2E-03 | Rapid double submit | Exactly one creation request accepted

E2E-04 | Network drop during planning | Draft retained, state accurately reconciled

E2E-05 | Keyboard-only journey | Composer, menus, templates, demo accessible

E2E-06 | Reduced motion | No essential information lost

E2E-07 | Malformed generated schema | Safe fallback, no unsafe render

E2E-08 | Approval rejected | No side-effect action executed

E2E-09 | Mobile 320px and 200% zoom | No essential clipping/horizontal overflow

E2E-10 | Offline/reconnect | Editing persists; retry safe

E2E-11 | Multiple tabs / stale revision | Conflict surfaced, no silent overwrite

E2E-12 | Unsupported deployment target | No executable Deploy action

Appendix: Execution protocol

CatalystLab Universal Plan Execution Protocol

Role: Principal Software Architect, Lead Engineering Orchestrator, Quality Assurance Coordinator Project: CatalystLab AI Agent Platform Method: Subagent-driven development and test-driven development Environment: Windows Authority: Approved roadmap and selected plan; local execution only unless explicitly authorized.

1. Primary objective

Execute the selected CatalystLab roadmap plan using the actual repository. Inspect prerequisites, implement tasks in order, independently review every task, run tests, commit verified work, and report evidence. Do not merely produce another plan. Never claim success without supporting results.

2. Identify the plan

If the user specifies a plan number, use it.

Otherwise read the roadmap, completion records and Git history; select the earliest incomplete plan whose prerequisites are satisfied.

Never invent filenames, task counts, requirements or completion results.

Stop if plan identity or prerequisite status is materially ambiguous.

3. Read authoritative documents in full

AGENTS.md

docs/superpowers/plans/2026-12-31-agent-platform-roadmap.md

The selected plan's actual implementation document.

docs/CatalystLab Technical Specification.md

Relevant previous plan documents, completion reports, ADRs, schemas, API contracts, runtime interfaces, tests, security requirements, performance budgets and accessibility requirements.

Extract Global Constraints, Review Focus, task sequence, dependencies and acceptance criteria. If authoritative requirements conflict, identify the exact contradiction and stop before the affected change.

4. Standing decisions and restrictions

CatalystLab may expand from vibe coding to a native AI Agent Studio. Preserve existing functionality unless an approved plan requires modification.

Per-route bundle budgets replace a single total bundle budget.

Paid hosting may be considered later, but do not select a provider or incur costs without approval.

Use fresh implementation and independent reviewer subagents for every task.

Write a failing test first, then implement, refactor, review and commit after each completed task.

Unless separately authorized: no production/staging deployment, hosted database migration, production credentials, live external agent actions, paid infrastructure, push, PR creation or merge.

Keep AGENT_STUDIO_ENABLED limited to local and test environments.

Completing a plan never implies authorization to deploy or merge.

5. Mandatory preflight

Identify repository root and expected project.

Verify Git branch and clean working tree.

Verify local main is current with remote main; do not discard local changes.

Confirm prerequisite plans are complete and integrated using Git and test evidence.

Confirm required configuration, including wrangler.jsonc where expected.

Inspect package manager, lockfile, Node.js, TypeScript, test runner, build and CI configuration.

Run baseline lint, typecheck, build, unit and applicable E2E tests.

Separate documented Windows-specific failures from new regressions.

Verify subagent-driven-development skill is usable.

If the skill is absent, inspect expected installation effects, then use npx skills add obra/superpowers --skill subagent-driven-development. Read installed instructions; remove only newly created, clearly unrelated coding-tool folders. Preserve pre-existing files. If a mandatory preflight condition fails, stop and report actual evidence.

6. Branch policy

Use feat/agent-platform-NN, with a zero-padded plan number. Verify base commit and clean state. If the branch already exists, inspect and safely resume rather than overwrite. Do not push.

7. Extract task execution matrix

For every task record: number, exact title, objective, dependencies, files, architecture, database/API/UI/runtime/integration changes, security, accessibility, performance, tests, Review Focus, acceptance criteria and deliverables. Do not invent, combine, skip or reorder tasks.

8. Per-task execution cycle

IMPLEMENT → TEST → REVIEW → CORRECT → VERIFY → COMMIT

Fresh implementation subagent

Supply exact task requirements, relevant files, Global Constraints, Review Focus, acceptance criteria, architecture, tests, Windows exceptions and restrictions.

RED → GREEN → REFACTOR

Write a meaningful failing test.

Execute and verify the failure is due to missing functionality, not an unrelated environment problem.

Implement the smallest correct change.

Run affected tests and relevant integration checks.

Refactor and rerun regression tests.

Record changed files and results.

Fresh independent reviewer

Review specification compliance, correctness, architecture, types, tenant isolation, authorization, API/data compatibility, accessibility, responsiveness, performance, tests, maintainability and unnecessary complexity. Return APPROVED, CHANGES REQUIRED or BLOCKED, with severity, file, issue and correction. Resolve blocking findings and obtain re-review.

Commit gate

Commit only after acceptance criteria, independent review and required tests pass. Inspect staged files, secrets, temporary artifacts and unrelated changes. Record the commit SHA. Do not push.

9. Security requirements

Preserve authentication, authorization, tenant isolation, input validation, secret handling, prompt-injection boundaries, tool permissions, generated UI schema validation, webhook verification, rate limits, idempotency, audit logging and sandboxed execution. Run applicable authorized security tests; do not test external systems without permission.

10. Accessibility, responsiveness and expressive UI

For affected UI tasks, target WCAG 2.2 AA with keyboard access, screen-reader semantics, visible focus, contrast, accessible forms, non-drag alternatives, reduced motion, reflow, touch and high-contrast support. Test mobile/tablet/desktop. Automation alone does not prove conformance.

Use existing design tokens and component architecture. Implement real workflow interactions, mind maps, trees, inspectors, autosave and animated state transitions only when required by the selected plan. Generated UI must use allowlisted schema-validated components, server-authorized actions and accessible fallbacks. Never execute arbitrary model-generated JavaScript.

11. Performance and reliability

Use approved per-route bundle budgets and relevant Core Web Vitals, UI latency, graph FPS, API p95/p99, agent overhead, memory, queue, cost and error-rate targets. Measure actual results and distinguish provider latency from platform overhead. Do not invent benchmarks.

12. Testing strategy

After each task run affected unit, integration, contract, typecheck, lint, security, accessibility and E2E checks as applicable. Follow plan-defined full-suite checkpoints; if absent, run the full suite after each four-task batch and at plan completion. Use parallel shards where reliable. Aggregate results. Mark each test PASS / FAIL / BLOCKED / NOT RUN, separating known Windows baseline failures from regressions.

13. Task report

For each task report:

Task: Number and exact title

Status: PASS / FAIL / BLOCKED

Implementation: Actual changes and file paths

Tests: Commands, results, baseline exceptions

Review: Independent decision and resolved findings

Acceptance: Evidence for each criterion

Commit: SHA

Risks: Outstanding issues

Next: Dependency readiness

Never mark a checklist item passed without evidence.

14. Checkpoint management

Follow plan-defined checkpoints; otherwise use batches of four tasks. At each checkpoint complete reviews, run full-suite shards, verify Git state and report implementation, commits, tests, Windows exceptions, security, accessibility, performance, compatibility, technical debt, blockers and remaining tasks.

Continue automatically only within the user's explicit authorized scope. Stop at an authorization boundary, prerequisite failure, material plan conflict, security-critical issue or consequential decision requiring approval.

15. Final plan completion verification

Every required task is implemented and independently approved.

Every mandatory acceptance criterion has real evidence.

Full-suite and applicable integration/E2E tests completed.

Applicable security, accessibility and performance checks completed.

Documentation, ADRs and migration notes are current.

No unauthorized hosted migration, deployment, spending or remote Git operation occurred.

Feature branch, base commit, task SHAs and working tree are reported.

Outstanding risks, blocked items and approvals are explicit.

Use COMPLETE only when all mandatory criteria are verified; PARTIALLY COMPLETE when work remains; BLOCKED when a mandatory prerequisite or gate prevents progress.

16. Transition and final report

Provide plan number/title, completed tasks, architecture and API/data changes, Git SHAs, tests, quality findings, documentation, unresolved issues and final status. Identify the next roadmap plan and its prerequisites, but do not begin it without authorization. Do not push, merge or deploy.

Conclude: “CatalystLab Plan NN execution completed. Final status: [COMPLETE / PARTIALLY COMPLETE / BLOCKED]. Awaiting authorization for the next roadmap plan.”

17. Start execution

Identify the selected plan, read authoritative documents, verify prerequisites, inspect repository, verify skill, create/resume branch, extract tasks, execute TDD and independent reviews, commit verified tasks, run checkpoints, verify final acceptance and report. Prioritize correctness, architectural consistency, security, accessibility, performance and evidence.

PART II | DEPLOYED-STACK AND OPEN-PROTOCOL IMPLEMENTATION ADDENDUM

Revision 2026-12-31 | Supabase + OAuth + GitHub to Cloudflare free-tier deployment + D1 | Proposed, not deployed

Preservation rule: Part I and its eleven source-document appendices remain intact and precede this addendum. This part adds implementation decisions, migrations, profiles, protocol readiness and verification gates. The live repository, schema and environment variables were not supplied; all file paths and migration identifiers below are proposed until verified.
# A1. Change control, preservation, and source-of-truth
Scope: supplement every prior workstream WS-01 through WS-14, the twelve ordered phases, the execution protocol, UI wireframes, state/event schemas, connect-once MCP/SaaS architecture, deployment adapters, repository research, WCAG/performance gates and release/rollback appendices. Do not delete or silently supersede any requirement. Where this addendum conflicts with a prior proposal, record an ADR and require owner approval.

| Known fact | Treatment |
| --- | --- |
| CatalystLab deployed with Supabase database + OAuth provider (free tier) | User-stated current deployment; verify exact Supabase Auth settings, schema and project region. |
| GitHub -> Cloudflare (free tier, D1) | User-stated delivery route; determine Pages vs Workers, CI identity, bindings, environment and D1 schema. |
| No repository checkout supplied | All concrete paths are target architecture examples, not claims of current implementation. |
| Supabase and D1 both present | Do not assume replication, identical data, or shared transaction semantics. Choose an authority per entity. |
| No paid services or production changes authorized | Dry-run and local test first; explicit approval before secrets, purchases, migrations, pushes or deployment. |
# A2. Baseline audit and dual-database ownership
Clone or open the actual repository locally; record commit SHA, branches, package manager, build scripts, Cloudflare config, Supabase migrations, D1 migrations and CI workflows. Produce inventory.json and an ADR before edits.

Enumerate Cloudflare Pages/Workers routes, D1 bindings, KV/R2/Queues/Durable Objects usage, environment variables by name only, cron triggers, GitHub Actions permissions and OAuth callback domains. Never export secret values.

Enumerate Supabase tables, policies, auth identities, indexes, functions, storage buckets, service role usage and migration history. Test RLS with two tenants and an unauthenticated caller.

Assign a single authoritative store per domain; document cross-store consistency as eventual with outbox, not distributed ACID.

Establish separate local/dev/staging/prod environments and reproducible seed data. Require backups and rollback tests before schema changes.

| Domain | Proposed authority | Consistency and protection |
| --- | --- | --- |
| Identity, sessions, OAuth login | Supabase Auth | Verify JWT issuer, audience, JWKS and expiry at Cloudflare edge; never trust client-supplied tenant_id. |
| Agent Manifest, immutable ProfileVersion, capability grants | Supabase Postgres | RLS + optimistic revision; hash canonical snapshot; immutable versions. |
| Connection metadata and provider catalog | Supabase Postgres | Only encrypted secret references; no OAuth tokens in rows or browser. |
| Deployment jobs, idempotency keys, edge routing metadata | Cloudflare D1 | D1 migrations and transactional writes per database; reconciler with Postgres. |
| Durable agent execution stream | Dedicated durable service if justified | Start with transactional outbox + scheduled delivery; assess Queues/Durable Objects cost/availability before adding. |
| Analytics and execution logs | Bounded D1/Supabase retention initially | Export to R2 or DuckDB only when justified by volume and budget. |
Free-tier design: add quota alarms, bounded retention, concurrency caps, provider API rate-limit handling and a read-only/degraded mode. Do not hard-code free-tier numeric quotas: verify current Cloudflare and Supabase account limits at implementation time.
# A3. Microsoft Scope-inspired immutable execution profiles (highest priority)
Microsoft Scope separates mutable profile identity from immutable versioned execution configuration. Versions pin worker type, model, agent version, MCP servers, skill revisions and worker-specific extensions; runs reference an exact profileVersionId. CatalystLab should adopt the same reproducibility principle while using its own schema and runtime, not claiming Scope API compatibility. Source: https://microsoft.github.io/scope/guides/defining-profiles/.

| Entity | Essential fields and invariants |
| --- | --- |
| AgentProfile | id UUID PK; tenant_id; agent_id; name VARCHAR(128); description VARCHAR(512); latest_version_id nullable; created_by; deleted_at; unique(tenant_id, agent_id, name) for active profiles. Mutable identity only. |
| AgentProfileVersion | id UUID PK; profile_id FK; version INTEGER >=1; worker_type; model_provider; model_id; agent_manifest_revision; runtime_build_digest; mcp_server_pins JSON; skill_revision_pins JSON; extension_pins JSON; capability_grant_snapshot_hash; config_json; config_sha256; created_at; immutable after commit; unique(profile_id,version). |
| ExecutionRun | id; tenant_id; agent_id; profile_version_id NOT NULL FK; manifest_digest; input_digest; initiated_by; environment; status; start/end; trace_id; result_digest; cost_estimate; error_code. Never resolve latest during replay. |
| ProfilePin | id; tenant_id; profile_version_id; purpose {evaluation,release,audit}; pinned_by; created_at; expiry optional. Prevent hard-delete while referenced. |
| EvaluationComparison | id; task_fixture_version; baseline_profile_version_id; candidate_profile_version_id; criteria_version; metrics_json; verdict; reviewer_id. Same task and rubric for both versions. |
## Profile lifecycle and compatibility
Create AgentProfile identity with name and description; require tenant ownership and RBAC.

Resolve exact model, worker, Agent Manifest revision, MCP server identity and protocol version, tool schemas, skill artifact SHA-256/commit and optional extensions.

Validate grants and connection availability; snapshot effective configuration, canonicalize JSON, compute SHA-256 and persist AgentProfileVersion v1 transactionally.

Editing configuration creates v2; never UPDATE v1 configuration. Identity rename/description changes do not create a new version.

A run explicitly pins profile_version_id, adapter versions, tool schema hashes, execution environment and runtime digest; latest is only a UI convenience at run creation.

Use soft delete for identities, retention/legal holds for versions, and references that prevent deleting versions used by runs/releases.

Compare two versions on identical evaluation fixtures; gate release on regression thresholds and human approval.

DeploymentRelease must reference both agent_manifest_revision and profile_version_id, with environment and target adapter version; rollback uses the previous immutable release.
## Profile acceptance tests
Editing model, MCP servers or skills creates a new version; existing run and release pointers remain unchanged.

Replay of an old run uses exact stored version and records unavailable historical dependencies explicitly rather than silently upgrading.

Concurrent edits yield one version per successful compare-and-swap; conflicts show a merge/retry UI.

Cross-tenant profile lookup, run replay and grants return authorization denial; soft-deleted profiles remain auditable.

Pinning/unpinning and retention do not allow deletion of a referenced version.
# A4. Identity, OAuth/OIDC and connect-once security
Keep Supabase Auth as the initial login provider. Clerk is an evaluated alternative for future organization/billing needs, not an automatic migration. Distinguish login identity, external SaaS OAuth grants and destination installation authorizations. Follow OAuth security BCP RFC 9700, PKCE RFC 7636, OIDC Core, protected resource metadata RFC 9728, and applicable token exchange/DPoP specifications only where provider-supported. OAuth 2.1 remains a draft in the cited OAuth working group listing; do not label it an RFC.

Inventory OAuth redirect URI allowlists for preview, staging and production; enforce exact match, state, nonce for OIDC and PKCE S256.

Verify Supabase access JWT in Workers using trusted JWKS and fixed issuer/audience; cache JWKS with expiry and fail closed when validation cannot be established.

Create tenant membership and role mapping server-side. Implement user_id -> membership -> tenant_id -> resource policy, not arbitrary tenant headers.

Store external refresh tokens in a managed encrypted secrets mechanism; persist only opaque credential_reference in Supabase/D1. Separate provider connection from agent grants.

On provider reconnection, rotate credential version and revalidate scopes; do not automatically broaden grants to agents.

Implement token revocation, consent audit, disconnect cascade, incident quarantine, and explicit re-approval for new scopes.

Run OAuth negative tests: CSRF/state mismatch, replayed code, wrong issuer, expired token, token substitution, redirect mismatch, cross-tenant access and refresh race.
# A5. Protocol interoperability and discovery decision matrix


| Protocol / source | CatalystLab integration | Readiness |
| --- | --- | --- |
| MCP (modelcontextprotocol.io) | Tool/resource/prompt interoperability via MCP Gateway; schema validation, per-tool grants, timeouts, SSRF protections. | Core, behind policy gate |
| A2A (a2a-protocol.org) | Agent-to-agent discovery and task delegation with Agent Cards and trust boundaries. | Pilot after MCP |
| Cloudflare Agent Skills Discovery draft v0.2.0 | Optional /.well-known/agent-skills/index.json with artifact digest and progressive disclosure. | Experimental draft; feature flag |
| WebMCP Chrome early preview | Declarative/imperative browser agent interactions only after browser support and consent tests. | Experimental, no production dependency |
| Sitemaps protocol + robots.txt | Publish public URLs; avoid indexing private agent content. | Core web hygiene |
| IsItAgentReady scanner | Periodic external readiness check; manually review recommendations. | Diagnostic, not conformance authority |
| OAuth / OIDC / IETF RFCs | Authentication and authorization metadata, PKCE, resource/audience binding. | Core standards |
| ACP / UCP / AP2 | Commerce checkout, negotiation and mandate concepts. | Separate opt-in pilots |
| x402 / MPP / payment discovery draft | Metered machine payments; explicit spending caps, approvals, fraud and jurisdiction review. | Disabled by default |
| Cloudflare DNS and Google DNS JSON resolvers | Optional public DNS diagnostics only; do not treat resolver results as identity or trust proof. | Diagnostics only |
| UX patterns for developers | Accessibility/interaction reference; verify commercial license before copying assets/code. | Design reference |
| Productize | Optional PRD -> tech spec -> tasks -> review workflow in dev; do not replace existing governance. | Developer workflow evaluation |
# A6. Public agent-readiness and discovery endpoints
Publish /robots.txt with sitemap location and deliberate crawler policies; publish /sitemap.xml containing only public canonical pages with accurate lastmod where available.

Publish /docs, /integrations, /templates and public agent profiles as crawlable, human-readable pages; do not leak private agent manifests, connection IDs, tokens or deployment URLs.

Serve OpenAPI JSON and human documentation for public APIs; use versioned paths and stable operation IDs.

For approved A2A exposure, publish Agent Card at the protocol-defined location and validate its authentication and capabilities; avoid advertising private agents.

If experimenting with skills discovery, publish /.well-known/agent-skills/index.json per the Cloudflare draft v0.2.0 schema; use artifact SHA-256, allowlist fetch origins, avoid executing discovered scripts automatically.

Advertise OAuth authorization-server and protected-resource metadata only for resources actually operated; validate issuer and HTTPS URLs.

Support optional Markdown negotiation with correct content types, caching and sanitization; never return secret-rich pages to crawlers.

Test 200/301/404/401 behavior, CORS, content types, canonical links, robots exclusions, and private route non-indexability.
# A7. Agent interoperability runtime and trust boundaries
Separate agent tool access (MCP), agent delegation (A2A), browser actions (WebMCP pilot), generative UI (A2UI or OpenUI adapter), and execution profiles (CatalystLab immutable profile versions). None of these alone authorizes a side effect.

| Boundary | Mandatory control |
| --- | --- |
| Public discovery -> internal registry | HTTPS, strict URL parser, DNS rebinding and private-IP rejection, content-size/time limits, signature/hash provenance. |
| MCP tool -> agent | Tool schema digest, tenant scope, read/write classification, explicit capability grant, approval for consequential action. |
| A2A remote agent -> task | Agent Card allowlist, remote identity, delegated task scope, budgets, trace propagation, response validation. |
| Agent -> generative UI | Allowlisted component registry, schema validation, escaped output, server-verified action binding. |
| Agent -> deployment adapter | Preflight, destination-specific OAuth/installation grant, idempotency key, signed release, approval gate. |
| Agent -> payment | Default deny; no unattended purchases; per-transaction confirmation, spend limit and audit. |
# A8. Commerce and machine payment protocol adoption
Treat ACP, UCP, AP2, x402, MPP and the payment-discovery draft as different protocol families with different scope and maturity, not as interchangeable checkout SDKs. Do not connect live wallets, process card details, or execute purchases during refactor. Review applicable merchant-of-record, payment processor, sanctions, AML/KYC, tax and consumer requirements for intended jurisdictions before a live pilot.

Model CommerceProvider, CommerceCapability, CheckoutSession, PaymentMandate, PaymentAuthorization, PaymentReceipt and RefundRequest as distinct entities; keep card/payment credentials with compliant processors.

For UCP, implement explicit protocol version selection, capability negotiation and reverse-domain schema authority validation; additionally block SSRF on schema fetches.

For ACP, integrate merchant-owned checkout through a supported processor and do not assume listing or distribution follows automatically.

For AP2, evaluate mandate-based authorization semantics in a sandbox, mapping mandates to immutable profile/run IDs and approval receipts.

For x402/MPP, prototype against mock paywalls only; handle HTTP 402 challenge and receipts with strict budget and replay protection.

Do not infer that a published payment-discovery draft is a finalized RFC. Store supported draft version and require feature flag.

Require explicit user confirmation for any real charge; log amount, currency, merchant, order, consent, idempotency key and settlement result.
# A9. Cloudflare deployment topology and workflow


| Layer | Proposed target / safeguards |
| --- | --- |
| Frontend | React + shadcn/ui, deployed via current GitHub -> Cloudflare route; preserve existing Pages/Workers choice until audited. |
| Edge API | Cloudflare Workers with Hono or existing router; strict JWT verification, rate limits, tenant policy, request IDs. |
| D1 | Deployment job ledger, adapter execution metadata, idempotency keys and outbox only where authority is defined. |
| Supabase | Auth + authoritative agent profiles/manifests/grants and transactional policy metadata; RLS. |
| Background work | Evaluate Cloudflare Queues/Workflows/Durable Objects availability and costs; begin with bounded scheduled reconciliation if necessary. |
| Secrets | Cloudflare secret bindings and managed encrypted vault references; never put tokens in D1 plaintext or client bundles. |
| GitHub CI | Read-only checks on PR; preview deployments only if already authorized; protected production environment and explicit human approval. |
## Proposed D1 tables and migration ordering
001_deployment_jobs(id TEXT PK, tenant_id TEXT, agent_id TEXT, profile_version_id TEXT, target_id TEXT, state TEXT, idempotency_key TEXT, payload_hash TEXT, created_at TEXT, updated_at TEXT; UNIQUE(tenant_id,idempotency_key))

002_deployment_steps(id TEXT PK, job_id TEXT FK, step_order INTEGER, adapter_version TEXT, state TEXT, attempt INTEGER, next_retry_at TEXT, result_digest TEXT)

003_deployment_outbox(id TEXT PK, aggregate_id TEXT, event_type TEXT, payload_json TEXT, published_at TEXT NULL, attempts INTEGER)

004_deployment_approvals(id TEXT PK, job_id TEXT FK, actor_id TEXT, decision TEXT, scope_hash TEXT, expires_at TEXT)

005_deployment_installations(id TEXT PK, job_id TEXT FK, destination_external_id TEXT, release_digest TEXT, health_state TEXT, last_verified_at TEXT)

Use migration files under the existing D1 migration directory, not these illustrative SQL-like summaries verbatim. D1 and Supabase writes are not atomic together; implement an outbox, idempotent consumers, reconciliation and compensating actions.
# A10. Connection, deployment, profile and event contracts


| Contract | Key properties |
| --- | --- |
| Connection | tenant_id, provider_id, external_account_id, credential_ref, authorized_scopes, state, expiry, health, revision. Unique active account binding. |
| AgentCapabilityGrant | tenant_id, agent_id, connection_id, tool_id, permission_set, approval_policy, granted_by, revision. |
| DeploymentPlan | tenant_id, agent_id, profile_version_id, manifest_digest, destinations[], preflight_hash, requested_by, approval_status, expiry. |
| DeploymentRelease | id, plan_id, profile_version_id, manifest_digest, adapter_version, artifact_digest, environment, verified_at, rollback_to_release_id. |
| EventEnvelope | event_id UUID, schema_version, tenant_id, aggregate_type, aggregate_id, aggregate_revision, occurred_at RFC3339, trace_id, causation_id, actor, payload, idempotency_key. |
| ProtocolEndpoint | tenant_id, protocol {mcp,a2a,webmcp,ucp,acp}, spec_version, URL, trust_status, discovered_at, schema_digest, approved_by. |
Representative event catalog: profile.version_created; profile.pinned; run.started; run.completed; connection.authorized; connection.expired; capability.granted; mcp.tools_discovered; a2a.task_requested; deployment.plan_created; deployment.authorization_required; deployment.started; deployment.verified; deployment.failed; deployment.rolled_back; discovery.index_published; payment.authorization_requested. Event handlers must be at-least-once safe and preserve ordering per aggregate revision.
# A11. Homepage, header, navigation, Studio and UX enhancements
Preserve 64px desktop / 56px mobile global header, 264px expanded drawer / 72px collapsed rail, contextual Agent Studio navigation and five-tab mobile navigation from earlier plan.

Add Profiles under Agent Studio: list identities, immutable version timeline, compare vN vs vN+1, pinned run badges, duplicate profile, soft delete, model/MCP/skills summary.

Add profile version selector in composer and Test/Deploy flows. Default to latest only when starting a new run; show exact pinned version in traces and release detail.

Integration Hub connection card distinguishes connected account, per-agent grant and destination installation; show reconnect/scope upgrade only when necessary.

Deployment Center preflight screen shows free-tier resource estimates, destination approvals, readiness and rollback target before the deploy button becomes enabled.

Public site adds discoverability and agent-readiness status in developer documentation; no score guarantees or unsupported certifications.

Commerce features remain hidden/disabled behind explicit experimental flag until legal, security, processor and approval gates pass.

Preserve existing keyboard, focus, reduced-motion, mobile bottom-sheet, accessible workflow tree and human-approval interaction states.
# A12. End-to-end execution schedule with deliverables and gates


| Phase | Deliverable | Exit gate |
| --- | --- | --- |
| 0 | Repository and deployed-stack inventory | Baseline SHA, data authority ADR, no production mutation; inventory Supabase and Cloudflare bindings. |
| 1 | Safety harness and CI | Contract tests, typecheck, lint, a11y, dependency and secrets scan, dry-run deployment; protected environments. |
| 2 | Identity and tenant boundary | JWT verifier, memberships/RLS, OAuth callback and negative security tests. |
| 3 | Profile schema and migration | AgentProfile, immutable ProfileVersion, Run FK, pins, migrations and backfill without overwriting old runs. |
| 4 | Agent Studio profile UI | Profile editor, version diff, compare runs, pin/replay, accessible navigation. |
| 5 | MCP and SaaS grants | Connection manager, credential refs, tool registry, permissions, refresh/revocation. |
| 6 | A2A and skills discovery pilot | Allowlisted Agent Cards, optional skills index, digest verification and protocol flags. |
| 7 | Public web discovery | Sitemap, robots, OpenAPI/docs, OAuth metadata only if applicable; external scanner review. |
| 8 | Deployment adapter orchestration | D1 ledger/outbox, approvals, idempotency, retries, verify and rollback. |
| 9 | Generative UI and monitoring | Schema allowlist, execution trace, evaluation metrics, cost/quotas, error recovery. |
| 10 | Commerce sandbox experiments | Mock ACP/UCP/AP2/x402/MPP flows; no live charges. |
| 11 | Security, performance and accessibility release gates | WCAG 2.2 AA, load/failure tests, authz pentest, quota alarms and recovery drills. |
| 12 | Staged rollout and operational handoff | Feature-flag canary, monitor, rollback, documentation, ADRs and owner approval before production. |
Execution rule for every phase: write PRD/ADR -> technical design -> tests first -> smallest change -> independent code/security/UX review -> migration dry run -> acceptance evidence -> commit on feature branch -> explicit authorization for merge/push/deploy. Productize may assist but does not override this protocol.
# A13. Expanded verification matrix
PROFILE-01 mutable identity rename leaves version hash unchanged; PROFILE-02 edit creates v2; PROFILE-03 old run replays v1; PROFILE-04 unavailable pinned tool fails transparently.

AUTH-01 invalid JWT issuer/audience/expiry denied; AUTH-02 wrong tenant denied; AUTH-03 PKCE/state replay denied; AUTH-04 revoked external token blocks new tool calls.

MCP-01 unknown tool rejected; MCP-02 changed schema digest quarantined; MCP-03 denied write tool cannot run; MCP-04 server timeout produces bounded retry.

A2A-01 untrusted Agent Card rejected; A2A-02 delegation budget and scope enforced; A2A-03 trace correlation survives remote task.

DEPLOY-01 duplicate idempotency key produces one installation; DEPLOY-02 approval expires; DEPLOY-03 partial install compensates; DEPLOY-04 rollback returns prior pinned profile.

DISC-01 robots/sitemap valid; DISC-02 no private URLs indexed; DISC-03 skill digest mismatch rejected; DISC-04 DNS rebinding/private address blocked.

PAY-01 default-deny all real payments; PAY-02 mock 402 flow records receipt; PAY-03 duplicate transaction blocked; PAY-04 user approval required.

OPS-01 D1 unavailable -> queue/retry without data loss; OPS-02 Supabase unavailable -> read-only or explicit error; OPS-03 quota exceeded -> graceful degradation.

UX-01 keyboard-only profile selection; UX-02 mobile approval; UX-03 preserved composer drafts; UX-04 accessible workflow editing; UX-05 reduced motion.
# A14. Risk register and decision log


| Risk | Mitigation / decision |
| --- | --- |
| Dual database divergence | Per-entity authority, outbox/reconciliation, no cross-database transactions. |
| Free-tier exhaustion | Meter usage, backpressure, bounded retention, graceful degraded states; verify actual quotas. |
| OAuth token leakage | Encrypted secret refs, least privilege, strict redirects, scoped grants, revocation. |
| Profile drift | Immutable version pinning and artifact hashes; do not use floating latest for historical runs. |
| Untrusted MCP/skills | Schema validation, sandbox, digest, tool allowlist, no auto-execution. |
| Premature standards adoption | Separate stable RFCs from drafts, preview APIs and exploratory protocols. |
| Commerce and regulatory exposure | Sandbox-only, no auto-pay, explicit approval, legal/processor review. |
| Licensing / dependency bloat | Reference-first; license/SBOM review before code import; no blanket installation. |
| Unsupported destination installs | Adapter capability checks; pause for administrator/platform approval. |
# A15. Source register and protocol status notes


| Source | URL | Use / maturity |
| --- | --- | --- |
| Microsoft Scope profiles | https://microsoft.github.io/scope/guides/defining-profiles/ | Core design precedent: mutable identity, immutable versions, pinned runs. |
| RFC Editor | https://www.rfc-editor.org/ | Published RFCs, BCPs and normative references. |
| IETF Datatracker | https://datatracker.ietf.org/ | Draft maturity and version tracking. |
| OAuth WG | https://oauth.net/specs/ | RFC 9700, 9728, 7636 and evolving OAuth drafts. |
| OpenID Foundation | https://openid.net/ | OIDC and conformance guidance. |
| Clerk | https://clerk.com/docs | Alternative auth/org platform, not migration decision. |
| MCP | https://modelcontextprotocol.io/specification | Tool and resource interoperability. |
| A2A | https://a2a-protocol.org/ | Agent-to-agent interoperability. |
| Cloudflare skills draft | https://github.com/cloudflare/agent-skills-discovery-rfc | Draft v0.2.0 well-known skill index. |
| Chrome WebMCP preview | https://developer.chrome.com/blog/webmcp-epp | Early preview, not stable browser baseline. |
| Sitemaps | https://www.sitemaps.org/ | Public URL discovery. |
| Agent readiness | https://isitagentready.com/ | Diagnostic categories, not certification. |
| Cloudflare DNS | https://cloudflare-dns.com/dns-query | DNS-over-HTTPS endpoint; optional diagnostics. |
| Google DNS | https://dns.google/resolve | DNS JSON endpoint; optional diagnostics. |
| ACP | https://agenticcommerce.dev | Merchant checkout interoperability. |
| AP2 v0.1.0 | https://github.com/google-agentic-commerce/AP2/tree/v0.1.0 | Payment mandate evaluation, experimental. |
| UCP | https://ucp.dev/specification/overview/ | Protocol and capability negotiation, schema authority. |
| x402 | https://docs.x402.org | HTTP 402 machine payment standard. |
| MPP | https://mpp.dev | Machine payment protocol. |
| Payment discovery draft | https://paymentauth.org/draft-payment-discovery-00.txt | Draft, not finalized RFC. |
| UX Patterns | https://github.com/thedaviddias/ux-patterns-for-developers | Interaction reference; commercial licensing review. |
| Productize | https://github.com/itseffi/productize | Optional PRD/techspec/tasks/review orchestration. |
# A16. Traceability to retained original master plan


| Original section | Addendum enhancement |
| --- | --- |
| Principles / environments / architecture | A1-A2 current stack, authority map, free-tier constraints |
| Schemas / WS-05 / WS-06 | A3 immutable profiles, run reproducibility, version comparisons |
| WS-08 SaaS and MCP | A4-A5 OAuth, OIDC, tool policy and agent interoperability |
| WS-09 deployment | A9-A10 D1 job ledger, adapter pins, idempotency, approval |
| WS-02/03/04/07/12 | A6/A11 public discoverability, navigation and UX |
| WS-10/11/13/14 | A12-A14 tests, security, quotas, release governance |
| 12 ordered phases and original appendices | A12 adds explicit dependency-aware migration gates without deleting originals |
Acceptance of this master plan requires an implementation owner to inspect the actual GitHub repository and deployed Cloudflare/Supabase configuration, validate all assumed boundaries, and sign off on ADRs before code changes. This document is a plan, not evidence of implemented protocols or successful production migration.
