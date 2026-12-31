import type { AgentNode } from '../../agents/manifest';
import { toolMeta } from '../../agents/toolCatalog';
import type { ManifestOp } from '../../agents/ops';
import type { AgentDraft } from './useAgentDraft';

const TOOL_ISSUE_CODES = new Set(['tool_not_granted', 'missing_scope', 'unknown_tool']);

function humanizeKey(key: string): string {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

interface FieldProps {
  id: string;
  label: string;
  value: string;
  onChange(value: string): void;
  describedBy?: string;
  textarea?: boolean;
  inputType?: string;
}

function Field({ id, label, value, onChange, describedBy, textarea, inputType }: FieldProps) {
  return (
    <div className="studio-field">
      <label htmlFor={id}>{label}</label>
      {textarea ? (
        <textarea
          id={id}
          value={value}
          aria-describedby={describedBy}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          id={id}
          type={inputType ?? 'text'}
          value={value}
          aria-describedby={describedBy}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}

export function NodeInspector({ draft }: { draft: AgentDraft }) {
  const found = draft.manifest.workflow.nodes.find((entry) => entry.id === draft.selectedId);

  if (!found) {
    return (
      <section className="studio-panel" aria-label="Step inspector">
        <h2 className="type-heading-2">Inspector</h2>
        <p className="studio-panel-note">Select a step in the outline to edit it.</p>
      </section>
    );
  }
  const node: AgentNode = found;

  const fieldId = (name: string) => `studio-field-${node.id}-${name}`;

  function setLabel(value: string) {
    draft.dispatch({ type: 'updateNode', nodeId: node.id, label: value } satisfies ManifestOp);
  }

  function setConfig(config: Partial<AgentNode['config']>) {
    draft.dispatch({ type: 'updateNode', nodeId: node.id, config } as ManifestOp);
  }

  const toolIssues = draft.issues.filter((issue) => issue.nodeId === node.id && TOOL_ISSUE_CODES.has(issue.code));
  const toolErrorIds = toolIssues.map((issue) => `studio-issue-${node.id}-${issue.code}`);

  function renderKindFields() {
    switch (node.kind) {
      case 'trigger':
        return (
          <Field
            id={fieldId('inputKeys')}
            label="Input keys"
            value={node.config.inputKeys.join(', ')}
            onChange={(value) => setConfig({ inputKeys: value.split(',').map((entry) => entry.trim()).filter(Boolean) })}
          />
        );
      case 'llm':
        return (
          <>
            <Field id={fieldId('prompt')} label="Prompt" textarea value={node.config.prompt} onChange={(value) => setConfig({ prompt: value })} />
            <Field id={fieldId('outputKey')} label="Output key" value={node.config.outputKey} onChange={(value) => setConfig({ outputKey: value })} />
          </>
        );
      case 'retrieval':
        return (
          <>
            <Field id={fieldId('sourceId')} label="Source id" value={node.config.sourceId} onChange={(value) => setConfig({ sourceId: value })} />
            <Field id={fieldId('query')} label="Query" value={node.config.query} onChange={(value) => setConfig({ query: value })} />
            <Field id={fieldId('outputKey')} label="Output key" value={node.config.outputKey} onChange={(value) => setConfig({ outputKey: value })} />
          </>
        );
      case 'tool': {
        const meta = toolMeta(node.config.toolId);
        const grant = draft.manifest.tools.find((entry) => entry.toolId === node.config.toolId);
        const grantedTools = draft.manifest.tools
          .map((entry) => toolMeta(entry.toolId))
          .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
        const missing = meta ? meta.scopes.filter((scope) => !grant?.scopes.includes(scope)) : [];
        return (
          <>
            <div className="studio-field">
              <label htmlFor={fieldId('toolId')}>Tool</label>
              <select
                id={fieldId('toolId')}
                aria-describedby={toolErrorIds.length ? toolErrorIds.join(' ') : undefined}
                value={grantedTools.some((entry) => entry.id === node.config.toolId) ? node.config.toolId : ''}
                onChange={(event) => {
                  const nextMeta = toolMeta(event.target.value);
                  if (!nextMeta) return;
                  const input: Record<string, string> = {};
                  for (const key of nextMeta.inputKeys) input[key] = node.config.input[key] ?? '';
                  setConfig({ toolId: nextMeta.id, input });
                }}
              >
                <option value="">Choose a tool</option>
                {grantedTools.map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.title}</option>
                ))}
              </select>
              {toolIssues.map((issue) => (
                <p key={issue.code} id={`studio-issue-${node.id}-${issue.code}`} className="studio-field-error">
                  {issue.message}
                </p>
              ))}
            </div>
            {meta && missing.length > 0 && (
              <div className="studio-grant-box">
                <p>
                  This step needs <strong>{meta.title}</strong> with scope{missing.length === 1 ? '' : 's'}{' '}
                  <code>{missing.join(', ')}</code>. Granting access adds {meta.scopes.join(', ')}.
                </p>
                <button
                  type="button"
                  onClick={() => draft.dispatch({ type: 'grantTool', toolId: meta.id, scopes: [...meta.scopes] })}
                >
                  Grant access
                </button>
              </div>
            )}
            {meta && missing.length === 0 && grant && (
              <p className="studio-panel-note">Granted scopes: <code>{grant.scopes.join(', ')}</code></p>
            )}
            {!meta && node.config.toolId && (
              <p className="studio-panel-note">Unknown tool “{node.config.toolId}”. Choose a granted tool above.</p>
            )}
            {meta && meta.inputKeys.map((key) => (
              <Field
                key={key}
                id={fieldId(`input-${key}`)}
                label={humanizeKey(key)}
                value={node.config.input[key] ?? ''}
                onChange={(value) => setConfig({ input: { ...node.config.input, [key]: value } })}
              />
            ))}
          </>
        );
      }
      case 'condition':
        return (
          <>
            <Field id={fieldId('left')} label="Left" value={node.config.left} onChange={(value) => setConfig({ left: value })} />
            <div className="studio-field">
              <label htmlFor={fieldId('op')}>Operator</label>
              <select
                id={fieldId('op')}
                value={node.config.op}
                onChange={(event) => setConfig({ op: event.target.value as 'equals' | 'contains' | 'exists' })}
              >
                <option value="equals">equals</option>
                <option value="contains">contains</option>
                <option value="exists">exists</option>
              </select>
            </div>
            <Field id={fieldId('right')} label="Right" value={node.config.right} onChange={(value) => setConfig({ right: value })} />
          </>
        );
      case 'parallel':
        return <p className="studio-panel-note">Runs every connected branch together, then continues.</p>;
      case 'wait':
        return (
          <Field
            id={fieldId('seconds')}
            label="Seconds"
            inputType="number"
            value={String(node.config.seconds)}
            onChange={(value) => setConfig({ seconds: Number(value) || 0 })}
          />
        );
      case 'approval':
        return <Field id={fieldId('message')} label="Message" textarea value={node.config.message} onChange={(value) => setConfig({ message: value })} />;
      case 'handoff':
        return <Field id={fieldId('agentId')} label="Agent id" value={node.config.agentId} onChange={(value) => setConfig({ agentId: value })} />;
      case 'subagent':
        return (
          <>
            <Field id={fieldId('agentId')} label="Agent id" value={node.config.agentId} onChange={(value) => setConfig({ agentId: value })} />
            <Field id={fieldId('outputKey')} label="Output key" value={node.config.outputKey} onChange={(value) => setConfig({ outputKey: value })} />
          </>
        );
      case 'output':
        return <Field id={fieldId('text')} label="Text" textarea value={node.config.text} onChange={(value) => setConfig({ text: value })} />;
    }
  }

  return (
    <section className="studio-panel" aria-label="Step inspector">
      <h2 className="type-heading-2">Inspector</h2>
      <p className="studio-panel-note">
        Editing <strong>{node.label}</strong>.
      </p>
      <Field id={fieldId('label')} label="Label" value={node.label} onChange={setLabel} />
      {renderKindFields()}
    </section>
  );
}
