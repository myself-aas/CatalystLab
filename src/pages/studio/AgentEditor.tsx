import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import useSWR from 'swr';
import type { AgentDetail, RunDetail } from '../../agents/apiTypes';
import { workspaceFetcher } from '../workspaceApi';
import { IssueList } from './IssueList';
import { NodeInspector } from './NodeInspector';
import { OutlineEditor } from './OutlineEditor';
import { RunPanel } from './RunPanel';
import { DependencyView, MindMapView, TreeView } from './StudioViews';
import { useAgentDraft } from './useAgentDraft';
import { VersionPanel } from './VersionPanel';

const GraphView = lazy(() => import('./GraphView').then((module) => ({ default: module.GraphView })));

interface RunDetailResponse { ok: boolean; run: RunDetail }

type StudioPanel = 'outline' | 'inspector' | 'run';
const STUDIO_PANELS: readonly StudioPanel[] = ['outline', 'inspector', 'run'];
type StudioView = 'canvas' | 'tree' | 'dependencies' | 'mindmap';
const STUDIO_VIEWS: readonly { id: StudioView; label: string }[] = [
  { id: 'canvas', label: 'Canvas' },
  { id: 'tree', label: 'Tree' },
  { id: 'dependencies', label: 'Dependencies' },
  { id: 'mindmap', label: 'Mind map' },
];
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



/**
 * The per-agent editor: outline + inspector + issues + versions. At narrow
 * widths the outline, inspector and run panels become keyboard-operable tabs
 * (the ProjectWorkspace pattern); issues and versions stay below either way.
 */
export function AgentEditor({ owner, agent }: { owner: string; agent: AgentDetail }) {
  const draft = useAgentDraft(owner, agent);
  const narrow = useNarrowStudio();
  const [panel, setPanel] = useState<StudioPanel>('outline');
  const [studioView, setStudioView] = useState<StudioView>('canvas');
  const panelTabs = useRef<Partial<Record<StudioPanel, HTMLButtonElement | null>>>({});
  const [runId, setRunId] = useState<string | null>(null);
  const [tabVisible, setTabVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  useEffect(() => {
    const update = () => setTabVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  // Poll an active run once a second; stop at a settled status, while the
  // tab is hidden, or when no run is selected.
  const { data: runData } = useSWR<RunDetailResponse>(
    runId ? [`/api/agents/${encodeURIComponent(agent.id)}/runs/${encodeURIComponent(runId)}`, owner] as const : null,
    ([url]) => workspaceFetcher<RunDetailResponse>(url),
    {
      refreshInterval: (latest) => {
        const status = latest?.run?.status;
        return tabVisible && (status === 'queued' || status === 'running') ? 1000 : 0;
      },
    },
  );
  const run = runData?.run ?? null;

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

  const viewSwitcher = (
    <div className="studio-view-switcher" role="group" aria-label="Studio view">
      {STUDIO_VIEWS.map((view) => (
        <button
          key={view.id}
          type="button"
          aria-pressed={studioView === view.id}
          onClick={() => setStudioView(view.id)}
        >
          {view.label}
        </button>
      ))}
    </div>
  );
  const primaryView = studioView === 'canvas' ? (
    <Suspense fallback={<p className="studio-panel-note" role="status">Loading graph…</p>}>
      <GraphView draft={draft} run={run} />
    </Suspense>
  ) : studioView === 'tree' ? (
    <TreeView draft={draft} />
  ) : studioView === 'dependencies' ? (
    <DependencyView draft={draft} />
  ) : (
    <MindMapView draft={draft} />
  );
  const outlinePanel = (
    <>
      {viewSwitcher}
      {primaryView}
      <OutlineEditor draft={draft} />
    </>
  );
  const inspectorPanel = <NodeInspector draft={draft} />;
  const runPanel = (
    <RunPanel draft={draft} agentId={agent.id} owner={owner} run={run} runId={runId} onRunIdChange={setRunId} />
  );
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
