import { useMemo, useState, type FormEvent } from 'react';
import type { LabFiles } from './labTemplates';
import { createPromptContext, type BuildMode } from './labBuildModes';
import { LabBuildModeControl } from './LabBuildModeControl';
import './lab-prompt-composer.css';
import './lab-prompt-proposal.css';

export interface PromptContext {
  prompt: string;
  files: LabFiles;
  attachments: File[];
}

export interface PromptProposal {
  changes: Array<{ path: string; before: string; after: string }>;
}

interface LabPromptComposerProps {
  files: LabFiles;
  activePath: string;
  onContextReady: (context: PromptContext) => void;
  onGenerate?: (context: PromptContext) => Promise<PromptProposal>;
  onApply?: (proposal: PromptProposal) => void;
}

const ACCEPTED_ATTACHMENTS = '.txt,.md,.json,.css,.html,.js,.jsx,.ts,.tsx,.yaml,.yml,.xml';

export function LabPromptComposer({ files, activePath, onContextReady, onGenerate, onApply }: LabPromptComposerProps) {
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

  function setFileSelected(path: string, checked: boolean) {
    setSelectedPaths((current) => checked
      ? current.includes(path) ? current : [...current, path]
      : current.filter((selected) => selected !== path));
    setPrepared(false);
    setProposal(null);
  }

  async function prepareContext(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setPrepared(false);
    setProposal(null);
    try {
      const context = await createPromptContext({ prompt: prompt.trim(), selectedPaths, files, attachments });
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

  return (
    <section className="lab-prompt-composer" aria-label="AI builder">
      <div className="lab-prompt-composer-heading">
        <div><span className="lab-prompt-composer-mark" aria-hidden="true">✳</span><div><strong>Work with a brief</strong><small>Choose context before asking for changes</small></div></div>
        <LabBuildModeControl mode={mode} onModeChange={(nextMode) => { setMode(nextMode); setPrepared(false); setProposal(null); setError(''); }} />
      </div>
      <form onSubmit={(event) => void prepareContext(event)}>
        <label className="lab-prompt-label" htmlFor="lab-build-prompt">What should we work on?</label>
        <textarea id="lab-build-prompt" value={prompt} maxLength={12000} rows={2} onChange={(event) => { setPrompt(event.target.value); setPrepared(false); setProposal(null); }} placeholder="Describe the change you have in mind…" />
        <button className="lab-prompt-context-toggle" type="button" aria-expanded={contextOpen} aria-controls="lab-prompt-context" onClick={() => setContextOpen((open) => !open)}>
          <span>Context &amp; attachments</span><small>{selectedPaths.length} file{selectedPaths.length === 1 ? '' : 's'}{attachments.length > 0 ? ` · ${attachments.length} attachment${attachments.length === 1 ? '' : 's'}` : ''}</small>
        </button>
        <div id="lab-prompt-context" className="lab-prompt-context" hidden={!contextOpen}>
          <fieldset className="lab-prompt-files">
            <legend>Include project files</legend>
            <div>{paths.map((path) => (
              <label key={path}>
                <input type="checkbox" checked={selectedPaths.includes(path)} onChange={(event) => setFileSelected(path, event.target.checked)} />
                <span>{path.replace(/^\//, '')}</span>
              </label>
            ))}</div>
          </fieldset>
          <label className="lab-prompt-attachments" htmlFor="lab-prompt-attachments">
            <span>＋ Attach notes or reference files</span>
            <input id="lab-prompt-attachments" type="file" multiple accept={ACCEPTED_ATTACHMENTS} onChange={(event) => { setAttachments(Array.from(event.target.files ?? [])); setPrepared(false); setProposal(null); setError(''); }} />
          </label>
          {attachments.length > 0 && <p className="lab-prompt-attachment-count">{attachments.length} attachment{attachments.length === 1 ? '' : 's'} selected · checked before use</p>}
        </div>
        {mode === 'plan' ? (
          <button className="lab-prompt-submit" type="submit" disabled={!prompt.trim() || generating}>Review context</button>
        ) : (
          <button className="lab-prompt-submit" type="submit" disabled={!onGenerate || !prompt.trim() || generating} aria-describedby="lab-build-unavailable">
            {generating ? 'Preparing diff…' : onGenerate ? 'Generate changes' : 'Generate changes · unavailable'}
          </button>
        )}
        {mode === 'build' && !onGenerate && <p id="lab-build-unavailable" className="lab-prompt-note">AI generation is not connected yet. No provider request or project edit will happen.</p>}
        {prepared && <p className="lab-prompt-note" role="status">Context prepared for planning. No project files changed.</p>}
        {proposal && (
          <section className="lab-prompt-proposal" aria-label="Proposed code changes">
            <div><strong>Review proposed changes</strong><span>{proposal.changes.length} file{proposal.changes.length === 1 ? '' : 's'} changed</span></div>
            {proposal.changes.map((change) => (
              <article key={change.path}>
                <h4>{change.path}</h4>
                <pre className="lab-prompt-diff lab-prompt-diff--before"><code>{change.before}</code></pre>
                <pre className="lab-prompt-diff lab-prompt-diff--after"><code>{change.after}</code></pre>
              </article>
            ))}
            <div className="lab-prompt-proposal-actions">
              <button type="button" onClick={discardProposal}>Discard draft</button>
              <button type="button" disabled={!onApply} onClick={applyProposal}>Apply changes</button>
            </div>
          </section>
        )}
        {error && <p className="lab-prompt-error" role="status">{error}</p>}
      </form>
    </section>
  );
}
