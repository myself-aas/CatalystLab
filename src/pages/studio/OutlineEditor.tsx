import { useEffect, useRef, useState } from 'react';
import { NODE_PORTS, type AgentManifest, type AgentNode, type NodeKind } from '../../agents/manifest';
import { newNodeId, type ManifestOp } from '../../agents/ops';
import { TOOL_CATALOG, toolMeta } from '../../agents/toolCatalog';
import type { AgentDraft } from './useAgentDraft';

export const KIND_LABELS: Record<NodeKind, string> = {
  trigger: 'Trigger',
  llm: 'Model step',
  retrieval: 'Search knowledge',
  tool: 'Tool step',
  condition: 'Condition',
  parallel: 'Parallel',
  wait: 'Wait',
  approval: 'Approval',
  handoff: 'Handoff',
  subagent: 'Sub-agent',
  output: 'Output',
};

const ADDABLE_KINDS: readonly NodeKind[] = [
  'llm', 'retrieval', 'tool', 'condition', 'parallel', 'wait', 'approval', 'handoff', 'subagent', 'output',
];

const BRANCH_PORTS = new Set(['true', 'false', 'approved', 'rejected']);

export interface OutlineRow {
  node: AgentNode;
  /** Incoming branch port (`true`, `approved`, …) when reached through one. */
  branchPort?: string;
}

/** Breadth-first order from the trigger; unreachable nodes keep manifest order at the end. */
export function outlineRows(manifest: AgentManifest): OutlineRow[] {
  const byId = new Map(manifest.workflow.nodes.map((node) => [node.id, node]));
  const trigger = manifest.workflow.nodes.find((node) => node.kind === 'trigger') ?? manifest.workflow.nodes[0];
  if (!trigger) return [];
  const branchById = new Map<string, string>();
  const visited = new Set<string>([trigger.id]);
  const queue: string[] = [trigger.id];
  const rows: OutlineRow[] = [];
  for (let head = 0; head < queue.length; head += 1) {
    const current = byId.get(queue[head]);
    if (!current) continue;
    const branchPort = branchById.get(current.id);
    rows.push(branchPort ? { node: current, branchPort } : { node: current });
    for (const edge of manifest.workflow.edges) {
      if (edge.from !== current.id || visited.has(edge.to) || !byId.has(edge.to)) continue;
      visited.add(edge.to);
      if (BRANCH_PORTS.has(edge.fromPort)) branchById.set(edge.to, edge.fromPort);
      queue.push(edge.to);
    }
  }
  for (const node of manifest.workflow.nodes) {
    if (!visited.has(node.id)) rows.push({ node });
  }
  return rows;
}

function freeOutputKey(manifest: AgentManifest, preferred: string): string {
  const used = new Set<string>();
  for (const node of manifest.workflow.nodes) {
    const config = node.config as { outputKey?: unknown };
    if (typeof config.outputKey === 'string') used.add(config.outputKey);
  }
  let candidate = preferred;
  let counter = 1;
  while (used.has(candidate)) {
    counter += 1;
    candidate = `${preferred}${counter}`;
  }
  return candidate;
}

function freeEdgeId(manifest: AgentManifest, fromId: string): string {
  const taken = new Set(manifest.workflow.edges.map((edge) => edge.id));
  let counter = 1;
  let candidate = `e-${fromId}-${counter}`;
  while (taken.has(candidate)) {
    counter += 1;
    candidate = `e-${fromId}-${counter}`;
  }
  return candidate;
}

export function newNodeForKind(manifest: AgentManifest, kind: NodeKind): AgentNode {
  const id = newNodeId(manifest, kind);
  const label = KIND_LABELS[kind];
  switch (kind) {
    case 'llm':
      return { id, kind, label, config: { prompt: '', outputKey: freeOutputKey(manifest, 'modelOutput') } };
    case 'retrieval':
      return { id, kind, label, config: { sourceId: '', query: '', outputKey: freeOutputKey(manifest, 'searchOutput') } };
    case 'tool': {
      const toolId = manifest.tools[0]?.toolId ?? TOOL_CATALOG[0].id;
      const input: Record<string, string> = {};
      for (const key of toolMeta(toolId)?.inputKeys ?? []) input[key] = '';
      return { id, kind, label, config: { toolId, input, outputKey: freeOutputKey(manifest, 'toolOutput') } };
    }
    case 'condition':
      return { id, kind, label, config: { left: '', op: 'equals', right: '' } };
    case 'parallel':
      return { id, kind, label, config: {} };
    case 'wait':
      return { id, kind, label, config: { seconds: 60 } };
    case 'approval':
      return { id, kind, label, config: { message: '' } };
    case 'handoff':
      return { id, kind, label, config: { agentId: 'another-agent' } };
    case 'subagent':
      return { id, kind, label, config: { agentId: 'another-agent', outputKey: freeOutputKey(manifest, 'subagentOutput') } };
    case 'output':
      return { id, kind, label, config: { text: '' } };
    case 'trigger':
      return { id, kind, label, config: { inputKeys: [] } };
  }
}

export function primaryPort(node: AgentNode): string | null {
  const ports = NODE_PORTS[node.kind];
  if (ports.length === 0) return null;
  if (node.kind === 'condition') return 'true';
  if (node.kind === 'approval') return 'approved';
  return ports[0];
}

type MenuView = 'main' | 'add' | 'connect-port' | 'connect-target' | 'disconnect';

export function OutlineEditor({ draft }: { draft: AgentDraft }) {
  const { manifest } = draft;
  const rows = outlineRows(manifest);
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [view, setView] = useState<MenuView>('main');
  const [connectPort, setConnectPort] = useState<string | null>(null);
  const pendingFocus = useRef<string | null>(null);

  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    document.getElementById(`studio-node-row-${target}`)?.focus();
  }, [manifest]);

  // Opening a menu (or moving to a submenu) focuses its first item.
  useEffect(() => {
    if (!openFor) return;
    document.querySelector<HTMLElement>(`#studio-menu-${openFor} [role="menuitem"]`)?.focus();
  }, [openFor, view]);

  // Pointer dismissal only: keyboard flows close via Escape or item choice, so
  // focus moving between menu views never collapses the menu mid-navigation.
  useEffect(() => {
    if (!openFor) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest(`[data-node-id="${openFor}"]`)) closeMenu();
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [openFor]);

  function closeMenu() {
    setOpenFor(null);
    setView('main');
    setConnectPort(null);
  }

  function openMenu(nodeId: string) {
    setOpenFor(nodeId);
    setView('main');
    setConnectPort(null);
  }

  function handleMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>, nodeId: string) {
    const container = event.currentTarget;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu();
      document.getElementById(`studio-menu-button-${nodeId}`)?.focus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = [...container.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    if (items.length === 0) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLElement);
    let nextIndex = 0;
    if (event.key === 'ArrowDown') nextIndex = index < 0 ? 0 : (index + 1) % items.length;
    else if (event.key === 'ArrowUp') nextIndex = index <= 0 ? items.length - 1 : index - 1;
    else if (event.key === 'End') nextIndex = items.length - 1;
    items[nextIndex]?.focus();
  }

  function addStepAfter(row: OutlineRow, kind: NodeKind) {
    const node = newNodeForKind(manifest, kind);
    const port = primaryPort(row.node);
    const op: ManifestOp = port
      ? { type: 'addNode', node, after: { nodeId: row.node.id, port } }
      : { type: 'addNode', node };
    pendingFocus.current = node.id;
    closeMenu();
    draft.dispatch(op);
    draft.select(node.id);
  }

  function connectTo(row: OutlineRow, targetId: string) {
    const port = connectPort ?? primaryPort(row.node);
    if (!port) return;
    pendingFocus.current = row.node.id;
    closeMenu();
    draft.dispatch({ type: 'connect', edge: { id: freeEdgeId(manifest, row.node.id), from: row.node.id, fromPort: port, to: targetId } });
  }

  function deleteNode(row: OutlineRow) {
    const index = rows.findIndex((entry) => entry.node.id === row.node.id);
    const target = rows[index + 1]?.node.id ?? rows[index - 1]?.node.id ?? null;
    if (target) pendingFocus.current = target;
    closeMenu();
    draft.dispatch({ type: 'removeNode', nodeId: row.node.id });
    draft.select(target);
  }

  function issueCount(nodeId: string): number {
    return draft.issues.filter((issue) => issue.nodeId === nodeId).length;
  }

  function renderMenu(row: OutlineRow) {
    const node = row.node;
    const ports = NODE_PORTS[node.kind];
    const incoming = manifest.workflow.edges.filter((edge) => edge.to === node.id);
    const labelOf = (id: string) => manifest.workflow.nodes.find((entry) => entry.id === id)?.label ?? id;
    const targets = manifest.workflow.nodes.filter((entry) => entry.id !== node.id && entry.kind !== 'trigger');

    const item = (key: string, text: string, onClick: () => void) => (
      <button
        key={key}
        type="button"
        role="menuitem"
        onClick={onClick}
      >
        {text}
      </button>
    );

    let items: React.ReactNode;
    if (view === 'add') {
      items = ADDABLE_KINDS.map((kind) => item(
        `add-${kind}`,
        KIND_LABELS[kind],
        () => addStepAfter(row, kind),
      ));
    } else if (view === 'connect-port') {
      items = ports.map((port) => item(
        `port-${port}`,
        `From the “${port}” port`,
        () => { setConnectPort(port); setView('connect-target'); },
      ));
    } else if (view === 'connect-target') {
      items = targets.map((target) => item(
        `to-${target.id}`,
        `To ${target.label}`,
        () => connectTo(row, target.id),
      ));
      if (targets.length === 0) items = <p className="studio-menu-note">No step to connect to.</p>;
    } else if (view === 'disconnect') {
      items = incoming.map((edge) => item(
        `disconnect-${edge.id}`,
        `From ${labelOf(edge.from)} (${edge.fromPort})`,
        () => {
          pendingFocus.current = node.id;
          closeMenu();
          draft.dispatch({ type: 'disconnect', edgeId: edge.id });
        },
      ));
    } else {
      items = (
        <>
          {item('add', 'Add step after', () => setView('add'))}
          {ports.length > 0 && item('connect', 'Connect to…', () => {
            if (ports.length > 1) setView('connect-port');
            else { setConnectPort(ports[0]); setView('connect-target'); }
          })}
          {incoming.length > 0 && item('disconnect-open', 'Disconnect', () => setView('disconnect'))}
          {node.kind !== 'trigger' && item('delete', 'Delete', () => deleteNode(row))}
        </>
      );
    }

    return (
      <div
        id={`studio-menu-${node.id}`}
        className="studio-node-menu"
        role="menu"
        tabIndex={-1}
        aria-label={`Actions for ${node.label}`}
        onKeyDown={(event) => handleMenuKeyDown(event, node.id)}
      >
        {items}
      </div>
    );
  }

  return (
    <section className="studio-panel" aria-label="Workflow outline">
      <h2 className="type-heading-2">Outline</h2>
      <p className="studio-panel-note">Steps run top to bottom. Branch steps name the outcome that reaches them.</p>
      <ol className="studio-outline" aria-label="Workflow outline">
        {rows.map((row) => {
          const node = row.node;
          const count = issueCount(node.id);
          const selected = draft.selectedIds.includes(node.id);
          const rowName = `${node.label} ${KIND_LABELS[node.kind]}${row.branchPort ? ` If ${row.branchPort}` : ''}${node.groupId ? ` Group ${node.groupId}` : ''}${count ? ` ${count} issue${count === 1 ? '' : 's'}` : ''}`;
          return (
            <li key={node.id} className="studio-outline-item" data-node-id={node.id}>
              <div className="studio-outline-row">
                <button
                  type="button"
                  id={`studio-node-row-${node.id}`}
                  className="studio-outline-button"
                  aria-label={rowName}
                  aria-pressed={selected}
                  onClick={(event) => (event.shiftKey ? draft.toggleSelected(node.id) : draft.select(node.id))}
                >
                  <span className="studio-node-label">{node.label}{' '}</span>
                  <span className="studio-kind-chip">{KIND_LABELS[node.kind]}{' '}</span>
                  {node.groupId && <span className="studio-group-chip">Group {node.groupId}{' '}</span>}
                  {row.branchPort && <span className="studio-branch-label">If {row.branchPort}{' '}</span>}
                  {count > 0 && <span className="studio-issue-badge" aria-hidden="true">{count}</span>}
                </button>
                <button
                  type="button"
                  id={`studio-menu-button-${node.id}`}
                  className="studio-node-actions"
                  aria-label={`Actions for ${node.label}`}
                  aria-haspopup="menu"
                  aria-expanded={openFor === node.id}
                  onClick={() => (openFor === node.id ? closeMenu() : openMenu(node.id))}
                >
                  <span aria-hidden="true">⋯</span>
                </button>
              </div>
              {openFor === node.id && renderMenu(row)}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
