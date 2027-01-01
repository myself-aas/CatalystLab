import {
  NODE_PORTS,
  type AgentEdge,
  type AgentManifest,
  type AgentNode,
  type NodeKind,
} from './manifest';
import { toolMeta } from './toolCatalog';

export type ManifestOp =
  | { type: 'setDetails'; patch: Partial<Pick<AgentManifest, 'name' | 'description' | 'instructions'>> }
  | { type: 'addNode'; node: AgentNode; after?: { nodeId: string; port: string } }
  | { type: 'updateNode'; nodeId: string; label?: string; config?: Partial<AgentNode['config']> }
  | { type: 'removeNode'; nodeId: string }
  | { type: 'connect'; edge: AgentEdge }
  | { type: 'disconnect'; edgeId: string }
  | { type: 'moveNode'; nodeId: string; position: { x: number; y: number } }
  | { type: 'grantTool'; toolId: string; scopes: string[] }
  | { type: 'revokeTool'; toolId: string }
  // Selection-aware batch ops (item 174). IDs are validated up front;
  // any missing node fails the whole op without mutating the input.
  | { type: 'duplicateNodes'; nodeIds: string[] }
  | { type: 'removeNodes'; nodeIds: string[] }
  | { type: 'moveNodes'; positions: Record<string, { x: number; y: number }> }
  | { type: 'groupNodes'; nodeIds: string[]; groupId: string }
  | { type: 'ungroupNodes'; nodeIds: string[] };

export class ManifestOpError extends Error {}

function fail(message: string): never {
  throw new ManifestOpError(message);
}

function nodeById(manifest: AgentManifest, nodeId: string): AgentNode {
  const node = manifest.workflow.nodes.find((n) => n.id === nodeId);
  if (!node) fail(`No node with id "${nodeId}".`);
  return node as AgentNode;
}

/** The port a newly spliced node leaves by: its only port, else the happy-path port. */
function spliceExitPort(node: AgentNode): string {
  const ports = NODE_PORTS[node.kind];
  if (ports.length === 0) fail(`Node "${node.id}" (${node.kind}) has no outgoing port to splice into an edge.`);
  if (node.kind === 'condition') return 'true';
  if (node.kind === 'approval') return 'approved';
  return ports[0];
}

/**
 * Applies one edit to a deep clone of `manifest` and returns the clone.
 * The input is never mutated. Throws ManifestOpError (leaving the input
 * untouched) when the op does not apply: missing node/edge, duplicate ids,
 * unknown ports, removing the trigger, or revoking a tool still in use.
 * Ops that produce checkManifest issues (for example disconnecting the only
 * path to an output) still apply — drafts may carry issues; only publishing
 * must not.
 */
export function applyOp(manifest: AgentManifest, op: ManifestOp): AgentManifest {
  const next = structuredClone(manifest);
  const workflow = next.workflow;

  switch (op.type) {
    case 'setDetails': {
      if (op.patch.name !== undefined) next.name = op.patch.name;
      if (op.patch.description !== undefined) next.description = op.patch.description;
      if (op.patch.instructions !== undefined) next.instructions = op.patch.instructions;
      return next;
    }
    case 'addNode': {
      if (workflow.nodes.some((n) => n.id === op.node.id)) fail(`A node with id "${op.node.id}" already exists.`);
      const node = structuredClone(op.node);
      const after = op.after;
      if (!after) {
        workflow.nodes.push(node);
        return next;
      }
      const source = nodeById(next, after.nodeId);
      if (!NODE_PORTS[source.kind].includes(after.port)) {
        fail(`Node "${source.id}" (${source.kind}) has no port "${after.port}".`);
      }
      const existing = workflow.edges.find((e) => e.from === source.id && e.fromPort === after.port);
      workflow.nodes.push(node);
      if (existing) {
        const previousTarget = existing.to;
        existing.to = node.id;
        workflow.edges.push({
          id: newEdgeId(next, node.id),
          from: node.id,
          fromPort: spliceExitPort(node),
          to: previousTarget,
        });
      }
      return next;
    }
    case 'updateNode': {
      const node = nodeById(next, op.nodeId);
      if (op.label !== undefined) node.label = op.label;
      if (op.config !== undefined) {
        const allowed = new Set(Object.keys(node.config as Record<string, unknown>));
        for (const key of Object.keys(op.config)) {
          if (!allowed.has(key)) fail(`Node "${node.id}" (${node.kind}) has no config key "${key}".`);
        }
        (node as { config: Record<string, unknown> }).config = {
          ...(node.config as Record<string, unknown>),
          ...(op.config as Record<string, unknown>),
        };
      }
      return next;
    }
    case 'removeNode': {
      removeOneNode(workflow, op.nodeId);
      return next;
    }
    case 'connect': {
      const edge = structuredClone(op.edge);
      const from = nodeById(next, edge.from);
      const to = nodeById(next, edge.to);
      if (!NODE_PORTS[from.kind].includes(edge.fromPort)) {
        fail(`Node "${from.id}" (${from.kind}) has no port "${edge.fromPort}".`);
      }
      if (to.kind === 'trigger') fail(`Edge "${edge.id}" cannot point into trigger node "${to.id}".`);
      if (edge.from === edge.to) fail(`Edge "${edge.id}" cannot connect a node to itself.`);
      const duplicate = workflow.edges.find((e) => e.id === edge.id);
      const parallelFanOut = from.kind === 'parallel' && edge.fromPort === 'next';
      if (duplicate && !(duplicate.from === edge.from && duplicate.fromPort === edge.fromPort && !parallelFanOut)) {
        fail(`An edge with id "${edge.id}" already exists.`);
      }
      if (!parallelFanOut) {
        workflow.edges = workflow.edges.filter((e) => !(e.from === edge.from && e.fromPort === edge.fromPort));
      }
      workflow.edges.push(edge);
      return next;
    }
    case 'disconnect': {
      if (!workflow.edges.some((e) => e.id === op.edgeId)) fail(`No edge with id "${op.edgeId}".`);
      workflow.edges = workflow.edges.filter((e) => e.id !== op.edgeId);
      return next;
    }
    case 'moveNode': {
      const node = nodeById(next, op.nodeId);
      node.position = { ...op.position };
      return next;
    }
    case 'duplicateNodes': {
      const sources = checkedSelection(next, op.nodeIds, 'duplicate');
      for (const source of sources) {
        if (source.kind === 'trigger') fail('The trigger node cannot be duplicated.');
      }
      const wanted = new Set(op.nodeIds);
      const mapping = copyIdsFor(next, op.nodeIds);
      const clones = sources.map((source) => {
        const clone = structuredClone(source) as AgentNode;
        clone.id = mapping[source.id];
        if (clone.position) clone.position = { x: clone.position.x + COPY_OFFSET, y: clone.position.y + COPY_OFFSET };
        return clone;
      });
      const takenEdgeIds = new Set(workflow.edges.map((e) => e.id));
      const edgeClones: AgentEdge[] = [];
      for (const edge of workflow.edges) {
        if (!wanted.has(edge.from) || !wanted.has(edge.to)) continue;
        const id = uniqueCopyId(takenEdgeIds, edge.id);
        takenEdgeIds.add(id);
        edgeClones.push({ ...structuredClone(edge), id, from: mapping[edge.from], to: mapping[edge.to] });
      }
      workflow.nodes.push(...clones);
      workflow.edges.push(...edgeClones);
      return next;
    }
    case 'removeNodes': {
      const sources = checkedSelection(next, op.nodeIds, 'remove');
      for (const source of sources) {
        if (source.kind === 'trigger') fail('The trigger node cannot be removed.');
      }
      for (const nodeId of op.nodeIds) removeOneNode(workflow, nodeId);
      return next;
    }
    case 'moveNodes': {
      const nodeIds = Object.keys(op.positions);
      if (nodeIds.length === 0) fail('No node positions were provided.');
      for (const nodeId of nodeIds) {
        nodeById(next, nodeId).position = { ...op.positions[nodeId] };
      }
      return next;
    }
    case 'groupNodes': {
      if (!GROUP_ID_PATTERN.test(op.groupId)) fail(`Invalid group id "${op.groupId}".`);
      const sources = checkedSelection(next, op.nodeIds, 'group');
      if (sources.length < 2) fail('Grouping needs at least two nodes.');
      const wanted = new Set(op.nodeIds);
      const conflict = workflow.nodes.find((n) => n.groupId === op.groupId && !wanted.has(n.id));
      if (conflict) fail(`Group "${op.groupId}" already includes “${conflict.label}”, which is not in the selection.`);
      for (const node of sources) node.groupId = op.groupId;
      return next;
    }
    case 'ungroupNodes': {
      const sources = checkedSelection(next, op.nodeIds, 'ungroup');
      for (const node of sources) delete node.groupId;
      return next;
    }
    case 'grantTool': {
      if (!toolMeta(op.toolId)) fail(`Unknown tool "${op.toolId}".`);
      const existing = next.tools.find((g) => g.toolId === op.toolId);
      if (existing) existing.scopes = [...op.scopes];
      else next.tools.push({ toolId: op.toolId, scopes: [...op.scopes] });
      return next;
    }
    case 'revokeTool': {
      const inUse = workflow.nodes.find((n) => n.kind === 'tool' && n.config.toolId === op.toolId);
      if (inUse) fail(`Tool "${op.toolId}" is still used by node "${inUse.id}"; remove or retarget that node first.`);
      if (!next.tools.some((g) => g.toolId === op.toolId)) fail(`Tool "${op.toolId}" is not granted.`);
      next.tools = next.tools.filter((g) => g.toolId !== op.toolId);
      return next;
    }
  }
}

function newEdgeId(manifest: AgentManifest, fromNodeId: string): string {
  const taken = new Set(manifest.workflow.edges.map((e) => e.id));
  let counter = 1;
  let candidate = `e-${fromNodeId}-${counter}`;
  while (taken.has(candidate)) {
    counter += 1;
    candidate = `e-${fromNodeId}-${counter}`;
  }
  return candidate;
}

/** First free `<kind>-<n>` id, e.g. `llm-1`, `llm-2`, … */
export function newNodeId(manifest: AgentManifest, kind: NodeKind): string {
  const taken = new Set(manifest.workflow.nodes.map((n) => n.id));
  let counter = 1;
  while (taken.has(`${kind}-${counter}`)) counter += 1;
  return `${kind}-${counter}`;
}

const GROUP_ID_PATTERN = /^[a-z][a-z0-9_-]{0,39}$/;
const COPY_OFFSET = 28;

/** Removes one node, splicing a lone predecessor/successor pair like removeNode always has. */
function removeOneNode(workflow: AgentManifest['workflow'], nodeId: string): void {
  const node = workflow.nodes.find((n) => n.id === nodeId);
  if (!node) fail(`No node with id "${nodeId}".`);
  if (node.kind === 'trigger') fail('The trigger node cannot be removed.');
  const incoming = workflow.edges.filter((e) => e.to === node.id);
  const outgoing = workflow.edges.filter((e) => e.from === node.id);
  if (incoming.length === 1 && outgoing.length === 1) {
    incoming[0].to = outgoing[0].to;
    workflow.edges = workflow.edges.filter((e) => e !== outgoing[0]);
  } else {
    workflow.edges = workflow.edges.filter((e) => e.to !== node.id && e.from !== node.id);
  }
  workflow.nodes = workflow.nodes.filter((n) => n.id !== node.id);
}

/**
 * Validates a batch selection against the manifest: non-empty, distinct,
 * every id present. Returns the nodes in selection order.
 */
function checkedSelection(manifest: AgentManifest, nodeIds: string[], verb: string): AgentNode[] {
  if (nodeIds.length === 0) fail(`No nodes were selected to ${verb}.`);
  const seen = new Set<string>();
  for (const nodeId of nodeIds) {
    if (seen.has(nodeId)) fail(`Node "${nodeId}" appears twice in the selection.`);
    seen.add(nodeId);
  }
  return nodeIds.map((nodeId) => nodeById(manifest, nodeId));
}

/** First free `<id>-copy` / `<id>-copy-N` identifier fitting the 40-char id cap. */
function uniqueCopyId(taken: Set<string>, oldId: string): string {
  let counter = 0;
  for (;;) {
    const suffix = counter === 0 ? '-copy' : `-copy-${counter}`;
    const base = oldId.slice(0, Math.max(1, 40 - suffix.length));
    const candidate = `${base}${suffix}`;
    if (!taken.has(candidate)) return candidate;
    counter += 1;
  }
}

/**
 * Deterministic old→new id mapping for a duplicateNodes op against the
 * given manifest. Exported so callers can select the copies afterwards
 * with the same ids the op will create.
 */
export function copyIdsFor(manifest: AgentManifest, nodeIds: string[]): Record<string, string> {
  const taken = new Set(manifest.workflow.nodes.map((n) => n.id));
  const mapping: Record<string, string> = {};
  for (const nodeId of nodeIds) {
    if (mapping[nodeId]) continue;
    const nextId = uniqueCopyId(taken, nodeId);
    taken.add(nextId);
    mapping[nodeId] = nextId;
  }
  return mapping;
}
