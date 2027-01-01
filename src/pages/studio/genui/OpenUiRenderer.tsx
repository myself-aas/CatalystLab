import { useMemo } from 'react';
import { createParser, parseMessage, Renderer } from '@openuidev/react-lang';
import type { LibraryActionEvent, ParseResult } from '@openuidev/react-lang';
import type { GenUiAction } from '../../../agents/genui';
import { openUiLibrary } from './openuiLibrary';

/**
 * OpenUI host renderer (WS-07 amendment, 2027-01-01): renders OpenUI Lang
 * programs through the CatalystLab custom library, behind pre-validation
 * at least as strict as the schema-v1 gate:
 *   - payload bound mirrors v1 (64,000 chars),
 *   - any parser error (unknown component/function, bad props) rejects
 *     the whole program — never a partial tree,
 *   - Query/Mutation statements are rejected outright (this library has
 *     no tools; generated content cannot fetch or mutate),
 *   - plain-text replies (no root) fall back to their text content.
 * The only event the host honours is the library's ApprovalDecision;
 * params are re-validated here and mapped onto the same GenUiAction the
 * v1 panel logs. Built-in open_url / continue_conversation events are
 * ignored in simulation — generated content never navigates or sends.
 * This module is loaded lazily (React.lazy in GenUiPanel) so the OpenUI
 * runtime stays out of the studio route's static bundle budget.
 */

export const OPENUI_MAX_PROGRAM_CHARS = 64_000;

type Validation =
  | { ok: true; hasUi: boolean }
  | { ok: false; reason: string };

const parser = createParser(openUiLibrary.toJSONSchema());

export function validateOpenUiProgram(program: string): Validation {
  if (program.length > OPENUI_MAX_PROGRAM_CHARS) {
    return { ok: false, reason: `Program exceeds the ${OPENUI_MAX_PROGRAM_CHARS} character bound.` };
  }
  if (program.trim().length === 0) {
    return { ok: false, reason: 'Empty program.' };
  }
  const result: ParseResult = parser.parse(program);
  const firstError = result.meta.errors[0];
  if (firstError) {
    return {
      ok: false,
      reason: `Invalid OpenUI program: ${firstError.code} (${firstError.component}).`,
    };
  }
  if (result.queryStatements.length > 0 || result.mutationStatements.length > 0) {
    return {
      ok: false,
      reason: 'Program uses tool calls (Query/Mutation), which this renderer does not allow.',
    };
  }
  return { ok: true, hasUi: Boolean(result.root) };
}

function toGenUiAction(event: LibraryActionEvent<typeof openUiLibrary>): GenUiAction | null {
  if (event.type !== 'ApprovalDecision') return null;
  const params = (event.params ?? {}) as Record<string, unknown>;
  const approvalId = params.approvalId;
  const decision = params.decision;
  if (typeof approvalId !== 'string' || approvalId.length === 0 || approvalId.length > 64) {
    return null;
  }
  if (decision !== 'approve' && decision !== 'reject') return null;
  return {
    actionId: approvalId,
    kind: decision,
    label: decision === 'approve' ? 'Approve' : 'Reject',
    mutating: decision === 'approve',
    approvalId,
  };
}

export interface OpenUiRendererProps {
  /** Raw OpenUI Lang program (untrusted). Validated before rendering. */
  program: string;
  onAction?: (action: GenUiAction) => void;
}

export function OpenUiRenderer({ program, onAction }: OpenUiRendererProps) {
  const validation = useMemo(() => validateOpenUiProgram(program), [program]);

  if (!validation.ok) {
    return (
      <div role="status" className="genui-fallback">
        <p className="genui-fallback-title">Generated interface unavailable.</p>
        <p className="genui-fallback-reason">{validation.reason}</p>
      </div>
    );
  }

  if (!validation.hasUi) {
    const text = parseMessage(program).content.trim();
    return (
      <div role="status" className="genui-fallback">
        <p className="genui-fallback-title">Generated interface unavailable.</p>
        <p className="genui-fallback-reason">{text.length > 0 ? text : 'Empty response.'}</p>
      </div>
    );
  }

  return (
    <Renderer
      response={program}
      library={openUiLibrary}
      isStreaming={false}
      onAction={(event) => {
        const action = toGenUiAction(event);
        if (action) onAction?.(action);
      }}
    />
  );
}
