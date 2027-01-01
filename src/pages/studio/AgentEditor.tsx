import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import useSWR from 'swr';
import type { AgentDetail, RunDetail } from '../../agents/apiTypes';
import { workspaceFetcher } from '../workspaceApi';
import { IssueList } from './IssueList';
import { NodeInspector } from './NodeInspector';
import { OutlineEditor, newNodeForKind, primaryPort } from './OutlineEditor';
import type { NodeKind } from '../../agents/manifest';
import { copyIdsFor } from '../../agents/ops';
import { ConversationPanel } from './ConversationPanel';

import { DependencyView, MindMapView, TreeView } from './StudioViews';
import { StudioCommandPalette, type StudioCommand } from './StudioCommandPalette';
import { useAgentDraft } from './useAgentDraft';
import { VersionPanel } from './VersionPanel';
import { ProfilePanel } from './ProfilePanel';

const GraphView = lazy(() => import('./GraphView').then((module) => ({ default: module.GraphView })));
// Lazy like GraphView: keeps the studio route chunk inside its bundle
// budget (Plan 08; the budget script counts static imports only).
const DeployPanel = lazy(() => import('./DeployPanel').then((module) => ({ default: module.DeployPanel })));
const ObservabilityPanel = lazy(() => import('./ObservabilityPanel').then((module) => ({ default: module.ObservabilityPanel })));
const RunPanel = lazy(() => import('./RunPanel').then((module) => ({ default: module.RunPanel })));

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
type StudioThemeMode = 'system' | 'light' | 'dark';

function useSystemDark() {
  const [dark, setDark] = useState(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-color-scheme: dark)').matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setDark(query.matches);
    update();
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', update);
      return () => query.removeEventListener('change', update);
    }
    query.addListener?.(update);
    return () => query.removeListener?.(update);
  }, []);
  return dark;
}
const INSPECTOR_MIN_WIDTH = 240;
const INSPECTOR_MAX_WIDTH = 560;
const INSPECTOR_DEFAULT_WIDTH = 340;

function clampInspectorWidth(value: number): number {
  return Math.max(INSPECTOR_MIN_WIDTH, Math.min(INSPECTOR_MAX_WIDTH, value));
}

const PALETTE_ADD_KINDS: readonly { kind: NodeKind; label: string }[] = [
  { kind: 'llm', label: 'Add model step' },
  { kind: 'tool', label: 'Add tool step' },
  { kind: 'condition', label: 'Add condition step' },
  { kind: 'approval', label: 'Add approval step' },
  { kind: 'output', label: 'Add output step' },
];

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
export function AgentEditor({
  owner,
  agent,
  compilerEnabled = false,
}: {
  owner: string;
  agent: AgentDetail;
  compilerEnabled?: boolean;
}) {
  const draft = useAgentDraft(owner, agent);
  const narrow = useNarrowStudio();
  const [panel, setPanel] = useState<StudioPanel>('outline');
  const [studioView, setStudioView] = useState<StudioView>('canvas');
  const panelTabs = useRef<Partial<Record<StudioPanel, HTMLButtonElement | null>>>({});
  const [runId, setRunId] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const commandsButtonRef = useRef<HTMLButtonElement | null>(null);
  const [conversationOpen, setConversationOpen] = useState(false);
  const conversationButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeConversation = useCallback(() => {
    setConversationOpen(false);
    conversationButtonRef.current?.focus();
  }, []);
  const [inspectorWidth, setInspectorWidth] = useState<number>(() => {
    if (typeof window === 'undefined') return INSPECTOR_DEFAULT_WIDTH;
    try {
      const raw = window.localStorage.getItem(`clab.studioInspectorWidth:${owner}`);
      const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
      return Number.isFinite(parsed) ? clampInspectorWidth(parsed) : INSPECTOR_DEFAULT_WIDTH;
    } catch {
      return INSPECTOR_DEFAULT_WIDTH;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(`clab.studioInspectorWidth:${owner}`, String(inspectorWidth));
    } catch {
      // Storage may be unavailable (private mode); the width simply does not persist.
    }
  }, [inspectorWidth, owner]);

  const systemDark = useSystemDark();
  const [themeMode, setThemeMode] = useState<StudioThemeMode>(() => {
    if (typeof window === 'undefined') return 'system';
    try {
      const stored = window.localStorage.getItem(`clab.studioTheme:${owner}`);
      return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system';
    } catch {
      return 'system';
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(`clab.studioTheme:${owner}`, themeMode);
    } catch {
      // Storage may be unavailable (private mode); the choice simply does not persist.
    }
  }, [themeMode, owner]);
  const effectiveTheme = themeMode === 'system' ? (systemDark ? 'dark' : 'light') : themeMode;

  // Ctrl/Cmd+K opens the command palette from anywhere in the editor except
  // while typing in a field (where the shortcut stays the browser's).
  // Ctrl/Cmd+D duplicates the selection; Delete/Backspace removes it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable));
      if (editing) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'k') {
        event.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && key === 'd') {
        event.preventDefault();
        selectionShortcutRef.current.duplicate();
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        selectionShortcutRef.current.remove();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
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

  function addStepAfterSelected(kind: NodeKind) {
    const node = newNodeForKind(draft.manifest, kind);
    const selected = draft.manifest.workflow.nodes.find((entry) => entry.id === draft.selectedId);
    const port = selected ? primaryPort(selected) : null;
    draft.dispatch(port && selected
      ? { type: 'addNode', node, after: { nodeId: selected.id, port } }
      : { type: 'addNode', node });
    draft.select(node.id);
    setPanel('outline');
  }

  // Selection-aware commands (item 174): act on the whole multi-selection.
  function duplicateSelection() {
    const ids = draft.selectedIds;
    if (ids.length === 0) return;
    const mapping = copyIdsFor(draft.manifest, ids);
    draft.dispatch({ type: 'duplicateNodes', nodeIds: ids });
    draft.setSelection(ids.map((id) => mapping[id]));
  }

  function deleteSelection() {
    if (draft.selectedIds.length === 0) return;
    draft.dispatch({ type: 'removeNodes', nodeIds: draft.selectedIds });
  }

  function groupSelection() {
    if (draft.selectedIds.length < 2) return;
    const taken = new Set(draft.manifest.workflow.nodes.map((node) => node.groupId).filter((id): id is string => Boolean(id)));
    let counter = 1;
    while (taken.has(`g-${counter}`)) counter += 1;
    draft.dispatch({ type: 'groupNodes', nodeIds: draft.selectedIds, groupId: `g-${counter}` });
  }

  function selectActiveGroup() {
    const active = draft.manifest.workflow.nodes.find((node) => node.id === draft.selectedId);
    if (!active?.groupId) return;
    const members = draft.manifest.workflow.nodes
      .filter((node) => node.groupId === active.groupId && node.id !== active.id)
      .map((node) => node.id);
    draft.setSelection([...members, active.id]);
  }

  const selectionShortcutRef = useRef({ duplicate: duplicateSelection, remove: deleteSelection });
  selectionShortcutRef.current = { duplicate: duplicateSelection, remove: deleteSelection };

  function closePalette() {
    setPaletteOpen(false);
    commandsButtonRef.current?.focus();
  }

  const selectedNodeForPalette = draft.manifest.workflow.nodes.find((entry) => entry.id === draft.selectedId);
  const paletteCommands: StudioCommand[] = [
    ...PALETTE_ADD_KINDS.map(({ kind, label }) => ({
      id: `add-${kind}`,
      label,
      hint: selectedNodeForPalette ? `After “${selectedNodeForPalette.label}”` : 'Appends at the end',
      run: () => addStepAfterSelected(kind),
    })),
    ...STUDIO_VIEWS.map((view) => ({
      id: `view-${view.id}`,
      label: `Show ${view.label.toLowerCase()} view`,
      run: () => {
        setStudioView(view.id);
        setPanel('outline');
      },
    })),
    { id: 'undo', label: 'Undo', hint: draft.canUndo ? undefined : 'Nothing to undo', run: () => draft.undo() },
    { id: 'redo', label: 'Redo', hint: draft.canRedo ? undefined : 'Nothing to redo', run: () => draft.redo() },
    {
      id: 'duplicate-selection',
      label: 'Duplicate selected steps',
      hint: draft.selectedIds.length > 0 ? `${draft.selectedIds.length} selected` : 'Select steps first (Shift-click)',
      run: () => duplicateSelection(),
    },
    {
      id: 'group-selection',
      label: 'Group selected steps',
      hint: draft.selectedIds.length >= 2 ? `${draft.selectedIds.length} selected` : 'Select at least two steps (Shift-click)',
      run: () => groupSelection(),
    },
    {
      id: 'delete-selection',
      label: 'Delete selected steps',
      hint: draft.selectedIds.length > 0 ? `${draft.selectedIds.length} selected` : 'Select steps first (Shift-click)',
      run: () => deleteSelection(),
    },
    {
      id: 'publish',
      label: 'Publish version',
      hint: 'Goes to the Versions panel',
      run: () => document.getElementById('studio-publish-button')?.focus(),
    },
    {
      id: 'start-run',
      label: 'Start run',
      hint: 'Goes to the Run panel',
      run: () => document.getElementById('studio-start-run-button')?.focus(),
    },
  ];

  function handleSeparatorKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    let next: number | null = null;
    if (event.key === 'ArrowLeft') next = inspectorWidth + 16;
    else if (event.key === 'ArrowRight') next = inspectorWidth - 16;
    else if (event.key === 'Home') next = INSPECTOR_MIN_WIDTH;
    else if (event.key === 'End') next = INSPECTOR_MAX_WIDTH;
    if (next === null) return;
    event.preventDefault();
    setInspectorWidth(clampInspectorWidth(next));
  }

  function startSeparatorDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const startClientX = event.clientX;
    const startWidth = inspectorWidth;
    const onMove = (moveEvent: PointerEvent) => {
      setInspectorWidth(clampInspectorWidth(startWidth + (startClientX - moveEvent.clientX)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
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
    <Suspense fallback={null}>
      <RunPanel draft={draft} agentId={agent.id} owner={owner} run={run} runId={runId} onRunIdChange={setRunId} />
    </Suspense>
  );
  const belowPanels = (
    <>
      <IssueList draft={draft} />
      <VersionPanel draft={draft} agentId={agent.id} owner={owner} />
      <ProfilePanel draft={draft} agentId={agent.id} owner={owner} />
      <Suspense fallback={null}>
        <DeployPanel agentId={agent.id} owner={owner} />
      </Suspense>
      <Suspense fallback={null}>
        <ObservabilityPanel agentId={agent.id} owner={owner} />
      </Suspense>
    </>
  );

  const selectedNodesForBar = draft.manifest.workflow.nodes.filter((node) => draft.selectedIds.includes(node.id));
  const barActiveNode = selectedNodesForBar.find((node) => node.id === draft.selectedId);
  const barHasTrigger = selectedNodesForBar.some((node) => node.kind === 'trigger');
  const barHasGroup = selectedNodesForBar.some((node) => Boolean(node.groupId));
  const selectionBar = draft.selectedIds.length > 0 ? (
    <div className="studio-selection-bar" role="toolbar" aria-label="Selection commands">
      <span className="studio-selection-count">{draft.selectedIds.length} selected</span>
      <button type="button" onClick={duplicateSelection} disabled={barHasTrigger} title={barHasTrigger ? 'The trigger cannot be duplicated' : undefined}>
        Duplicate
      </button>
      <button type="button" onClick={groupSelection} disabled={draft.selectedIds.length < 2}>
        Group
      </button>
      <button
        type="button"
        disabled={!barHasGroup}
        onClick={() => draft.dispatch({ type: 'ungroupNodes', nodeIds: draft.selectedIds })}
      >
        Ungroup
      </button>
      {barActiveNode?.groupId && (
        <button type="button" onClick={selectActiveGroup}>Select group</button>
      )}
      <button type="button" onClick={deleteSelection} disabled={barHasTrigger} title={barHasTrigger ? 'The trigger cannot be removed' : undefined}>
        Delete
      </button>
    </div>
  ) : null;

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
    <div className={effectiveTheme === 'dark' ? 'studio-editor dark' : 'studio-editor'} data-studio-theme={effectiveTheme}>
      <div className="studio-editor-toolbar">
        <Link className="studio-back-link" to="/studio">Back to agents</Link>
        <h2 className="studio-agent-title">{draft.manifest.name || agent.name}</h2>
        <span className="studio-save-status" role="status" aria-label="Save status">{saveText}</span>
        <label className="studio-theme-control">
          Theme
          <select
            aria-label="Studio theme"
            value={themeMode}
            onChange={(event) => setThemeMode(event.target.value as StudioThemeMode)}
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <div className="studio-toolbar-actions">
          {compilerEnabled && (
            <button
              ref={conversationButtonRef}
              type="button"
              aria-expanded={conversationOpen}
              aria-controls="studio-conversation-panel"
              onClick={() => {
                if (conversationOpen) closeConversation();
                else setConversationOpen(true);
              }}
            >
              Describe a change
            </button>
          )}
          <button ref={commandsButtonRef} type="button" onClick={() => setPaletteOpen(true)}>Commands</button>
          <button type="button" onClick={draft.undo} disabled={!draft.canUndo}>Undo</button>
          <button type="button" onClick={draft.redo} disabled={!draft.canRedo}>Redo</button>
        </div>
      </div>

      {compilerEnabled && conversationOpen && (
        <div id="studio-conversation-panel">
          <ConversationPanel draft={draft} onClose={closeConversation} />
        </div>
      )}

      {draft.notice && <p className="studio-notice" role="status">{draft.notice}</p>}
      {draft.error && <p className="studio-op-error" role="alert">{draft.error}</p>}

      {selectionBar}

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
        <div
          className="studio-editor-grid"
          style={{ gridTemplateColumns: `minmax(0, 1fr) 0.75rem minmax(${INSPECTOR_MIN_WIDTH}px, ${inspectorWidth}px)` }}
        >
          <div className="studio-editor-column">{outlinePanel}</div>
          <div
            role="separator"
            aria-label="Resize inspector panel"
            aria-orientation="vertical"
            aria-valuemin={INSPECTOR_MIN_WIDTH}
            aria-valuemax={INSPECTOR_MAX_WIDTH}
            aria-valuenow={inspectorWidth}
            tabIndex={0}
            className="studio-split-separator"
            onKeyDown={handleSeparatorKeyDown}
            onPointerDown={startSeparatorDrag}
          />
          <div className="studio-editor-column">
            {inspectorPanel}
            {runPanel}
          </div>
        </div>
      )}

      <div className="studio-editor-below">{belowPanels}</div>

      {paletteOpen && <StudioCommandPalette commands={paletteCommands} onClose={closePalette} />}
    </div>
  );
}
