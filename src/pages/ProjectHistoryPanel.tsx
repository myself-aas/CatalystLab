import { useEffect, useRef } from 'react';
import type { ProjectFiles } from './workspaceTemplates';
import { compareRevisionFiles, type ProjectRevision } from './workspaceHistory';
import './workspace-history.css';

interface ProjectHistoryPanelProps {
  revisions: ProjectRevision[];
  currentFiles: ProjectFiles;
  onRestore: (revision: ProjectRevision) => void;
  open: boolean;
  error: string;
  onClose: () => void;
}

export function ProjectHistoryPanel({ revisions, currentFiles, onRestore, open, error, onClose }: ProjectHistoryPanelProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!open || !headingRef.current) return;
    headingRef.current.focus({ preventScroll: true });
    headingRef.current.scrollIntoView?.({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [open]);

  return (
    <section id="workspace-project-history" className="workspace-history-panel" aria-label="Project history" hidden={!open} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
      <header><div><h2 id="workspace-project-history-title" ref={headingRef} tabIndex={-1}>Project history</h2><p>Compare code checkpoints and restore one as a new revision.</p></div><span>Code history only</span><button type="button" onClick={onClose}>Close</button></header>
      {error && <p role="alert">{error}</p>}
      {revisions.length === 0 && !error ? <p>No saved checkpoints yet.</p> : null}
      <div className="workspace-history-list">
        {revisions.map((revision) => {
          const changes = compareRevisionFiles(revision.files, currentFiles);
          return (
            <article className="workspace-history-entry" key={revision.id}>
              <div className="workspace-history-entry-heading">
                <div><strong>{revision.name}</strong><span>Revision {revision.revision} · {revision.source} · {new Date(revision.createdAt).toLocaleString()}</span></div>
                <button type="button" aria-label={`Restore ${revision.name}`} onClick={() => onRestore(revision)}>Restore</button>
              </div>
              {changes.length === 0 ? <p className="workspace-history-no-diff">This checkpoint matches the current code.</p> : (
                <div className="workspace-history-changes">
                  {changes.map((change) => (
                    <section key={change.path} aria-label={`Compare ${change.path}`}>
                      <h3>{change.path}<span>{change.kind}</span></h3>
                      <div className="workspace-history-columns">
                        <div><h4>Checkpoint</h4><pre>{change.before ?? 'File did not exist'}</pre></div>
                        <div><h4>Current</h4><pre>{change.after ?? 'File removed'}</pre></div>
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
      <p className="workspace-history-disclaimer"><strong>Note:</strong> Restoring changes code only. It does not roll back database rows, uploaded data, or external services.</p>
    </section>
  );
}
