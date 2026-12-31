import { useEffect, useMemo, useState } from 'react';
import type { ProjectFiles } from './workspaceTemplates';
import { createPromptContext, type BuildMode } from './workspaceBuildModes';
import { BuildModeControl } from './BuildModeControl';
import { PromptInputBox } from '../components/ui/ai-prompt-box';
import './workspace-prompt-composer.css';
import './workspace-prompt-proposal.css';

export interface PromptContext {
  prompt: string;
  files: ProjectFiles;
  attachments: File[];
}

export interface PromptProposal {
  changes: Array<{ path: string; before: string; after: string }>;
}

interface PromptComposerProps {
  files: ProjectFiles;
  activePath: string;
  onContextReady: (context: PromptContext) => void;
  onGenerate?: (context: PromptContext) => Promise<PromptProposal>;
  onApply?: (proposal: PromptProposal) => void;
}

const ACCEPTED_ATTACHMENTS = '.txt,.md,.json,.css,.html,.js,.jsx,.ts,.tsx,.yaml,.yml,.xml';

export function PromptComposer({ files, activePath, onContextReady, onGenerate, onApply }: PromptComposerProps) {
  const paths = useMemo(() => Object.keys(files), [files]);
  const [mode, setMode] = useState<BuildMode>('plan');
  const [prompt, setPrompt] = useState('');
  const [selectedPaths, setSelectedPaths] = useState<string[]>(() => paths.includes(activePath) ? [activePath] : []);
  const [attachments, setAttachments] = useState<File[]>([]);
  const [contextOpen, setContextOpen] = useState(false);
  const [prepared, setPrepared] = useState(false);
  const [proposal, setProposal] = useState<PromptProposal | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');

  // Keep the context selection pointing at files that still exist.
  useEffect(() => {
    setSelectedPaths((current) => {
      const next = current.filter((path) => paths.includes(path));
      return next.length === current.length ? current : next;
    });
  }, [paths]);

  function invalidateDraft() {
    setPrepared(false);
    setProposal(null);
  }

  function setFileSelected(path: string, checked: boolean) {
    setSelectedPaths((current) => checked
      ? current.includes(path) ? current : [...current, path]
      : current.filter((selected) => selected !== path));
    invalidateDraft();
  }

  async function submitPrompt(message: string, attachedFiles: File[]) {
    if (generating) return;
    setError('');
    invalidateDraft();
    try {
      const context = await createPromptContext({ prompt: message.trim(), selectedPaths, files, attachments: attachedFiles });
      onContextReady(context);
      if (mode === 'plan' || !onGenerate) {
        setPrepared(true);
        return;
      }
      setGenerating(true);
      const nextProposal = await onGenerate(context);
      if (nextProposal.changes.length === 0) {
        setError('No code changes were proposed. Your project is unchanged.');
        return;
      }
      setProposal(nextProposal);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Prompt context could not be prepared.');
    } finally {
      setGenerating(false);
    }
  }

  function discardProposal() {
    setProposal(null);
    setError('Draft discarded. Your project files were not changed.');
  }

  function applyProposal() {
    if (!proposal || !onApply) return;
    onApply(proposal);
    setProposal(null);
    setError('Approved changes were sent to the workspace.');
  }

  const sendLabel = mode === 'plan'
    ? 'Review context'
    : generating
      ? 'Preparing diff…'
      : onGenerate
        ? 'Generate changes'
        : 'Generate changes · unavailable';

  return (
    <section className="workspace-prompt-composer" aria-label="AI builder">
      <div className="workspace-prompt-composer-heading">
        <div><span className="workspace-prompt-composer-mark" aria-hidden="true">✳</span><div><strong>Work with a brief</strong><small>Choose context before asking for changes</small></div></div>
        <BuildModeControl mode={mode} onModeChange={(nextMode) => { setMode(nextMode); invalidateDraft(); setError(''); }} />
      </div>
      <label className="workspace-prompt-label" htmlFor="workspace-build-prompt">What should we work on?</label>
      <PromptInputBox
        id="workspace-build-prompt"
        inputId="workspace-prompt-attachments"
        value={prompt}
        onValueChange={(nextPrompt) => { setPrompt(nextPrompt); invalidateDraft(); }}
        files={attachments}
        onFilesChange={(nextFiles) => { setAttachments(nextFiles); invalidateDraft(); setError(''); }}
        onSend={(message, sentFiles) => void submitPrompt(message, sentFiles ?? [])}
        clearOnSend={false}
        canSend={!generating && prompt.trim() !== '' && (mode === 'plan' || Boolean(onGenerate))}
        sendLabel={sendLabel}
        accept={ACCEPTED_ATTACHMENTS}
        maxFiles={5}
        maxFileSizeBytes={1024 * 1024}
        maxLength={12000}
        placeholder="Describe the change you have in mind…"
        features={{ attachments: true, voice: false, search: false, think: false, canvas: false }}
      />
      <button className="workspace-prompt-context-toggle" type="button" aria-expanded={contextOpen} aria-controls="workspace-prompt-context" onClick={() => setContextOpen((open) => !open)}>
        <span>Context &amp; attachments</span><small>{selectedPaths.length} file{selectedPaths.length === 1 ? '' : 's'}{attachments.length > 0 ? ` · ${attachments.length} attachment${attachments.length === 1 ? '' : 's'}` : ''}</small>
      </button>
      <div id="workspace-prompt-context" className="workspace-prompt-context" hidden={!contextOpen}>
        <fieldset className="workspace-prompt-files">
          <legend>Include project files</legend>
          <div>{paths.map((path) => (
            <label key={path}>
              <input type="checkbox" checked={selectedPaths.includes(path)} onChange={(event) => setFileSelected(path, event.target.checked)} />
              <span>{path.replace(/^\//, '')}</span>
            </label>
          ))}</div>
        </fieldset>
        <p className="workspace-prompt-attachment-count">Attach notes or reference files with the paperclip in the prompt box above — text, code, and JSON files up to 1 MB each are checked before use.</p>
      </div>
      {mode === 'build' && !onGenerate && <p id="workspace-build-unavailable" className="workspace-prompt-note">AI generation is not connected yet. No provider request or project edit will happen.</p>}
      {prepared && <p className="workspace-prompt-note" role="status">Context prepared for planning. No project files changed.</p>}
      {proposal && (
        <section className="workspace-prompt-proposal" aria-label="Proposed code changes">
          <div><strong>Review proposed changes</strong><span>{proposal.changes.length} file{proposal.changes.length === 1 ? '' : 's'} changed</span></div>
          {proposal.changes.map((change) => (
            <article key={change.path}>
              <h4>{change.path}</h4>
              <pre className="workspace-prompt-diff workspace-prompt-diff--before"><code>{change.before}</code></pre>
              <pre className="workspace-prompt-diff workspace-prompt-diff--after"><code>{change.after}</code></pre>
            </article>
          ))}
          <div className="workspace-prompt-proposal-actions">
            <button type="button" onClick={discardProposal}>Discard draft</button>
            <button type="button" disabled={!onApply} onClick={applyProposal}>Apply changes</button>
          </div>
        </section>
      )}
      {error && <p className="workspace-prompt-error" role="status">{error}</p>}
    </section>
  );
}
