import type { ManifestIssue } from '../../agents/checkManifest';
import type { AgentDraft } from './useAgentDraft';

/** Every checkManifest issue; choosing one selects (and focuses) its node. */
export function IssueList({ draft }: { draft: AgentDraft }) {
  const { issues, manifest } = draft;

  function targetFor(issue: ManifestIssue): string | null {
    if (issue.nodeId) return issue.nodeId;
    if (issue.edgeId) return manifest.workflow.edges.find((edge) => edge.id === issue.edgeId)?.from ?? null;
    return null;
  }

  function handleSelect(issue: ManifestIssue) {
    const targetId = targetFor(issue);
    if (!targetId) return;
    draft.select(targetId);
    document.getElementById(`studio-node-row-${targetId}`)?.focus();
  }

  return (
    <section className="studio-panel" aria-label="Workflow issues">
      <h2 className="type-heading-2">Issues{issues.length ? ` (${issues.length})` : ''}</h2>
      {issues.length === 0 ? (
        <p className="studio-panel-note">No issues. This agent can be published.</p>
      ) : (
        <ul className="studio-issue-list">
          {issues.map((issue, index) => {
            const targetId = targetFor(issue);
            return (
              <li key={`${issue.code}-${issue.nodeId ?? issue.edgeId ?? 'graph'}-${index}`}>
                {targetId ? (
                  <button type="button" className="studio-issue-button" onClick={() => handleSelect(issue)}>
                    {issue.message}
                  </button>
                ) : (
                  <span className="studio-issue-text">{issue.message}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
