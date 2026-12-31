import type { AgentManifest, AgentNode, AgentEdge } from './manifest';

export interface ManifestChange {
  path: string;
  kind: 'added' | 'removed' | 'changed';
  before?: unknown;
  after?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function equal(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => equal(item, b[i]));
  }
  if (isRecord(a) && isRecord(b)) {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    return aKeys.length === bKeys.length && aKeys.every((k) => k in b && equal(a[k], b[k]));
  }
  return false;
}

/** Deep-diff two plain values at `path`; arrays compare as a whole (one `changed` entry). */
function diffValue(path: string, before: unknown, after: unknown, out: ManifestChange[]): void {
  if (equal(before, after)) return;
  if (isRecord(before) && isRecord(after)) {
    for (const key of Object.keys(before)) {
      if (!(key in after)) out.push({ path: `${path}.${key}`, kind: 'removed', before: before[key] });
      else diffValue(`${path}.${key}`, before[key], after[key], out);
    }
    for (const key of Object.keys(after)) {
      if (!(key in before)) out.push({ path: `${path}.${key}`, kind: 'added', after: after[key] });
    }
    return;
  }
  out.push({ path, kind: 'changed', before, after });
}

function withoutPosition(node: AgentNode): Record<string, unknown> {
  const { position: _position, ...rest } = node;
  return rest;
}

function diffNodes(before: AgentNode[], after: AgentNode[], out: ManifestChange[]): void {
  const beforeById = new Map(before.map((n) => [n.id, n]));
  const afterById = new Map(after.map((n) => [n.id, n]));
  for (const node of before) {
    const counterpart = afterById.get(node.id);
    const path = `workflow.nodes.${node.id}`;
    if (!counterpart) out.push({ path, kind: 'removed', before: withoutPosition(node) });
    else diffValue(path, withoutPosition(node), withoutPosition(counterpart), out);
  }
  for (const node of after) {
    if (!beforeById.has(node.id)) out.push({ path: `workflow.nodes.${node.id}`, kind: 'added', after: withoutPosition(node) });
  }
}

function diffEdges(before: AgentEdge[], after: AgentEdge[], out: ManifestChange[]): void {
  const beforeById = new Map(before.map((e) => [e.id, e]));
  const afterById = new Map(after.map((e) => [e.id, e]));
  for (const edge of before) {
    const counterpart = afterById.get(edge.id);
    const path = `workflow.edges.${edge.id}`;
    if (!counterpart) out.push({ path, kind: 'removed', before: edge });
    else diffValue(path, edge, counterpart, out);
  }
  for (const edge of after) {
    if (!beforeById.has(edge.id)) out.push({ path: `workflow.edges.${edge.id}`, kind: 'added', after: edge });
  }
}

function diffTools(before: AgentManifest, after: AgentManifest, out: ManifestChange[]): void {
  const beforeById = new Map(before.tools.map((g) => [g.toolId, g]));
  const afterById = new Map(after.tools.map((g) => [g.toolId, g]));
  for (const grant of before.tools) {
    const counterpart = afterById.get(grant.toolId);
    const path = `tools.${grant.toolId}`;
    if (!counterpart) out.push({ path, kind: 'removed', before: grant });
    else if (!equal(grant.scopes, counterpart.scopes)) {
      out.push({ path: `${path}.scopes`, kind: 'changed', before: grant.scopes, after: counterpart.scopes });
    }
  }
  for (const grant of after.tools) {
    if (!beforeById.has(grant.toolId)) out.push({ path: `tools.${grant.toolId}`, kind: 'added', after: grant });
  }
}

/**
 * Reviewable changes between two manifests. Nodes and edges match by id
 * (paths like `workflow.nodes.reply.config.prompt`); tool grants match by
 * toolId; `position` is transient layout and is ignored entirely.
 */
export function diffManifests(before: AgentManifest, after: AgentManifest): ManifestChange[] {
  const out: ManifestChange[] = [];
  diffValue('schemaVersion', before.schemaVersion, after.schemaVersion, out);
  diffValue('name', before.name, after.name, out);
  diffValue('description', before.description, after.description, out);
  diffValue('instructions', before.instructions, after.instructions, out);
  diffValue('model', before.model, after.model, out);
  diffTools(before, after, out);
  diffNodes(before.workflow.nodes, after.workflow.nodes, out);
  diffEdges(before.workflow.edges, after.workflow.edges, out);
  diffValue('memory', before.memory, after.memory, out);
  diffValue('knowledge', before.knowledge, after.knowledge, out);
  diffValue('channels', before.channels, after.channels, out);
  diffValue('evaluation', before.evaluation, after.evaluation, out);
  diffValue('deploymentTargets', before.deploymentTargets, after.deploymentTargets, out);
  diffValue('permissions', before.permissions, after.permissions, out);
  diffValue('limits', before.limits, after.limits, out);
  return out;
}
