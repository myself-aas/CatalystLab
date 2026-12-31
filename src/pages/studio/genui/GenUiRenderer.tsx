import { useState, type FormEvent, type ReactNode } from 'react';
import {
  migrateGenUiDocument,
  type GenUiAction,
  type GenUiApprovalNode,
  type GenUiCardNode,
  type GenUiDocument,
  type GenUiFormNode,
  type GenUiInputNode,
  type GenUiNode,
  type GenUiSelectNode,
} from '../../../agents/genui';

/**
 * Safe generative-UI renderer (Plan 07, WS-07; spec §22). Renders only
 * documents that passed `migrateGenUiDocument`; anything else degrades to
 * the accessible fallback with the validation reason — never a throw,
 * never a partial tree. Every model-supplied string renders as a React
 * text node. Form values live in renderer state keyed by form+field, so
 * successive documents (streaming updates) reconcile by stable node key
 * without remounting inputs, losing typed values, or moving focus.
 * Mutating actions (form submits that declare `mutating`, approval
 * confirms) emit only after an inline confirmation step.
 */

interface RenderContext {
  /** Active form id when rendering inside a form, else null. */
  formId: string | null;
  /** Shared renderer-lifted field values, keyed `${formId}:${name}`. */
  values: Record<string, string>;
  onValueChange(formId: string, name: string, value: string): void;
  onAction?: (action: GenUiAction) => void;
}

function InputField({ node, ctx }: { node: GenUiInputNode; ctx: RenderContext }) {
  const { props } = node;
  const [local, setLocal] = useState(props.defaultValue ?? '');
  const value = ctx.formId
    ? (ctx.values[`${ctx.formId}:${props.name}`] ?? props.defaultValue ?? '')
    : local;
  const id = `genui-${node.key}`;
  return (
    <div className="genui-field">
      <label htmlFor={id}>{props.label}</label>
      <input
        id={id}
        type={props.inputType ?? 'text'}
        name={props.name}
        required={props.required}
        placeholder={props.placeholder}
        value={value}
        onChange={(event) => {
          if (ctx.formId) ctx.onValueChange(ctx.formId, props.name, event.target.value);
          else setLocal(event.target.value);
        }}
      />
    </div>
  );
}

function SelectField({ node, ctx }: { node: GenUiSelectNode; ctx: RenderContext }) {
  const { props } = node;
  const [local, setLocal] = useState('');
  const value = ctx.formId ? (ctx.values[`${ctx.formId}:${props.name}`] ?? '') : local;
  const id = `genui-${node.key}`;
  return (
    <div className="genui-field">
      <label htmlFor={id}>{props.label}</label>
      <select
        id={id}
        name={props.name}
        required={props.required}
        value={value}
        onChange={(event) => {
          if (ctx.formId) ctx.onValueChange(ctx.formId, props.name, event.target.value);
          else setLocal(event.target.value);
        }}
      >
        <option value="">Select…</option>
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </div>
  );
}

function collectFieldNames(nodes: GenUiNode[], into: { name: string; fallback: string }[]): void {
  for (const node of nodes) {
    if (node.type === 'input') into.push({ name: node.props.name, fallback: node.props.defaultValue ?? '' });
    else if (node.type === 'select') into.push({ name: node.props.name, fallback: '' });
    else if ('children' in node && node.children) collectFieldNames(node.children, into);
  }
}

function FormView({
  node, ctx, children,
}: {
  node: GenUiFormNode;
  ctx: RenderContext;
  children: ReactNode;
}) {
  const [confirming, setConfirming] = useState(false);
  const { formId, submitLabel = 'Submit', mutating = false } = node.props;

  const emit = (): void => {
    const fields: { name: string; fallback: string }[] = [];
    collectFieldNames(node.children, fields);
    const values: Record<string, string> = {};
    for (const field of fields) {
      values[field.name] = ctx.values[`${formId}:${field.name}`] ?? field.fallback;
    }
    ctx.onAction?.({
      actionId: formId,
      kind: 'submit',
      label: submitLabel,
      mutating,
      formId,
      values,
    });
    setConfirming(false);
  };

  const onSubmit = (event: FormEvent): void => {
    event.preventDefault();
    if (mutating) setConfirming(true);
    else emit();
  };

  return (
    <form className="genui-form" onSubmit={onSubmit}>
      {node.props.title && <h3 className="genui-form-title">{node.props.title}</h3>}
      {children}
      {confirming ? (
        <div className="genui-confirm" role="group" aria-label="Confirm submission">
          <p>Please confirm this submission.</p>
          <button type="button" onClick={emit}>Confirm</button>{' '}
          <button type="button" onClick={() => setConfirming(false)}>Back</button>
        </div>
      ) : (
        <button type="submit" className="genui-submit">{submitLabel}</button>
      )}
    </form>
  );
}

function ApprovalView({ node, ctx }: { node: GenUiApprovalNode; ctx: RenderContext }) {
  const [confirming, setConfirming] = useState(false);
  const { approvalId, title, summary } = node.props;
  const confirmLabel = node.props.confirmLabel ?? 'Approve';
  const cancelLabel = node.props.cancelLabel ?? 'Reject';

  return (
    <section className="genui-approval" aria-label={title}>
      <h3>{title}</h3>
      <p>{summary}</p>
      {confirming ? (
        <div className="genui-confirm" role="group" aria-label="Confirm approval">
          <p>Please confirm this action.</p>
          <button
            type="button"
            onClick={() => {
              ctx.onAction?.({ actionId: approvalId, kind: 'approve', label: confirmLabel, mutating: true, approvalId });
              setConfirming(false);
            }}
          >
            Confirm
          </button>{' '}
          <button type="button" onClick={() => setConfirming(false)}>Back</button>
        </div>
      ) : (
        <>
          <button type="button" className="genui-approve" onClick={() => setConfirming(true)}>
            {confirmLabel}
          </button>{' '}
          <button
            type="button"
            className="genui-reject"
            onClick={() => ctx.onAction?.({ actionId: approvalId, kind: 'reject', label: cancelLabel, mutating: false, approvalId })}
          >
            {cancelLabel}
          </button>
        </>
      )}
    </section>
  );
}

function TabsView({
  node, ctx,
}: {
  node: Extract<GenUiNode, { type: 'tabs' }>;
  ctx: RenderContext;
}) {
  const [active, setActive] = useState(0);
  const cards = node.children.filter((child): child is GenUiCardNode => child.type === 'card');
  const current = cards[Math.min(active, cards.length - 1)];
  return (
    <div className="genui-tabs">
      <div role="tablist" aria-label="Sections" className="genui-tablist">
        {cards.map((card, index) => {
          const label = card.props?.title ?? `Tab ${index + 1}`;
          return (
            <button
              key={card.key}
              type="button"
              role="tab"
              aria-selected={index === active}
              className={index === active ? 'genui-tab genui-tab-active' : 'genui-tab'}
              onClick={() => setActive(index)}
            >
              {label}
            </button>
          );
        })}
      </div>
      {current && (
        <div role="tabpanel" className="genui-tabpanel">
          {current.children.map((child) => renderNode(child, ctx))}
        </div>
      )}
    </div>
  );
}

function AccordionView({
  node, ctx,
}: {
  node: Extract<GenUiNode, { type: 'accordion' }>;
  ctx: RenderContext;
}) {
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set([0]));
  const cards = node.children.filter((child): child is GenUiCardNode => child.type === 'card');
  return (
    <div className="genui-accordion">
      {cards.map((card, index) => {
        const label = card.props?.title ?? `Section ${index + 1}`;
        const expanded = open.has(index);
        return (
          <section key={card.key} className="genui-accordion-section">
            <h3>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen((current) => {
                  const next = new Set(current);
                  if (next.has(index)) next.delete(index);
                  else next.add(index);
                  return next;
                })}
              >
                {label}
              </button>
            </h3>
            {expanded && (
              <div className="genui-accordion-panel">
                {card.children.map((child) => renderNode(child, ctx))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function renderNode(node: GenUiNode, ctx: RenderContext): ReactNode {
  switch (node.type) {
    case 'text':
      return <p key={node.key} className="genui-text">{node.props.text}</p>;
    case 'heading': {
      const level = node.props.level ?? 3;
      const text = node.props.text;
      if (level === 2) return <h2 key={node.key} className="genui-heading">{text}</h2>;
      if (level === 4) return <h4 key={node.key} className="genui-heading">{text}</h4>;
      return <h3 key={node.key} className="genui-heading">{text}</h3>;
    }
    case 'card':
      return (
        <section key={node.key} className="genui-card">
          {node.props?.title && <h3 className="genui-card-title">{node.props.title}</h3>}
          <div className={`genui-stack genui-layout-${node.props?.layout ?? 'stack'}`}>
            {node.children.map((child) => renderNode(child, ctx))}
          </div>
        </section>
      );
    case 'metric':
      return (
        <div key={node.key} className="genui-metric">
          <span className="genui-metric-label">{node.props.label}</span>
          <span className="genui-metric-value">
            {node.props.value}
            {node.props.unit ? ` ${node.props.unit}` : ''}
          </span>
        </div>
      );
    case 'form': {
      const inner: RenderContext = { ...ctx, formId: node.props.formId };
      return (
        <FormView key={node.key} node={node} ctx={inner}>
          {node.children.map((child) => renderNode(child, inner))}
        </FormView>
      );
    }
    case 'input':
      return <InputField key={node.key} node={node} ctx={ctx} />;
    case 'select':
      return <SelectField key={node.key} node={node} ctx={ctx} />;
    case 'table':
      return (
        <div
          key={node.key}
          className="genui-table-wrap"
          role="region"
          aria-label={node.props.caption ?? 'Data table'}
          tabIndex={0}
        >
          <table className="genui-table">
            {node.props.caption && <caption>{node.props.caption}</caption>}
            <thead>
              <tr>{node.props.columns.map((column, i) => <th key={i} scope="col">{column}</th>)}</tr>
            </thead>
            <tbody>
              {node.props.rows.map((row, r) => (
                <tr key={r}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'list': {
      const items = node.props.items.map((item, i) => <li key={i}>{item}</li>);
      return node.props.ordered
        ? <ol key={node.key} className="genui-list">{items}</ol>
        : <ul key={node.key} className="genui-list">{items}</ul>;
    }
    case 'tabs':
      return <TabsView key={node.key} node={node} ctx={ctx} />;
    case 'accordion':
      return <AccordionView key={node.key} node={node} ctx={ctx} />;
    case 'stepper':
      return (
        <ol key={node.key} className="genui-stepper">
          {node.props.steps.map((step, i) => (
            <li
              key={i}
              aria-current={i === node.props.current ? 'step' : undefined}
              className={i < node.props.current ? 'genui-step genui-step-done' : 'genui-step'}
            >
              {step}
            </li>
          ))}
        </ol>
      );
    case 'timeline':
      return (
        <ol key={node.key} className="genui-timeline">
          {node.props.events.map((event, i) => (
            <li key={i} className="genui-timeline-event">
              {event.at && <time>{event.at}</time>}{' '}
              <strong>{event.title}</strong>
              {event.detail && <span> — {event.detail}</span>}
            </li>
          ))}
        </ol>
      );
    case 'status':
      return (
        <p key={node.key} className={`genui-status genui-status-${node.props.tone}`}>
          <span aria-hidden="true">● </span>
          <span>{node.props.label}</span>
        </p>
      );
    case 'chart': {
      const max = Math.max(0, ...node.props.values);
      return (
        <ul key={node.key} className="genui-chart" aria-label="Bar chart">
          {node.props.labels.map((label, i) => {
            const value = node.props.values[i] ?? 0;
            const pct = max > 0 ? Math.max(0, (value / max) * 100) : 0;
            return (
              <li key={i} className="genui-chart-row">
                <span className="genui-chart-label">{label}</span>
                <span className="genui-chart-track" aria-hidden="true">
                  <span className="genui-chart-fill" style={{ width: `${pct}%` }} />
                </span>
                <span className="genui-chart-value">{value}</span>
              </li>
            );
          })}
        </ul>
      );
    }
    case 'approval':
      return <ApprovalView key={node.key} node={node} ctx={ctx} />;
  }
}

export interface GenUiRendererProps {
  /** Unvalidated document value; migration + validation happen inside. */
  document: unknown;
  onAction?: (action: GenUiAction) => void;
  className?: string;
}

export function GenUiRenderer({ document: input, onAction, className }: GenUiRendererProps) {
  const [values, setValues] = useState<Record<string, string>>({});
  const result = migrateGenUiDocument(input);

  if (!result.ok) {
    return (
      <div role="status" className={`genui-fallback${className ? ` ${className}` : ''}`}>
        <p className="genui-fallback-title">Generated interface unavailable.</p>
        <p className="genui-fallback-reason">{result.reason}</p>
      </div>
    );
  }

  const document: GenUiDocument = result.document;
  const ctx: RenderContext = {
    formId: null,
    values,
    onValueChange: (formId, name, value) => {
      setValues((current) => ({ ...current, [`${formId}:${name}`]: value }));
    },
    onAction,
  };

  return (
    <div className={`genui-root genui-layout-${document.layout ?? 'stack'}${className ? ` ${className}` : ''}`}>
      {document.components.map((node) => renderNode(node, ctx))}
    </div>
  );
}
