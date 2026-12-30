import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AgentDetail } from '../../agents/apiTypes';
import { IssueList } from './IssueList';
import { NodeInspector } from './NodeInspector';
import { OutlineEditor } from './OutlineEditor';
import { useAgentDraft } from './useAgentDraft';
import { VersionPanel } from './VersionPanel';

type StudioPanel = 'outline' | 'inspector' | 'run';
const STUDIO_PANELS: readonly StudioPanel[] = ['outline', 'inspector', 'run'];
const PANEL_LABELS: Record<StudioPanel, string> = { outline: 'Outline', inspector: 'Inspector', run: 'Run' };
const NARROW_STUDIO_QUERY = '(max-width: 900px)';

function useNarrowStudio() {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && (typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_STUDIO_QUERY).matches : window.innerWidth <= 760));
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      const update = () => setNarrow(window.innerWidth <= 760);
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const query = window.matchMedia(NARROW_STUDIO_QUERY);
    const update = () => setNarrow(query.matches);
    update();
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', update);
      return () => query.removeEventListener('change', update);
    }
    query.addListener?.(update);
    return () => query.removeListener?.(update);
  }, []);
  return narrow;
}

function RunPlaceholder() {
  return (
    <section className="studio-panel" aria-label="Run">
      <h2 className="type-heading-2">Run</h2>
      <p className="studio-panel-note">Simulation controls arrive in the next slice.</p>
    </section>
  );
}

/**
 * The per-agent editor: outline + inspector + issues + versions. At narrow
 * widths the outline, inspector and run panels become keyboard-operable tabs
 * (the LabWorkspace pattern); issues and versions stay below either way.
 */
export function AgentEditor({ owner, agent }: { owner: string; agent: AgentDetail }) {
  const draft = useAgentDraft(owner, agent);
  const narrow = useNarrowStudio();
  const [panel, setPanel] = useState<StudioPanel>('outline');
  const panelTabs = useRef<Partial<Record<StudioPanel, HTMLButtonElement | null>>>({});

  function navigatePanels(event: React.KeyboardEvent, current: StudioPanel) {
    const index = STUDIO_PANELS.indexOf(current);
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % STUDIO_PANELS.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + STUDIO_PANELS.length) % STUDIO_PANELS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = STUDIO_PANELS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const next = STUDIO_PANELS[nextIndex];
    setPanel(next);
    panelTabs.current[next]?.focus();
  }

  const saveText = draft.save.status === 'saved' ? 'Saved' : draft.save.status === 'saving' ? 'Saving changes…' : 'Could not save';

  const outlinePanel = <OutlineEditor draft={draft} />;
  const inspectorPanel = <NodeInspector draft={draft} />;
  const runPanel = <RunPlaceholder />;
  const belowPanels = (
    <>
      <IssueList draft={draft} />
      <VersionPanel draft={draft} agentId={agent.id} owner={owner} />
    </>
  );

  const tabbedPanel = (name: StudioPanel, content: React.ReactNode) => (
    <div
      key={name}
      id={`studio-panel-${name}`}
      role="tabpanel"
      aria-labelledby={`studio-tab-${name}`}
      hidden={panel !== name}
    >
      {content}
    </div>
  );

  return (
    <div className="studio-editor">
      <div className="studio-editor-toolbar">
        <Link className="studio-back-link" to="/studio">Back to agents</Link>
        <h2 className="studio-agent-title">{draft.manifest.name || agent.name}</h2>
        <span className="studio-save-status" role="status" aria-label="Save status">{saveText}</span>
        <div className="studio-toolbar-actions">
          <button type="button" onClick={draft.undo} disabled={!draft.canUndo}>Undo</button>
          <button type="button" onClick={draft.redo} disabled={!draft.canRedo}>Redo</button>
        </div>
      </div>

      {draft.notice && <p className="studio-notice" role="status">{draft.notice}</p>}
      {draft.error && <p className="studio-op-error" role="alert">{draft.error}</p>}

      {draft.save.status === 'error' && (
        <div className="studio-save-error" role="alert">
          <span>{draft.save.error}</span>
          <div className="studio-save-actions">
            {draft.save.conflict ? (
              <>
                <button type="button" onClick={() => void draft.overwrite()}>Save my version</button>
                <button type="button" onClick={() => void draft.reloadFromServer()}>Discard local changes</button>
              </>
            ) : (
              <button type="button" onClick={() => void draft.save.retry()}>Retry save</button>
            )}
          </div>
        </div>
      )}

      {narrow ? (
        <>
          <div className="studio-tabs" role="tablist" aria-label="Studio panels" aria-orientation="horizontal">
            {STUDIO_PANELS.map((name) => (
              <button
                key={name}
                ref={(element) => { panelTabs.current[name] = element; }}
                id={`studio-tab-${name}`}
                type="button"
                role="tab"
                aria-selected={panel === name}
                aria-controls={`studio-panel-${name}`}
                tabIndex={panel === name ? 0 : -1}
                onClick={() => setPanel(name)}
                onKeyDown={(event) => navigatePanels(event, name)}
              >
                {PANEL_LABELS[name]}
              </button>
            ))}
          </div>
          {tabbedPanel('outline', outlinePanel)}
          {tabbedPanel('inspector', inspectorPanel)}
          {tabbedPanel('run', runPanel)}
        </>
      ) : (
        <div className="studio-editor-grid">
          <div className="studio-editor-column">{outlinePanel}</div>
          <div className="studio-editor-column">
            {inspectorPanel}
            {runPanel}
          </div>
        </div>
      )}

      <div className="studio-editor-below">{belowPanels}</div>
    </div>
  );
}
