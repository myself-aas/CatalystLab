import { useCallback, useEffect, useRef, useState } from 'react';
import type { CompileResult } from '../../agents/apiTypes';
import { diffManifests, type ManifestChange } from '../../agents/diff';
import type { AgentManifest } from '../../agents/manifest';
import { applyOp, type ManifestOp } from '../../agents/ops';
import { streamCompile } from './streamClient';
import { CompilerQuestions } from './CompilerQuestions';
import type { AgentDraft } from './useAgentDraft';

function nodeLabel(manifest: AgentManifest, nodeId: string): string {
  return manifest.workflow.nodes.find((node) => node.id === nodeId)?.label ?? nodeId;
}

/** One plain-language line per proposed op, for the review list. */
export function summarizeOp(op: ManifestOp, base: AgentManifest): string {
  switch (op.type) {
    case 'setDetails': {
      const parts: string[] = [];
      if (op.patch.name !== undefined) parts.push(`Rename agent to “${op.patch.name}”`);
      if (op.patch.description !== undefined) parts.push('Update the agent description');
      if (op.patch.instructions !== undefined) parts.push('Replace the agent instructions');
      return parts.join('; ') || 'Update agent details';
    }
    case 'addNode':
      return `Add “${op.node.label}” (${op.node.kind} step)`;
    case 'updateNode':
      return op.label !== undefined
        ? `Rename “${nodeLabel(base, op.nodeId)}” to “${op.label}”`
        : `Update settings on “${nodeLabel(base, op.nodeId)}”`;
    case 'removeNode':
      return `Remove “${nodeLabel(base, op.nodeId)}” step`;
    case 'connect':
      return `Connect “${nodeLabel(base, op.edge.from)}” to “${nodeLabel(base, op.edge.to)}”`;
    case 'disconnect': {
      const edge = base.workflow.edges.find((entry) => entry.id === op.edgeId);
      return edge
        ? `Disconnect “${nodeLabel(base, edge.from)}” from “${nodeLabel(base, edge.to)}”`
        : `Disconnect edge ${op.edgeId}`;
    }
    case 'moveNode':
      return `Move “${nodeLabel(base, op.nodeId)}”`;
    case 'duplicateNodes':
      return `Duplicate ${op.nodeIds.map((id) => `“${nodeLabel(base, id)}”`).join(', ')}`;
    case 'removeNodes':
      return `Remove ${op.nodeIds.map((id) => `“${nodeLabel(base, id)}”`).join(', ')}`;
    case 'moveNodes':
      return `Move ${Object.keys(op.positions).map((id) => `“${nodeLabel(base, id)}”`).join(', ')}`;
    case 'groupNodes':
      return `Group ${op.nodeIds.map((id) => `“${nodeLabel(base, id)}”`).join(', ')}`;
    case 'ungroupNodes':
      return `Ungroup ${op.nodeIds.map((id) => `“${nodeLabel(base, id)}”`).join(', ')}`;
    case 'grantTool':
      return `Grant ${op.toolId} (${op.scopes.join(', ')})`;
    case 'revokeTool':
      return `Revoke ${op.toolId}`;
  }
}

function formatValue(value: unknown): string {
  if (value === undefined) return '—';
  if (typeof value === 'string') return value.length > 80 ? `${value.slice(0, 77)}…` : value;
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return String(value);
  const text = JSON.stringify(value) ?? '';
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

function formatChange(change: ManifestChange): string {
  if (change.kind === 'changed') {
    return `${change.path} changed: ${formatValue(change.before)} → ${formatValue(change.after)}`;
  }
  return `${change.path} ${change.kind}`;
}

/**
 * Conversational editing panel (Plan 03, spec §3): describe a change in
 * words, review the compiler's proposed `ManifestOp`s and their manifest
 * diff, then apply or dismiss. Applying pre-checks every op against a
 * scratch clone of the current draft and only then dispatches through the
 * normal draft path, so a stale base can never half-apply. The panel owns
 * no edit state of its own; the draft remains the only source of truth.
 */
export function ConversationPanel({ draft, onClose }: { draft: AgentDraft; onClose: () => void }) {
  const [prompt, setPrompt] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<CompileResult | null>(null);
  const [baseAtSubmit, setBaseAtSubmit] = useState<AgentManifest | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [segments, setSegments] = useState<string[]>([]);
  const previewRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const lastRequestRef = useRef<{ prompt: string; answers: Record<string, string> } | null>(null);

  // Abandon any in-flight stream when the panel unmounts.
  useEffect(() => () => controllerRef.current?.abort(), []);
  const focusInputOnMount = useCallback((element: HTMLTextAreaElement | null) => {
    element?.focus();
  }, []);

  useEffect(() => {
    if (result?.mode === 'edit') previewRef.current?.focus();
  }, [result]);

  const selected = draft.selectedId
    ? draft.manifest.workflow.nodes.find((node) => node.id === draft.selectedId)
    : undefined;

  // Streams the compile (Plan 06): segments accumulate as polite status text
  // in the live region; only the terminal `result` event feeds the preview —
  // segments never change the draft and focus never leaves the prompt while
  // streaming. Cancel aborts the fetch; Retry replays the last request.
  async function submit(withAnswers: Record<string, string>, requestPrompt: string = prompt) {
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    setError('');
    setResult(null);
    setSegments([]);
    const base = structuredClone(draft.manifest);
    setBaseAtSubmit(base);
    lastRequestRef.current = { prompt: requestPrompt, answers: withAnswers };
    try {
      await streamCompile(
        {
          prompt: requestPrompt,
          base,
          ...(Object.keys(withAnswers).length > 0 ? { answers: withAnswers } : {}),
          ...(draft.selectedId ? { selectionNodeId: draft.selectedId } : {}),
        },
        {
          onEvent: (event) => {
            if (event.type === 'segment') {
              setSegments((current) => [...current, event.text]);
            } else if (event.type === 'result') {
              setResult(event.result);
            }
          },
        },
        controller.signal,
      );
    } catch (caught) {
      if (!controller.signal.aborted) {
        setError(caught instanceof Error ? caught.message : 'The change could not be compiled.');
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
      setBusy(false);
    }
  }

  function cancelStream() {
    controllerRef.current?.abort();
  }

  function retryStream() {
    const last = lastRequestRef.current;
    if (last) void submit(last.answers, last.prompt);
  }

  function applyProposal() {
    if (!result || result.mode !== 'edit') return;
    try {
      // Atomic pre-check against the current draft; nothing dispatches on throw.
      result.ops.reduce(applyOp, structuredClone(draft.manifest));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That change no longer applies. Describe it again.');
      return;
    }
    for (const op of result.ops) draft.dispatch(op);
    onClose();
  }

  const allAnswered = result?.mode === 'clarify'
    && result.questions.every((question) => (answers[question.id] ?? '') !== '');

  let changes: ManifestChange[] = [];
  if (result?.mode === 'edit' && baseAtSubmit) {
    try {
      changes = diffManifests(
        baseAtSubmit,
        result.ops.reduce(applyOp, structuredClone(baseAtSubmit)),
      );
    } catch {
      changes = [];
    }
  }

  return (
    <section className="studio-panel studio-conversation" aria-label="Describe a change">
      <h3 className="type-heading-3">Describe a change</h3>
      <p className="studio-panel-note">
        The deterministic compiler proposes reviewable edits — nothing changes until you apply them.
      </p>
      {selected && (
        <p className="studio-panel-note">Your change applies to “{selected.label}”.</p>
      )}

      <form
        className="studio-conversation-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(answers);
        }}
      >
        <div className="studio-field">
          <label htmlFor="studio-conversation-input">Describe the change you want</label>
          <textarea
            id="studio-conversation-input"
            ref={focusInputOnMount}
            value={prompt}
            maxLength={2000}
            rows={3}
            placeholder="For example: add an approval step before the booking step"
            onChange={(event) => setPrompt(event.target.value)}
          />
        </div>
        <button type="submit" disabled={busy || prompt.trim() === ''}>
          {busy ? 'Proposing…' : 'Propose change'}
        </button>
        {busy && (
          <button type="button" className="studio-conversation-cancel" onClick={cancelStream}>
            Cancel
          </button>
        )}
      </form>

      {busy && segments.length > 0 && (
        <div className="studio-conversation-stream" role="status" aria-live="polite" aria-label="Compiler progress">
          {segments.map((text, index) => (
            <p key={index}>{text}</p>
          ))}
        </div>
      )}

      {error && (
        <>
          <p className="studio-field-error" role="alert">{error}</p>
          <button type="button" className="studio-conversation-retry" onClick={retryStream}>
            Retry
          </button>
        </>
      )}

      {result && (
        <div className="studio-conversation-result">
          {result.mode === 'refused' && (
            <p className="studio-field-error" role="alert">{result.reason}</p>
          )}

          {result.mode === 'clarify' && (
            <CompilerQuestions
              questions={result.questions}
              answers={answers}
              onAnswer={(id, value) => setAnswers((current) => ({ ...current, [id]: value }))}
              onContinue={() => void submit(answers)}
              continueDisabled={!allAnswered || busy}
              className="studio-conversation-questions"
            />
          )}

          {result.mode === 'edit' && baseAtSubmit && (
            <div
              ref={previewRef}
              tabIndex={-1}
              className="studio-conversation-proposal"
              role="region"
              aria-label="Proposed change preview"
            >
              <div className="studio-chip-row">
                <span className="studio-chip">Deterministic compiler</span>
                <span>Review before applying</span>
              </div>
              <ul className="studio-conversation-changes">
                {result.ops.map((op, index) => (
                  <li key={index}>{summarizeOp(op, baseAtSubmit)}</li>
                ))}
              </ul>
              {changes.length > 0 && (
                <ul className="studio-conversation-changes">
                  {changes.map((change, index) => (
                    <li key={index}>{formatChange(change)}</li>
                  ))}
                </ul>
              )}
              {result.issues.length > 0 && (
                <div className="studio-conversation-issues" role="alert">
                  <p>This change needs fixes before it can be applied:</p>
                  <ul>
                    {result.issues.map((issue, index) => (
                      <li key={`${issue.code}-${index}`}>{issue.message}</li>
                    ))}
                  </ul>
                </div>
              )}
              <button
                type="button"
                disabled={result.issues.length > 0}
                onClick={applyProposal}
              >
                Apply proposed change
              </button>{' '}
              <button type="button" onClick={onClose}>Dismiss proposal</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
