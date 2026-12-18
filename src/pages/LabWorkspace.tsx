import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  SandpackCodeEditor,
  SandpackLayout,
  SandpackPreview,
  SandpackProvider,
  useSandpack,
} from '@codesandbox/sandpack-react/unstyled';
import type { LabFiles } from './labTemplates';
import { FRAMEWORK_ADAPTERS } from './labFrameworks';
import type { LabProject } from './labTypes';
import { LabIcon } from '../components/LabIcon';
import { LabPromptComposer } from './LabPromptComposer';
import { LabHistoryPanel } from './LabHistoryPanel';
import { restoreLabRevision } from './labHistory';
import type { LabProjectRevision } from './labHistory';
import { labFetcher, labMutation } from './labApi';
import { PreviewToolbar, PREVIEW_VIEWPORTS, type PreviewAnnotation, type PreviewViewport } from './PreviewToolbar';
import { applyVisualEdit, isTrustedPreviewSelectionMessage, type VisualEditInput } from './previewEdits';

type SaveStatus = 'saved' | 'saving' | 'error';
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

interface LabWorkspaceProps {
  project: LabProject;
  saveStatus: SaveStatus;
  saveError: string;
  onProjectChange: (files: LabFiles, name: string, restoredRevision?: number) => void;
  onClose: () => void;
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

  const initialFiles = Object.fromEntries(
    Object.entries(props.project.files).map(([path, code]) => [path, { code }]),
  );

  return (
    <SandpackProvider
      key={props.project.id}
      template={adapter.previewTemplate}
      files={initialFiles}
      theme="dark"
      options={{ activeFile: '/App.js', visibleFiles: Object.keys(props.project.files) }}
    >
      <WorkspaceCanvas {...props} />
    </SandpackProvider>
  );
}

function WorkspaceCanvas({ project, saveStatus, saveError, onProjectChange, onClose }: LabWorkspaceProps) {
  const { sandpack } = useSandpack();
  const [projectName, setProjectName] = useState(project.name);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedNode, setSelectedNode] = useState<SelectableNode | null>(null);
  const [viewport, setViewport] = useState<PreviewViewport>('desktop');
  const [annotations, setAnnotations] = useState<PreviewAnnotation[]>([]);
  const [visualEditDraft, setVisualEditDraft] = useState<{ files: LabFiles; input: VisualEditInput } | null>(null);
  const [visualEditError, setVisualEditError] = useState('');
  const [revisions, setRevisions] = useState<LabProjectRevision[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const previewRef = useRef<ComponentRef<typeof SandpackPreview> | null>(null);
  const lastFiles = useRef(JSON.stringify(project.files));

  useEffect(() => {
    const files = Object.fromEntries(
      Object.entries(sandpack.files).map(([path, file]) => [path, file.code]),
    ) as LabFiles;
    const nextFiles = JSON.stringify(files);
    if (nextFiles === lastFiles.current) return;
    lastFiles.current = nextFiles;
    onProjectChange(files, projectName);
  }, [onProjectChange, projectName, sandpack.files]);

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
    try {
      const files = visualEditDraft?.files ?? Object.fromEntries(Object.entries(sandpack.files).map(([path, file]) => [path, file.code])) as LabFiles;
      const input: VisualEditInput = { nodeId: selectedNode, property: kind, value };
      setVisualEditDraft({ files: applyVisualEdit(files, input), input });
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
      const files = visualEditDraft?.files ?? Object.fromEntries(Object.entries(sandpack.files).map(([path, file]) => [path, file.code])) as LabFiles;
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
      if (sandpack.files[path]?.code !== code) sandpack.updateFile(path, code, false);
    }
    setVisualEditDraft(null);
  }

  function addAnnotation(comment: { nodeId: string; text: string }) {
    setAnnotations((current) => [...current, { ...comment, id: crypto.randomUUID(), createdAt: new Date().toISOString() }]);
  }

  async function openHistory() {
    setHistoryOpen(true);
    setHistoryError('');
    try {
      const payload = await labFetcher<{ revisions: LabProjectRevision[] }>(`/api/lab/projects/${encodeURIComponent(project.id)}/revisions`);
      setRevisions(payload.revisions ?? []);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'Revision history is unavailable.');
    }
  }

  async function restoreRevision(revision: LabProjectRevision) {
    try {
      const payload = await labMutation<{ project: LabProject }>(`/api/lab/projects/${encodeURIComponent(project.id)}/revisions/${encodeURIComponent(revision.id)}/restore`, 'POST', {
        expectedRevision: project.revision,
      });
      const next = restoreLabRevision(revision, project.revision);
      sandpack.updateFile(next.activePath, next.files[next.activePath] ?? '', false);
      for (const [path, code] of Object.entries(next.files)) sandpack.updateFile(path, code, false);
      for (const path of Object.keys(sandpack.files)) if (!(path in next.files)) sandpack.deleteFile(path, false);
      setProjectName(payload.project.name);
      lastFiles.current = JSON.stringify(next.files);
      onProjectChange(next.files, payload.project.name, payload.project.revision);
      await openHistory();
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'Revision could not be restored.');
    }
  }

  const currentFiles = Object.fromEntries(Object.entries(sandpack.files).map(([path, file]) => [path, file.code])) as LabFiles;
  const files = Object.entries(project.files);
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
          <a className="lab-brand" href="/lab" aria-label="clab Lab home">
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
              setProjectName(nextName);
              onProjectChange(project.files, nextName);
            }}
          />
          <span className="lab-framework-chip"><span className="lab-status-dot" /> React + Vite</span>
        </div>
        <div className="lab-header-right">
          <span className={`lab-save-indicator lab-save-indicator--${saveStatus}`} role="status">
            <span className="lab-save-dot" />{visibleStatus}
          </span>
          <button className="lab-tool-button" type="button" onClick={() => void openHistory()}><LabIcon name="history" /><span>History</span></button>
          <md-outlined-button onclick={() => window.open('/lab', '_self')}>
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
        <span className="lab-view-size-label">{PREVIEW_VIEWPORTS[viewport].width} × {PREVIEW_VIEWPORTS[viewport].height}</span>
      </div>

      <LabPromptComposer
        files={Object.fromEntries(Object.entries(sandpack.files).map(([path, file]) => [path, file.code])) as LabFiles}
        activePath={sandpack.activeFile ?? '/App.js'}
        onContextReady={() => undefined}
      />

      <div className="lab-editor-shell">
        <aside className="lab-file-rail" aria-label="Project files">
          <div className="lab-file-rail-heading"><span>Files</span><span>{files.length}</span></div>
          <ul>
            {files.map(([path]) => (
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
          <section className="lab-preview-panel" data-viewport={viewport} aria-label="Live preview">
            <div className="lab-panel-heading"><span><LabIcon name="visibility" /> Live preview</span><span className="lab-preview-ready"><span className="lab-status-dot" /> Live</span></div>
            <PreviewToolbar viewport={viewport} onViewportChange={setViewport} selectedNode={selectedNode} onComment={addAnnotation} annotations={annotations} editDraft={visualEditDraft ? { files: visualEditDraft.files, property: visualEditDraft.input.property, value: visualEditDraft.input.value } : null} onApplyEdit={applyVisualDraft} onDiscardEdit={() => setVisualEditDraft(null)} />
            {visualEditError && <p className="lab-preview-error" role="alert">{visualEditError}</p>}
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
              {(selectedNode === 'hero' || selectedNode === 'feature-card') && <label className="lab-field-label" htmlFor="lab-text-edit">Text (draft)
                <input id="lab-text-edit" className="lab-native-select" maxLength={160} placeholder="Enter replacement text" onChange={(event) => { if (event.target.value.trim()) proposeTextEdit(event.target.value); }} />
              </label>}
              <label className="lab-field-label" htmlFor="lab-surface">Surface</label>
              <select id="lab-surface" className="lab-native-select" defaultValue={SURFACE_OPTIONS[0].value} onChange={(event) => updateSelectedStyle('surface', event.target.value)}>
                {SURFACE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              <label className="lab-field-label" htmlFor="lab-padding">Padding</label>
              <select id="lab-padding" className="lab-native-select" defaultValue="24" onChange={(event) => updateSelectedStyle('padding', event.target.value)}>
                {[12, 18, 24, 36, 48, 72].map((value) => <option key={value} value={value}>{value} px</option>)}
              </select>
              <label className="lab-field-label" htmlFor="lab-radius">Corner radius</label>
              <select id="lab-radius" className="lab-native-select" defaultValue="24" onChange={(event) => updateSelectedStyle('radius', event.target.value)}>
                {[8, 16, 24, 32, 999].map((value) => <option key={value} value={value}>{value === 999 ? 'Pill' : `${value} px`}</option>)}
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
            <p>React + Vite is the first live runtime. Next.js and Angular adapters are planned.</p>
          </div>
        </aside>
      </div>
      {saveStatus === 'error' && <div className="lab-save-error" role="alert">{saveError}</div>}
      <LabHistoryPanel revisions={revisions} currentFiles={currentFiles} open={historyOpen} error={historyError} onClose={() => setHistoryOpen(false)} onRestore={(revision) => void restoreRevision(revision)} />
    </div>
  );
}
