import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  SandpackCodeEditor,
  SandpackLayout,
  SandpackPreview,
  SandpackProvider,
  SANDBOX_TEMPLATES,
  useSandpack,
} from '@codesandbox/sandpack-react/unstyled';
import type { LabFiles } from './labTemplates';
import { cssVariableValue, cssWithVariable } from './labTemplates';
import { FRAMEWORK_ADAPTERS } from './labFrameworks';
import type { LabProject } from './labTypes';
import type { ProjectSnapshot, SaveStatus } from './useProjectAutosave';
import { LabIcon } from '../components/LabIcon';
type SelectableNode = 'hero' | 'feature-card' | 'call-to-action';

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

interface LabWorkspaceProps {
  project: LabProject;
  initialSnapshot?: ProjectSnapshot | null;
  saveStatus: SaveStatus;
  saveError: string;
  conflict?: boolean;
  onProjectChange: (files: LabFiles, name: string) => void;
  onRetry?: () => void;
  onOverwrite?: () => void;
  onDiscard?: () => void;
  onLeave?: () => void;
  onClose: () => void;
}

function editableProjectFiles(files: LabFiles): LabFiles {
  const generated = SANDBOX_TEMPLATES.react.files;
  return Object.fromEntries(Object.entries(files).filter(([path, code]) => {
    if (path === '/package.json') return code !== generated['/package.json'].code;
    if (path === '/public/index.html') return code !== generated['/public/index.html'].code;
    return true;
  }));
}

function sandpackFiles(files: LabFiles) {
  return Object.fromEntries(Object.entries(files).map(([path, code]) => [path, { code }]));
}

function sourceFiles(files: Record<string, { code: string }>, paths: string[]): LabFiles {
  return Object.fromEntries(paths.filter((path) => files[path]).map((path) => [path, files[path].code]));
}

export function LabWorkspace(props: LabWorkspaceProps) {
  const adapter = FRAMEWORK_ADAPTERS[props.project.framework];
  if (adapter.status !== 'ready' || !adapter.previewTemplate) {
    return (
      <main className="lab-loading lab-loading-error">
        <p>{adapter.label} support is planned but not available yet.</p>
        <button type="button" className="lab-button-link" onClick={props.onClose}>Back to projects</button>
      </main>
    );
  }

  return <WorkspaceProvider key={props.project.id} {...props} />;
}

function WorkspaceProvider(props: LabWorkspaceProps) {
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

function WorkspaceCanvas({ project, initialSnapshot, saveStatus, saveError, conflict, onProjectChange, onRetry, onOverwrite, onDiscard, onLeave, onClose, paths }: LabWorkspaceProps & { paths: string[] }) {
  const { sandpack } = useSandpack();
  const [projectName, setProjectName] = useState(initialSnapshot?.name ?? project.name);
  const projectNameRef = useRef(projectName);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedNode, setSelectedNode] = useState<SelectableNode | null>(null);
  const [previewSize, setPreviewSize] = useState<'desktop' | 'mobile'>('desktop');
  const previewRef = useRef<ComponentRef<typeof SandpackPreview> | null>(null);
  const lastFiles = useRef(JSON.stringify(sourceFiles(sandpack.files, paths)));

  useEffect(() => {
    const files = sourceFiles(sandpack.files, paths);
    const nextFiles = JSON.stringify(files);
    if (nextFiles === lastFiles.current) return;
    lastFiles.current = nextFiles;
    onProjectChange(files, projectNameRef.current);
  }, [onProjectChange, paths, sandpack.files]);

  useEffect(() => {
    const onPreviewMessage = (event: MessageEvent) => {
      const client = previewRef.current?.getClient();
      const frame = client?.iframe;
      if (!frame?.contentWindow || event.source !== frame.contentWindow) return;

      let expectedOrigin = '';
      try {
        expectedOrigin = new URL(frame.src).origin;
      } catch {
        return;
      }
      if (event.origin !== expectedOrigin) return;

      const data = event.data as { channel?: unknown; type?: unknown; id?: unknown };
      if (data?.channel !== 'catalystlab-inspector' || data.type !== 'selection') return;
      if (typeof data.id !== 'string' || !(data.id in SELECTABLE_NODES)) return;
      setSelectedNode(data.id as SelectableNode);
    };

    window.addEventListener('message', onPreviewMessage);
    return () => window.removeEventListener('message', onPreviewMessage);
  }, [sandpack.status]);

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
    const current = sandpack.files['/styles.css']?.code;
    if (typeof current !== 'string') return;
    const variable = `--lab-${selectedNode}-${kind}`;
    const safeValue = kind === 'surface'
      ? SURFACE_OPTIONS.some((option) => option.value === value) || value === normalizedColor(cssVariableValue(current, variable) ?? '') ? value : SURFACE_OPTIONS[0].value
      : `${Math.min(999, Math.max(0, sizeValue(value, 8)))}px`;
    sandpack.updateFile('/styles.css', cssWithVariable(current, variable, safeValue));
  }

  const files = paths;
  const css = sandpack.files['/styles.css']?.code ?? '';
  const selectedValue = (kind: 'surface' | 'padding' | 'radius') => selectedNode ? cssVariableValue(css, `--lab-${selectedNode}-${kind}`) : undefined;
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
    <div className="lab-workspace">
      <header className="lab-workspace-header">
        <div className="lab-header-left">
          <button className="lab-back-button" type="button" onClick={onClose} aria-label="Back to projects">
            <LabIcon name="arrow_back" />
          </button>
          <a className="lab-brand" href="/lab" aria-label="clab Lab home" onClick={(event) => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); onClose(); } }}>
            <span className="lab-brand-mark"><img src="/brand/clab-logo-concept-3-icon-mono.svg" alt="" width={20} height={20} /></span>
            <span><strong>clab</strong><small>BUILD SPACE</small></span>
          </a>
          <span className="lab-header-divider" aria-hidden="true" />
          <md-outlined-text-field
            className="lab-project-title"
            aria-label="Project name"
            value={projectName}
            maxlength="80"
            oninput={(event) => {
              const nextName = (event.target as HTMLElement & { value: string }).value;
              projectNameRef.current = nextName;
              setProjectName(nextName);
              onProjectChange(sourceFiles(sandpack.files, paths), nextName);
            }}
          />
          <span className="lab-framework-chip"><span className="lab-status-dot" /> {FRAMEWORK_ADAPTERS[project.framework].label}</span>
        </div>
        <div className="lab-header-right">
          <span className={`lab-save-indicator lab-save-indicator--${saveStatus}`} role="status">
            <span className="lab-save-dot" />{visibleStatus}
          </span>
          <md-outlined-button onclick={onClose}>
            <LabIcon name="folder_open" slot="icon" /> Projects
          </md-outlined-button>
        </div>
      </header>

      <div className="lab-workspace-tools">
        <div className="lab-tool-group" role="group" aria-label="Editor tools">
          <span className="lab-tool-label">Workspace</span>
          <span className="lab-toolbar-divider" aria-hidden="true" />
          <button type="button" className={`lab-tool-button ${selectMode ? 'is-active' : ''}`} aria-pressed={selectMode} onClick={() => sendSelectionMode(!selectMode)}>
            <LabIcon name="ads_click" /><span>Select</span>
          </button>
          <span className="lab-tool-hint">Click an element in the preview to edit its style</span>
        </div>
        <div className="lab-tool-group lab-view-controls" role="group" aria-label="Preview size">
          <button type="button" className={`lab-view-button ${previewSize === 'desktop' ? 'is-active' : ''}`} aria-pressed={previewSize === 'desktop'} onClick={() => setPreviewSize('desktop')} aria-label="Desktop preview">
            <LabIcon name="desktop_windows" />
          </button>
          <button type="button" className={`lab-view-button ${previewSize === 'mobile' ? 'is-active' : ''}`} aria-pressed={previewSize === 'mobile'} onClick={() => setPreviewSize('mobile')} aria-label="Mobile preview">
            <LabIcon name="smartphone" />
          </button>
        </div>
      </div>

      <div className="lab-editor-shell">
        <aside className="lab-file-rail" aria-label="Project files">
          <div className="lab-file-rail-heading"><span>Files</span><span>{files.length}</span></div>
          <ul>
            {files.map((path) => (
              <li key={path}>
                <button type="button" className={sandpack.activeFile === path ? 'is-active' : ''} onClick={() => sandpack.setActiveFile(path)}>
                  <LabIcon name={path.endsWith('.css') ? 'palette' : 'code'} /><span>{path.replace(/^\//, '')}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="lab-file-rail-footer"><LabIcon name="shield_lock" /><span>Sandpack preview is isolated. Keep secrets out of source.</span></div>
        </aside>

        <SandpackLayout className="lab-sandpack-layout">
          <section className="lab-editor-panel" aria-label="Code editor">
            <div className="lab-panel-heading"><span><LabIcon name="code" /> {sandpack.activeFile?.replace(/^\//, '') ?? 'App.js'}</span><span className="lab-lang-badge">{sandpack.activeFile?.endsWith('.css') ? 'CSS' : 'JSX'}</span></div>
            <SandpackCodeEditor showLineNumbers showTabs={false} wrapContent />
          </section>
          <section className={`lab-preview-panel ${previewSize === 'mobile' ? 'lab-preview-panel--mobile' : ''}`} aria-label="Live preview">
            <div className="lab-panel-heading"><span><LabIcon name="visibility" /> Live preview</span><span className="lab-preview-ready"><span className="lab-status-dot" /> Live</span></div>
            <div className="lab-preview-stage">
              <SandpackPreview ref={previewRef} />
            </div>
          </section>
        </SandpackLayout>

        <aside className="lab-inspector" aria-label="Visual properties">
          <div className="lab-inspector-title"><div><span className="lab-inspector-icon"><LabIcon name="tune" /></span><div><strong>Inspector</strong><small>VISUAL PROPERTIES</small></div></div></div>
          {selectedNode ? (
            <div className="lab-inspector-content">
              <p className="lab-inspector-selected"><span className="lab-inspector-selection-dot" />{SELECTABLE_NODES[selectedNode]}</p>
              <label className="lab-field-label" htmlFor="lab-surface">Surface</label>
              <select id="lab-surface" className="lab-native-select" value={surface} onChange={(event) => updateSelectedStyle('surface', event.target.value)}>
                {surfaceOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              <label className="lab-field-label" htmlFor="lab-padding">Padding</label>
              <select id="lab-padding" className="lab-native-select" value={padding} onChange={(event) => updateSelectedStyle('padding', event.target.value)}>
                {paddingOptions.map((value) => <option key={value} value={value}>{value} px</option>)}
              </select>
              <label className="lab-field-label" htmlFor="lab-radius">Corner radius</label>
              <select id="lab-radius" className="lab-native-select" value={radius} onChange={(event) => updateSelectedStyle('radius', event.target.value)}>
                {radiusOptions.map((value) => <option key={value} value={value}>{value === 999 ? 'Pill' : `${value} px`}</option>)}
              </select>
              <p className="lab-inspector-note">Style changes are written to <code>styles.css</code> and saved with your project.</p>
            </div>
          ) : (
            <div className="lab-inspector-empty">
              <span className="lab-inspector-empty-icon"><LabIcon name="ads_click" /></span>
              <strong>Select an element</strong>
              <p>Turn on Select, then choose a marked element in the live preview.</p>
              <button type="button" className="lab-inspector-enable" onClick={() => sendSelectionMode(true)}>Enable selection</button>
            </div>
          )}
          <div className="lab-inspector-frameworks">
            <p className="lab-field-label">Frameworks</p>
            <div className="lab-framework-row"><span className="is-current"><span className="lab-framework-mark">R</span> React</span><span className="lab-coming-soon">Next.js · Angular</span></div>
            <p>React runs in the isolated Sandpack preview. Next.js and Angular adapters are planned.</p>
          </div>
        </aside>
      </div>
      {saveStatus === 'error' && (
        <div className="lab-save-error" role="alert">
          <span>{saveError}</span>
          {onLeave && <span className="lab-save-note">A local copy is kept when browser storage is available.</span>}
          <div className="lab-save-actions">
            {conflict ? <>
              <button type="button" onClick={onOverwrite}>Save my version</button>
              <button type="button" onClick={onDiscard}>Discard local changes</button>
            </> : <button type="button" onClick={onRetry}>Retry save</button>}
            {onLeave && <button type="button" onClick={onLeave}>Leave without saving</button>}
          </div>
        </div>
      )}
    </div>
  );
}
