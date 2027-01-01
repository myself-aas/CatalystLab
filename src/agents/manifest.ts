import './zodConfig';
import { z } from 'zod';

/**
 * The canonical agent manifest: the only source of truth for an agent.
 * Shared by browser and server, so this module imports nothing from Node,
 * `server/` or React.
 */
export const MANIFEST_SCHEMA_VERSION = 1;

export type NodeKind =
  | 'trigger' | 'llm' | 'retrieval' | 'tool' | 'condition' | 'parallel'
  | 'wait' | 'approval' | 'handoff' | 'subagent' | 'output';

export type NodeConfig = {
  trigger: { inputKeys: string[] };
  llm: { prompt: string; outputKey: string };
  retrieval: { sourceId: string; query: string; outputKey: string };
  tool: { toolId: string; input: Record<string, string>; outputKey: string };
  condition: { left: string; op: 'equals' | 'contains' | 'exists'; right: string };
  parallel: Record<string, never>;
  wait: { seconds: number };
  approval: { message: string };
  handoff: { agentId: string };
  subagent: { agentId: string; outputKey: string };
  output: { text: string };
};

export type AgentNode = {
  [K in NodeKind]: {
    id: string;
    kind: K;
    label: string;
    position?: { x: number; y: number };
    /**
     * Selection-group membership (item 174 schema decision): nodes sharing
     * a groupId form a group that selection-aware commands can target as
     * one unit. Opaque to the compiler; grouping is editor data.
     */
    groupId?: string;
    config: NodeConfig[K];
  };
}[NodeKind];

export interface AgentEdge {
  id: string;
  from: string;
  fromPort: string;
  to: string;
}

export interface AgentManifest {
  schemaVersion: 1;
  name: string;
  description: string;
  instructions: string;
  model: { provider: 'stub'; modelId: string; maxOutputTokens: number };
  tools: { toolId: string; scopes: string[] }[];
  workflow: { nodes: AgentNode[]; edges: AgentEdge[] };
  memory: { mode: 'none' | 'run' | 'scoped'; ttlSeconds?: number };
  knowledge: { sourceIds: string[] };
  channels: 'studio'[];
  evaluation: { minPassRate: number | null };
  deploymentTargets: never[];
  permissions: { approverRoles: ('owner' | 'editor')[] };
  limits: { maxSteps: number; maxTokens: number };
}

export const NODE_PORTS: Record<NodeKind, readonly string[]> = {
  trigger: ['next'],
  llm: ['next'],
  retrieval: ['next'],
  tool: ['next'],
  condition: ['true', 'false'],
  parallel: ['next'],
  wait: ['next'],
  approval: ['approved', 'rejected'],
  handoff: ['next'],
  subagent: ['next'],
  output: [],
};

/** Node kinds the Plan 01 runtime can execute; the rest are reported by checkManifest. */
export const RUNNABLE_NODE_KINDS: readonly NodeKind[] = [
  'trigger', 'llm', 'retrieval', 'tool', 'condition', 'approval', 'output',
];

const idSchema = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
const outputKeySchema = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
// Trigger input keys in the templates are camelCase (`checkIn`, `deviceId`).
const inputKeySchema = z.string().regex(/^[a-z][a-zA-Z0-9_]{0,39}$/);
const labelSchema = z.string().min(1).max(60);
const textSchema = z.string().max(4000);
const positionSchema = z.strictObject({
  x: z.number().finite(),
  y: z.number().finite(),
});

function nodeSchema<K extends NodeKind, C extends z.ZodTypeAny>(kind: K, config: C) {
  return z.strictObject({
    id: idSchema,
    kind: z.literal(kind),
    label: labelSchema,
    position: positionSchema.optional(),
    groupId: idSchema.optional(),
    config,
  });
}

const agentNodeSchema = z.discriminatedUnion('kind', [
  nodeSchema('trigger', z.strictObject({ inputKeys: z.array(inputKeySchema).max(50) })),
  nodeSchema('llm', z.strictObject({ prompt: textSchema, outputKey: outputKeySchema })),
  nodeSchema('retrieval', z.strictObject({
    sourceId: z.string().min(1).max(80),
    query: textSchema,
    outputKey: outputKeySchema,
  })),
  nodeSchema('tool', z.strictObject({
    toolId: z.string().min(1).max(80),
    input: z.record(z.string(), z.string().max(4000)),
    outputKey: outputKeySchema,
  })),
  nodeSchema('condition', z.strictObject({
    left: z.string().max(200),
    op: z.enum(['equals', 'contains', 'exists']),
    right: z.string().max(4000),
  })),
  nodeSchema('parallel', z.strictObject({})),
  nodeSchema('wait', z.strictObject({ seconds: z.number().int().min(1).max(86400) })),
  nodeSchema('approval', z.strictObject({ message: textSchema })),
  nodeSchema('handoff', z.strictObject({ agentId: idSchema })),
  nodeSchema('subagent', z.strictObject({ agentId: idSchema, outputKey: outputKeySchema })),
  nodeSchema('output', z.strictObject({ text: textSchema })),
]);

const agentEdgeSchema = z.strictObject({
  id: idSchema,
  from: idSchema,
  fromPort: z.string().min(1).max(40),
  to: idSchema,
});

const agentManifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  name: z.string().min(1).max(80),
  description: z.string().max(500),
  instructions: z.string().max(8000),
  model: z.strictObject({
    provider: z.literal('stub'),
    modelId: z.string().min(1).max(80),
    maxOutputTokens: z.number().int().min(1).max(4096),
  }),
  tools: z.array(z.strictObject({
    toolId: z.string().min(1).max(80),
    scopes: z.array(z.string().min(1).max(80)).max(50),
  })).max(20),
  workflow: z.strictObject({
    nodes: z.array(agentNodeSchema).min(1).max(500),
    edges: z.array(agentEdgeSchema).max(1000),
  }),
  memory: z.strictObject({
    mode: z.enum(['none', 'run', 'scoped']),
    ttlSeconds: z.number().int().min(1).max(2592000).optional(),
  }),
  knowledge: z.strictObject({ sourceIds: z.array(z.string().min(1).max(80)).max(50) }),
  channels: z.array(z.literal('studio')).max(1),
  evaluation: z.strictObject({ minPassRate: z.number().min(0).max(1).nullable() }),
  deploymentTargets: z.array(z.never()),
  permissions: z.strictObject({
    approverRoles: z.array(z.enum(['owner', 'editor'])).min(1),
  }),
  limits: z.strictObject({
    maxSteps: z.number().int().min(1).max(100),
    maxTokens: z.number().int().min(1).max(100000),
  }),
});

// Compile-time guarantee that the exported type is exactly the schema's type.
type AssertEqual<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false;
const _manifestMatchesSchema: AssertEqual<AgentManifest, z.infer<typeof agentManifestSchema>> = true;
void _manifestMatchesSchema;

export type ParseResult =
  | { ok: true; manifest: AgentManifest }
  | { ok: false; issues: { path: string; message: string }[] };

export function parseManifest(input: unknown): ParseResult {
  const parsed = agentManifestSchema.safeParse(input);
  if (parsed.success) return { ok: true, manifest: parsed.data as AgentManifest };
  return {
    ok: false,
    issues: parsed.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })),
  };
}
