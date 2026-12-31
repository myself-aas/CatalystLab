import './zodConfig';
import { z } from 'zod';

/**
 * Generative UI schema v1 (Plan 07, WS-07; spec §22.1–22.4).
 *
 * One authoritative runtime (see docs/architecture/generative-ui-decision.md):
 * a declarative, versioned document over an allowlist of 16 component types.
 * Documents carry no HTML, URLs, styles, or code — every string is data that
 * renders as text. Validation is strict and bounded; `parseGenUiDocument`
 * never throws and every failure yields a typed reason the renderer turns
 * into the accessible fallback.
 */

export const GENUI_COMPONENT_TYPES = [
  'text', 'heading', 'card', 'metric', 'form', 'input', 'select', 'table',
  'list', 'tabs', 'accordion', 'stepper', 'timeline', 'status', 'chart',
  'approval',
] as const;

export type GenUiComponentType = (typeof GENUI_COMPONENT_TYPES)[number];

export const GENUI_MAX_DEPTH = 6;
export const GENUI_MAX_NODES = 100;
export const GENUI_MAX_PAYLOAD_CHARS = 64_000;

export interface GenUiTextNode { type: 'text'; key: string; props: { text: string } }
export interface GenUiHeadingNode { type: 'heading'; key: string; props: { text: string; level?: 2 | 3 | 4 } }
export interface GenUiCardNode {
  type: 'card'; key: string;
  props?: { title?: string; layout?: 'stack' | 'grid' };
  children: GenUiNode[];
}
export interface GenUiMetricNode { type: 'metric'; key: string; props: { label: string; value: string | number; unit?: string } }
export interface GenUiFormNode {
  type: 'form'; key: string;
  props: { formId: string; title?: string; submitLabel?: string; mutating?: boolean };
  children: GenUiNode[];
}
export interface GenUiInputNode {
  type: 'input'; key: string;
  props: {
    name: string; label: string;
    inputType?: 'text' | 'email' | 'number' | 'date' | 'tel';
    required?: boolean; placeholder?: string; defaultValue?: string;
  };
}
export interface GenUiSelectNode {
  type: 'select'; key: string;
  props: { name: string; label: string; options: { value: string; label: string }[]; required?: boolean };
}
export interface GenUiTableNode {
  type: 'table'; key: string;
  props: { caption?: string; columns: string[]; rows: (string | number)[][] };
}
export interface GenUiListNode { type: 'list'; key: string; props: { items: string[]; ordered?: boolean } }
export interface GenUiTabsNode { type: 'tabs'; key: string; children: GenUiNode[] }
export interface GenUiAccordionNode { type: 'accordion'; key: string; children: GenUiNode[] }
export interface GenUiStepperNode { type: 'stepper'; key: string; props: { steps: string[]; current: number } }
export interface GenUiTimelineNode {
  type: 'timeline'; key: string;
  props: { events: { at?: string; title: string; detail?: string }[] };
}
export interface GenUiStatusNode { type: 'status'; key: string; props: { label: string; tone: 'ok' | 'warn' | 'error' | 'info' } }
export interface GenUiChartNode { type: 'chart'; key: string; props: { chartType: 'bar'; labels: string[]; values: number[] } }
export interface GenUiApprovalNode {
  type: 'approval'; key: string;
  props: { approvalId: string; title: string; summary: string; confirmLabel?: string; cancelLabel?: string };
}

export type GenUiNode =
  | GenUiTextNode | GenUiHeadingNode | GenUiCardNode | GenUiMetricNode
  | GenUiFormNode | GenUiInputNode | GenUiSelectNode | GenUiTableNode
  | GenUiListNode | GenUiTabsNode | GenUiAccordionNode | GenUiStepperNode
  | GenUiTimelineNode | GenUiStatusNode | GenUiChartNode | GenUiApprovalNode;

export interface GenUiDocument {
  schemaVersion: 1;
  id: string;
  title?: string;
  layout?: 'stack' | 'grid';
  components: GenUiNode[];
}

/**
 * Typed action intent emitted by the renderer to its host. `mutating`
 * actions require the renderer's inline confirmation before emission.
 * Hosts remain responsible for authorization and side effects — generated
 * content can never elevate permissions (spec §22.4).
 */
export interface GenUiAction {
  actionId: string;
  kind: 'submit' | 'approve' | 'reject';
  label: string;
  mutating: boolean;
  formId?: string;
  values?: Record<string, string>;
  approvalId?: string;
}

export type GenUiParseResult =
  | { ok: true; document: GenUiDocument }
  | { ok: false; reason: string };

const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const FIELD_RE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

const keySchema = z.string().regex(KEY_RE);
const fieldSchema = z.string().regex(FIELD_RE);
const shortText = (max: number) => z.string().max(max);

const nodeSchema: z.ZodType<GenUiNode> = z.lazy(() =>
  z.discriminatedUnion('type', [
    z.strictObject({
      type: z.literal('text'), key: keySchema,
      props: z.strictObject({ text: shortText(1000) }),
    }),
    z.strictObject({
      type: z.literal('heading'), key: keySchema,
      props: z.strictObject({
        text: shortText(1000),
        level: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
      }),
    }),
    z.strictObject({
      type: z.literal('card'), key: keySchema,
      props: z.strictObject({
        title: shortText(200).optional(),
        layout: z.enum(['stack', 'grid']).optional(),
      }).optional(),
      children: z.array(nodeSchema).max(GENUI_MAX_NODES),
    }),
    z.strictObject({
      type: z.literal('metric'), key: keySchema,
      props: z.strictObject({
        label: shortText(200),
        value: z.union([shortText(200), z.number().finite()]),
        unit: shortText(50).optional(),
      }),
    }),
    z.strictObject({
      type: z.literal('form'), key: keySchema,
      props: z.strictObject({
        formId: fieldSchema,
        title: shortText(200).optional(),
        submitLabel: shortText(100).optional(),
        mutating: z.boolean().optional(),
      }),
      children: z.array(nodeSchema).max(GENUI_MAX_NODES),
    }),
    z.strictObject({
      type: z.literal('input'), key: keySchema,
      props: z.strictObject({
        name: fieldSchema,
        label: shortText(200),
        inputType: z.enum(['text', 'email', 'number', 'date', 'tel']).optional(),
        required: z.boolean().optional(),
        placeholder: shortText(200).optional(),
        defaultValue: shortText(1000).optional(),
      }),
    }),
    z.strictObject({
      type: z.literal('select'), key: keySchema,
      props: z.strictObject({
        name: fieldSchema,
        label: shortText(200),
        options: z.array(z.strictObject({
          value: shortText(200), label: shortText(200),
        })).min(1).max(50),
        required: z.boolean().optional(),
      }),
    }),
    z.strictObject({
      type: z.literal('table'), key: keySchema,
      props: z.strictObject({
        caption: shortText(200).optional(),
        columns: z.array(shortText(200)).min(1).max(12),
        rows: z.array(z.array(z.union([shortText(200), z.number().finite()])).max(12)).max(100),
      }).refine((props) => props.rows.every((row) => row.length === props.columns.length), {
        message: 'Table rows must have exactly one cell per column.',
      }),
    }),
    z.strictObject({
      type: z.literal('list'), key: keySchema,
      props: z.strictObject({
        items: z.array(shortText(1000)).max(100),
        ordered: z.boolean().optional(),
      }),
    }),
    z.strictObject({
      type: z.literal('tabs'), key: keySchema,
      children: z.array(nodeSchema).min(1).max(20),
    }),
    z.strictObject({
      type: z.literal('accordion'), key: keySchema,
      children: z.array(nodeSchema).min(1).max(20),
    }),
    z.strictObject({
      type: z.literal('stepper'), key: keySchema,
      props: z.strictObject({
        steps: z.array(shortText(200)).min(1).max(20),
        current: z.number().int().min(0).max(20),
      }).refine((props) => props.current <= props.steps.length, {
        message: 'Stepper current must not exceed the number of steps.',
      }),
    }),
    z.strictObject({
      type: z.literal('timeline'), key: keySchema,
      props: z.strictObject({
        events: z.array(z.strictObject({
          at: shortText(100).optional(),
          title: shortText(200),
          detail: shortText(1000).optional(),
        })).max(50),
      }),
    }),
    z.strictObject({
      type: z.literal('status'), key: keySchema,
      props: z.strictObject({
        label: shortText(200),
        tone: z.enum(['ok', 'warn', 'error', 'info']),
      }),
    }),
    z.strictObject({
      type: z.literal('chart'), key: keySchema,
      props: z.strictObject({
        chartType: z.literal('bar'),
        labels: z.array(shortText(100)).max(50),
        values: z.array(z.number().finite()).max(50),
      }).refine((props) => props.labels.length === props.values.length, {
        message: 'Chart labels and values must have the same length.',
      }),
    }),
    z.strictObject({
      type: z.literal('approval'), key: keySchema,
      props: z.strictObject({
        approvalId: fieldSchema,
        title: shortText(200),
        summary: shortText(1000),
        confirmLabel: shortText(100).optional(),
        cancelLabel: shortText(100).optional(),
      }),
    }),
  ]),
);

const documentSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: z.string().min(1).max(100),
  title: shortText(200).optional(),
  layout: z.enum(['stack', 'grid']).optional(),
  components: z.array(nodeSchema).max(GENUI_MAX_NODES),
});

function walkNodes(
  nodes: GenUiNode[],
  depth: number,
  seen: Set<string>,
  counter: { count: number },
): string | null {
  if (depth > GENUI_MAX_DEPTH) return `Component nesting exceeds maximum depth ${GENUI_MAX_DEPTH}.`;
  for (const node of nodes) {
    counter.count += 1;
    if (counter.count > GENUI_MAX_NODES) return `Document exceeds maximum of ${GENUI_MAX_NODES} components.`;
    if (seen.has(node.key)) return `Duplicate component key "${node.key}".`;
    seen.add(node.key);
    if ((node.type === 'tabs' || node.type === 'accordion')
      && node.children.some((child) => child.type !== 'card')) {
      return `${node.type} children must be card components.`;
    }
    if ('children' in node && node.children) {
      const problem = walkNodes(node.children, depth + 1, seen, counter);
      if (problem) return problem;
    }
  }
  return null;
}

function versionReason(input: unknown): string | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return 'Invalid generative UI document: not an object.';
  }
  const version = (input as Record<string, unknown>).schemaVersion;
  if (version !== 1) {
    return `Unsupported generative UI schema version ${JSON.stringify(version) ?? 'undefined'}; this renderer speaks version 1.`;
  }
  return null;
}

/**
 * Validates an unknown value as a GenUiDocument. Never throws: payload-size
 * and circular-input failures, schema-version mismatches, strict-schema
 * violations, and structural bound breaches all return a typed reason.
 */
export function parseGenUiDocument(input: unknown): GenUiParseResult {
  let serialized: string;
  try {
    serialized = JSON.stringify(input) ?? '';
  } catch {
    return { ok: false, reason: 'Invalid generative UI document: value is not serializable.' };
  }
  if (serialized.length > GENUI_MAX_PAYLOAD_CHARS) {
    return { ok: false, reason: 'Invalid generative UI document: payload exceeds maximum size.' };
  }
  const versionProblem = versionReason(input);
  if (versionProblem) return { ok: false, reason: versionProblem };

  const parsed = documentSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join('.') ?? '';
    return {
      ok: false,
      reason: `Invalid generative UI document${path ? ` at ${path}` : ''}: ${issue?.message ?? 'schema validation failed.'}`,
    };
  }
  const document = parsed.data as GenUiDocument;
  const problem = walkNodes(document.components, 1, new Set(), { count: 0 });
  if (problem) return { ok: false, reason: `Invalid generative UI document: ${problem}` };
  return { ok: true, document };
}

/**
 * Migration seam: v1 documents pass through the validator; any other
 * version is rejected with a typed reason until a migration exists.
 */
export function migrateGenUiDocument(input: unknown): GenUiParseResult {
  return parseGenUiDocument(input);
}

// ---------------------------------------------------------------------------
// Reference interface generator (spec §23)
//
// Deterministic documents for the five acceptance scenarios. Generation is
// pure data shaping — no model call exists to claim — and every document
// passes parseGenUiDocument by construction (asserted in tests).
// ---------------------------------------------------------------------------

export const GENUI_REFERENCE_SCENARIOS = [
  'hotel-availability',
  'clinic-appointment',
  'iot-dashboard',
  'support-ticket',
  'github-review',
] as const;

export type GenUiReferenceScenario = (typeof GENUI_REFERENCE_SCENARIOS)[number];

export const GENUI_SCENARIO_LABELS: Record<GenUiReferenceScenario, string> = {
  'hotel-availability': 'Hotel availability selector',
  'clinic-appointment': 'Clinic appointment form',
  'iot-dashboard': 'IoT monitoring dashboard',
  'support-ticket': 'Support ticket form',
  'github-review': 'GitHub review + approval',
};

export function generateReferenceUi(scenario: GenUiReferenceScenario): GenUiDocument {
  switch (scenario) {
    case 'hotel-availability':
      return {
        schemaVersion: 1,
        id: 'reference-hotel-availability',
        title: 'Hotel availability',
        components: [
          { type: 'heading', key: 'h-title', props: { text: 'Available hotels in Kyoto', level: 2 } },
          {
            type: 'form', key: 'f-booking',
            props: { formId: 'booking', title: 'Your dates', submitLabel: 'Check availability', mutating: true },
            children: [
              { type: 'input', key: 'in-checkin', props: { name: 'checkIn', label: 'Check-in', inputType: 'date', required: true } },
              { type: 'input', key: 'in-checkout', props: { name: 'checkOut', label: 'Check-out', inputType: 'date', required: true } },
              { type: 'input', key: 'in-guests', props: { name: 'guests', label: 'Guests', inputType: 'number', defaultValue: '2' } },
            ],
          },
          {
            type: 'table', key: 'tbl-availability',
            props: {
              caption: 'Availability for your dates',
              columns: ['Hotel', 'District', 'Total for stay', 'Cancellation'],
              rows: [
                ['Kyoto Ryokan Sakura', 'Gion', 'JPY 23,100', 'Free until 14 days before'],
                ['Hotel Granvia Kyoto', 'Station', 'JPY 31,500', 'Free until 7 days before'],
                ['Machiya Stay Nijo', 'Nakagyo', 'JPY 19,800', 'Non-refundable'],
              ],
            },
          },
          {
            type: 'text', key: 'txt-policy',
            props: { text: 'Prices include taxes and service fees. Flex rates can be cancelled free of charge until 14 days before check-in; prepaid rates are non-refundable and charged today.' },
          },
          {
            type: 'approval', key: 'appr-booking',
            props: {
              approvalId: 'confirmBooking',
              title: 'Confirm booking',
              summary: 'Book Kyoto Ryokan Sakura for the dates above. This charges the saved card on the signed-in account.',
              confirmLabel: 'Confirm booking',
              cancelLabel: 'Not now',
            },
          },
        ],
      };
    case 'clinic-appointment':
      return {
        schemaVersion: 1,
        id: 'reference-clinic-appointment',
        title: 'Book an appointment',
        components: [
          { type: 'heading', key: 'h-title', props: { text: 'Book an appointment', level: 2 } },
          {
            type: 'text', key: 'txt-privacy',
            props: { text: 'Privacy: this form collects scheduling details only. Your details are visible to clinic administration staff for booking purposes and are never used for marketing.' },
          },
          {
            type: 'form', key: 'f-appointment',
            props: { formId: 'appointment', submitLabel: 'Request appointment', mutating: true },
            children: [
              { type: 'input', key: 'in-name', props: { name: 'patientName', label: 'Full name', inputType: 'text', required: true } },
              {
                type: 'select', key: 'sel-reason',
                props: {
                  name: 'reason', label: 'Visit reason', required: true,
                  options: [
                    { value: 'consultation', label: 'Consultation' },
                    { value: 'follow-up', label: 'Follow-up' },
                    { value: 'vaccination', label: 'Vaccination' },
                  ],
                },
              },
              { type: 'input', key: 'in-date', props: { name: 'preferredDate', label: 'Preferred date', inputType: 'date', required: true } },
              { type: 'input', key: 'in-phone', props: { name: 'phone', label: 'Phone (optional)', inputType: 'tel' } },
            ],
          },
          { type: 'status', key: 'st-note', props: { label: 'Reception confirms every request by phone within one working day.', tone: 'info' } },
        ],
      };
    case 'iot-dashboard':
      return {
        schemaVersion: 1,
        id: 'reference-iot-dashboard',
        title: 'Device fleet status',
        layout: 'grid',
        components: [
          { type: 'heading', key: 'h-title', props: { text: 'Device fleet status', level: 2 } },
          {
            type: 'card', key: 'card-overview', props: { title: 'Overview', layout: 'grid' },
            children: [
              { type: 'metric', key: 'm-online', props: { label: 'Online devices', value: '42 of 45' } },
              { type: 'metric', key: 'm-alerts', props: { label: 'Open alerts', value: 3 } },
              { type: 'metric', key: 'm-latency', props: { label: 'Median latency', value: 120, unit: 'ms' } },
            ],
          },
          { type: 'status', key: 'st-alerts', props: { label: '3 devices need attention', tone: 'warn' } },
          {
            type: 'list', key: 'list-alerts',
            props: {
              items: [
                'gw-07: packet loss above 5% for 10 minutes',
                'sensor-12: battery below 15%',
                'camera-03: firmware update available',
              ],
            },
          },
          {
            type: 'timeline', key: 'tl-events',
            props: {
              events: [
                { at: '09:12', title: 'Alert fired', detail: 'gw-07 packet loss above 5%' },
                { at: '09:02', title: 'Deploy finished', detail: 'config v18 applied to 45 devices' },
                { at: '08:40', title: 'Alert cleared', detail: 'sensor-09 back online' },
              ],
            },
          },
          { type: 'text', key: 'txt-chart', props: { text: 'Alerts per 4 hours' } },
          { type: 'chart', key: 'ch-alerts', props: { chartType: 'bar', labels: ['00:00', '04:00', '08:00', '12:00'], values: [1, 0, 3, 2] } },
          {
            type: 'text', key: 'txt-advisory',
            props: { text: 'Advisory only: this dashboard never changes device state. Operators approve any action in the device console.' },
          },
        ],
      };
    case 'support-ticket':
      return {
        schemaVersion: 1,
        id: 'reference-support-ticket',
        title: 'Create a support ticket',
        components: [
          { type: 'heading', key: 'h-title', props: { text: 'Create a support ticket', level: 2 } },
          {
            type: 'text', key: 'txt-switch',
            props: { text: 'Switching from chat: describe the issue once here and support replies to the email on your account. Nothing from this conversation is sent unless you submit the form.' },
          },
          {
            type: 'form', key: 'f-ticket',
            props: { formId: 'ticket', submitLabel: 'Submit ticket', mutating: true },
            children: [
              { type: 'input', key: 'in-subject', props: { name: 'subject', label: 'Subject', inputType: 'text', required: true } },
              {
                type: 'select', key: 'sel-category',
                props: {
                  name: 'category', label: 'Category', required: true,
                  options: [
                    { value: 'billing', label: 'Billing' },
                    { value: 'account', label: 'Account' },
                    { value: 'technical', label: 'Technical' },
                    { value: 'other', label: 'Other' },
                  ],
                },
              },
              {
                type: 'select', key: 'sel-priority',
                props: {
                  name: 'priority', label: 'Priority',
                  options: [
                    { value: 'low', label: 'Low' },
                    { value: 'normal', label: 'Normal' },
                    { value: 'high', label: 'High' },
                  ],
                },
              },
              { type: 'input', key: 'in-description', props: { name: 'description', label: 'What happened?', inputType: 'text', required: true } },
            ],
          },
          { type: 'status', key: 'st-sla', props: { label: 'Typical first response within 4 business hours.', tone: 'info' } },
        ],
      };
    case 'github-review':
      return {
        schemaVersion: 1,
        id: 'reference-github-review',
        title: 'Pull request review',
        components: [
          { type: 'heading', key: 'h-title', props: { text: 'Pull request 128 review summary', level: 2 } },
          {
            type: 'card', key: 'card-stats', props: { title: 'Change size', layout: 'grid' },
            children: [
              { type: 'metric', key: 'm-files', props: { label: 'Files changed', value: 4 } },
              { type: 'metric', key: 'm-add', props: { label: 'Additions', value: 132 } },
              { type: 'metric', key: 'm-del', props: { label: 'Deletions', value: 18 } },
            ],
          },
          {
            type: 'tabs', key: 'tabs-review',
            children: [
              {
                type: 'card', key: 'tab-summary', props: { title: 'Summary' },
                children: [
                  {
                    type: 'list', key: 'list-findings',
                    props: {
                      items: [
                        'Streaming routes reuse JSON auth + strict-body validation before SSE headers',
                        'Run tail is seq-ordered and ends with a typed complete event',
                        'No new runtime dependencies; bundle gate unchanged',
                      ],
                    },
                  },
                ],
              },
              {
                type: 'card', key: 'tab-files', props: { title: 'Files changed' },
                children: [
                  {
                    type: 'table', key: 'tbl-files',
                    props: {
                      columns: ['File', 'Change'],
                      rows: [
                        ['server/agents/routes.ts', '2 streaming routes'],
                        ['src/agents/streaming.ts', 'typed SSE contract'],
                        ['src/pages/studio/streamClient.ts', 'fetch reader'],
                        ['AGENTS.md', 'registers'],
                      ],
                    },
                  },
                ],
              },
            ],
          },
          {
            type: 'approval', key: 'appr-merge',
            props: {
              approvalId: 'approveMerge',
              title: 'Approve and merge',
              summary: 'Merging sends these 4 changed files to the main branch and starts the deploy workflow. Repository mutation happens only after this approval.',
              confirmLabel: 'Approve merge',
              cancelLabel: 'Request changes',
            },
          },
        ],
      };
  }
}
