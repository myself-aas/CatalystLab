import { useEffect, useRef, useState, type ComponentRef, type KeyboardEvent } from 'react';
import {
  SandpackCodeEditor,
  SandpackLayout,
  SandpackPreview,
  SandpackProvider,
  SANDBOX_TEMPLATES,
  useSandpack,
} from '@codesandbox/sandpack-react/unstyled';
import type { ProjectFiles } from './workspaceTemplates';
import { cssVariableValue } from './workspaceTemplates';
import { FRAMEWORK_ADAPTERS } from './workspaceFrameworks';
import type { WorkspaceProject } from './workspaceTypes';
import type { ProjectSnapshot, SaveStatus } from './useProjectAutosave';
import { AppIcon } from '../components/AppIcon';
import { PromptComposer } from './PromptComposer';
import { ProjectHistoryPanel } from './ProjectHistoryPanel';
import { restoreProjectRevision } from './workspaceHistory';
import type { ProjectRevision } from './workspaceHistory';
import { workspaceFetcher, workspaceMutation } from './workspaceApi';
import { PreviewToolbar, PREVIEW_VIEWPORTS, type PreviewAnnotation, type PreviewViewport } from './PreviewToolbar';
import { applyVisualEdit, isTrustedPreviewSelectionMessage, type VisualEditInput } from './previewEdits';
type SelectableNode = 'hero' | 'feature-card' | 'call-to-action';
type WorkspacePanel = 'editor' | 'preview' | 'inspector';
const WORKSPACE_PANELS: WorkspacePanel[] = ['editor', 'preview', 'inspector'];
const NARROW_WORKSPACE_QUERY = '(max-width: 900px)';

function useNarrowWorkspace() {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && (typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_WORKSPACE_QUERY).matches : window.innerWidth <= 760));
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      const update = () => setNarrow(window.innerWidth <= 760);
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const query = window.matchMedia(NARROW_WORKSPACE_QUERY);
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

const SELECTABLE_NODES: Record<SelectableNode, string> = {
  hero: 'Hero section',
  'feature-card': 'Feature card',
  'call-to-action': 'Call-to-action button',
};

const SURFACE_OPTIONS = [
  { label: 'Deep teal', value: 'rgb(19 36 44)' },
  { label: 'Paper white', value: 'rgb(255 255 255)' },
  { label: 'Signal amber', value: 'rgb(245 179 1)' },
  { label: 'Soft blue', value: 'rgb(234 240 254)' },
];
const PADDING_OPTIONS = [0, 12, 18, 24, 36, 48, 72];
const RADIUS_OPTIONS = [0, 8, 16, 24, 32, 999];

function normalizedColor(value: string): string {
  const hex = value.match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((part) => part + part).join('') : hex;
    return `rgb(${[0, 2, 4].map((index) => Number.parseInt(full.slice(index, index + 2), 16)).join(' ')})`;
  }
  const rgb = value.match(/^rgb\(\s*(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)\s*\)$/i);
  return rgb ? `rgb(${rgb.slice(1).join(' ')})` : value;
}

function sizeValue(value: string | undefined, fallback: number): number {
  const parsed = value ? Number.parseInt(value, 10) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

interface ProjectWorkspaceProps {
  project: WorkspaceProject;
  initialSnapshot?: ProjectSnapshot | null;
  saveStatus: SaveStatus;
  saveError: string;
  conflict?: boolean;
  onProjectChange: (files: ProjectFiles, name: string, restoredRevision?: number) => void;
  onRetry?: () => void;
  onOverwrite?: () => void;
  onDiscard?: () => void;
  onLeave?: () => void;
  beforeRestore?: () => Promise<boolean>;
  getRevision?: () => number;
  onClose: () => void;
}

function editableProjectFiles(files: ProjectFiles): ProjectFiles {
  const generated = SANDBOX_TEMPLATES.react.files;
  return Object.fromEntries(Object.entries(files).filter(([path, code]) => {
    if (path === '/package.json') return code !== generated['/package.json'].code;
    if (path === '/public/index.html') return code !== generated['/public/index.html'].code;
    return true;
  }));
}

function sandpackFiles(files: ProjectFiles) {
  return Object.fromEntries(Object.entries(files).map(([path, code]) => [path, { code }]));
}

function sourceFiles(files: Record<string, { code: string }>, paths: string[]): ProjectFiles {
  return Object.fromEntries(paths.filter((path) => files[path]).map((path) => [path, files[path].code]));
}

export function ProjectWorkspace(props: ProjectWorkspaceProps) {
  const adapter = FRAMEWORK_ADAPTERS[props.project.framework];
  if (adapter.status !== 'ready' || !adapter.previewTemplate) {
    return (
      <div className="workspace-loading workspace-loading-error">
        <h1 className="sr-only">Project workspace</h1>
        <p role="alert">{adapter.label} support is planned but not available yet.</p>
        <button type="button" className="workspace-button-link" onClick={props.onClose}>Back to projects</button>
      </div>
    );
  }

  return <WorkspaceProvider key={props.project.id} {...props} />;
}

function WorkspaceProvider(props: ProjectWorkspaceProps) {
  const [initial] = useState(() => {
    const snapshot = props.initialSnapshot ?? props.project;
    const editable = editableProjectFiles(snapshot.files);
    const files = sandpackFiles(editable);
    return { files, paths: Object.keys(editable), options: { activeFile: '/App.js', visibleFiles: Object.keys(editable) } };
  });
  const adapter = FRAMEWORK_ADAPTERS[props.project.framework];
  return (
    <SandpackProvider
      key={props.project.id}
      template={adapter.status === 'ready' ? adapter.previewTemplate : undefined}
      files={initial.files}
      theme="dark"
      options={initial.options}
    >
      <WorkspaceCanvas {...props} paths={initial.paths} />
    </SandpackProvider>
  );
}

function WorkspaceCanvas({ project, initialSnapshot, saveStatus, saveError, conflict, onProjectChange, onRetry, onOverwrite, onDiscard, onLeave, beforeRestore, getRevision, onClose, paths }: ProjectWorkspaceProps & { paths: string[] }) {
  const { sandpack } = useSandpack();
  const [projectName, setProjectName] = useState(initialSnapshot?.name ?? project.name);
  const projectNameRef = useRef(projectName);
  const [filePaths, setFilePaths] = useState(paths);
  const filePathsRef = useRef(paths);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedNode, setSelectedNode] = useState<SelectableNode | null>(null);
  const [viewport, setViewport] = useState<PreviewViewport>('desktop');
  const narrow = useNarrowWorkspace();
  const [activePanel, setActivePanel] = useState<WorkspacePanel>('editor');
  const panelTabs = useRef<Partial<Record<WorkspacePanel, HTMLButtonElement | null>>>({});
  const [annotations, setAnnotations] = useState<PreviewAnnotation[]>([]);
  const [visualEditDraft, setVisualEditDraft] = useState<{ files: ProjectFiles; input: VisualEditInput } | null>(null);
  const [visualEditError, setVisualEditError] = useState('');
  const [revisions, setRevisions] = useState<ProjectRevision[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const historyTriggerRef = useRef<HTMLButtonElement>(null);
  const previewRef = useRef<ComponentRef<typeof SandpackPreview> | null>(null);
  const previewStageRef = useRef<HTMLDivElement>(null);
  const [previewAvailableWidth, setPreviewAvailableWidth] = useState<number>();
  const lastFiles = useRef(JSON.stringify(sourceFiles(sandpack.files, paths)));

  useEffect(() => {
    const stage = previewStageRef.current;
    if (!stage) return;
    function measure() {
      if (!stage) return;
      const style = getComputedStyle(stage);
      const width = stage.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
      if (Number.isFinite(width) && width > 0) setPreviewAvailableWidth(width);
    }
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(stage);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  useEffect(() => {
    const files = sourceFiles(sandpack.files, filePathsRef.current);
    const nextFiles = JSON.stringify(files);
    if (nextFiles === lastFiles.current) return;
    lastFiles.current = nextFiles;
    onProjectChange(files, projectNameRef.current);
  }, [onProjectChange, sandpack.files]);

  useEffect(() => {
    const onPreviewMessage = (event: MessageEvent) => {
      const client = previewRef.current?.getClient();
      const frame = client?.iframe;
      if (!frame?.contentWindow || event.source !== frame.contentWindow) return;

      if (!isTrustedPreviewSelectionMessage(event, frame.contentWindow, frame.src)) return;
      const data = event.data as { id: SelectableNode };
      setSelectedNode(data.id);
    };

    window.addEventListener('message', onPreviewMessage);
    return () => window.removeEventListener('message', onPreviewMessage);
  }, [sandpack.status]);

  function changeSelection(enabled: boolean) {
    sendSelectionMode(enabled);
    if (narrow && enabled) {
      setActivePanel('preview');
      if (activePanel !== 'preview') panelTabs.current.preview?.focus();
    }
  }

  function navigatePanels(event: KeyboardEvent<HTMLButtonElement>, panel: WorkspacePanel) {
    const current = WORKSPACE_PANELS.indexOf(panel);
    const next = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? (current + 1) % WORKSPACE_PANELS.length
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? (current + WORKSPACE_PANELS.length - 1) % WORKSPACE_PANELS.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? WORKSPACE_PANELS.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    const value = WORKSPACE_PANELS[next]!;
    setActivePanel(value);
    panelTabs.current[value]?.focus();
  }

  function sendSelectionMode(enabled: boolean) {
    setSelectMode(enabled);
    const frame = previewRef.current?.getClient()?.iframe;
    if (!frame?.contentWindow) return;
    try {
      const targetOrigin = new URL(frame.src).origin;
      frame.contentWindow.postMessage(
        { channel: 'catalystlab-inspector', type: 'select-mode', enabled },
        targetOrigin,
      );
    } catch {
      setSelectMode(false);
    }
  }

  function updateSelectedStyle(kind: 'surface' | 'padding' | 'radius', value: string) {
    if (!selectedNode) return;
    const current = visualEditDraft?.files['/styles.css'] ?? sandpack.files['/styles.css']?.code ?? '';
    const currentValue = cssVariableValue(current, `--workspace-${selectedNode}-${kind}`);
    if (currentValue && (kind === 'surface' ? normalizedColor(currentValue) === value : sizeValue(currentValue, -1) === sizeValue(value, -1))) {
      setVisualEditError('');
      return;
    }
    try {
      const files = visualEditDraft?.files ?? sourceFiles(sandpack.files, filePathsRef.current);
      const input: VisualEditInput = { nodeId: selectedNode, property: kind, value };
      setVisualEditDraft({ files: applyVisualEdit(files, input), input });
      setVisualEditError('');
    } catch {
      setVisualEditError('That visual edit is not supported. Choose one of the listed design options.');
    }
  }

  function proposeTextEdit(value: string) {
    if (!selectedNode) return;
    const nodeId = selectedNode === 'hero' ? 'hero-title' : selectedNode === 'feature-card' ? 'feature-title' : '';
    if (!nodeId) {
      setVisualEditError('This element does not have an editable text target.');
      return;
    }
    try {
      const files = visualEditDraft?.files ?? sourceFiles(sandpack.files, filePathsRef.current);
      const input: VisualEditInput = { nodeId, property: 'text', value };
      setVisualEditDraft({ files: applyVisualEdit(files, input), input });
      setVisualEditError('');
    } catch (error) {
      setVisualEditError(error instanceof Error ? error.message : 'Text edit is not supported.');
    }
  }

  function applyVisualDraft() {
    if (!visualEditDraft) return;
    for (const [path, code] of Object.entries(visualEditDraft.files)) {
      if (sandpack.files[path]?.code !== code) sandpack.updateFile(path, code);
    }
    setVisualEditDraft(null);
    setVisualEditError('');
  }

  function addAnnotation(comment: { nodeId: string; text: string }) {
    setAnnotations((current) => [...current, { ...comment, id: crypto.randomUUID(), createdAt: new Date().toISOString() }]);
  }

  async function openHistory() {
    setHistoryOpen(true);
    setHistoryError('');
    try {
      const payload = await workspaceFetcher<{ revisions: ProjectRevision[] }>(`/api/workspace/projects/${encodeURIComponent(project.id)}/revisions`);
      setRevisions(payload.revisions ?? []);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'Revision history is unavailable.');
    }
  }

  function closeHistory() {
    setHistoryOpen(false);
    historyTriggerRef.current?.focus({ preventScroll: true });
  }

  async function restoreRevision(revision: ProjectRevision) {
    try {
      if (beforeRestore && !await beforeRestore()) {
        setHistoryError('Resolve pending save changes before restoring a revision.');
        return;
      }
      const expectedRevision = getRevision?.() ?? project.revision;
      const payload = await workspaceMutation<{ project: WorkspaceProject }>(`/api/workspace/projects/${encodeURIComponent(project.id)}/revisions/${encodeURIComponent(revision.id)}/restore`, 'POST', {
        expectedRevision,
      });
      const restoredFiles = editableProjectFiles(payload.project.files);
      const next = restoreProjectRevision({ name: payload.project.name, files: restoredFiles }, expectedRevision);
      const nextPaths = Object.keys(restoredFiles);
      for (const path of filePathsRef.current) if (!(path in restoredFiles)) sandpack.deleteFile(path);
      for (const [path, code] of Object.entries(restoredFiles)) sandpack.updateFile(path, code);
      sandpack.setActiveFile(next.activePath);
      filePathsRef.current = nextPaths;
      setFilePaths(nextPaths);
      projectNameRef.current = payload.project.name;
      setProjectName(payload.project.name);
      setVisualEditDraft(null);
      setVisualEditError('');
      lastFiles.current = JSON.stringify(restoredFiles);
      onProjectChange(restoredFiles, payload.project.name, payload.project.revision);
      await openHistory();
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'Revision could not be restored.');
    }
  }

  const currentFiles = sourceFiles(sandpack.files, filePaths);
  const files = filePaths;
  const css = visualEditDraft?.files['/styles.css'] ?? sandpack.files['/styles.css']?.code ?? '';
  const selectedValue = (kind: 'surface' | 'padding' | 'radius') => selectedNode ? cssVariableValue(css, `--workspace-${selectedNode}-${kind}`) : undefined;
  const surface = normalizedColor(selectedValue('surface') ?? SURFACE_OPTIONS[0].value);
  const padding = sizeValue(selectedValue('padding'), 24);
  const radius = sizeValue(selectedValue('radius'), 24);
  const surfaceOptions = SURFACE_OPTIONS.some((option) => option.value === surface) ? SURFACE_OPTIONS : [...SURFACE_OPTIONS, { label: surface === 'transparent' ? 'Transparent' : 'Current color', value: surface }];
  const paddingOptions = PADDING_OPTIONS.includes(padding) ? PADDING_OPTIONS : [...PADDING_OPTIONS, padding].sort((left, right) => left - right);
  const radiusOptions = RADIUS_OPTIONS.includes(radius) ? RADIUS_OPTIONS : [...RADIUS_OPTIONS, radius].sort((left, right) => left - right);
  const visibleStatus = saveStatus === 'saving'
    ? 'Saving changes'
    : saveStatus === 'error'
      ? 'Save needs attention'
      : 'All changes saved';

  return (
    <div className="workspace-workspace">
      <h1 className="sr-only">{projectName.trim() ? `${projectName} workspace` : 'Project workspace'}</h1>
      <header className="workspace-workspace-header">
        <div className="workspace-header-left">
          <button className="workspace-back-button" type="button" onClick={onClose} aria-label="Back to projects">
            <AppIcon name="arrow_back" />
          </button>
          <a className="workspace-brand" href="/workspace" onClick={(event) => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); onClose(); } }}>
            <span className="workspace-brand-mark"><img src="/brand/clab-mark.svg" alt="" width={20} height={20} /></span>
            <span><strong>clab</strong>{' '}<small>AGENT PLATFORM</small></span>
          </a>
          <span className="workspace-header-divider" aria-hidden="true" />
          <md-outlined-text-field
            className="workspace-project-title"
            aria-label="Project name"
            value={projectName}
            maxlength="80"
            oninput={(event) => {
              const nextName = (event.target as HTMLElement & { value: string }).value;
              projectNameRef.current = nextName;
              setProjectName(nextName);
              onProjectChange(sourceFiles(sandpack.files, filePathsRef.current), nextName);
            }}
          />
          <span className="workspace-framework-chip"><span className="workspace-status-dot" /> {FRAMEWORK_ADAPTERS[project.framework].label}</span>
        </div>
        <div className="workspace-header-right">
          <span className={`workspace-save-indicator workspace-save-indicator--${saveStatus}`} role="status">
            <span className="workspace-save-dot" />{visibleStatus}
          </span>
          <button ref={historyTriggerRef} className="workspace-tool-button" type="button" aria-expanded={historyOpen} aria-controls="workspace-project-history" onClick={() => historyOpen ? closeHistory() : void openHistory()}><AppIcon name="history" /><span>History</span></button>
          <md-outlined-button onclick={onClose}>
            <AppIcon name="folder_open" slot="icon" /> Projects
          </md-outlined-button>
        </div>
      </header>

      <div className="workspace-workspace-tools">
        <div className="workspace-tool-group" role="group" aria-label="Editor tools">
          <span className="workspace-tool-label">Workspace</span>
          <span className="workspace-toolbar-divider" aria-hidden="true" />
          <button type="button" className={`workspace-tool-button ${selectMode ? 'is-active' : ''}`} aria-pressed={selectMode} onClick={() => changeSelection(!selectMode)}>
            <AppIcon name="ads_click" /><span>Select</span>
          </button>
          <span className="workspace-tool-hint">Click an element in the preview to edit its style</span>
        </div>
        <span className="workspace-view-size-label">{PREVIEW_VIEWPORTS[viewport].width} × {PREVIEW_VIEWPORTS[viewport].height}</span>
      </div>

      <PromptComposer
        files={currentFiles}
        activePath={sandpack.activeFile ?? '/App.js'}
        onContextReady={() => undefined}
      />

      <div className="workspace-editor-shell" data-active-panel={activePanel}>
        {narrow && <div className="workspace-workspace-tabs" role="tablist" aria-label="Workspace panels" aria-orientation="horizontal">
          {WORKSPACE_PANELS.map((panel) => <button key={panel} ref={(element) => { panelTabs.current[panel] = element; }} id={`workspace-workspace-tab-${panel}`} type="button" role="tab" aria-selected={activePanel === panel} aria-controls={`workspace-workspace-panel-${panel}`} tabIndex={activePanel === panel ? 0 : -1} onClick={() => setActivePanel(panel)} onKeyDown={(event) => navigatePanels(event, panel)}>{panel[0]!.toUpperCase() + panel.slice(1)}</button>)}
        </div>}
        <aside className="workspace-file-rail" aria-label="Project files">
          <div className="workspace-file-rail-heading"><span>Files</span><span>{files.length}</span></div>
          <ul>
            {files.map((path) => (
              <li key={path}>
                <button type="button" className={sandpack.activeFile === path ? 'is-active' : ''} onClick={() => sandpack.setActiveFile(path)}>
                  <AppIcon name={path.endsWith('.css') ? 'palette' : 'code'} /><span>{path.replace(/^\//, '')}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="workspace-file-rail-footer"><AppIcon name="shield_lock" /><span>Sandpack preview is isolated. Keep secrets out of source.</span></div>
        </aside>

        <SandpackLayout className="workspace-sandpack-layout">
          <section id="workspace-workspace-panel-editor" className="workspace-editor-panel" role={narrow ? 'tabpanel' : undefined} aria-label={narrow ? undefined : 'Code editor'} aria-labelledby={narrow ? 'workspace-workspace-tab-editor' : undefined} tabIndex={narrow ? 0 : undefined} hidden={narrow && activePanel !== 'editor'}>
            <div className="workspace-panel-heading"><span><AppIcon name="code" /> {sandpack.activeFile?.replace(/^\//, '') ?? 'App.js'}</span><span className="workspace-lang-badge">{sandpack.activeFile?.endsWith('.css') ? 'CSS' : 'JSX'}</span></div>
            <SandpackCodeEditor showLineNumbers showTabs={false} wrapContent />
          </section>
          <section id="workspace-workspace-panel-preview" className="workspace-preview-panel" data-viewport={viewport} role={narrow ? 'tabpanel' : undefined} aria-label={narrow ? undefined : 'Live preview'} aria-labelledby={narrow ? 'workspace-workspace-tab-preview' : undefined} tabIndex={narrow ? 0 : undefined} hidden={narrow && activePanel !== 'preview'}>
            <div className="workspace-panel-heading"><span><AppIcon name="visibility" /> Live preview</span><span className="workspace-preview-ready"><span className="workspace-status-dot" /> Live</span></div>
            <PreviewToolbar viewport={viewport} onViewportChange={setViewport} availableWidth={previewAvailableWidth} selectedNode={selectedNode} onComment={addAnnotation} annotations={annotations} editDraft={visualEditDraft ? { files: visualEditDraft.files, property: visualEditDraft.input.property, value: visualEditDraft.input.value } : null} onApplyEdit={applyVisualDraft} onDiscardEdit={() => setVisualEditDraft(null)} />
            {visualEditError && <p className="workspace-preview-error" role="alert">{visualEditError}</p>}
            <div ref={previewStageRef} className="workspace-preview-stage">
              <SandpackPreview ref={previewRef} />
            </div>
          </section>
        </SandpackLayout>

        <aside id="workspace-workspace-panel-inspector" className="workspace-inspector" role={narrow ? 'tabpanel' : undefined} aria-label={narrow ? undefined : 'Visual properties'} aria-labelledby={narrow ? 'workspace-workspace-tab-inspector' : undefined} tabIndex={narrow ? 0 : undefined} hidden={narrow && activePanel !== 'inspector'}>
          <div className="workspace-inspector-title"><div><span className="workspace-inspector-icon"><AppIcon name="tune" /></span><div><strong>Inspector</strong><small>VISUAL PROPERTIES</small></div></div></div>
          {selectedNode ? (
            <div className="workspace-inspector-content">
              <p className="workspace-inspector-selected"><span className="workspace-inspector-selection-dot" />{SELECTABLE_NODES[selectedNode]}</p>
              {(selectedNode === 'hero' || selectedNode === 'feature-card') && <label className="workspace-field-label" htmlFor="workspace-text-edit">Text (draft)
                <input id="workspace-text-edit" className="workspace-native-select" maxLength={160} placeholder="Enter replacement text" onChange={(event) => { if (event.target.value.trim()) proposeTextEdit(event.target.value); }} />
              </label>}
              <label className="workspace-field-label" htmlFor="workspace-surface">Surface</label>
              <select id="workspace-surface" className="workspace-native-select" value={surface} onChange={(event) => updateSelectedStyle('surface', event.target.value)}>
                {surfaceOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              <label className="workspace-field-label" htmlFor="workspace-padding">Padding</label>
              <select id="workspace-padding" className="workspace-native-select" value={padding} onChange={(event) => updateSelectedStyle('padding', event.target.value)}>
                {paddingOptions.map((value) => <option key={value} value={value}>{value} px</option>)}
              </select>
              <label className="workspace-field-label" htmlFor="workspace-radius">Corner radius</label>
              <select id="workspace-radius" className="workspace-native-select" value={radius} onChange={(event) => updateSelectedStyle('radius', event.target.value)}>
                {radiusOptions.map((value) => <option key={value} value={value}>{value === 999 ? 'Pill' : `${value} px`}</option>)}
              </select>
              <p className="workspace-inspector-note">Style changes are written to <code>styles.css</code> and saved with your project.</p>
            </div>
          ) : (
            <div className="workspace-inspector-empty">
              <span className="workspace-inspector-empty-icon"><AppIcon name="ads_click" /></span>
              <strong>Select an element</strong>
              <p>Turn on Select, then choose a marked element in the live preview.</p>
              <button type="button" className="workspace-inspector-enable" onClick={() => changeSelection(true)}>Enable selection</button>
            </div>
          )}
          <div className="workspace-inspector-frameworks">
            <p className="workspace-field-label">Frameworks</p>
            <div className="workspace-framework-row"><span className="is-current"><span className="workspace-framework-mark">R</span> React</span><span className="workspace-coming-soon">Next.js · Angular</span></div>
            <p>React runs in the isolated Sandpack preview. Next.js and Angular adapters are planned.</p>
          </div>
        </aside>
      </div>
      {saveStatus === 'error' && (
        <div className="workspace-save-error" role="alert">
          <span>{saveError}</span>
          {onLeave && <span className="workspace-save-note">A local copy is kept when browser storage is available.</span>}
          <div className="workspace-save-actions">
            {conflict ? <>
              <button type="button" onClick={onOverwrite}>Save my version</button>
              <button type="button" onClick={onDiscard}>Discard local changes</button>
            </> : <button type="button" onClick={onRetry}>Retry save</button>}
            {onLeave && <button type="button" onClick={onLeave}>Leave without saving</button>}
          </div>
        </div>
      )}
      <ProjectHistoryPanel revisions={revisions} currentFiles={currentFiles} open={historyOpen} error={historyError} onClose={closeHistory} onRestore={(revision) => void restoreRevision(revision)} />
    </div>
  );
}
