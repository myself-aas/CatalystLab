import {
  deterministicCompiler,
  type AgentCompiler,
  type CompileInput,
  type CompileResult,
} from '../../src/agents/compiler';
import { AGENT_TEMPLATES } from '../../src/agents/templates';
import type { CompileStreamEvent } from '../../src/agents/streaming';

/**
 * Streaming compiler port (Plan 06, WS-06). Wraps an `AgentCompiler` and
 * emits the typed compile-stream envelope: `started`, staged summary
 * segments describing what the compiler decided, the untouched terminal
 * `result`, then `completed`. A throwing compiler yields a typed `error`
 * event instead of an exception. Segments are derived from the computed
 * result — inference stays deterministic (`provider: 'deterministic'`)
 * and no tokens are fabricated; a live provider implementing this port
 * can later stream genuine token segments without protocol changes.
 */
export interface StreamingCompiler {
  stream(input: CompileInput, emit: (event: CompileStreamEvent) => void): void;
}

const MAX_SEGMENT_CHARS = 240;

function truncate(text: string): string {
  return text.length > MAX_SEGMENT_CHARS ? `${text.slice(0, MAX_SEGMENT_CHARS - 1)}…` : text;
}

function segmentsFor(result: CompileResult): string[] {
  const segments = ['Reading your request…'];
  switch (result.mode) {
    case 'create': {
      const template = AGENT_TEMPLATES.find((entry) => entry.id === result.templateId);
      const title = template?.title ?? result.templateId;
      const { nodes } = result.manifest.workflow;
      const tools = result.manifest.tools;
      segments.push(
        `Matched the "${title}" template.`,
        `Draft has ${nodes.length} steps and ${tools.length} tool grants` +
          (result.issues.length > 0 ? `; ${result.issues.length} issue(s) to review.` : '.'),
      );
      break;
    }
    case 'edit': {
      const kinds = result.ops.map((op) => op.type);
      const shown = kinds.slice(0, 4).join(', ') + (kinds.length > 4 ? ', …' : '');
      segments.push(`Proposing ${kinds.length} edit(s): ${shown}.`);
      break;
    }
    case 'clarify':
      segments.push(
        `I need a little more detail before continuing (${result.questions.length} question(s)).`,
      );
      break;
    case 'refused':
      segments.push(`I can't do that safely: ${result.reason}`);
      break;
  }
  return segments.map(truncate);
}

export function createStreamingCompiler(compiler: AgentCompiler): StreamingCompiler {
  return {
    stream(input, emit) {
      emit({ type: 'started', provider: 'deterministic' });
      let result: CompileResult;
      try {
        result = compiler.compile(input);
      } catch (error) {
        emit({
          type: 'error',
          message: error instanceof Error ? error.message : 'Compilation failed.',
        });
        return;
      }
      for (const text of segmentsFor(result)) {
        emit({ type: 'segment', text });
      }
      emit({ type: 'result', result });
      emit({ type: 'completed' });
    },
  };
}

export const streamingCompiler: StreamingCompiler = createStreamingCompiler(deterministicCompiler);
