# Selection groups — schema decision (item 174)

Date: 2026-12-30. Status: implemented (`duplicateNodes`, `removeNodes`,
`moveNodes`, `groupNodes`, `ungroupNodes` in `src/agents/ops.ts`;
selection toolbar + shortcuts in the studio editor).

## Context

Checklist item 174 was conditional: "Selection-aware commands beyond node
targeting (e.g. region/group aware) **when grouping becomes data (schema
decision, not started)**." Until now grouping on the canvas was view-only
(mind-map branch outlines in `StudioCanvas.tsx`), and the manifest schema
v1 had no group field, so no command could act on a group as data.

## Decision

Grouping becomes data as an optional `groupId` on each workflow node:

- `AgentNode.groupId?: string`, validated by the same 40-char id schema as
  node ids (`nodeSchema` in `src/agents/manifest.ts`, the single parse
  authority used by both client and server).
- A group is only a shared id — there is no group entity, name, or ordering.
  Groups with one member (after removals/duplications) are harmless inert
  data; no manifest check is added for them.
- The compiler ignores `groupId`; it is editor organization data, like
  `position`. Duplicating a grouped node keeps its groupId (copies join the
  group), and internal edges between copied nodes are remapped.
- The view-only mind-map branch outlines remain a separate visualization
  and are unchanged.

## Commands shipped

- Multi-selection in the draft (`selectedIds`, shift-click on canvas and
  outline; pruned automatically on edit/undo/redo/reload).
- Selection toolbar: Duplicate (Ctrl/Cmd+D), Group, Ungroup, Select group,
  Delete (Delete/Backspace keys). Trigger-in-selection disables
  Duplicate/Delete, matching the single-node ops' rules.
- Alt+arrow moves the whole multi-selection in one undo step
  (`moveNodes` with absolute canvas positions).
- Command palette entries for duplicate/group/delete selection.

## Non-goals / deferred

- Group drag on canvas (single-node drag preview only; keyboard move
  covers group positioning).
- Named groups and group rename (ids are generated `g-N`).
- Region (spatial) selection; shift-click is the region gesture for now.
