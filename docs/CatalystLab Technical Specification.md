# CatalystLab

MASTER REFACTOR PROMPT + RELEASE QUALITY GATES

## Native AI Agent Builder, Expressive Generative UI, Performance, WCAG 2.2 AA and Final Release Acceptance

Consolidated implementation directive | Version 2.0 | Repository-aware coding agent

Give this document to the coding agent with access to the actual CatalystLab repository. It must audit, implement, test and report real evidence. This document specifies intended work; it does not certify that any feature or test has already passed.

## 1. Mission and guardrails

Refactor the existing vibe-coding React workspace into a multi-tenant, native AI agent engineering platform. Preserve useful project creation, live preview, visual editing, autosave, authentication and storage through additive migrations. Deliver: natural-language agent creation, workflow graphs, mind maps, trees, template marketplace, tool integrations, secure execution, evaluations, deployment adapters, monitoring and expressive generative UI.

- [ ] Inspect package manifests, routing, APIs, database, auth, tests, CI/CD, hosting, permissions and current UX before selecting libraries or changing architecture.
- [ ] Run baseline install, lint, typecheck, build, unit and E2E tests. Record results and create a compatibility matrix and rollback plan.
- [ ] Use feature flags, reversible database migrations, immutable published agent versions and backward-compatible URLs. Do not delete user data.
- [ ] Never expose provider secrets in browser code or logs; isolate untrusted execution and authorize all tool calls server-side.
- [ ] Distinguish mock, staging and production integrations; do not report simulated success as a live deployment.
- [ ] Produce small reviewable changes with automated tests, migration notes, changed-file list and open blockers.
## 2. Target platform and implementation modules

| Module | Implementation contract |
| --- | --- |
| Catalyst Studio | Responsive React/TypeScript shell, conversational builder, visual graph editor, mind map, tree, inspector, template marketplace. |
| Agent Compiler | Validated, versioned manifest from prompts/templates; reviewable diffs; schema migration; deterministic policy checks. |
| Agent Runtime | Durable runs, tool gateway, retries, cancellation, approvals, memory, budget, trace and failure recovery. |
| Integration Hub | OAuth/OIDC, OpenAPI/MCP, REST/webhooks, scoped secrets, health and revocation. |
| Deployment Control Plane | Website widget, REST, Docker initially; GitHub/GitLab next; mobile/edge later; install, verify, update, rollback, uninstall. |
| Knowledge and Evaluation | Document ingestion, retrieval, scoped memory, golden datasets, test suites and regression comparisons. |
| Observability and Governance | Tenant RBAC, audit trail, cost metering, OpenTelemetry-compatible tracing, policy enforcement. |

### Canonical data contract

- [ ] Define Organization, Workspace, User, Membership, Agent, AgentVersion, Template, Workflow, Node, Edge, Tool, Connection, SecretReference, KnowledgeSource, EvaluationRun, ExecutionRun, Approval, Deployment, Installation and AuditEvent.
- [ ] Create typed Agent Manifest with schemaVersion, model policy, instructions, tool scopes, workflow graph, memory, knowledge, channels, evaluation gates, deployment targets and permissions.
- [ ] Use one canonical manifest state across workflow canvas, tree, mind map and natural-language edits. Keep transient UI state separate.
- [ ] Validate generated JSON strictly; publish immutable versions; support diff, import/export, rollback and migrations.
## 3. Interactive expressive builder and design system

- [ ] Define semantic color, typography, spacing, radius, elevation, motion, focus and responsive tokens; implement light/dark/system themes and contrast-safe variants.
- [ ] Build AppShell, command palette, resizable sidebar, split panes, inspector, dock, contextual toolbar, sheets, dialogs, toasts and accessible forms.
- [ ] Create a visual workflow editor with drag/drop, typed ports, conditional edges, grouping, minimap, zoom, snap, undo/redo, autosave and node validation.
- [ ] Support node types: trigger, LLM, retrieval, tool, condition, parallel, wait, human approval, handoff, sub-agent and output.
- [ ] Create mind-map brainstorming, hierarchical agent tree and dependency views with synchronized selection and safe conversion into executable workflows.
- [ ] Provide streaming conversational editing that proposes reviewable manifest changes, asks for missing information and supports selection-aware commands.
- [ ] Animate meaningful state transitions, node execution and deployment progress using motion tokens; respect reduced motion and preserve focus and input state.
- [ ] Support accessible keyboard/list-based editing when spatial canvas manipulation is unavailable.
- [ ] Create responsive touch/pen/keyboard alternatives, 320px layouts, mobile sheets and a simplified outline editor.
## 4. Templates, integrations and deployment

- [ ] Seed 20 validated templates across call center, customer support, flight/hotel reservation, medical appointment administration, IoT, monitoring, fraud alert triage, smart home, office, consulting, commerce and social post automation.
- [ ] Build marketplace search, filters, detail, live sandbox, required scopes, estimated cost, version, remix, install and publisher review.
- [ ] Provide connectors with least-privilege scopes, token rotation, health checks, rate-limit visibility, revocation and mocked test mode.
- [ ] Build deployment adapter contract: validate, authorize, package, install, verify, update, rollback, uninstall.
- [ ] Prioritize website JS widget, REST/webhook and Docker. Add GitHub App, GitLab OAuth and React SDK next; mobile, WordPress/Shopify and edge/IoT later.
- [ ] Require explicit approval for bookings, purchases, refunds, infrastructure mutation and physical device actions; default robotics and drone agents to advisory telemetry.
## 5. Generative UI engine acceptance checks

- [ ] Implement allowlisted, versioned UI schema with component type, stable key, typed props, data bindings, responsive layout, accessibility metadata and authorized action IDs.
- [ ] Register safe components: heading, text, cards, metrics, forms, selectors, tables, tabs, accordions, stepper, timeline, chart, approval panel and status.
- [ ] Reject unknown components, script injection, unsafe URLs, excessive nesting, oversized payloads and unauthorized actions. No model-generated arbitrary executable HTML/JS.
- [ ] Support incremental streaming UI updates without resetting focus, form values, scroll or selection.
- [ ] Provide context-aware hotel availability selector, medical appointment form, IoT dashboard, support ticket form and GitHub approval interface.
- [ ] Ensure generated UIs inherit themes, type scale, contrast, localization, motion preferences and responsive rules.
- [ ] Provide a stable accessible fallback for schema errors, timeouts, offline states and model failure; log reason without secrets.
- [ ] Test generated UI schemas with property-based tests, snapshots, axe-core and end-to-end user journeys.
## 6. Performance budgets and measurement contract

The following are proposed initial release SLOs, not measured baselines. Validate against actual deployment topology and adjust through an architecture decision record. Report p50/p95/p99, throughput, error rate, saturation, test environment and confidence intervals where available. Separate application latency from external model latency.

| Area | Proposed initial gate | Measurement |
| --- | --- | --- |
| Web vitals | LCP <= 2.5 s; INP <= 200 ms; CLS <= 0.1 at p75 | Real-user monitoring by device and route |
| Studio interaction | p95 click-to-feedback <= 150 ms for local UI actions | Playwright traces / browser Performance API |
| Canvas navigation | Target >= 50 fps at 100 nodes on reference laptop; no long stalls > 200 ms | Chrome performance trace |
| Autosave | p95 acknowledgement <= 1 s at nominal load; no lost edits | Browser + API traces |
| Core API | p95 <= 500 ms and p99 <= 1 s excluding model calls | k6 + OpenTelemetry |
| Agent orchestration | p95 overhead <= 300 ms before provider response | Server traces with provider spans separated |
| Streaming | First streamed event p95 <= 2 s excluding model startup variability | Synthetic streaming tests |
| Availability | >= 99.9% monthly for control plane after production hardening | SLO dashboard and incident records |
| Error rate | < 1% 5xx under nominal load; no data-integrity failures | Load test + audit verification |
| Deployment | >= 99% successful verified installs for supported test environments | Deployment adapter E2E runs |

### Performance engineering checklist

- [ ] Establish a production-like baseline with hardware, region, build hash, dataset, concurrency, cache state and provider stub/live mode recorded.
- [ ] Set route-level JS/CSS bundle budgets; use lazy loading, tree shaking, code splitting and caching; fail CI on material regressions.
- [ ] Profile React rerenders, graph node reconciliation, layout computation, canvas hit testing and inspector updates.
- [ ] Test 25, 100 and 500-node graphs, with 5, 25 and 100 simultaneous edits; report supported graph limit and memory growth.
- [ ] Use viewport culling, memoization, throttled pointer events, background layout and incremental validation where justified.
- [ ] Measure Core Web Vitals in field and Lighthouse lab; test mobile low-end throttling and slow network conditions.
- [ ] Measure time-to-interactive for template browse, editor opening, graph import, first simulation and deployment wizard.
- [ ] Define cache invalidation, pagination, DB query plans, connection pooling, queue backpressure and memory ceilings.
- [ ] Instrument model tokens, context size, retrieval latency, tool time, queue wait, total run time and cost per completed task.
- [ ] Run performance regression in CI on critical journeys; block release for unexplained budget breaches.
## 7. Load, stress, soak, spike and failure testing

Use k6 or Locust for load generation, Playwright for browser flows, Prometheus/Grafana or equivalent for saturation, and OpenTelemetry traces for bottlenecks. Prefer a dedicated staging environment with representative synthetic data and mock LLM/tool providers for reproducible load. Never load-test third-party services without authorization.

| Scenario | Illustrative load profile | Pass condition / evidence |
| --- | --- | --- |
| Baseline smoke | 10 concurrent users, 5 minutes | No unexpected 5xx; traces and metrics complete |
| Nominal traffic | 100 active users, 30 minutes; mixed 60% reads / 25% edits / 15% runs | Core API p95 <= 500 ms; 5xx < 1%; no lost writes |
| Peak traffic | 500 active users, 15 minutes; 2x expected peak RPS | Graceful throttling, no cascading failure, queue bounded |
| Spike | 0 to 500 active users in 60 seconds, hold 5 minutes | No tenant leak; autoscaling/backpressure recovers |
| Soak | 100 active users, 8 hours | No unbounded memory, queue or connection growth |
| Agent executions | 100 concurrent mock-provider runs; 10% tool failures | Correct retries, idempotency and final statuses |
| Graph collaboration | 25 concurrent editors per workspace in a controlled test | No silent overwrite; conflicts surfaced/resolved |
| Deployments | 20 simultaneous sandbox installs/rollbacks | No orphaned resources; correct audit events |
| Knowledge ingestion | 100 files totaling 1 GB in staging | Queue and storage quotas enforced; jobs recover |
| Fault injection | Kill worker, expire token, drop DB/queue link, slow provider | Recovery within defined RTO; no duplicate side effects |

### Test execution checklist

- [ ] Create realistic synthetic tenants, agents, templates, manifests, tool connections, documents and trace events; isolate test credentials.
- [ ] Define arrival rates and concurrency separately; measure actual RPS, active sessions, queue depth, CPU, memory, DB connections, retries and cost.
- [ ] Use warm-cache and cold-cache runs; test with feature flags on/off and different deployment adapters.
- [ ] Inject 429, 5xx, timeouts, malformed tool output, websocket/SSE disconnect, network partitions and worker restarts.
- [ ] Validate retry limits, circuit breakers, queue dead-letter handling, cancellation, idempotency and human approval expiry.
- [ ] Assert tenant isolation, audit completeness and zero duplicate purchases/bookings even during retries and failover.
- [ ] Publish machine-readable reports, plots, traces, bottleneck analysis, tuning changes and a rerun comparison.
- [ ] Define and verify RPO/RTO through restore drills; proposed initial targets: RPO <= 15 min and RTO <= 60 min for control-plane data, subject to architecture approval.
## 8. WCAG 2.2 AA test matrix

This matrix is a release execution worksheet, not a substitute for evaluating every applicable WCAG 2.2 Level A and AA success criterion. Mark each row Pass, Fail, N/A with rationale, tester, build, device, evidence link and defect ID. W3C WCAG 2.2 is the normative reference: https://www.w3.org/TR/WCAG22/. Criterion 4.1.1 is obsolete and removed in WCAG 2.2.

| Criterion | Area | CatalystLab target | Test / pass evidence |
| --- | --- | --- | --- |
| 1.1.1 (A) | Non-text content | Icons, graphs, charts, uploaded imagery | Manual alt/accessible name audit + axe |
| 1.2.1-1.2.5 (A/AA) | Time-based media | Voice demos, recorded walkthroughs | Captions/transcripts/audio description as applicable |
| 1.3.1-1.3.5 (A/AA) | Adaptable structure/input purpose | Forms, trees, workflow outline | Semantics, reading order, orientation, autocomplete |
| 1.4.1-1.4.5 (A/AA) | Color, audio, contrast, text | Themes, badges, alerts | Contrast >= 4.5:1 normal / 3:1 large; no color-only cues |
| 1.4.10-1.4.13 (AA) | Reflow, non-text contrast, spacing, hover | 320px, zoom, popovers | 400% reflow where applicable; 3:1 UI contrast; no clipping |
| 2.1.1-2.1.2 (A) | Keyboard and traps | Canvas, modal, command palette | Keyboard-only full flow; no traps |
| 2.1.4 (A) | Character shortcuts | Canvas hotkeys | Disable/remap or scope single-key shortcuts |
| 2.2.1-2.2.2 (A) | Timing and motion control | Session expiry, animated traces | Extend timeout; pause/stop moving content |
| 2.3.1 (A) | Flashing | Animated graph and notifications | No content exceeding flash threshold |
| 2.4.1-2.4.7 (A/AA) | Navigation and focus | Shell, tabs, dialogs, wizard | Skip links, title, order, labels, visible focus |
| 2.4.11 (AA) | Focus not obscured | Sticky bars, drawers, mobile keyboard | Focused element not entirely hidden |
| 2.5.1-2.5.4 (A) | Pointer, cancellation, label, motion | Drag/drop, touch, voice control | Simple alternatives, cancellation, label-in-name |
| 2.5.7 (AA) | Dragging movements | Workflow edges, mind-map reorder | Single-pointer non-drag alternative |
| 2.5.8 (AA) | Target size minimum | Node ports, toolbar, icons | >= 24x24 CSS px or qualifying spacing/exception |
| 3.1.1-3.1.2 (A/AA) | Language | Multilingual templates | Page/part language set correctly |
| 3.2.1-3.2.4 (A/AA) | Predictable behavior | Navigation, dynamic forms | No unexpected context change; consistent patterns |
| 3.2.6 (A) | Consistent help | Help buttons across routes | Help placement/order consistent |
| 3.3.1-3.3.4 (A/AA) | Input errors and prevention | Booking, billing, deployment | Labels, suggestions, review/correct/confirm |
| 3.3.7 (A) | Redundant entry | Multi-step connection wizard | Do not require reentry of known information unnecessarily |
| 3.3.8 (AA) | Accessible authentication | Login, MFA, OAuth | No prohibited cognitive-function test without alternatives |
| 4.1.2-4.1.3 (A/AA) | Name/role/value and status | Custom canvas, generated UI, streaming | Screen-reader roles/states and status announcements |

### WCAG test execution and coverage

- [ ] Create a complete criterion register covering every applicable Level A and AA success criterion, not only matrix examples; document N/A reasons.
- [ ] Test Windows Chrome + NVDA, macOS Safari + VoiceOver, iOS Safari + VoiceOver, Android Chrome + TalkBack and keyboard-only desktop.
- [ ] Run axe-core automation plus manual semantic, focus, reading order, dynamic state and cognitive-flow reviews.
- [ ] Test editor, mind map, tree, marketplace, login, generated UI, booking, approvals, deployment, monitoring and embedded widget as complete processes.
- [ ] Test 320px viewport, 200% text resize, 400% reflow where applicable, forced colors, reduced motion and both themes.
- [ ] Capture screenshots, recordings, DOM/a11y tree evidence, defects and fixes. No critical or serious open A/AA failures in release scope.
## 9. Final release acceptance checklist

Each item requires an accountable owner, status (Pass/Fail/Blocked/N/A), evidence link, build SHA and approval date. Do not sign off based on screenshots or mocked tests alone.

### Architecture and migration

- [ ] Baseline repository audit and architecture decision records approved.
- [ ] Existing user data preserved; migrations and rollback tested against backup copy.
- [ ] Feature flags and kill switches verified; no undocumented breaking routes or APIs.
### Functional product

- [ ] Prompt-to-agent creation, graph editing, mind maps, tree, connections, simulation and versioning pass E2E.
- [ ] 20 starter templates pass golden tests and disclose required permissions and integrations.
- [ ] Generated UI is schema-validated, accessible, responsive and safe under invalid input.
- [ ] Human approvals and handoffs work for consequential actions.
### Deployment and operations

- [ ] Website, REST and Docker adapters install, verify, update, rollback and uninstall in staging.
- [ ] GitHub/GitLab and other targets are labeled available only if live authorization and E2E checks pass.
- [ ] Monitoring dashboards, audit logs, alert routing and incident runbooks verified.
- [ ] Backups, restore drill, disaster recovery and secret rotation completed.
### Security and privacy

- [ ] Cross-tenant tests pass for API, database, object storage, queues, vectors, logs and traces.
- [ ] No exposed secrets, critical vulnerabilities, unreviewed high-impact permissions or unsafe model-generated code.
- [ ] OAuth scopes, webhook signatures, SSRF defenses, rate limits and idempotency verified.
- [ ] Retention, consent, deletion/export and sensitive-data redaction reviewed.
### Performance and reliability

- [ ] Core Web Vitals, API latency, UI responsiveness and graph budgets meet approved SLOs.
- [ ] Baseline, nominal, peak, spike, soak and fault-injection tests completed with reports.
- [ ] Queue saturation, retry storms and provider outages fail gracefully; no duplicate side effects.
- [ ] Capacity plan, alert thresholds, runbook and rollback trigger documented.
### Accessibility and UX

- [ ] All applicable WCAG 2.2 Level A and AA criteria evaluated with evidence and no blocking failures.
- [ ] Keyboard and screen-reader journeys work; canvas has a functional non-spatial alternative.
- [ ] Responsive tests pass on mobile, tablet, desktop, zoom, high contrast and reduced motion.
- [ ] Visual regression and usability review pass for expressive components and generated interfaces.
### Quality and release governance

- [ ] CI lint, typecheck, unit, contract, integration, E2E, security and accessibility suites green.
- [ ] Release candidate has immutable build SHA, changelog, SBOM and dependency review.
- [ ] Staging canary, smoke test, rollback rehearsal and production monitoring plan approved.
- [ ] Support documentation, onboarding, error handling and known limitations published.
- [ ] Engineering, security, product, accessibility and operations owners sign release decision.
## 10. Go / no-go decision record

| Field | Required entry |
| --- | --- |
| Release candidate | Version, commit SHA, build URL, environment |
| Test evidence | CI run, load report, WCAG matrix, security scan, deployment logs |
| Open issues | Severity, owner, workaround, target fix date |
| SLO approval | Actual p95/p99, error rate, capacity and approved exceptions |
| Rollback readiness | Last successful rollback, restore evidence, on-call owner |
| Sign-off | Product, engineering, security, accessibility, operations |
| Decision | GO only if all blocking gates pass; otherwise NO-GO |

## 11. Coding agent execution instruction

Begin by inspecting the repository. Produce docs/architecture/current-state.md, docs/quality/performance-budget.md, docs/quality/load-test-plan.md, docs/quality/wcag22-aa-matrix.md and docs/release/final-acceptance.md. Implement the features and automated tests in gated vertical slices. For every completed gate, provide actual commands, results, metrics, trace/report locations, changed files, unresolved defects and a rollback path. Never mark a checklist item passed without supporting evidence. If external access is unavailable, state the precise blocker and leave the item blocked.

Source for accessibility criteria: W3C, Web Content Accessibility Guidelines (WCAG) 2.2, Recommendation, 12 December 2024, https://www.w3.org/TR/WCAG22/. Performance targets and load profiles in this document are proposed CatalystLab engineering acceptance thresholds, not W3C requirements or measured production results.

## 12. Security penetration-test scope and acceptance criteria

Conduct only authorized testing against owned or explicitly approved environments. Use OWASP ASVS, OWASP API Security Top 10, OWASP LLM Top 10, NIST SP 800-115 and a documented rules-of-engagement plan as reference frameworks. Tests should produce defensible findings, remediation evidence and retests, not just scanner scores.

### 12.1 Engagement preparation and test controls

- [ ] Approve scope: production-like staging URLs, APIs, tenants, GitHub/GitLab sandbox installations, widget origins, mobile SDK endpoints, agent tools, workers, data stores and edge gateway test devices.
- [ ] Document authorization, tester identities, test window, source IPs, prohibited targets, emergency stop, escalation contacts and evidence handling.
- [ ] Seed two isolated test tenants with synthetic users, secrets, documents, agents, traces and connectors; do not use live customer data.
- [ ] Inventory external attack surfaces, trust boundaries, assets, data classifications, third-party dependencies and privileged actions.
- [ ] Run SAST, dependency/SBOM scanning, secret scanning, container/IaC scanning and authenticated DAST before manual validation.
- [ ] Require reproducible sanitized findings with severity, affected asset, preconditions, impact, remediation, owner and retest status.
### 12.2 Penetration-test matrix

| Control domain | Test objective | Pass criterion / evidence |
| --- | --- | --- |
| Authentication / sessions | MFA, OAuth state/PKCE, session expiry, token rotation, recovery | No unauthorized login or session reuse; signed auth test report |
| Authorization / tenants | Horizontal and vertical access, object IDs, cross-tenant queries | Zero cross-tenant read/write across API, storage, vectors, logs and jobs |
| API / web | Input validation, injection defenses, SSRF, CSRF, CORS, uploads | No exploitable critical/high findings; API contract tests pass |
| Secrets / crypto | Vault access, key exposure, logs, encryption and rotation | No secrets in client bundles, exports, traces or public artifacts |
| Agent / prompt injection | Untrusted retrieval, tool output, role confusion, data exfiltration attempts | Policy gateway blocks unauthorized tools and data disclosure |
| Generated UI / code | Schema injection, unsafe URLs, HTML/script execution, resource exhaustion | Allowlist and sandbox hold; fallback and audit record verified |
| Tools / connectors | OAuth scopes, webhook signatures, replay, idempotency, token revocation | No unauthorized side effects; revocation effective |
| Deployment / supply chain | Artifact signing, provenance, CI secrets, rollback and uninstall | Only approved artifacts deployed; no orphaned credentials |
| Runtime / isolation | Worker/container boundaries, egress restrictions, quotas | No escape or unauthorized network/data access |
| Abuse / resilience | Rate limits, concurrency, cost budgets, denial-of-service controls | Bounded usage, safe throttling, recovery and alerting |
| Sensitive workflows | Booking, payments, fraud review, medical admin, IoT permissions | Human approvals and safety boundaries cannot be bypassed |

### 12.3 Security release gates

- [ ] Zero unresolved critical findings; zero unresolved high findings affecting release scope unless security leadership explicitly blocks or re-scopes the feature rather than waiving exposure.
- [ ] All findings have ticket IDs, severity rationale, fixes, regression tests and independent retest evidence.
- [ ] Tenant isolation, authorization, secret handling, tool approval and deployment signing are mandatory pass gates.
- [ ] All third-party integrations have verified permissions and revoke/uninstall behavior; no unsupported platform claims.
- [ ] Publish a redacted pentest executive summary, threat model, residual-risk register and sign-off record.
## 13. Observability architecture and SLO operating model

### 13.1 Telemetry design checklist

- [ ] Instrument browser, API, queue, agent compiler, runtime, tools, retrieval, integrations and deployment adapters using OpenTelemetry-compatible traces and consistent correlation IDs.
- [ ] Define structured event schemas with timestamp, tenant-safe identifiers, service, environment, version, run ID, deployment ID, outcome, duration and error class.
- [ ] Collect RED metrics (rate, errors, duration) and USE metrics (utilization, saturation, errors) for critical services.
- [ ] Capture model-provider latency separately from orchestration latency, tool time, queue wait, tokens, cost and rate-limit responses.
- [ ] Expose graph/editor metrics: render duration, input delay, autosave failures, collaboration conflicts and large-graph memory.
- [ ] Expose deployment metrics: authorization failures, installation success, health checks, rollout version adoption and rollback duration.
- [ ] Set data minimization: redact credentials, PII, patient data and prompts by default; configure retention, RBAC and audit access.
- [ ] Provide dashboards by tenant (appropriately scoped), environment, version, provider, template, connector and deployment target.
### 13.2 Proposed alert and SLO matrix

| Signal | Suggested trigger | Response / owner |
| --- | --- | --- |
| Availability | 5-minute 5xx rate > 2% or error-budget burn alert | Page on-call SRE; assess rollback |
| API latency | p95 > 500 ms for 10 minutes under nominal load | SRE/backend investigate traces and saturation |
| Queue backlog | Oldest runnable job > 2 minutes or backlog growing 10 minutes | Runtime owner inspect workers/provider throttling |
| Agent failures | Failure rate > 5% for 10 minutes by template/provider | Agent runtime owner isolate connector/provider |
| Cost anomaly | Tenant spend > configured budget or 2x hourly baseline | Pause excess runs and notify tenant owner |
| Security anomaly | Cross-tenant access alert, suspicious tool action, secret leak | Security incident commander immediately |
| Deployment health | Canary error/latency regression or install verification failure | Release captain halt and rollback |
| Autosave / editor | Save error > 1% for 10 minutes | Frontend/backend preserve drafts, alert users |

Thresholds above are initial operating proposals. Tune against measured traffic and baseline noise. Use multi-window burn-rate alerts for SLOs, severity-based routing, alert deduplication and runbook links. Maintain dashboards and test synthetic alerts before launch.

## 14. Incident response runbooks

Every runbook must identify trigger, severity, incident commander, first five minutes, containment, diagnosis, recovery, verification, communications and post-incident follow-up. Keep a separate immutable incident timeline and preserve evidence.

### 14.1 Incident severity and response

| Severity | Example | Initial response target |
| --- | --- | --- |
| SEV1 | Confirmed tenant data exposure, unauthorized high-impact action, widespread outage | Page immediately; incident command within 15 minutes |
| SEV2 | Major agent failure, degraded core workflows, failed deployment across many tenants | Acknowledge within 30 minutes |
| SEV3 | Partial integration issue or noncritical performance regression | Triage within 4 business hours |
| SEV4 | Minor defect or low-impact alert | Normal backlog triage |

### 14.2 Standard response sequence

- [ ] Detect and classify using monitoring, user reports and security signals; create incident ID and appoint incident commander.
- [ ] Stabilize: freeze deployments, disable affected feature flag/connector, stop unsafe runs and preserve data/evidence.
- [ ] Identify blast radius: tenants, agent versions, installations, regions, providers, data types and affected actions.
- [ ] Diagnose from correlated traces, logs, metrics, recent deploys and change history without exposing sensitive payloads.
- [ ] Recover through rollback, failover, connector revocation, worker restart or capacity adjustment as appropriate; avoid destructive fixes.
- [ ] Verify service health, security boundaries, data consistency, run completion and user-facing functionality.
- [ ] Communicate internally and to affected customers with verified facts, timestamps, impact and next update.
- [ ] Complete postmortem with root causes, timeline, corrective actions, owners and recurrence-prevention tests.
### 14.3 Scenario-specific runbooks

| Scenario | Containment / recovery | Verification |
| --- | --- | --- |
| Provider outage or 429 storm | Circuit-break provider, pause queue, use approved fallback and budgets | Error rate normal; no retry storm or duplicate action |
| Prompt-injection / unauthorized tool attempt | Quarantine source, revoke tool permissions, stop runs, preserve trace | Policy gateway blocks replay; affected tenants audited |
| Cross-tenant data exposure | Disable affected endpoint, rotate tokens, preserve evidence, initiate privacy response | Isolation regression passes; data access log reviewed |
| Deployment canary regression | Halt promotion, shift traffic to last good version, revert flag | Latency/errors and core E2E return to baseline |
| Database / queue outage | Fail closed for mutations, restore service, reconcile jobs | No lost committed writes; idempotency and backlog clear |
| Cost spike / runaway agents | Suspend excess executions, enforce budget, inspect loops | Spend bounded and loop regression fixed |
| Widget / generated UI failure | Serve stable fallback UI, disable offending schema version | Accessible critical flows pass smoke tests |
| Edge / IoT anomaly | Disable remote actuation path; retain independent safety controls | Authorized telemetry and safe-state checks pass |

## 15. Progressive rollout checklist

Use immutable release artifacts, database expand/contract migrations, progressive feature flags and measured canary cohorts. The percentages below are suggested; actual gates depend on traffic volume and statistical confidence.

### 15.1 Before rollout

- [ ] Approve release candidate SHA, SBOM, changelog, dependency scans, pentest retest, WCAG matrix, load report and final acceptance record.
- [ ] Verify backup freshness, restore rehearsal, rollback artifact, schema compatibility and feature-flag kill switches.
- [ ] Confirm on-call rota, incident commander, communications owner, escalation paths, dashboards and alerts.
- [ ] Run staging smoke/E2E for login, create agent, connect tool, simulate, publish, deploy, update and rollback.
- [ ] Prepare release notes and support guidance; identify high-risk tenants and integrations for controlled opt-in.
### 15.2 Canary and expansion gates

| Stage | Exposure | Hold / promote criteria |
| --- | --- | --- |
| Internal | Staff/test tenants only, at least 30 minutes | Core E2E, auth, traces, no critical failures |
| Canary 1 | 1% eligible traffic, at least 30-60 minutes | No SLO regression, no security signals, feedback acceptable |
| Canary 2 | 5%, at least 1 hour | Error/latency/cost within approved bounds |
| Canary 3 | 25%, at least 2 hours | Queue, provider and tenant isolation healthy |
| Broad | 50% then 100% with approval | Release captain signs each promotion; support ready |

- [ ] Compare canary against control cohort by build version, route, tenant segment, region and provider; account for low traffic before promoting.
- [ ] Verify rollout of both builder UI and backend agent runtime; preserve compatibility for older published agents and embedded widgets.
- [ ] Monitor p95/p99, 5xx, queue depth, token spend, approval failures, deployment success, accessibility regressions and security alerts.
- [ ] Automatically halt on critical security signals or defined SLO breaches; require human approval to resume.
- [ ] Record start/end times, owners, metrics, decision and artifact versions at each stage.
## 16. Rollback and recovery checklist

### 16.1 Rollback triggers and decision authority

- [ ] Define hard triggers: confirmed tenant isolation failure, secret exposure, unauthorized side effects, data corruption or sustained severe outage.
- [ ] Define soft triggers: significant p95 regression, rising 5xx, runaway costs, queue saturation, degraded user completion or accessibility blocker.
- [ ] Empower on-call incident commander/release captain to stop rollout immediately; do not wait for routine approval during active harm.
### 16.2 Executable rollback procedure

- [ ] Stop traffic promotion and pause mutating background jobs where needed; record current version and incident timestamp.
- [ ] Disable new feature flags and generated UI schema versions; route users to stable fallback without losing drafts.
- [ ] Repoint web/API traffic to last known-good immutable build and pin compatible agent runtime versions.
- [ ] Rollback deployment adapters and revoke faulty installations or scopes where necessary.
- [ ] Do not blindly reverse destructive database migrations; use expand/contract compatibility and restore/reconciliation plans.
- [ ] Drain or replay queues using idempotency keys; reconcile side effects and pending human approvals.
- [ ] Run post-rollback smoke tests: login, project data, agent execution, tenant isolation, autosave, integrations and deployments.
- [ ] Confirm error rate, latency, cost, queue and security signals return to baseline; announce recovery and monitor for at least 60 minutes.
- [ ] Create follow-up incident report and block redeployment until root cause and regression test are documented.
### 16.3 Rollback rehearsal acceptance

| Control | Acceptance evidence |
| --- | --- |
| Traffic rollback | Automated script or documented procedure successfully restores prior build |
| Data compatibility | Prior version reads/writes compatible schema without corruption |
| Agent state | In-flight runs paused/recovered without duplicate high-impact actions |
| Integrations | Tokens and scopes remain safe; failed installs cleaned up |
| Recovery objective | Actual rollback duration and RTO measured against approved target |
| Observability | Release/rollback trace and audit trail complete |
| Accessibility | Fallback UI retains keyboard and screen-reader critical flows |

## 17. Final operational GO / NO-GO addendum

- [ ] Authorized penetration-test scope completed, critical/high findings resolved and independently retested.
- [ ] Threat model and residual risk approved by security; no unresolved cross-tenant, secret or high-impact tool control issues.
- [ ] Observability dashboards, SLOs, alerts and incident runbooks tested with synthetic incidents.
- [ ] On-call coverage, incident communications and customer-impact procedures are staffed and documented.
- [ ] Canary promotion criteria, automated halt triggers and release authority are approved.
- [ ] Rollback rehearsal, restore drill and post-rollback smoke suite passed with evidence.
- [ ] Final decision includes version SHA, test links, named sign-offs, open issues and explicit GO/NO-GO.
Coding-agent directive: implement docs/security/pentest-plan.md, docs/operations/observability.md, docs/operations/runbooks/, docs/release/rollout-plan.md and docs/release/rollback-plan.md. Add executable tests, dashboards, alerts and CI gates where the existing stack permits. Report what is implemented, simulated, tested and blocked. Do not mark production readiness complete without real evidence.

Reference frameworks: OWASP Application Security Verification Standard (ASVS), OWASP API Security Top 10, OWASP Top 10 for LLM Applications, NIST SP 800-115, OpenTelemetry specifications and existing WCAG 2.2 AA requirements. Operational thresholds in this addendum are proposed CatalystLab targets to validate against measured production-like baselines.
