import {
  NODE_PORTS,
  RUNNABLE_NODE_KINDS,
  type AgentManifest,
  type AgentNode,
} from './manifest';
import { toolMeta } from './toolCatalog';

export type IssueCode =
  | 'duplicate_id' | 'trigger_count' | 'missing_output' | 'dangling_edge'
  | 'unknown_port' | 'edge_into_trigger' | 'port_reused' | 'cycle'
  | 'unreachable' | 'unknown_tool' | 'tool_not_granted' | 'missing_scope'
  | 'kind_not_runnable' | 'memory_ttl_conflict' | 'invalid_memory_key'
  | 'evaluation_gate';

export interface ManifestIssue {
  code: IssueCode;
  nodeId?: string;
  edgeId?: string;
  message: string;
}

const RUNNABLE = new Set<string>(RUNNABLE_NODE_KINDS);

/**
 * Graph and policy checks over a parsed manifest. A draft may carry issues;
 * publishing must not. All traversals are iterative, so a 500-node chain is
 * safe. Issue order follows the checks below (identity, structure, tools,
 * graph), with nodes and edges visited in manifest order.
 */
export function checkManifest(manifest: AgentManifest): ManifestIssue[] {
  const issues: ManifestIssue[] = [];
  const { nodes, edges } = manifest.workflow;

  // memory_ttl_conflict — ttlSeconds is only meaningful for scoped memory.
  if (manifest.memory.ttlSeconds !== undefined && manifest.memory.mode !== 'scoped') {
    issues.push({
      code: 'memory_ttl_conflict',
      message: 'memory.ttlSeconds applies only when memory.mode is "scoped".',
    });
  }

  // duplicate_id — node ids first, then edge ids.
  const nodeById = new Map<string, AgentNode>();
  for (const node of nodes) {
    if (nodeById.has(node.id)) {
      issues.push({ code: 'duplicate_id', nodeId: node.id, message: `Duplicate node id "${node.id}".` });
    } else {
      nodeById.set(node.id, node);
    }
  }
  const edgeIds = new Set<string>();
  for (const edge of edges) {
    if (edgeIds.has(edge.id)) {
      issues.push({ code: 'duplicate_id', edgeId: edge.id, message: `Duplicate edge id "${edge.id}".` });
    } else {
      edgeIds.add(edge.id);
    }
  }

  // trigger_count
  const triggers = nodes.filter((n) => n.kind === 'trigger');
  if (triggers.length === 0) {
    issues.push({ code: 'trigger_count', message: 'Workflow must contain exactly one trigger node; it has none.' });
  } else {
    for (const extra of triggers.slice(1)) {
      issues.push({ code: 'trigger_count', nodeId: extra.id, message: `Workflow must contain exactly one trigger node; "${extra.id}" is an extra trigger.` });
    }
  }

  // missing_output
  if (!nodes.some((n) => n.kind === 'output')) {
    issues.push({ code: 'missing_output', message: 'Workflow must contain at least one output node.' });
  }

  // kind_not_runnable
  for (const node of nodes) {
    if (!RUNNABLE.has(node.kind)) {
      issues.push({ code: 'kind_not_runnable', nodeId: node.id, message: `Node "${node.id}" (${node.kind}) cannot be run in this plan.` });
    }
  }

  // Tool policy: the catalog first, then the manifest's grants and scopes.
  const grants = new Map(manifest.tools.map((g) => [g.toolId, g.scopes]));
  for (const node of nodes) {
    if (node.kind !== 'tool') continue;
    const meta = toolMeta(node.config.toolId);
    if (!meta) {
      issues.push({ code: 'unknown_tool', nodeId: node.id, message: `Node "${node.id}" uses unknown tool "${node.config.toolId}".` });
      continue;
    }
    const granted = grants.get(node.config.toolId);
    if (!granted) {
      issues.push({ code: 'tool_not_granted', nodeId: node.id, message: `Node "${node.id}" uses tool "${node.config.toolId}" which is not granted in this manifest.` });
      continue;
    }
    const missing = meta.scopes.filter((scope) => !granted.includes(scope));
    if (missing.length > 0) {
      issues.push({ code: 'missing_scope', nodeId: node.id, message: `Grant for tool "${node.config.toolId}" is missing scope(s): ${missing.join(', ')}.` });
    }
  }

  // dangling_edge, unknown_port, edge_into_trigger
  for (const edge of edges) {
    const from = nodeById.get(edge.from);
    const to = nodeById.get(edge.to);
    if (!from || !to) {
      const missing = [!from ? edge.from : null, !to ? edge.to : null].filter(Boolean).join('", "');
      issues.push({ code: 'dangling_edge', edgeId: edge.id, message: `Edge "${edge.id}" references missing node(s) "${missing}".` });
      continue;
    }
    const ports = NODE_PORTS[from.kind];
    if (!ports.includes(edge.fromPort)) {
      issues.push({
        code: 'unknown_port',
        edgeId: edge.id,
        nodeId: from.id,
        message: `Edge "${edge.id}" leaves "${from.id}" (${from.kind}) by unknown port "${edge.fromPort}".`,
      });
    }
    if (to.kind === 'trigger') {
      issues.push({ code: 'edge_into_trigger', edgeId: edge.id, nodeId: to.id, message: `Edge "${edge.id}" points into trigger node "${to.id}".` });
    }
  }

  // port_reused — one edge per output port, except parallel.next.
  const portUse = new Map<string, { count: number; node: AgentNode }>();
  for (const edge of edges) {
    const from = nodeById.get(edge.from);
    if (!from) continue;
    const isParallelNext = from.kind === 'parallel' && edge.fromPort === 'next';
    if (isParallelNext) continue;
    const key = `${edge.from} ${edge.fromPort}`;
    const entry = portUse.get(key) ?? { count: 0, node: from };
    entry.count += 1;
    portUse.set(key, entry);
    if (entry.count > 1) {
      issues.push({
        code: 'port_reused',
        edgeId: edge.id,
        nodeId: from.id,
        message: `Port "${edge.fromPort}" of "${from.id}" already carries an edge; "${edge.id}" reuses it.`,
      });
    }
  }

  // Adjacency for cycle and reachability checks (edges to known nodes only).
  const outgoing = new Map<string, { to: string; edgeId: string }[]>();
  for (const node of nodes) outgoing.set(node.id, []);
  for (const edge of edges) {
    if (nodeById.has(edge.from) && nodeById.has(edge.to)) {
      outgoing.get(edge.from)?.push({ to: edge.to, edgeId: edge.id });
    }
  }

  // cycle — iterative DFS; a back edge to a node on the current path closes a cycle.
  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map<string, number>(nodes.map((n) => [n.id, WHITE]));
  for (const start of nodes) {
    if (color.get(start.id) !== WHITE) continue;
    const stack: { id: string; nextIndex: number }[] = [{ id: start.id, nextIndex: 0 }];
    color.set(start.id, GRAY);
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      const neighbours = outgoing.get(frame.id) ?? [];
      if (frame.nextIndex >= neighbours.length) {
        color.set(frame.id, BLACK);
        stack.pop();
        continue;
      }
      const neighbour = neighbours[frame.nextIndex++];
      const neighbourColor = color.get(neighbour.to);
      if (neighbourColor === GRAY) {
        issues.push({
          code: 'cycle',
          edgeId: neighbour.edgeId,
          nodeId: neighbour.to,
          message: `Edge "${neighbour.edgeId}" creates a cycle back to "${neighbour.to}".`,
        });
      } else if (neighbourColor === WHITE) {
        color.set(neighbour.to, GRAY);
        stack.push({ id: neighbour.to, nextIndex: 0 });
      }
    }
  }

  // unreachable — breadth-first from the (first) trigger, following every edge.
  const trigger = triggers[0];
  if (trigger) {
    const reachable = new Set<string>([trigger.id]);
    const queue: string[] = [trigger.id];
    for (let head = 0; head < queue.length; head++) {
      for (const next of outgoing.get(queue[head]) ?? []) {
        if (!reachable.has(next.to)) {
          reachable.add(next.to);
          queue.push(next.to);
        }
      }
    }
    for (const node of nodes) {
      if (!reachable.has(node.id)) {
        issues.push({ code: 'unreachable', nodeId: node.id, message: `Node "${node.id}" is not reachable from trigger "${trigger.id}".` });
      }
    }
  }

  return issues;
}
