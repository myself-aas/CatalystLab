import { useState } from 'react';
import { z } from 'zod';
import {
  action,
  createLibrary,
  defineAction,
  defineComponent,
  useTriggerAction,
} from '@openuidev/react-lang';

/**
 * CatalystLab OpenUI component library (WS-07 amendment, 2027-01-01).
 *
 * An opt-in second renderer beside the authoritative in-repo schema-v1
 * renderer (see docs/architecture/generative-ui-decision.md, amendment).
 * Custom library — not @openuidev/react-ui — because CatalystLab already
 * has a design-token system: every component renders through the same
 * `genui-*` classes as GenUiRenderer, so token discipline (and the
 * raw-color gate) is unchanged. The library deliberately defines:
 *   - no custom functions (@Name calls evaluate to null / report errors),
 *   - no Query/Mutation tools (the host rejects programs that use them),
 *   - exactly one custom action, ApprovalDecision, supplied by the
 *     program as an action prop but fired only by the Approval
 *     component's own buttons after its confirmation step; the host
 *     re-validates its params before acting.
 * Positional arguments follow prop key order (required first), per the
 * OpenUI component-library contract.
 */

export const approvalDecisionAction = defineAction({
  name: 'ApprovalDecision',
  description:
    'Record a human approval decision. Fired only by the Approval component after the user confirms; never emitted by a program directly.',
  params: z.object({
    approvalId: z.string(),
    decision: z.enum(['approve', 'reject']),
  }),
});

const Heading = defineComponent({
  name: 'Heading',
  description: 'A section heading. level is "2", "3" (default) or "4".',
  props: z.object({
    text: z.string(),
    level: z.enum(['2', '3', '4']).optional(),
  }),
  component: ({ props }) => {
    if (props.level === '2') return <h2 className="genui-heading">{props.text}</h2>;
    if (props.level === '4') return <h4 className="genui-heading">{props.text}</h4>;
    return <h3 className="genui-heading">{props.text}</h3>;
  },
});

const Text = defineComponent({
  name: 'Text',
  description: 'A paragraph of plain text.',
  props: z.object({ text: z.string() }),
  component: ({ props }) => <p className="genui-text">{props.text}</p>,
});

const Metric = defineComponent({
  name: 'Metric',
  description: 'A labeled value. value is preformatted text, e.g. "¥48,600" or "3 nights".',
  props: z.object({
    label: z.string(),
    value: z.string(),
  }),
  component: ({ props }) => (
    <div className="genui-metric">
      <span className="genui-metric-label">{props.label}</span>
      <span className="genui-metric-value">{props.value}</span>
    </div>
  ),
});

const Status = defineComponent({
  name: 'Status',
  description: 'A status line. tone is "ok", "warn", "error" or "info".',
  props: z.object({
    label: z.string(),
    tone: z.enum(['ok', 'warn', 'error', 'info']),
  }),
  component: ({ props }) => (
    <p className={`genui-status genui-status-${props.tone}`}>
      <span aria-hidden="true">● </span>
      <span>{props.label}</span>
    </p>
  ),
});

function ApprovalView({
  title,
  summary,
  approveAction,
  rejectAction,
}: {
  title: string;
  summary: string;
  approveAction: Parameters<ReturnType<typeof useTriggerAction>>[2];
  rejectAction: Parameters<ReturnType<typeof useTriggerAction>>[2];
}) {
  const triggerAction = useTriggerAction();
  const [confirming, setConfirming] = useState(false);

  // Action-prop pattern: the program supplies @ApprovalDecision(...) plans,
  // but only this component can fire them — "approve" only after the same
  // inline confirmation step the schema-v1 renderer requires, and the host
  // re-validates params before mapping to a GenUiAction.
  const fire = (label: 'Approve' | 'Reject', plan: typeof approveAction): void => {
    void triggerAction(label, undefined, plan);
    setConfirming(false);
  };

  return (
    <section className="genui-approval" aria-label={title}>
      <h3>{title}</h3>
      <p>{summary}</p>
      {confirming ? (
        <div className="genui-confirm" role="group" aria-label="Confirm approval">
          <p>Please confirm this action.</p>
          <button type="button" onClick={() => fire('Approve', approveAction)}>
            Confirm
          </button>{' '}
          <button type="button" onClick={() => setConfirming(false)}>
            Back
          </button>
        </div>
      ) : (
        <>
          <button type="button" className="genui-approve" onClick={() => setConfirming(true)}>
            Approve
          </button>{' '}
          <button type="button" className="genui-reject" onClick={() => fire('Reject', rejectAction)}>
            Reject
          </button>
        </>
      )}
    </section>
  );
}

const Approval = defineComponent({
  name: 'Approval',
  description:
    'A human approval request with a summary. approveAction and rejectAction are @ApprovalDecision(approvalId, "approve" | "reject") plans; the user must confirm before an approval fires.',
  props: z.object({
    approvalId: z.string(),
    title: z.string(),
    summary: z.string(),
    approveAction: action(),
    rejectAction: action(),
  }),
  component: ({ props }) => <ApprovalView {...props} />,
});

const blockRef = z.union([
  Heading.ref,
  Text.ref,
  Metric.ref,
  Status.ref,
  Approval.ref,
]);

const Card = defineComponent({
  name: 'Card',
  description: 'A titled grouping of blocks. Pass null for title when there is none.',
  props: z.object({
    title: z.string().nullable(),
    children: z.array(blockRef),
  }),
  component: ({ props, renderNode }) => (
    <section className="genui-card">
      {props.title && <h3 className="genui-card-title">{props.title}</h3>}
      <div className="genui-stack genui-layout-stack">{renderNode(props.children)}</div>
    </section>
  ),
});

const Stack = defineComponent({
  name: 'Stack',
  description: 'The root container. Every program starts with root = Stack([...]).',
  props: z.object({
    children: z.array(z.union([blockRef, Card.ref])),
  }),
  component: ({ props, renderNode }) => (
    <div className="genui-root genui-layout-stack">{renderNode(props.children)}</div>
  ),
});

export const openUiLibrary = createLibrary({
  id: 'catalystlab-genui',
  root: 'Stack',
  components: [Stack, Card, Heading, Text, Metric, Status, Approval],
  actions: [approvalDecisionAction],
});
