import type { TaskStatus } from '../../components/ui/chatcn/task';
import type { RunDetail } from '../../agents/apiTypes';
import type { AgentEdge, AgentManifest, AgentNode } from '../../agents/manifest';

/**
 * Pure canvas model for the studio editor (Plan 02 Tasks 4–5): deterministic
 * layered layout for nodes without a stored position, run-status mapping
 * shared with `toWorkflowGraph`, and edge geometry. No React, no DOM — the
 * performance script and unit tests import this directly.
 */

export const CANVAS_NODE_WIDTH = 200;
export const CANVAS_NODE_HEIGHT = 68;
export const CANVAS_GAP_X = 48;
export const CANVAS_GAP_Y = 16;
export const CANVAS_PAD = 16;
export const CANVAS_SNAP = 8;
const EDGE_RADIUS = 8;

export interface PlacedCanvasNode {
  node: AgentNode;
  x: number;
  y: number;
  rank: number;
}

/**
 * Layered left-to-right layout: a node's column is its longest path from a
 * source (a cycle back to a node being ranked counts as a source, so loops
 * terminate), rows follow manifest order, and short columns center against
 * the tallest. Stored positions always win over the computed slot.
 */
export function layoutCanvasNodes(manifest: AgentManifest): PlacedCanvasNode[] {
  const nodes = manifest.workflow.nodes;
  const ids = new Set(nodes.map((node) => node.id));
  const incoming = new Map<string, string[]>();
  for (const node of nodes) incoming.set(node.id, []);
  for (const edge of manifest.workflow.edges) {
    if (ids.has(edge.from) && ids.has(edge.to)) incoming.get(edge.to)?.push(edge.from);
  }

  const rank = new Map<string, number>();
  const visiting = new Set<string>();
  const rankOf = (id: string): number => {
    const known = rank.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const parents = incoming.get(id) ?? [];
    const value = parents.length === 0 ? 0 : Math.max(...parents.map(rankOf)) + 1;
    visiting.delete(id);
    rank.set(id, value);
    return value;
  };

  const columns: string[][] = [];
  for (const node of nodes) {
    const columnRank = rankOf(node.id);
    if (!columns[columnRank]) columns[columnRank] = [];
    columns[columnRank]?.push(node.id);
  }
  const tallest = Math.max(1, ...columns.map((column) => column.length));

  const slotById = new Map<string, { x: number; y: number; rank: number }>();
  columns.forEach((column, columnRank) => {
    if (!column) return;
    const offset = ((tallest - column.length) * (CANVAS_NODE_HEIGHT + CANVAS_GAP_Y)) / 2;
    column.forEach((id, row) => {
      slotById.set(id, {
        x: CANVAS_PAD + columnRank * (CANVAS_NODE_WIDTH + CANVAS_GAP_X),
        y: CANVAS_PAD + offset + row * (CANVAS_NODE_HEIGHT + CANVAS_GAP_Y),
        rank: columnRank,
      });
    });
  });

  return nodes.map((node) => {
    const slot = slotById.get(node.id) ?? { x: CANVAS_PAD, y: CANVAS_PAD, rank: 0 };
    return {
      node,
      x: node.position?.x ?? slot.x,
      y: node.position?.y ?? slot.y,
      rank: slot.rank,
    };
  });
}

export function canvasContentBounds(placed: PlacedCanvasNode[]): { width: number; height: number } {
  const width = Math.max(CANVAS_PAD * 2, ...placed.map((entry) => entry.x + CANVAS_NODE_WIDTH + CANVAS_PAD));
  const height = Math.max(CANVAS_PAD * 2, ...placed.map((entry) => entry.y + CANVAS_NODE_HEIGHT + CANVAS_PAD));
  return { width, height };
}

/** An orthogonal path with rounded corners, from a source's right edge to a target's left edge. */
export function canvasEdgePath(x1: number, y1: number, x2: number, y2: number): string {
  const dy = y2 - y1;
  if (Math.abs(dy) < 1) return `M ${x1} ${y1} H ${x2}`;
  if (x2 <= x1 + EDGE_RADIUS * 2) {
    const c = Math.max(40, (x1 - x2) / 2 + 40);
    return `M ${x1} ${y1} C ${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`;
  }
  const mx = x1 + (x2 - x1) / 2;
  const r = Math.min(EDGE_RADIUS, Math.abs(dy) / 2, (x2 - x1) / 2);
  const s = Math.sign(dy);
  return [
    `M ${x1} ${y1}`,
    `H ${mx - r}`,
    `Q ${mx} ${y1} ${mx} ${y1 + s * r}`,
    `V ${y2 - s * r}`,
    `Q ${mx} ${y2} ${mx + r} ${y2}`,
    `H ${x2}`,
  ].join(' ');
}

export interface RunNodeState {
  status: TaskStatus;
  startedAt?: number;
  durationMs?: number;
}

/**
 * Maps a run's event log onto per-node display states (the Plan 01 mapping,
 * shared by the read-only graph projection and the editable canvas):
 * finished steps are `done`, the approval-waiting step is `blocked`, the
 * executing step is `in-progress`, the failing step is `failed`, and steps a
 * settled run never reached are `skipped` (or `cancelled`).
 */
export function runNodeStates(manifest: AgentManifest, run: RunDetail | null): Map<string, RunNodeState> {
  const states = new Map<string, RunNodeState>();
  if (!run) {
    for (const node of manifest.workflow.nodes) states.set(node.id, { status: 'pending' });
    return states;
  }

  const finished = new Set<string>();
  const startedOrder: string[] = [];
  const startedAtByNode = new Map<string, number>();
  const durationByNode = new Map<string, number>();
  let approvalWaitingNode: string | null = null;

  for (const event of [...run.events].sort((a, b) => a.seq - b.seq)) {
    if (!event.nodeId) continue;
    if (event.type === 'step_started') {
      startedOrder.push(event.nodeId);
      startedAtByNode.set(event.nodeId, Date.parse(event.at));
    } else if (event.type === 'step_finished') {
      finished.add(event.nodeId);
      const started = startedAtByNode.get(event.nodeId);
      if (started !== undefined) durationByNode.set(event.nodeId, Date.parse(event.at) - started);
    } else if (event.type === 'approval_requested') {
      approvalWaitingNode = event.nodeId;
    } else if (event.type === 'approval_decided') {
      if (approvalWaitingNode === event.nodeId) approvalWaitingNode = null;
    }
  }

  const waitingNode = run.status === 'waiting_approval'
    ? (run.approval?.nodeId ?? approvalWaitingNode)
    : approvalWaitingNode;
  const lastUnfinished = [...startedOrder].reverse().find((id) => !finished.has(id));
  const failedNode = run.status === 'failed' ? lastUnfinished ?? null : null;
  const currentNode = (run.status === 'queued' || run.status === 'running') && lastUnfinished !== waitingNode
    ? lastUnfinished ?? null
    : null;

  for (const node of manifest.workflow.nodes) {
    let status: TaskStatus = 'pending';
    if (finished.has(node.id)) status = 'done';
    else if (failedNode === node.id) status = 'failed';
    else if (waitingNode === node.id) status = 'blocked';
    else if (currentNode === node.id) status = 'in-progress';
    else if (run.status === 'succeeded' || run.status === 'failed') status = 'skipped';
    else if (run.status === 'cancelled') status = 'cancelled';
    const state: RunNodeState = { status };
    const started = startedAtByNode.get(node.id);
    if (started !== undefined && status === 'in-progress') state.startedAt = started;
    const duration = durationByNode.get(node.id);
    if (duration !== undefined) state.durationMs = duration;
    states.set(node.id, state);
  }
  return states;
}

/** First free `e-<fromId>-<n>` edge id (same scheme as the outline's connect flow). */
export function nextEdgeId(manifest: AgentManifest, fromNodeId: string): string {
  const taken = new Set(manifest.workflow.edges.map((edge: AgentEdge) => edge.id));
  let counter = 1;
  let candidate = `e-${fromNodeId}-${counter}`;
  while (taken.has(candidate)) {
    counter += 1;
    candidate = `e-${fromNodeId}-${counter}`;
  }
  return candidate;
}

export function snapCanvasValue(value: number, snap: number): number {
  return Math.round(value / snap) * snap;
}
