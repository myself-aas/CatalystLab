# WCAG 2.2 AA criterion register

Source: [WCAG 2.2](https://www.w3.org/TR/WCAG22/), W3C Recommendation 12 December 2024. All 55 Level A (31) and Level AA (24) success criteria, listed once each. Criterion 4.1.1 (Parsing) is obsolete in WCAG 2.2 and is intentionally absent.

Status starts as `Not run` for every criterion. A row may become `Pass` only with evidence, build SHA and date (`npm run check:acceptance` enforces this). Sessions with NVDA, VoiceOver and TalkBack on real devices are a gate a coding agent cannot pass alone (roadmap): they stay `Not run`/`Blocked` in `docs/release/final-acceptance.md` until a person supplies that evidence; simulated or axe-only results must not be recorded as full Pass here where a criterion needs assistive-technology testing.

| ID | Requirement | Status | Owner | Evidence | Build SHA | Date |
| --- | --- | --- | --- | --- | --- | --- |
| 1.1.1 | Non-text Content (Level A) | Not run | accessibility |  |  |  |
| 1.2.1 | Audio-only and Video-only (Prerecorded) (Level A) | Not run | accessibility |  |  |  |
| 1.2.2 | Captions (Prerecorded) (Level A) | Not run | accessibility |  |  |  |
| 1.2.3 | Audio Description or Media Alternative (Prerecorded) (Level A) | Not run | accessibility |  |  |  |
| 1.2.4 | Captions (Live) (Level AA) | Not run | accessibility |  |  |  |
| 1.2.5 | Audio Description (Prerecorded) (Level AA) | Not run | accessibility |  |  |  |
| 1.3.1 | Info and Relationships (Level A) | Not run | accessibility |  |  |  |
| 1.3.2 | Meaningful Sequence (Level A) | Not run | accessibility |  |  |  |
| 1.3.3 | Sensory Characteristics (Level A) | Not run | accessibility |  |  |  |
| 1.3.4 | Orientation (Level AA) | Not run | accessibility |  |  |  |
| 1.3.5 | Identify Input Purpose (Level AA) | Not run | accessibility |  |  |  |
| 1.4.1 | Use of Color (Level A) | Not run | accessibility |  |  |  |
| 1.4.2 | Audio Control (Level A) | Not run | accessibility |  |  |  |
| 1.4.3 | Contrast (Minimum) (Level AA) | Not run | accessibility |  |  |  |
| 1.4.4 | Resize Text (Level AA) | Not run | accessibility |  |  |  |
| 1.4.5 | Images of Text (Level AA) | Not run | accessibility |  |  |  |
| 1.4.10 | Reflow (Level AA) | Not run | accessibility |  |  |  |
| 1.4.11 | Non-text Contrast (Level AA) | Not run | accessibility |  |  |  |
| 1.4.12 | Text Spacing (Level AA) | Not run | accessibility |  |  |  |
| 1.4.13 | Content on Hover or Focus (Level AA) | Not run | accessibility |  |  |  |
| 2.1.1 | Keyboard (Level A) | Not run | accessibility | Keyboard-only studio journey in CI (`scripts/studio-browser-checks.ts`): create, edit, canvas Alt+arrow move, port-button connect, view switching, palette, publish, run, approve (Plan 02). Plan 03 adds keyboard-operable prompt-create and conversation panels (labelled controls, focus returns to the invoking toggle) to the same journey. Full-criterion evaluation across all surfaces still owed. |  |  |
| 2.1.2 | No Keyboard Trap (Level A) | Not run | accessibility |  |  |  |
| 2.1.4 | Character Key Shortcuts (Level A) | Not run | accessibility |  |  |  |
| 2.2.1 | Timing Adjustable (Level A) | Not run | accessibility |  |  |  |
| 2.2.2 | Pause, Stop, Hide (Level A) | Not run | accessibility |  |  |  |
| 2.3.1 | Three Flashes or Below Threshold (Level A) | Not run | accessibility |  |  |  |
| 2.4.1 | Bypass Blocks (Level A) | Not run | accessibility |  |  |  |
| 2.4.2 | Page Titled (Level A) | Not run | accessibility |  |  |  |
| 2.4.3 | Focus Order (Level A) | Not run | accessibility |  |  |  |
| 2.4.4 | Link Purpose (In Context) (Level A) | Not run | accessibility |  |  |  |
| 2.4.5 | Multiple Ways (Level AA) | Not run | accessibility |  |  |  |
| 2.4.6 | Headings and Labels (Level AA) | Not run | accessibility |  |  |  |
| 2.4.7 | Focus Visible (Level AA) | Not run | accessibility |  |  |  |
| 2.4.11 | Focus Not Obscured (Minimum) (Level AA) | Not run | accessibility |  |  |  |
| 2.5.1 | Pointer Gestures (Level A) | Not run | accessibility |  |  |  |
| 2.5.2 | Pointer Cancellation (Level A) | Not run | accessibility |  |  |  |
| 2.5.3 | Label in Name (Level A) | Not run | accessibility |  |  |  |
| 2.5.4 | Motion Actuation (Level A) | Not run | accessibility |  |  |  |
| 2.5.7 | Dragging Movements (Level AA) | Not run | accessibility | Canvas node drag and port drag are single-pointer with Escape cancellation (dispatch on drop only); the outline editor provides the non-drag alternative for every canvas edit. Pointer journey in CI (`scripts/studio-browser-checks.ts`). |  |  |
| 2.5.8 | Target Size (Minimum) (Level AA) | Not run | accessibility | Canvas port handles are 28x28 px buttons with accessible names; toolbar/view/palette controls use 44 px minimum heights. Target-size checks run in the frontend browser audit. |  |  |
| 3.1.1 | Language of Page (Level A) | Not run | accessibility |  |  |  |
| 3.1.2 | Language of Parts (Level AA) | Not run | accessibility |  |  |  |
| 3.2.1 | On Focus (Level A) | Not run | accessibility |  |  |  |
| 3.2.2 | On Input (Level A) | Not run | accessibility |  |  |  |
| 3.2.3 | Consistent Navigation (Level AA) | Not run | accessibility |  |  |  |
| 3.2.4 | Consistent Identification (Level AA) | Not run | accessibility |  |  |  |
| 3.2.6 | Consistent Help (Level A) | Not run | accessibility |  |  |  |
| 3.3.1 | Error Identification (Level A) | Not run | accessibility |  |  |  |
| 3.3.2 | Labels or Instructions (Level A) | Not run | accessibility |  |  |  |
| 3.3.3 | Error Suggestion (Level AA) | Not run | accessibility |  |  |  |
| 3.3.4 | Error Prevention (Legal, Financial, Data) (Level AA) | Not run | accessibility |  |  |  |
| 3.3.7 | Redundant Entry (Level AA) | Not run | accessibility |  |  |  |
| 3.3.8 | Accessible Authentication (Minimum) (Level AA) | Not run | accessibility |  |  |  |
| 4.1.2 | Name, Role, Value (Level A) | Not run | accessibility |  |  |  |
| 4.1.3 | Status Messages (Level A) | Not run | accessibility |  |  |  |
