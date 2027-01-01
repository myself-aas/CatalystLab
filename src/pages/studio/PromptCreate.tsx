import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AttachmentScanResponse, CompileResult, CompileResponse } from '../../agents/apiTypes';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { toolMeta } from '../../agents/toolCatalog';
import { WorkspaceApiError, workspaceMutation } from '../workspaceApi';
import { CompilerQuestions } from './CompilerQuestions';
import {
  CAPABILITY_OPTIONS, COMPOSER_DRAFT_KEY, COMPOSER_MODELS, MAX_ATTACHMENTS, PROMPT_SUGGESTIONS,
  clearComposerDraft, composerDraftMatchesForm, loadComposerDraft, parseComposerDraft, saveComposerDraft,
  validateAttachments, validateComposerPrompt,
  type ComposerAttachmentMeta, type ComposerDraft,
} from './composerDraft';

interface CreatedResponse { ok: boolean; agent: { id: string } }

/** Mirrors KnowledgePanel's chunked encoder (2MB files overflow naive spread). */
function fileToBase64(file: File): Promise<string> {
  return file.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const CHUNK = 0x8000;
    for (let index = 0; index < bytes.length; index += CHUNK) {
      binary += String.fromCharCode(...bytes.subarray(index, index + CHUNK));
    }
    return btoa(binary);
  });
}

function attachmentKey(entry: ComposerAttachmentMeta): string {
  return `${entry.name}::${entry.size}`;
}

/**
 * Agent composer for the studio home (Plan 03 compiler surface, WS-03
 * interaction contract). The prompt goes to `POST /api/agents/compile`;
 * the deterministic compiler answers with a previewable candidate,
 * clarifying questions, or a refusal. Creating posts the compiled
 * manifest through the existing create endpoint — the compiler itself
 * writes nothing. Model/capability selections are preferences recorded
 * in the draft; attachments are validated locally, then sent to the
 * server scan endpoint for a deterministic check (D5) — bytes are never
 * stored server-side and never enter the draft.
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
  const [storedDraft, setStoredDraft] = useState<ComposerDraft | null>(() => loadComposerDraft());
  // 'pending' = a saved draft awaits explicit Restore/Discard (CMP-06);
  // autosave stays off until the user decides, so nothing is overwritten.
  const [draftDecision, setDraftDecision] = useState<'pending' | 'resolved'>(storedDraft ? 'pending' : 'resolved');
  // D6: a newer draft saved by another tab while this tab had divergent
  // unsaved edits. Autosave pauses until the user picks a side.
  const [crossTabDraft, setCrossTabDraft] = useState<ComposerDraft | null>(null);
  // savedAt of the newest draft this tab has loaded or written; storage
  // events at or below it are stale echoes and ignored.
  const ownSavedAtRef = useRef<number | null>(storedDraft?.savedAt ?? null);
  // Latest-value mirrors for the (stable) storage-event handler.
  const formRef = useRef({ prompt, modelPreference, capabilities, attachments });
  const draftDecisionRef = useRef(draftDecision);
  formRef.current = { prompt, modelPreference, capabilities, attachments };
  draftDecisionRef.current = draftDecision;
  // Live File handles for scan retries, keyed like the list items. Never
  // persisted — a restored draft has metadata only.
  const fileHandlesRef = useRef(new Map<string, File>());
  const attemptRef = useRef(0);
  const busyRef = useRef(false);
  const creatingRef = useRef(false);
  const resultRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const validation = useMemo(() => validateComposerPrompt(prompt), [prompt]);
  // D5 gate: submission waits for server verdicts — a file still checking
  // or rejected upstream must not ride along unchecked.
  const attachmentBlock = attachments.some(
    (entry) => entry.scanStatus === 'checking' || entry.scanStatus === 'rejected',
  );
  const liveModel = COMPOSER_MODELS.find((model) => model.id === 'live-model');

  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);

  // Single write path for the draft: autosave, keep-mine (D6) and the
  // auth handoff all land here so the cross-tab clock stays truthful.
  function persistDraft(): void {
    if (prompt.trim() === '' && attachments.length === 0 && capabilities.length === 0) {
      clearComposerDraft();
      ownSavedAtRef.current = null;
      return;
    }
    const saved = saveComposerDraft({ prompt, modelPreference, capabilities, attachments });
    ownSavedAtRef.current = saved.savedAt;
  }

  // Draft autosave (continuity across navigation/auth). Suspended while a
  // saved draft awaits an explicit Restore/Discard decision, and while a
  // cross-tab conflict (D6) awaits Keep mine / Use theirs.
  useEffect(() => {
    if (draftDecision === 'pending' || crossTabDraft) return;
    const timer = window.setTimeout(() => persistDraft(), 300);
    return () => window.clearTimeout(timer);
  }, [prompt, modelPreference, capabilities, attachments, draftDecision, crossTabDraft]);

  function applyDraft(draft: ComposerDraft) {
    setPrompt(draft.prompt);
    setModelPreference(draft.modelPreference);
    setCapabilities(draft.capabilities);
    // Only durable verdicts survive a reload: 'clean' (with its digest)
    // and legacy local-only entries. 'checking'/'rejected' entries lost
    // their bytes with the tab, so they are dropped rather than restored
    // as if checked.
    setAttachments(draft.attachments.filter(
      (entry) => entry.scanStatus === undefined || entry.scanStatus === 'clean',
    ));
  }

  function restoreStoredDraft() {
    if (!storedDraft) {
      setDraftDecision('resolved');
      return;
    }
    applyDraft(storedDraft);
    setDraftDecision('resolved');
  }

  function discardStoredDraft() {
    clearComposerDraft();
    ownSavedAtRef.current = null;
    setDraftDecision('resolved');
  }

  // Cross-tab reconciliation (D6). The `storage` event fires only in tabs
  // other than the writer, so own writes never echo back here.
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key !== COMPOSER_DRAFT_KEY) return;
      if (event.newValue === null) {
        // Another tab discarded the saved draft.
        ownSavedAtRef.current = null;
        setCrossTabDraft(null);
        if (draftDecisionRef.current === 'pending') {
          setStoredDraft(null);
          setDraftDecision('resolved');
        }
        return;
      }
      const incoming = parseComposerDraft(event.newValue);
      if (!incoming) return;
      if (ownSavedAtRef.current !== null && incoming.savedAt <= ownSavedAtRef.current) return;
      if (draftDecisionRef.current === 'pending') {
        // Not yet decided here: the offer simply becomes the newest draft.
        setStoredDraft(incoming);
        ownSavedAtRef.current = incoming.savedAt;
        return;
      }
      ownSavedAtRef.current = incoming.savedAt;
      if (composerDraftMatchesForm(incoming, formRef.current)) {
        setCrossTabDraft(null);
        return;
      }
      setCrossTabDraft(incoming);
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  function useCrossTabDraft() {
    if (!crossTabDraft) return;
    applyDraft(crossTabDraft);
    setCrossTabDraft(null);
  }

  function keepMyDraft() {
    persistDraft();
    setCrossTabDraft(null);
  }

  function attemptSubmit() {
    if (attachmentBlock) return;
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
        persistDraft();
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
      ownSavedAtRef.current = null;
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

  // Attachment lifecycle (spec Appendix: selecting → checking → attached /
  // failed): local validation first (fast, offline), then the server scan
  // (D5). A failed scan never silently passes — the entry stays listed as
  // rejected with its issues until removed or retried.
  async function scanAttachment(entry: ComposerAttachmentMeta): Promise<void> {
    const key = attachmentKey(entry);
    const patch = (next: Partial<ComposerAttachmentMeta>) => {
      setAttachments((current) => current.map(
        (item) => (attachmentKey(item) === key ? { ...item, ...next } : item),
      ));
    };
    const file = fileHandlesRef.current.get(key);
    if (!file) {
      patch({ scanStatus: 'rejected', scanIssues: ['This file is no longer available to check. Remove it and attach it again.'] });
      return;
    }
    try {
      const dataBase64 = await fileToBase64(file);
      const response = await workspaceMutation<AttachmentScanResponse>('/api/agents/composer/attachment-scan', 'POST', {
        name: file.name,
        type: file.type || undefined,
        dataBase64,
      });
      patch({
        scanStatus: response.scan.status,
        sha256: response.scan.sha256 ?? undefined,
        scanIssues: response.scan.issues,
      });
    } catch {
      patch({ scanStatus: 'rejected', scanIssues: ['The server check failed. Remove the file and try again.'] });
    }
  }

  function addAttachments(files: FileList | null) {
    if (!files || files.length === 0) return;
    const picked = [...files];
    const issues: string[] = [];
    const accepted: ComposerAttachmentMeta[] = [];
    for (const file of picked) {
      const meta: ComposerAttachmentMeta = { name: file.name, size: file.size, type: file.type };
      const metaIssues = validateAttachments([meta]);
      if (metaIssues.length > 0) {
        issues.push(...metaIssues);
      } else {
        fileHandlesRef.current.set(attachmentKey(meta), file);
        accepted.push({ ...meta, scanStatus: 'checking' });
      }
    }
    const combined = [...attachments, ...accepted];
    const kept = combined.slice(0, MAX_ATTACHMENTS);
    if (combined.length > MAX_ATTACHMENTS) {
      issues.push(`Attach at most ${MAX_ATTACHMENTS} files.`);
    }
    setAttachments(kept);
    setAttachmentIssues(issues);
    for (const entry of kept) {
      if (entry.scanStatus === 'checking' && accepted.some((item) => attachmentKey(item) === attachmentKey(entry))) {
        void scanAttachment(entry);
      }
    }
  }

  function retryAttachment(entry: ComposerAttachmentMeta) {
    setAttachments((current) => current.map(
      (item) => (attachmentKey(item) === attachmentKey(entry) ? { ...item, scanStatus: 'checking' as const, scanIssues: undefined } : item),
    ));
    void scanAttachment({ ...entry, scanStatus: 'checking' });
  }

  function removeAttachment(entry: ComposerAttachmentMeta) {
    fileHandlesRef.current.delete(attachmentKey(entry));
    setAttachments((current) => current.filter((item) => item !== entry));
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

      {crossTabDraft && (
        <div className="studio-confirm-box" role="group" aria-label="Draft updated in another tab">
          <p>
            <strong>This description was updated in another tab:</strong>{' '}
            “{crossTabDraft.prompt.slice(0, 120)}{crossTabDraft.prompt.length > 120 ? '…' : ''}”
            {' '}Your current text is kept untouched until you choose.
          </p>
          <div className="studio-confirm-actions">
            <button type="button" onClick={useCrossTabDraft}>Use the other tab&apos;s draft</button>
            <button type="button" onClick={keepMyDraft}>Keep mine</button>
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
              Attachments are sent to the server for a security check (type, size and
              content) and are not stored there. This check is not an antivirus scan.
            </p>
            {attachmentIssues.map((issue) => (
              <p key={issue} className="studio-field-error">{issue}</p>
            ))}
            {attachments.length > 0 && (
              <ul className="studio-composer-attachment-list">
                {attachments.map((attachment) => (
                  <li key={`${attachment.name}-${attachment.size}`}>
                    <span>{attachment.name}</span>
                    {attachment.scanStatus === 'checking' && (
                      <span className="studio-panel-note">Checking…</span>
                    )}
                    {attachment.scanStatus === 'clean' && (
                      <span className="studio-panel-note">
                        Checked by the server{(attachment.sha256 ? ` · SHA-256 ${attachment.sha256.slice(0, 12)}…` : '')}
                      </span>
                    )}
                    {attachment.scanStatus === 'rejected' && (
                      <>
                        <span className="studio-panel-note">Not accepted:</span>
                        {(attachment.scanIssues ?? []).map((issue) => (
                          <span key={issue} className="studio-field-error">{issue}</span>
                        ))}
                        {fileHandlesRef.current.has(attachmentKey(attachment)) && (
                          <button
                            type="button"
                            aria-label={`Retry check for ${attachment.name}`}
                            onClick={() => retryAttachment(attachment)}
                          >
                            Retry check
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      aria-label={`Remove ${attachment.name}`}
                      onClick={() => removeAttachment(attachment)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {attachmentBlock && (
              <p className="studio-panel-note" role="status">
                Wait for attachment checks to finish, or remove files that were not accepted, before creating the agent.
              </p>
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

        <button type="submit" disabled={busy || !validation.meaningful || attachmentBlock}>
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

