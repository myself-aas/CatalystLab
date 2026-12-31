import { useMemo } from 'react';
import { dependenciesFor, mindMapBranches, treeRows, type StudioDependencyLink } from './studioProjections';
import { KIND_LABELS } from './OutlineEditor';
import type { AgentDraft } from './useAgentDraft';

/**
 * Non-canvas studio views (Plan 02 Task 6). Each renders a Task 2 projection
 * of the same manifest and shares the draft's selection — clicking any step
 * anywhere selects it everywhere. Views edit nothing themselves; structural
 * edits keep flowing through the canvas and outline `ManifestOp`s.
 */

export function TreeView({ draft }: { draft: AgentDraft }) {
  const rows = useMemo(() => treeRows(draft.manifest), [draft.manifest]);
  return (
    <section className="studio-panel" aria-label="Workflow tree">
      <h2 className="type-heading-2">Tree</h2>
      <p className="studio-panel-note">Steps indent under the step that reaches them. Branch steps name the outcome that reaches them.</p>
      <ol className="studio-tree">
        {rows.map((row, index) => {
          const node = row.node;
          const selected = draft.selectedId === node.id;
          const name = `${node.label} ${KIND_LABELS[node.kind]}${row.viaPort ? ` If ${row.viaPort}` : ''}${row.cyclic ? ' cycle' : ''}${row.repeated && !row.cyclic ? ' again' : ''}`;
          return (
            <li
              key={`${row.node.id}-${row.edgeId ?? 'root'}-${index}`}
              className="studio-tree-item"
              style={{ '--tree-depth': row.depth } as React.CSSProperties}
            >
              <button
                type="button"
                className="studio-tree-button"
                aria-label={name}
                aria-pressed={selected}
                onClick={() => draft.select(node.id)}
              >
                <span className="studio-tree-label">{node.label}{' '}</span>
                <span className="studio-kind-chip">{KIND_LABELS[node.kind]}{' '}</span>
                {row.viaPort && <span className="studio-branch-label">If {row.viaPort}{' '}</span>}
                {row.cyclic && <span className="studio-tree-flag">cycle </span>}
                {!row.cyclic && row.repeated && <span className="studio-tree-flag">again </span>}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function DependencyButtons({
  draft,
  links,
  emptyText,
}: {
  draft: AgentDraft;
  links: StudioDependencyLink[];
  emptyText: string;
}) {
  if (links.length === 0) return <p className="studio-panel-note">{emptyText}</p>;
  return (
    <ul className="studio-deps-list">
      {links.map((link, index) => (
        <li key={`${link.edgeId}-${index}`}>
          <button
            type="button"
            className="studio-deps-button"
            aria-pressed={draft.selectedId === link.nodeId}
            onClick={() => draft.select(link.nodeId)}
          >
            <span>{link.label}</span>
            <span className="studio-branch-label">via {link.viaPort}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function DependencyView({ draft }: { draft: AgentDraft }) {
  const selected = draft.manifest.workflow.nodes.find((node) => node.id === draft.selectedId);
  const dependencies = useMemo(
    () => (draft.selectedId ? dependenciesFor(draft.manifest, draft.selectedId) : null),
    [draft.manifest, draft.selectedId],
  );
  return (
    <section className="studio-panel" aria-label="Dependencies">
      <h2 className="type-heading-2">Dependencies</h2>
      {selected && dependencies ? (
        <>
          <p className="studio-panel-note">
            What “{selected.label}” depends on, and what depends on it. Select any step to inspect it in the outline and canvas.
          </p>
          <div className="studio-deps-grid">
            <div>
              <h3 className="type-heading-3">Depends on</h3>
              <DependencyButtons draft={draft} links={dependencies.upstream} emptyText="Nothing feeds into this step." />
            </div>
            <div>
              <h3 className="type-heading-3">Used by</h3>
              <DependencyButtons draft={draft} links={dependencies.downstream} emptyText="No step follows this one." />
            </div>
          </div>
        </>
      ) : (
        <p className="studio-panel-note">Select a step to see what it depends on and what depends on it.</p>
      )}
    </section>
  );
}

export function MindMapView({ draft }: { draft: AgentDraft }) {
  const mindMap = useMemo(() => mindMapBranches(draft.manifest), [draft.manifest]);
  const labelById = useMemo(
    () => new Map(draft.manifest.workflow.nodes.map((node) => [node.id, node])),
    [draft.manifest],
  );
  return (
    <section className="studio-panel" aria-label="Mind map">
      <h2 className="type-heading-2">Mind map</h2>
      <p className="studio-panel-note">The agent at the center, one branch per way the workflow sets out from its trigger.</p>
      <div className="studio-mindmap-center">
        <p className="studio-mindmap-center-title">{mindMap.center.title}</p>
        <p className="studio-mindmap-center-subtitle">{mindMap.center.subtitle}</p>
      </div>
      <div className="studio-mindmap-branches">
        {mindMap.branches.map((branch) => (
          <section key={branch.id} className="studio-mindmap-branch" aria-label={`Mind map branch ${branch.title}`}>
            <h3 className="type-heading-3">
              {branch.title}
              {branch.viaPort && <span className="studio-branch-label"> via {branch.viaPort}</span>}
            </h3>
            <div className="studio-mindmap-chips">
              {branch.nodeIds.map((nodeId) => {
                const node = labelById.get(nodeId);
                if (!node) return null;
                return (
                  <button
                    key={nodeId}
                    type="button"
                    className="studio-mindmap-chip"
                    aria-pressed={draft.selectedId === nodeId}
                    onClick={() => draft.select(nodeId)}
                  >
                    {node.label}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}
