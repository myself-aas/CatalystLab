import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { CompileResult, CompileResponse } from '../../agents/apiTypes';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { toolMeta } from '../../agents/toolCatalog';
import { WorkspaceApiError, workspaceMutation } from '../workspaceApi';
import { CompilerQuestions } from './CompilerQuestions';
import {
  CAPABILITY_OPTIONS, COMPOSER_MODELS, MAX_ATTACHMENTS, PROMPT_SUGGESTIONS,
  clearComposerDraft, loadComposerDraft, saveComposerDraft, validateAttachments, validateComposerPrompt,
  type ComposerAttachmentMeta, type ComposerDraft,
} from './composerDraft';

interface CreatedResponse { ok: boolean; agent: { id: string } }

/**
 * Agent composer for the studio home (Plan 03 compiler surface, WS-03
 * interaction contract). The prompt goes to `POST /api/agents/compile`;
 * the deterministic compiler answers with a previewable candidate,
 * clarifying questions, or a refusal. Creating posts the compiled
 * manifest through the existing create endpoint — the compiler itself
 * writes nothing. Model/capability selections are preferences recorded
 * in the draft; attachments are validated locally and never sent.
 * Mounted only when capabilities advertise the compiler, so the flag-off
 * deployment shows no prompt entry point.
 */
export function PromptCreatePanel() {
  const navigate = useNavigate();
  const [prompt, setPrompt] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<CompileResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [modelPreference, setModelPreference] = useState('deterministic-simulator');
  const [capabilities, setCapabilities] = useState<string[]>([]);
  const [attachments, setAttachments] = useState<ComposerAttachmentMeta[]>([]);
  const [attachmentIssues, setAttachmentIssues] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [canceled, setCanceled] = useState(false);
  const [authHandoff, setAuthHandoff] = useState(false);
  const [storedDraft] = useState<ComposerDraft | null>(() => loadComposerDraft());
  // 'pending' = a saved draft awaits explicit Restore/Discard (CMP-06);
  // autosave stays off until the user decides, so nothing is overwritten.
  const [draftDecision, setDraftDecision] = useState<'pending' | 'resolved'>(storedDraft ? 'pending' : 'resolved');
  const attemptRef = useRef(0);
  const busyRef = useRef(false);
  const creatingRef = useRef(false);
  const resultRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const validation = useMemo(() => validateComposerPrompt(prompt), [prompt]);
  const liveModel = COMPOSER_MODELS.find((model) => model.id === 'live-model');

  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);

  // Draft autosave (continuity across navigation/auth). Suspended while a
  // saved draft awaits an explicit Restore/Discard decision.
  useEffect(() => {
    if (draftDecision === 'pending') return;
    const timer = window.setTimeout(() => {
      if (prompt.trim() === '' && attachments.length === 0 && capabilities.length === 0) {
        clearComposerDraft();
        return;
      }
      saveComposerDraft({ prompt, modelPreference, capabilities, attachments });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [prompt, modelPreference, capabilities, attachments, draftDecision]);

  function restoreStoredDraft() {
    if (!storedDraft) return;
    setPrompt(storedDraft.prompt);
    setModelPreference(storedDraft.modelPreference);
    setCapabilities(storedDraft.capabilities);
    setAttachments(storedDraft.attachments);
    setDraftDecision('resolved');
  }

  function discardStoredDraft() {
    clearComposerDraft();
    setDraftDecision('resolved');
  }

  function attemptSubmit() {
    if (!validation.meaningful) {
      setSubmitAttempted(true);
      window.requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    void submit(answers);
  }

  async function submit(withAnswers: Record<string, string>) {
    // Single-flight (CMP-05): a second submit while planning — however it
    // is triggered — never starts a second compile request.
    if (busyRef.current) return;
    const attempt = ++attemptRef.current;
    busyRef.current = true;
    setBusy(true);
    setCanceled(false);
    setError('');
    setResult(null);
    try {
      const response = await workspaceMutation<CompileResponse>('/api/agents/compile', 'POST', {
        prompt,
        ...(Object.keys(withAnswers).length > 0 ? { answers: withAnswers } : {}),
      });
      if (attemptRef.current !== attempt) return; // canceled in flight: discard silently
      setResult(response.result);
    } catch (caught) {
      if (attemptRef.current !== attempt) return;
      if (caught instanceof WorkspaceApiError && caught.status === 401) {
        // CMP-06 auth handoff: persist the draft on this device and send
        // the user to sign-in. The prompt never enters the URL.
        saveComposerDraft({ prompt, modelPreference, capabilities, attachments });
        setAuthHandoff(true);
        return;
      }
      setError(caught instanceof Error ? caught.message : 'The description could not be compiled.');
    } finally {
      if (attemptRef.current === attempt) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  function cancelBuild() {
    // CMP-10: compile is stateless, so discarding the in-flight attempt
    // means nothing was created. Say exactly that — never claim a server
    // job was stopped.
    attemptRef.current += 1;
    busyRef.current = false;
    setBusy(false);
    setCanceled(true);
  }

  async function createAgent() {
    if (!result || result.mode !== 'create' || creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    setError('');
    try {
      const response = await workspaceMutation<CreatedResponse>('/api/agents', 'POST', {
        manifest: result.manifest,
      });
      clearComposerDraft();
      navigate(`/studio/${encodeURIComponent(response.agent.id)}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Agent could not be created.');
      creatingRef.current = false;
      setCreating(false);
    }
  }

  function pickSuggestion(id: string) {
    const suggestion = PROMPT_SUGGESTIONS.find((entry) => entry.id === id);
    if (!suggestion) return;
    setPrompt(suggestion.prompt);
    setSubmitAttempted(false);
    setAnnouncement(`Suggestion "${suggestion.label}" added to the description.`);
    promptRef.current?.focus();
  }

  function addAttachments(files: FileList | null) {
    if (!files || files.length === 0) return;
    const metas = [...files].map((file) => ({ name: file.name, size: file.size, type: file.type }));
    const issues: string[] = [];
    const accepted: ComposerAttachmentMeta[] = [];
    for (const meta of metas) {
      const metaIssues = validateAttachments([meta]);
      if (metaIssues.length > 0) issues.push(...metaIssues);
      else accepted.push(meta);
    }
    const combined = [...attachments, ...accepted];
    if (combined.length > MAX_ATTACHMENTS) {
      issues.push(`Attach at most ${MAX_ATTACHMENTS} files.`);
      setAttachments(combined.slice(0, MAX_ATTACHMENTS));
    } else {
      setAttachments(combined);
    }
    setAttachmentIssues(issues);
  }

  function toggleCapability(id: string) {
    setCapabilities((current) => (current.includes(id)
      ? current.filter((entry) => entry !== id)
      : [...current, id]));
  }

  const allAnswered = result?.mode === 'clarify'
    && result.questions.every((question) => (answers[question.id] ?? '') !== '');
  const showSummary = submitAttempted && !validation.meaningful;

  return (
    <section className="studio-panel studio-prompt-panel" aria-label="Start from a description">
      <h2 className="type-heading-2">Start from a description</h2>
      <p className="studio-panel-note">
        Describe the agent you want. The deterministic compiler matches it to a template and
        builds a private draft — no live model is involved, and nothing is created until you confirm.
      </p>

      {draftDecision === 'pending' && storedDraft && (
        <div className="studio-confirm-box" role="group" aria-label="Resume saved description">
          <p>
            <strong>Continue creating this agent?</strong>{' '}
            You left a saved description: “{storedDraft.prompt.slice(0, 120)}{storedDraft.prompt.length > 120 ? '…' : ''}”
          </p>
          <div className="studio-confirm-actions">
            <button type="button" onClick={restoreStoredDraft}>Restore my description</button>
            <button type="button" onClick={discardStoredDraft}>Discard my description</button>
          </div>
        </div>
      )}

      {authHandoff && (
        <p className="studio-panel-note" role="status">
          Your description is saved on this device. Nothing was created yet.{' '}
          <a href={`/login?returnTo=${encodeURIComponent('/studio')}`}>Sign in to continue</a>{' '}
          and you will be asked before anything is submitted.
        </p>
      )}

      <form
        className="studio-prompt-form"
        onSubmit={(event) => {
          event.preventDefault();
          attemptSubmit();
        }}
      >
        <div className="studio-field">
          <label htmlFor="studio-prompt-input">Describe the agent you want</label>
          <textarea
            id="studio-prompt-input"
            ref={promptRef}
            value={prompt}
            rows={4}
            placeholder="Describe the AI agent you want to build..."
            aria-describedby={validation.issues.length > 0 && (submitAttempted || prompt !== '') ? 'studio-prompt-issues' : undefined}
            aria-invalid={submitAttempted && !validation.meaningful}
            onChange={(event) => {
              setPrompt(event.target.value);
              setSubmitAttempted(false);
              setCanceled(false);
              if (draftDecision === 'pending') setDraftDecision('resolved');
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                attemptSubmit();
              }
            }}
          />
          {prompt !== '' && validation.issues.length > 0 && (
            <p id="studio-prompt-issues" className="studio-field-error">{validation.issues.join(' ')}</p>
          )}
        </div>

        <div className="studio-composer-toolbar">
          <div className="studio-field">
            <label htmlFor="studio-composer-model">Model</label>
            <select
              id="studio-composer-model"
              value={modelPreference}
              aria-describedby="studio-composer-model-hint"
              onChange={(event) => setModelPreference(event.target.value)}
            >
              {COMPOSER_MODELS.map((model) => (
                <option key={model.id} value={model.id} disabled={!model.available}>
                  {model.label}{model.available ? '' : ' — unavailable'}
                </option>
              ))}
            </select>
            <p id="studio-composer-model-hint" className="studio-panel-note">
              Model choice is a preference. Drafts are built by the deterministic simulator.
              {liveModel?.unavailableReason ? ` Live model: ${liveModel.unavailableReason}` : ''}
            </p>
          </div>

          <div className="studio-field">
            <label htmlFor="studio-composer-attachments">Attach knowledge files</label>
            <input
              id="studio-composer-attachments"
              type="file"
              multiple
              accept=".md,.txt,.json,.pdf"
              onChange={(event) => addAttachments(event.target.files)}
            />
            <p className="studio-panel-note">
              Attachments are checked on this device and are not sent anywhere.
            </p>
            {attachmentIssues.map((issue) => (
              <p key={issue} className="studio-field-error">{issue}</p>
            ))}
            {attachments.length > 0 && (
              <ul className="studio-composer-attachment-list">
                {attachments.map((attachment) => (
                  <li key={`${attachment.name}-${attachment.size}`}>
                    <span>{attachment.name}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${attachment.name}`}
                      onClick={() => setAttachments((current) => current.filter((entry) => entry !== attachment))}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <fieldset className="studio-composer-capabilities">
          <legend>Capabilities</legend>
          {CAPABILITY_OPTIONS.map((option) => (
            <label key={option.id} className="studio-composer-capability">
              <input
                type="checkbox"
                checked={capabilities.includes(option.id)}
                onChange={() => toggleCapability(option.id)}
              />
              <span>
                <strong>{option.label}</strong> — {option.description}
              </span>
            </label>
          ))}
        </fieldset>

        <button type="submit" disabled={busy || !validation.meaningful}>
          {busy ? 'Building…' : 'Create agent'}
        </button>
        {busy && (
          <button type="button" onClick={cancelBuild}>Cancel creation</button>
        )}
        <p className="studio-panel-note">Tip: Ctrl+Enter (or Cmd+Enter) submits. Enter adds a new line.</p>
      </form>

      {showSummary && (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="studio-composer-summary">
          <p><strong>Before creating your agent:</strong></p>
          <ul>
            {validation.issues.map((issue) => <li key={issue}>{issue}</li>)}
          </ul>
        </div>
      )}

      <div className="studio-composer-chips" aria-label="Suggested agent prompts">
        {PROMPT_SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion.id}
            type="button"
            className="studio-composer-chip"
            onClick={() => pickSuggestion(suggestion.id)}
          >
            {suggestion.label}
          </button>
        ))}
      </div>
      {announcement && <p className="studio-panel-note" role="status">{announcement}</p>}

      {canceled && !busy && (
        <p className="studio-panel-note" role="status">
          Creation canceled. No agent was created from the canceled description — your text is kept above.
        </p>
      )}

      {error && (
        <p className="studio-field-error" role="alert">{error}</p>
      )}

      {result && (
        <div ref={resultRef} tabIndex={-1} className="studio-prompt-result">
          {result.mode === 'refused' && (
            <>
              <p className="studio-field-error" role="alert">{result.reason}</p>
              <button type="button" onClick={() => setResult(null)}>Try a different description</button>
            </>
          )}

          {result.mode === 'clarify' && (
            <CompilerQuestions
              questions={result.questions}
              answers={answers}
              onAnswer={(id, value) => setAnswers((current) => ({ ...current, [id]: value }))}
              onContinue={() => void submit(answers)}
              continueDisabled={!allAnswered || busy}
            />
          )}

          {result.mode === 'create' && (
            <div className="studio-prompt-preview" role="region" aria-label="Compiled draft preview">
              <div className="studio-chip-row">
                <span className="studio-chip">Deterministic compiler</span>
                <span>
                  Template:{' '}
                  <strong>
                    {AGENT_TEMPLATES.find((template) => template.id === result.templateId)?.title ?? result.templateId}
                  </strong>
                </span>
              </div>
              <h3 className="type-heading-3">{result.manifest.name}</h3>
              {result.manifest.description && <p>{result.manifest.description}</p>}
              <p className="studio-panel-note">
                Your preferences — Model: {COMPOSER_MODELS.find((model) => model.id === modelPreference)?.label ?? modelPreference}
                {' · '}Capabilities: {capabilities.length > 0
                  ? capabilities.map((id) => CAPABILITY_OPTIONS.find((option) => option.id === id)?.label ?? id).join(', ')
                  : 'None chosen'}
              </p>
              <ol className="studio-prompt-steps">
                {result.manifest.workflow.nodes.map((node) => (
                  <li key={node.id}>{node.label}</li>
                ))}
              </ol>
              {result.manifest.tools.length > 0 && (
                <ul className="studio-prompt-tools">
                  {result.manifest.tools.map((grant) => {
                    const meta = toolMeta(grant.toolId);
                    return (
                      <li key={grant.toolId}>
                        {meta ? `${meta.title}: ${grant.scopes.join(', ')}` : `${grant.toolId}: ${grant.scopes.join(', ')}`}
                      </li>
                    );
                  })}
                </ul>
              )}
              {result.issues.length > 0 && (
                <div className="studio-prompt-issues" role="alert">
                  <p>This draft needs fixes before it can be created:</p>
                  <ul>
                    {result.issues.map((issue, index) => (
                      <li key={`${issue.code}-${index}`}>{issue.message}</li>
                    ))}
                  </ul>
                </div>
              )}
              <button type="button" disabled={creating || result.issues.length > 0} onClick={() => void createAgent()}>
                {creating ? 'Creating…' : 'Create agent from this description'}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

