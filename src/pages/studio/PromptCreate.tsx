import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { CompileResult, CompileResponse } from '../../agents/apiTypes';
import { AGENT_TEMPLATES } from '../../agents/templates';
import { toolMeta } from '../../agents/toolCatalog';
import { workspaceMutation } from '../workspaceApi';

interface CreatedResponse { ok: boolean; agent: { id: string } }

/**
 * Create-from-prompt panel for the studio home (Plan 03). The prompt goes to
 * `POST /api/agents/compile`; the deterministic compiler answers with a
 * previewable candidate, clarifying questions, or a refusal. Creating posts
 * the compiled manifest through the existing create endpoint — the compiler
 * itself writes nothing. Mounted only when capabilities advertise the
 * compiler, so the flag-off deployment shows no prompt entry point.
 */
export function PromptCreatePanel() {
  const navigate = useNavigate();
  const [prompt, setPrompt] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<CompileResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);

  async function submit(withAnswers: Record<string, string>) {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const response = await workspaceMutation<CompileResponse>('/api/agents/compile', 'POST', {
        prompt,
        ...(Object.keys(withAnswers).length > 0 ? { answers: withAnswers } : {}),
      });
      setResult(response.result);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The description could not be compiled.');
    } finally {
      setBusy(false);
    }
  }

  async function createAgent() {
    if (!result || result.mode !== 'create') return;
    setCreating(true);
    setError('');
    try {
      const response = await workspaceMutation<CreatedResponse>('/api/agents', 'POST', {
        manifest: result.manifest,
      });
      navigate(`/studio/${encodeURIComponent(response.agent.id)}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Agent could not be created.');
      setCreating(false);
    }
  }

  const allAnswered = result?.mode === 'clarify'
    && result.questions.every((question) => (answers[question.id] ?? '') !== '');

  return (
    <section className="studio-panel studio-prompt-panel" aria-label="Start from a description">
      <h2 className="type-heading-2">Start from a description</h2>
      <p className="studio-panel-note">
        Describe the agent you want. The deterministic compiler matches it to a template and
        builds a private draft — no live model is involved, and nothing is created until you confirm.
      </p>

      <form
        className="studio-prompt-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(answers);
        }}
      >
        <div className="studio-field">
          <label htmlFor="studio-prompt-input">Describe the agent you want</label>
          <textarea
            id="studio-prompt-input"
            value={prompt}
            maxLength={2000}
            rows={3}
            placeholder="For example: an agent that searches hotels for a city and books one for a guest"
            onChange={(event) => setPrompt(event.target.value)}
          />
        </div>
        <button type="submit" disabled={busy || prompt.trim() === ''}>
          {busy ? 'Building…' : 'Build draft from description'}
        </button>
      </form>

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
            <div className="studio-prompt-questions">
              {result.questions.map((question) => (
                <div className="studio-field" key={question.id}>
                  <label htmlFor={`studio-prompt-q-${question.id}`}>{question.text}</label>
                  <select
                    id={`studio-prompt-q-${question.id}`}
                    aria-label={question.text}
                    value={answers[question.id] ?? ''}
                    onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))}
                  >
                    <option value="">Choose…</option>
                    {question.options.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
              ))}
              <button type="button" disabled={!allAnswered || busy} onClick={() => void submit(answers)}>
                Continue
              </button>
            </div>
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
