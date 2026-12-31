import type { AgentEdge, AgentManifest, AgentNode } from '../../agents/manifest';

/**
 * Pure projections of the canonical manifest for the Plan 02 studio views
 * (tree, dependencies, mind map). Every view renders from these and keeps
 * only transient selection state, so all surfaces agree by construction.
 * Traversals are iterative: a 500-node chain or a cyclic draft cannot
 * overflow the stack or loop forever.
 */

export interface StudioTreeRow {
  node: AgentNode;
  depth: number;
  parentId: string | null;
  edgeId: string | null;
  /** Port the parent reaches this node through (`true`, `approved`, …). */
  viaPort: string | null;
  /** This node was already emitted earlier in the walk. */
  repeated: boolean;
  /** The edge closes a cycle back to an ancestor on the current path. */
  cyclic: boolean;
}

function triggerNode(manifest: AgentManifest): AgentNode | undefined {
  return manifest.workflow.nodes.find((node) => node.kind === 'trigger') ?? manifest.workflow.nodes[0];
}

/** Outgoing edges by source id, in manifest order; sources with no edges are absent. */
function outgoingById(manifest: AgentManifest): Map<string, AgentEdge[]> {
  const outgoing = new Map<string, AgentEdge[]>();
  for (const edge of manifest.workflow.edges) {
    const list = outgoing.get(edge.from);
    if (list) list.push(edge);
    else outgoing.set(edge.from, [edge]);
  }
  return outgoing;
}

/**
 * Pre-order tree rows from the trigger. A node reached a second time is
 * emitted once more as a flagged leaf (`repeated`, plus `cyclic` when it is
 * an ancestor on the current path) and is not recursed into, so diamonds
 * show their shared node twice without duplicating its subtree. Nodes the
 * walk never reaches are appended at depth 0 in manifest order.
 */
export function treeRows(manifest: AgentManifest): StudioTreeRow[] {
  const trigger = triggerNode(manifest);
  if (!trigger) return [];
  const byId = new Map(manifest.workflow.nodes.map((node) => [node.id, node]));
  const outgoing = outgoingById(manifest);
  const rows: StudioTreeRow[] = [];
  const emitted = new Set<string>([trigger.id]);
  const onPath = new Set<string>([trigger.id]);
  rows.push({ node: trigger, depth: 0, parentId: null, edgeId: null, viaPort: null, repeated: false, cyclic: false });

  interface Frame { id: string; depth: number; children: AgentEdge[]; nextIndex: number }
  const stack: Frame[] = [{ id: trigger.id, depth: 0, children: outgoing.get(trigger.id) ?? [], nextIndex: 0 }];
  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    if (frame.nextIndex >= frame.children.length) {
      stack.pop();
      onPath.delete(frame.id);
      continue;
    }
    const edge = frame.children[frame.nextIndex++];
    const target = byId.get(edge.to);
    if (!target) continue;
    const cyclic = onPath.has(target.id);
    const repeated = emitted.has(target.id);
    rows.push({
      node: target,
      depth: frame.depth + 1,
      parentId: frame.id,
      edgeId: edge.id,
      viaPort: edge.fromPort,
      repeated,
      cyclic,
    });
    if (!repeated) {
      emitted.add(target.id);
      onPath.add(target.id);
      stack.push({ id: target.id, depth: frame.depth + 1, children: outgoing.get(target.id) ?? [], nextIndex: 0 });
    }
  }

  for (const node of manifest.workflow.nodes) {
    if (!emitted.has(node.id)) {
      rows.push({ node, depth: 0, parentId: null, edgeId: null, viaPort: null, repeated: false, cyclic: false });
    }
  }
  return rows;
}

export interface StudioDependencyLink {
  nodeId: string;
  label: string;
  viaPort: string;
  edgeId: string;
}

export interface StudioDependencies {
  nodeId: string;
  upstream: StudioDependencyLink[];
  downstream: StudioDependencyLink[];
}

/** Per-node upstream/downstream links in manifest edge order. */
export function dependencyMap(manifest: AgentManifest): Map<string, StudioDependencies> {
  const labelById = new Map(manifest.workflow.nodes.map((node) => [node.id, node.label]));
  const labelOf = (id: string) => labelById.get(id) ?? id;
  const map = new Map<string, StudioDependencies>();
  for (const node of manifest.workflow.nodes) {
    if (!map.has(node.id)) map.set(node.id, { nodeId: node.id, upstream: [], downstream: [] });
  }
  for (const edge of manifest.workflow.edges) {
    map.get(edge.from)?.downstream.push({
      nodeId: edge.to,
      label: labelOf(edge.to),
      viaPort: edge.fromPort,
      edgeId: edge.id,
    });
    map.get(edge.to)?.upstream.push({
      nodeId: edge.from,
      label: labelOf(edge.from),
      viaPort: edge.fromPort,
      edgeId: edge.id,
    });
  }
  return map;
}

export function dependenciesFor(manifest: AgentManifest, nodeId: string): StudioDependencies {
  return dependencyMap(manifest).get(nodeId) ?? { nodeId, upstream: [], downstream: [] };
}

export interface MindMapBranch {
  id: string;
  title: string;
  viaPort: string | null;
  nodeIds: string[];
}

export interface StudioMindMap {
  center: { title: string; subtitle: string };
  branches: MindMapBranch[];
}

/** Reachable node ids from `startId` (inclusive) in pre-order, cycle-safe. */
function reachableIds(manifest: AgentManifest, startId: string): string[] {
  const byId = new Set(manifest.workflow.nodes.map((node) => node.id));
  if (!byId.has(startId)) return [];
  const outgoing = outgoingById(manifest);
  const visited = new Set<string>([startId]);
  const order: string[] = [startId];
  const stack: { id: string; nextIndex: number }[] = [{ id: startId, nextIndex: 0 }];
  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    const edges = outgoing.get(frame.id) ?? [];
    if (frame.nextIndex >= edges.length) {
      stack.pop();
      continue;
    }
    const nextId = edges[frame.nextIndex++].to;
    if (!byId.has(nextId) || visited.has(nextId)) continue;
    visited.add(nextId);
    order.push(nextId);
    stack.push({ id: nextId, nextIndex: 0 });
  }
  return order;
}

/**
 * Mind-map shape: the agent (and its trigger step) at the center, one branch
 * per direct successor of the trigger carrying that successor's reachable
 * steps, and a final `Unconnected` branch for steps no branch reaches.
 */
export function mindMapBranches(manifest: AgentManifest): StudioMindMap {
  const trigger = triggerNode(manifest);
  const nodeById = new Map(manifest.workflow.nodes.map((node) => [node.id, node]));
  const center = {
    title: manifest.name || 'Untitled agent',
    subtitle: trigger?.label ?? 'Workflow',
  };
  if (!trigger) {
    return {
      center,
      branches: manifest.workflow.nodes.length > 0
        ? [{ id: 'unconnected', title: 'Unconnected', viaPort: null, nodeIds: manifest.workflow.nodes.map((node) => node.id) }]
        : [],
    };
  }
  const covered = new Set<string>([trigger.id]);
  const branches: MindMapBranch[] = [];
  for (const edge of outgoingById(manifest).get(trigger.id) ?? []) {
    const target = nodeById.get(edge.to);
    if (!target) continue;
    const nodeIds = reachableIds(manifest, target.id);
    for (const id of nodeIds) covered.add(id);
    branches.push({ id: edge.id, title: target.label, viaPort: edge.fromPort, nodeIds });
  }
  const unconnected = manifest.workflow.nodes.filter((node) => !covered.has(node.id)).map((node) => node.id);
  if (unconnected.length > 0) {
    branches.push({ id: 'unconnected', title: 'Unconnected', viaPort: null, nodeIds: unconnected });
  }
  return { center, branches };
}
