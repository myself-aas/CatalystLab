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
