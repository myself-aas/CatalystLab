import type { WorkflowEdge, WorkflowNode } from '../../components/ui/chatcn/workflow';
import type { RunDetail } from '../../agents/apiTypes';
import type { AgentManifest } from '../../agents/manifest';
import { runNodeStates } from './studioCanvasModel';
import { StudioCanvas } from './StudioCanvas';
import { KIND_LABELS } from './OutlineEditor';
import type { AgentDraft } from './useAgentDraft';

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
  const states = runNodeStates(manifest, run);

  const detailFor = (node: AgentManifest['workflow']['nodes'][number]): string => {
    if (node.kind === 'tool') return node.config.toolId;
    if (node.kind === 'llm') return `${manifest.model.provider} · ${manifest.model.modelId}`;
    return KIND_LABELS[node.kind];
  };

  const nodes: WorkflowNode[] = manifest.workflow.nodes.map((node) => {
    const state = states.get(node.id) ?? { status: 'pending' as const };
    const mapped: WorkflowNode = {
      id: node.id,
      label: node.label,
      detail: detailFor(node),
      status: state.status,
    };
    if (node.position) {
      mapped.x = node.position.x;
      mapped.y = node.position.y;
    }
    if (state.durationMs !== undefined) mapped.durationMs = state.durationMs;
    if (state.status === 'in-progress' && state.startedAt !== undefined) mapped.startedAt = state.startedAt;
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
  draft: AgentDraft;
  run: RunDetail | null;
}

/** Editable workflow canvas sharing the outline's selection (Plan 02 Tasks 4–5). */
export function GraphView({ draft, run }: GraphViewProps) {
  return (
    <section className="studio-panel studio-graph-panel" aria-label="Workflow graph">
      <h2 className="type-heading-2">Graph</h2>
      <StudioCanvas draft={draft} run={run} />
      <p className="studio-panel-note">Drag a step to move it or drag a port to connect steps. Pan by dragging the canvas; zoom with the controls or Ctrl+wheel. Shift-click selects multiple steps — Alt+arrow then moves the whole selection, and the toolbar can duplicate, group, or delete it. The outline below remains the keyboard editor.</p>
    </section>
  );
}
