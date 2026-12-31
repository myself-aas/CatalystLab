import { checkManifest, type ManifestIssue } from './checkManifest';
import { parseManifest, type AgentManifest } from './manifest';
import type { ManifestOp } from './ops';
import { AGENT_TEMPLATES, type AgentTemplate } from './templates';
import { toolMeta } from './toolCatalog';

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
// Edit mode (Task 3 fills in the intent set)
// ---------------------------------------------------------------------------

function compileEdit(_input: CompileInput): CompileResult {
  return {
    mode: 'refused',
    provider: PROVIDER,
    reason: 'Conversational editing is not available in this build yet.',
  };
}

export const deterministicCompiler: AgentCompiler = {
  compile(input: CompileInput): CompileResult {
    return input.base ? compileEdit(input) : compileCreate(input);
  },
};
