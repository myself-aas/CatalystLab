import { checkManifest, type ManifestIssue } from './checkManifest';
import {
  NODE_PORTS,
  parseManifest,
  type AgentManifest,
  type AgentNode,
} from './manifest';
import { applyOp, newNodeId, type ManifestOp } from './ops';
import { AGENT_TEMPLATES, type AgentTemplate } from './templates';
import { TOOL_CATALOG, toolMeta, type ToolMeta } from './toolCatalog';

/**
 * The Agent Compiler (spec §2): turns a natural-language prompt into a
 * validated agent draft (create mode) or into reviewable `ManifestOp`
 * proposals (edit mode). This module is pure and deterministic — no clock,
 * no randomness, no network — and it never writes anything: callers apply
 * proposals through the normal draft dispatch or create endpoints.
 *
 * The shipped implementation is deterministic template/intent matching and
 * reports `provider: 'deterministic'`. A live model provider can later
 * implement the same `AgentCompiler` interface server-side.
 */
export interface CompilerOption {
  value: string;
  label: string;
}

export interface CompilerQuestion {
  id: string;
  text: string;
  options: CompilerOption[];
}

export interface CompileInput {
  /** The user's natural-language request (server caps this at 2,000 chars). */
  prompt: string;
  /** When present, compile an edit against this manifest instead of creating one. */
  base?: AgentManifest;
  /** Answers to earlier `clarify` questions, by question id. */
  answers?: Record<string, string>;
  /** The editor's selected node, for selection-aware edit intents. */
  selectionNodeId?: string;
}

export type CompileResult =
  | {
      mode: 'create';
      provider: 'deterministic';
      templateId: string;
      manifest: AgentManifest;
      issues: ManifestIssue[];
      questions: CompilerQuestion[];
    }
  | {
      mode: 'edit';
      provider: 'deterministic';
      ops: ManifestOp[];
      issues: ManifestIssue[];
      questions: CompilerQuestion[];
    }
  | { mode: 'clarify'; provider: 'deterministic'; questions: CompilerQuestion[] }
  | { mode: 'refused'; provider: 'deterministic'; reason: string };

export interface AgentCompiler {
  compile(input: CompileInput): CompileResult;
}

const PROVIDER = 'deterministic' as const;

// ---------------------------------------------------------------------------
// Word matching (create mode)
//
// Deliberately simple and deterministic: lowercase whole words, drop a small
// stop-word list, apply the same crude stemming to prompt and template text
// so plurals like "hotels"/"hotel" and "searches"/"search" meet in the
// middle. Identical stemming on both sides keeps collisions consistent.
// ---------------------------------------------------------------------------

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'for', 'to', 'of', 'with', 'that', 'this',
  'it', 'is', 'are', 'be', 'on', 'in', 'at', 'by', 'from', 'after', 'before',
  'then', 'agent', 'create', 'make', 'build', 'want', 'need', 'please',
]);

function stem(word: string): string {
  if (word.length > 4 && word.endsWith('es')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s')) return word.slice(0, -1);
  return word;
}

function stemmedWords(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((word) => !STOP_WORDS.has(word))
    .map(stem);
}

function templateWordSet(template: AgentTemplate): Set<string> {
  const parts = [
    template.title,
    template.category,
    template.summary,
    template.manifest.description,
    template.manifest.instructions,
    ...template.manifest.workflow.nodes.map((node) => node.label),
    ...template.manifest.tools.flatMap((grant) => {
      const meta = toolMeta(grant.toolId);
      return meta ? [meta.title, meta.description] : [];
    }),
  ];
  return new Set(parts.flatMap((part) => stemmedWords(part)));
}

function templateOptions(): CompilerOption[] {
  return AGENT_TEMPLATES.map((template) => ({ value: template.id, label: template.title }));
}

function clarifyTemplate(): CompileResult {
  return {
    mode: 'clarify',
    provider: PROVIDER,
    questions: [
      {
        id: 'template',
        text: 'Which kind of agent should I create?',
        options: templateOptions(),
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Create mode
// ---------------------------------------------------------------------------

const NAME_PATTERNS = [
  /\bname it\s+"?([^"\n]{1,60})"?/i,
  /\bcalled\s+"?([^"\n]{1,60})"?/i,
  /\bnamed\s+"?([^"\n]{1,60})"?/i,
];

function extractName(prompt: string): string | undefined {
  for (const pattern of NAME_PATTERNS) {
    const match = prompt.match(pattern);
    if (match) {
      const name = match[1].trim().replace(/[.!?]+$/, '').trim();
      if (name) return name;
    }
  }
  return undefined;
}

function extractInstructions(prompt: string): string | undefined {
  const match = prompt.match(/\binstructions?\s*:\s*([\s\S]+)$/i);
  const text = match?.[1].trim();
  return text ? text : undefined;
}

function compileCreate(input: CompileInput): CompileResult {
  const prompt = input.prompt;
  if (!prompt.trim()) return clarifyTemplate();

  let template: AgentTemplate | undefined;
  const answered = input.answers?.template;
  if (answered) {
    template = AGENT_TEMPLATES.find((entry) => entry.id === answered);
  }
  if (!template) {
    const promptWords = new Set(stemmedWords(prompt));
    if (promptWords.size === 0) return clarifyTemplate();
    const scored = AGENT_TEMPLATES.map((entry) => {
      const words = templateWordSet(entry);
      let score = 0;
      for (const word of promptWords) {
        if (words.has(word)) score += 1;
      }
      return { entry, score };
    }).sort((a, b) => b.score - a.score);
    const [best, runnerUp] = scored;
    // Require real signal and a strict margin: below either, ask — never guess.
    if (!best || best.score < 2 || (runnerUp !== undefined && best.score <= runnerUp.score)) {
      return clarifyTemplate();
    }
    template = best.entry;
  }

  const candidate = structuredClone(template.manifest);
  const name = extractName(prompt);
  if (name) candidate.name = name;
  const instructions = extractInstructions(prompt);
  if (instructions) candidate.instructions = instructions;

  const parsed = parseManifest(candidate);
  if (!parsed.ok) {
    return {
      mode: 'refused',
      provider: PROVIDER,
      reason: `The compiled draft is invalid: ${parsed.issues[0]?.message ?? 'schema validation failed.'}`,
    };
  }
  return {
    mode: 'create',
    provider: PROVIDER,
    templateId: template.id,
    manifest: parsed.manifest,
    issues: checkManifest(parsed.manifest),
    questions: [],
  };
}

// ---------------------------------------------------------------------------
// Edit mode
//
// A bounded, deterministic intent set over the existing `ManifestOp`
// vocabulary. Anything outside the set is refused with the supported
// phrasings listed — the compiler never improvises an edit it cannot name.
// Proposed ops are pre-applied to a clone and schema/policy checked; the
// base manifest is never mutated.
// ---------------------------------------------------------------------------

const SUPPORTED_EDIT_PHARASINGS =
  'I can add an approval step (optionally before/after a named step), add a tool step ' +
  'from the tool catalog, rename a step or the agent, set the instructions, or remove ' +
  'an approval step when no consequential tool is used.';

function refused(reason: string): CompileResult {
  return { mode: 'refused', provider: PROVIDER, reason };
}

function normalizeLabel(text: string): string {
  return text.toLowerCase().trim().replace(/\s+/g, ' ').replace(/[.!?,]+$/, '').trim();
}

function stripTargetFiller(text: string): string {
  let out = text.trim().replace(/[.!?,]+$/, '').trim();
  for (let i = 0; i < 2; i++) {
    const stripped = out.replace(/\s+(step|node|please|thanks|now)$/i, '').trim();
    if (stripped === out) break;
    out = stripped;
  }
  return out;
}

function nodesByLabel(manifest: AgentManifest, label: string): AgentNode[] {
  const wanted = normalizeLabel(label);
  return manifest.workflow.nodes.filter((node) => normalizeLabel(node.label) === wanted);
}

function targetQuestion(manifest: AgentManifest, text: string): CompileResult {
  return {
    mode: 'clarify',
    provider: PROVIDER,
    questions: [
      {
        id: 'target',
        text,
        options: manifest.workflow.nodes.map((node) => ({
          value: node.id,
          label: `${node.label} (${node.kind})`,
        })),
      },
    ],
  };
}

type TargetResolution =
  | { ok: true; node: AgentNode }
  | { ok: false; result: CompileResult };

/** Resolve the node an insert intent points at: answer → named label → selection → default. */
function resolveTargetNode(
  input: CompileInput,
  base: AgentManifest,
  namedLabel: string | undefined,
): TargetResolution {
  const answered = input.answers?.target;
  if (answered) {
    const node = base.workflow.nodes.find((entry) => entry.id === answered);
    if (node) return { ok: true, node };
  }
  if (namedLabel) {
    const matches = nodesByLabel(base, namedLabel);
    if (matches.length === 1) return { ok: true, node: matches[0] };
    return {
      ok: false,
      result: targetQuestion(
        base,
        matches.length === 0
          ? `I could not find a step called “${namedLabel}”. Which step did you mean?`
          : `More than one step is called “${namedLabel}”. Which one did you mean?`,
      ),
    };
  }
  if (input.selectionNodeId) {
    const node = base.workflow.nodes.find((entry) => entry.id === input.selectionNodeId);
    if (node) return { ok: true, node };
  }
  // Default: the step feeding the first output reachable from the trigger.
  const trigger = base.workflow.nodes.find((node) => node.kind === 'trigger');
  if (!trigger) return { ok: false, result: targetQuestion(base, 'Which step should this sit beside?') };
  const reachable = new Set<string>([trigger.id]);
  const queue = [trigger.id];
  for (let head = 0; head < queue.length; head++) {
    for (const edge of base.workflow.edges) {
      if (edge.from === queue[head] && !reachable.has(edge.to)) {
        reachable.add(edge.to);
        queue.push(edge.to);
      }
    }
  }
  const firstOutput = base.workflow.nodes.find(
    (node) => node.kind === 'output' && reachable.has(node.id),
  );
  const feeder = firstOutput
    ? base.workflow.edges.find((edge) => edge.to === firstOutput.id)
    : undefined;
  const node = feeder ? base.workflow.nodes.find((entry) => entry.id === feeder.from) : undefined;
  if (!node) return { ok: false, result: targetQuestion(base, 'Which step should this sit beside?') };
  return { ok: true, node };
}

interface InsertPlan {
  direction: 'before' | 'after';
  namedLabel?: string;
}

/** Parse an optional trailing "before/after <label>" direction from the prompt. */
function parseInsertPlan(prompt: string): InsertPlan {
  const match = prompt.match(/\b(before|after)\s+(?:the\s+)?(.+)$/i);
  if (!match) return { direction: 'before' };
  return {
    direction: match[1].toLowerCase() === 'after' ? 'after' : 'before',
    namedLabel: stripTargetFiller(match[2]),
  };
}

function preferredPort(node: AgentNode): string {
  const ports = NODE_PORTS[node.kind];
  if (node.kind === 'condition') return 'true';
  if (node.kind === 'approval') return 'approved';
  return ports[0] ?? 'next';
}

function shiftedPosition(anchor: AgentNode): { x: number; y: number } | undefined {
  return anchor.position ? { x: anchor.position.x + 220, y: anchor.position.y } : undefined;
}

type SpliceResolution =
  | { ok: true; after: { nodeId: string; port: string }; anchor: AgentNode }
  | { ok: false; result: CompileResult };

function resolveSplice(
  input: CompileInput,
  base: AgentManifest,
  plan: InsertPlan,
): SpliceResolution {
  const target = resolveTargetNode(input, base, plan.namedLabel);
  if (!target.ok) return target;
  if (plan.direction === 'after') {
    return {
      ok: true,
      after: { nodeId: target.node.id, port: preferredPort(target.node) },
      anchor: target.node,
    };
  }
  const incoming = base.workflow.edges.find((edge) => edge.to === target.node.id);
  const predecessor = incoming
    ? base.workflow.nodes.find((node) => node.id === incoming.from)
    : undefined;
  if (!incoming || !predecessor) {
    return {
      ok: false,
      result: targetQuestion(base, `I cannot insert before “${target.node.label}”. Which step should this sit beside?`),
    };
  }
  return { ok: true, after: { nodeId: predecessor.id, port: incoming.fromPort }, anchor: predecessor };
}

/** Pre-apply ops to a clone, schema-validate, and attach policy issues. */
function finishEdit(base: AgentManifest, ops: ManifestOp[]): CompileResult {
  let result: AgentManifest;
  try {
    result = ops.reduce(applyOp, structuredClone(base));
  } catch (error) {
    return refused(error instanceof Error ? error.message : 'The proposed edit does not apply.');
  }
  const parsed = parseManifest(result);
  if (!parsed.ok) {
    return refused(`The proposed edit would make the agent invalid: ${parsed.issues[0]?.message ?? 'schema validation failed.'}`);
  }
  return {
    mode: 'edit',
    provider: PROVIDER,
    ops,
    issues: checkManifest(parsed.manifest),
    questions: [],
  };
}

function outputKeyFor(tool: ToolMeta): string {
  const tail = tool.id.split('.').pop() ?? tool.id;
  return /^[a-z][a-z0-9_-]{0,39}$/.test(tail) ? tail : 'result';
}

function toolWordsOf(text: string): Set<string> {
  return new Set(stemmedWords(text.replace(/[._-]+/g, ' ')));
}

function matchTool(text: string): ToolMeta | undefined {
  const phraseWords = toolWordsOf(text);
  if (phraseWords.size === 0) return undefined;
  const candidates: { tool: ToolMeta; hits: number }[] = [];
  for (const tool of TOOL_CATALOG) {
    const idWords = toolWordsOf(tool.id);
    const titleWords = toolWordsOf(tool.title);
    const subset = (a: Set<string>, b: Set<string>) => [...a].every((word) => b.has(word));
    const related =
      subset(phraseWords, titleWords) || subset(titleWords, phraseWords) ||
      subset(phraseWords, idWords) || subset(idWords, phraseWords);
    if (!related) continue;
    const hits = [...phraseWords].filter((word) => titleWords.has(word) || idWords.has(word)).length;
    candidates.push({ tool, hits });
  }
  candidates.sort((a, b) => b.hits - a.hits);
  const [best, runnerUp] = candidates;
  if (!best || runnerUp?.hits === best.hits) return undefined;
  return best.tool;
}

function toolQuestion(): CompileResult {
  return {
    mode: 'clarify',
    provider: PROVIDER,
    questions: [
      {
        id: 'tool',
        text: 'Which tool should the new step use?',
        options: TOOL_CATALOG.map((tool) => ({ value: tool.id, label: tool.title })),
      },
    ],
  };
}

function compileAddApproval(input: CompileInput, base: AgentManifest): CompileResult {
  const splice = resolveSplice(input, base, parseInsertPlan(input.prompt));
  if (!splice.ok) return splice.result;
  const position = shiftedPosition(splice.anchor);
  const node: AgentNode = {
    id: newNodeId(base, 'approval'),
    kind: 'approval',
    label: 'Approval',
    ...(position ? { position } : {}),
    config: { message: 'Approve this step?' },
  };
  return finishEdit(base, [{ type: 'addNode', node, after: splice.after }]);
}

function compileAddTool(input: CompileInput, base: AgentManifest, phrase: string): CompileResult {
  let tool: ToolMeta | undefined;
  const answered = input.answers?.tool;
  if (answered) tool = toolMeta(answered);
  if (!tool) tool = matchTool(stripTargetFiller(phrase));
  if (!tool) return toolQuestion();

  const splice = resolveSplice(input, base, parseInsertPlan(input.prompt));
  if (!splice.ok) return splice.result;
  const ops: ManifestOp[] = [];
  if (!base.tools.some((grant) => grant.toolId === tool.id)) {
    ops.push({ type: 'grantTool', toolId: tool.id, scopes: [...tool.scopes] });
  }
  const position = shiftedPosition(splice.anchor);
  const node: AgentNode = {
    id: newNodeId(base, 'tool'),
    kind: 'tool',
    label: tool.title,
    ...(position ? { position } : {}),
    config: {
      toolId: tool.id,
      input: Object.fromEntries(tool.inputKeys.map((key) => [key, `{{${key}}}`])),
      outputKey: outputKeyFor(tool),
    },
  };
  ops.push({ type: 'addNode', node, after: splice.after });
  return finishEdit(base, ops);
}

function compileEdit(input: CompileInput): CompileResult {
  const base = input.base as AgentManifest;
  const prompt = input.prompt;
  if (!prompt.trim()) return refused('The request is empty.');

  // Removing approval is refused while consequential tools remain: the
  // runtime enforces approval regardless of the graph (roadmap D4).
  if (/\b(remove|delete)\b[^.]*\bapproval\b/i.test(prompt)) {
    const usesConsequential = base.workflow.nodes.some(
      (node) => node.kind === 'tool' && toolMeta(node.config.toolId)?.consequential,
    );
    if (usesConsequential) {
      return refused(
        'This workflow uses consequential tools, so approval is enforced by the runtime and cannot be removed. You can still add an explicit approval step.',
      );
    }
    const approvals = base.workflow.nodes.filter((node) => node.kind === 'approval');
    if (approvals.length === 0) return refused('There is no approval step to remove.');
    return finishEdit(base, approvals.map((node) => ({ type: 'removeNode' as const, nodeId: node.id })));
  }

  const renameAgent = prompt.match(/\brename\s+(?:the\s+)?agent\s+(?:to|as)\s+(.+)$/i);
  if (renameAgent) {
    const name = renameAgent[1].trim().replace(/[.!?]+$/, '').trim();
    if (name) return finishEdit(base, [{ type: 'setDetails', patch: { name } }]);
  }

  const renameThis = prompt.match(/\brename\s+(?:this|it)\s+(?:to|as)\s+(.+)$/i);
  if (renameThis) {
    const label = renameThis[1].trim().replace(/[.!?]+$/, '').trim();
    if (label) {
      const target = resolveTargetNode(input, base, undefined);
      if (!target.ok) return target.result;
      return finishEdit(base, [{ type: 'updateNode', nodeId: target.node.id, label }]);
    }
  }

  const renameNode = prompt.match(/\brename\s+(?:the\s+)?(.+?)\s+(?:step\s+|node\s+)?(?:to|as)\s+(.+)$/i);
  if (renameNode) {
    const label = renameNode[2].trim().replace(/[.!?]+$/, '').trim();
    const matches = nodesByLabel(base, stripTargetFiller(renameNode[1]));
    if (matches.length === 1 && label) {
      return finishEdit(base, [{ type: 'updateNode', nodeId: matches[0].id, label }]);
    }
    if (label) {
      return targetQuestion(
        base,
        matches.length === 0
          ? `I could not find a step called “${stripTargetFiller(renameNode[1])}”. Which step did you mean?`
          : 'More than one step matches that name. Which one did you mean?',
      );
    }
  }

  const setInstructions = prompt.match(/\binstructions?\s*:\s*([\s\S]+)$/i)
    ?? prompt.match(/\bset\s+instructions\s+to\s+([\s\S]+)$/i);
  if (setInstructions) {
    const instructions = setInstructions[1].trim();
    if (instructions) return finishEdit(base, [{ type: 'setDetails', patch: { instructions } }]);
  }

  if (/\badd\s+(?:an?\s+)?approval\b/i.test(prompt)) {
    return compileAddApproval(input, base);
  }

  const addTool = prompt.match(/\badd\s+(?:a|an)\s+(.+?)\s+(?:step|node)\b/i);
  if (addTool) {
    return compileAddTool(input, base, addTool[1]);
  }

  return refused(`I cannot do that as a safe edit. ${SUPPORTED_EDIT_PHARASINGS}`);
}

export const deterministicCompiler: AgentCompiler = {
  compile(input: CompileInput): CompileResult {
    return input.base ? compileEdit(input) : compileCreate(input);
  },
};
