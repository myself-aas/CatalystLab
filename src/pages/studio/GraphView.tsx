import { useMemo } from 'react';
import { Workflow, type WorkflowEdge, type WorkflowNode } from '../../components/ui/chatcn/workflow';
import type { TaskStatus } from '../../components/ui/chatcn/task';
import type { RunDetail } from '../../agents/apiTypes';
import type { AgentManifest } from '../../agents/manifest';
import { KIND_LABELS } from './OutlineEditor';

/**
 * Maps the draft manifest plus a run's event log onto chatcn graph nodes:
 * finished steps are `done`, the step awaiting an approval decision is
 * `blocked`, the currently executing step is `in-progress`, and the failing
 * step of a failed run is `failed`. Steps a settled run never reached are
 * `skipped` (or `cancelled` for a cancelled run). Edges leaving a named port
 * (condition `true`/`false`, approval `approved`/`rejected`) carry the port
 * as their label. Stored node positions carry through as manual coordinates;
 * nodes without one keep the graph's automatic layout.
 */
export function toWorkflowGraph(
  manifest: AgentManifest,
  run: RunDetail | null,
): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } {
  const statusByNode = new Map<string, TaskStatus>();
  const startedAtByNode = new Map<string, number>();
  const durationByNode = new Map<string, number>();

  if (run) {
    const finished = new Set<string>();
    const startedOrder: string[] = [];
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
      statusByNode.set(node.id, status);
    }
  } else {
    for (const node of manifest.workflow.nodes) statusByNode.set(node.id, 'pending');
  }

  const detailFor = (node: AgentManifest['workflow']['nodes'][number]): string => {
    if (node.kind === 'tool') return node.config.toolId;
    if (node.kind === 'llm') return `${manifest.model.provider} · ${manifest.model.modelId}`;
    return KIND_LABELS[node.kind];
  };

  const nodes: WorkflowNode[] = manifest.workflow.nodes.map((node) => {
    const mapped: WorkflowNode = {
      id: node.id,
      label: node.label,
      detail: detailFor(node),
      status: statusByNode.get(node.id) ?? 'pending',
    };
    if (node.position) {
      mapped.x = node.position.x;
      mapped.y = node.position.y;
    }
    const duration = durationByNode.get(node.id);
    if (duration !== undefined) mapped.durationMs = duration;
    if (mapped.status === 'in-progress') {
      const started = startedAtByNode.get(node.id);
      if (started !== undefined) mapped.startedAt = started;
    }
    return mapped;
  });

  const knownIds = new Set(manifest.workflow.nodes.map((node) => node.id));
  const edges: WorkflowEdge[] = manifest.workflow.edges
    .filter((edge) => knownIds.has(edge.from) && knownIds.has(edge.to))
    .map((edge): WorkflowEdge => (edge.fromPort === 'next'
      ? { from: edge.from, to: edge.to }
      : { from: edge.from, to: edge.to, label: edge.fromPort }));

  return { nodes, edges };
}

interface GraphViewProps {
  manifest: AgentManifest;
  run: RunDetail | null;
  selectedId: string | null;
  onSelect(id: string): void;
}

/** Interactive workflow graph sharing the outline's selection: pan and zoom the canvas, select steps. Direct node/port editing builds on this surface in later Plan 02 tasks. */
export function GraphView({ manifest, run, selectedId, onSelect }: GraphViewProps) {
  const { nodes, edges } = useMemo(() => toWorkflowGraph(manifest, run), [manifest, run]);
  const running = nodes.some((node) => node.status === 'in-progress');
  return (
    <section className="studio-panel studio-graph-panel" aria-label="Workflow graph">
      <h2 className="type-heading-2">Graph</h2>
      <Workflow
        nodes={nodes}
        edges={edges}
        running={running}
        selectedId={selectedId ?? undefined}
        onSelect={onSelect}
        interactive
        label="Workflow graph"
      />
      <p className="studio-panel-note">Drag the canvas to pan; use the zoom controls or Ctrl+wheel to zoom. Selecting a step here highlights it in the outline, and the other way round.</p>
    </section>
  );
}
