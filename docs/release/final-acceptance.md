# Final acceptance register (spec §9, §12.3, §17, plus §10 decision table)

One row per checkbox in spec §9 (28), §12.3 (5) and §17 (7). Every status starts as `Not run`, except gates a coding agent cannot pass alone (roadmap), which are `Blocked` with the reason in Evidence. A row may become `Pass` only with evidence, a build SHA and a date — `npm run check:acceptance` refuses unsupported passes. Simulated Plan 01 runs do not satisfy rows about live integrations, staging or assistive-technology testing.

| ID | Requirement | Status | Owner | Evidence | Build SHA | Date |
| --- | --- | --- | --- | --- | --- | --- |
| FA-01 | §9 Architecture and migration: Baseline repository audit and architecture decision records approved. | Not run | engineering |  |  |  |
| FA-02 | §9 Architecture and migration: Existing user data preserved; migrations and rollback tested against backup copy. | Blocked | engineering | Restore drill against a real backup needs a hosted backup; no hosted environment exists yet |  |  |
| FA-03 | §9 Architecture and migration: Feature flags and kill switches verified; no undocumented breaking routes or APIs. | Pass | engineering | Rollback rehearsal over persistent PGlite data (flag on creates agent, flag off returns 404 for agents API while /lab shell serves, flag on restores agent unchanged; 3011 ms) recorded in coverage/studio-browser/report.json; verify:deploy passed with AGENT_STUDIO_ENABLED unset. Local simulated rehearsal, not staging. | a4524e0 | 2026-12-30 |
| FA-04 | §9 Functional product: Prompt-to-agent creation, graph editing, mind maps, tree, connections, simulation and versioning pass E2E. | Pass | product | Browser E2E journey executed in CI frontend-browser job via scripts/studio-browser-checks.ts (pointer, keyboard-only, forced-colors under reduced motion): create hotel-booking, edit label, publish, run, approve, succeeded, exactly one hotel.book row; screenshots and report in the frontend-browser-audit artifact. Plan 02 adds direct canvas drag/port editing, tree/dependency/mind-map views, command palette and themes, exercised by the pointer and keyboard-only journeys in the same script. Plan 03 implements prompt-to-agent creation: a deterministic compiler (template matching over the code registry, labelled `provider: 'deterministic'`, no live model) turns a prompt into a validated draft via `POST /api/agents/compile` (proposals only, no server writes) and turns conversational prompts into reviewable `ManifestOp` proposals applied through the normal draft dispatch; the extended journey adds prompt-create and approval-splice legs in all three variants. CI frontend-browser job executed the extended journey green on build 492601d (pointer, keyboard-only, forced-colors variants), including the prompt-create leg (prompt → preview → create → editor) and the conversational approval-splice leg (proposal reviewed, applied via draft dispatch, Approval step visible in outline), ahead of the template → edit → publish → simulate → approve main journey. | 492601d | 2026-12-31 |
| FA-05 | §9 Functional product: 20 starter templates pass golden tests and disclose required permissions and integrations. | Not run | product |  |  |  |
| FA-06 | §9 Functional product: Generated UI is schema-validated, accessible, responsive and safe under invalid input. | Not run | product |  |  |  |
| FA-07 | §9 Functional product: Human approvals and handoffs work for consequential actions. | Not run | product |  |  |  |
| FA-08 | §9 Deployment and operations: Website, REST and Docker adapters install, verify, update, rollback and uninstall in staging. | Blocked | operations | No hosted staging environment or API host is recorded; deployment adapters are Plan 08 |  |  |
| FA-09 | §9 Deployment and operations: GitHub/GitLab and other targets are labeled available only if live authorization and E2E checks pass. | Not run | operations |  |  |  |
| FA-10 | §9 Deployment and operations: Monitoring dashboards, audit logs, alert routing and incident runbooks verified. | Not run | operations |  |  |  |
| FA-11 | §9 Deployment and operations: Backups, restore drill, disaster recovery and secret rotation completed. | Blocked | operations | Restore drill against a real backup needs a hosted backup; no hosted environment exists yet |  |  |
| FA-12 | §9 Security and privacy: Cross-tenant tests pass for API, database, object storage, queues, vectors, logs and traces. | Not run | security |  |  |  |
| FA-13 | §9 Security and privacy: No exposed secrets, critical vulnerabilities, unreviewed high-impact permissions or unsafe model-generated code. | Not run | security |  |  |  |
| FA-14 | §9 Security and privacy: OAuth scopes, webhook signatures, SSRF defenses, rate limits and idempotency verified. | Not run | security |  |  |  |
| FA-15 | §9 Security and privacy: Retention, consent, deletion/export and sensitive-data redaction reviewed. | Not run | security |  |  |  |
| FA-16 | §9 Performance and reliability: Core Web Vitals, API latency, UI responsiveness and graph budgets meet approved SLOs. | Not run | engineering |  |  |  |
| FA-17 | §9 Performance and reliability: Baseline, nominal, peak, spike, soak and fault-injection tests completed with reports. | Not run | engineering |  |  |  |
| FA-18 | §9 Performance and reliability: Queue saturation, retry storms and provider outages fail gracefully; no duplicate side effects. | Not run | engineering |  |  |  |
| FA-19 | §9 Performance and reliability: Capacity plan, alert thresholds, runbook and rollback trigger documented. | Not run | operations |  |  |  |
| FA-20 | §9 Accessibility and UX: All applicable WCAG 2.2 Level A and AA criteria evaluated with evidence and no blocking failures. | Not run | accessibility |  |  |  |
| FA-21 | §9 Accessibility and UX: Keyboard and screen-reader journeys work; canvas has a functional non-spatial alternative. | Blocked | accessibility | Keyboard-only browser journey executed in CI (scripts/studio-browser-checks.ts); screen-reader journeys still require assistive-technology testing, which has not been performed. The studio outline editor is the non-spatial alternative to the graph (Task 13). Plan 02 adds keyboard paths for every canvas action (Alt+arrow node move, port-button connect mode, view switcher, command palette), exercised by the keyboard-only journey; screen-reader journeys still require assistive-technology testing. |  |  |
| FA-22 | §9 Accessibility and UX: Responsive tests pass on mobile, tablet, desktop, zoom, high contrast and reduced motion. | Blocked | accessibility | studio-list and studio-editor states executed in CI at 1440/768/390/320 widths (scripts/frontend-browser-audit.mjs, axe gates) and reduced-motion plus forced-colors journeys executed (scripts/studio-browser-checks.ts). Plan 02 themes (light/dark/system via token remapping) are exercised in the studio browser journey in both effective themes; zoom testing remains outstanding. |  |  |
| FA-23 | §9 Accessibility and UX: Visual regression and usability review pass for expressive components and generated interfaces. | Not run | accessibility |  |  |  |
| FA-24 | §9 Quality and release governance: CI lint, typecheck, unit, contract, integration, E2E, security and accessibility suites green. | Not run | engineering |  |  |  |
| FA-25 | §9 Quality and release governance: Release candidate has immutable build SHA, changelog, SBOM and dependency review. | Not run | engineering |  |  |  |
| FA-26 | §9 Quality and release governance: Staging canary, smoke test, rollback rehearsal and production monitoring plan approved. | Blocked | operations | Canary traffic needs a hosted staging environment; no hosted environment exists yet |  |  |
| FA-27 | §9 Quality and release governance: Support documentation, onboarding, error handling and known limitations published. | Not run | product |  |  |  |
| FA-28 | §9 Quality and release governance: Engineering, security, product, accessibility and operations owners sign release decision. | Blocked | product | Named sign-offs by product, engineering, security, accessibility and operations owners are required |  |  |
| FA-29 | §12.3 Security release gates: Zero unresolved critical findings; zero unresolved high findings affecting release scope unless security leadership explicitly blocks or re-scopes the feature rather than waiving exposure. | Blocked | security | Independent penetration test has not been commissioned; authorized scope and tester required |  |  |
| FA-30 | §12.3 Security release gates: All findings have ticket IDs, severity rationale, fixes, regression tests and independent retest evidence. | Blocked | security | Independent penetration test has not been commissioned; no findings or retest evidence exist yet |  |  |
| FA-31 | §12.3 Security release gates: Tenant isolation, authorization, secret handling, tool approval and deployment signing are mandatory pass gates. | Not run | security |  |  |  |
| FA-32 | §12.3 Security release gates: All third-party integrations have verified permissions and revoke/uninstall behavior; no unsupported platform claims. | Blocked | security | Provider registrations are not issued (docs/integrations.md); verified permissions cannot be shown yet |  |  |
| FA-33 | §12.3 Security release gates: Publish a redacted pentest executive summary, threat model, residual-risk register and sign-off record. | Blocked | security | Independent penetration test has not been commissioned; authorized scope and tester required |  |  |
| FA-34 | §17 Final operational GO/NO-GO: Authorized penetration-test scope completed, critical/high findings resolved and independently retested. | Blocked | security | Independent penetration test has not been commissioned; authorized scope and tester required |  |  |
| FA-35 | §17 Final operational GO/NO-GO: Threat model and residual risk approved by security; no unresolved cross-tenant, secret or high-impact tool control issues. | Blocked | security | Threat model approval requires a named security owner sign-off |  |  |
| FA-36 | §17 Final operational GO/NO-GO: Observability dashboards, SLOs, alerts and incident runbooks tested with synthetic incidents. | Not run | operations |  |  |  |
| FA-37 | §17 Final operational GO/NO-GO: On-call coverage, incident communications and customer-impact procedures are staffed and documented. | Blocked | operations | On-call staffing, incident commander and communications owner must be named by the owner |  |  |
| FA-38 | §17 Final operational GO/NO-GO: Canary promotion criteria, automated halt triggers and release authority are approved. | Blocked | operations | Canary approval requires a named release captain and a hosted staging environment |  |  |
| FA-39 | §17 Final operational GO/NO-GO: Rollback rehearsal, restore drill and post-rollback smoke suite passed with evidence. | Blocked | operations | Restore drill against a real backup needs a hosted backup; no hosted environment exists yet. Flag rollback rehearsed locally over persistent data on 2026-12-30 (see FA-03). |  |  |
| FA-40 | §17 Final operational GO/NO-GO: Final decision includes version SHA, test links, named sign-offs, open issues and explicit GO/NO-GO. | Blocked | product | Named sign-offs by product, engineering, security, accessibility and operations owners are required |  |  |

## §10 Go / no-go decision record

Current state: no release candidate exists, so the decision cannot be GO. Fields are
completed only from real release evidence.

| Field | Required entry |
| --- | --- |
| Release candidate |  |
| Test evidence |  |
| Open issues |  |
| SLO approval |  |
| Rollback readiness |  |
| Sign-off |  |
| Decision |  |
