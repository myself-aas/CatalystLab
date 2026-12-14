"use client"

import type * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { StreamingCaret, ToolCall, ToolCallSection } from "@/components/ui/chatcn/tool-call"
import {
  isToolRunning,
  pickString,
  type ToolBaseProps,
  ToolDetail,
  type ToolRendererMap,
  type ToolRendererProps,
  toolBasePropsFromPart,
} from "@/components/ui/chatcn/tool-fallback"
import { ToolCodePreview } from "@/components/ui/chatcn/tool-file-read"
import { CodeXmlIcon, RotateCcwIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

interface ToolCodeExecProps extends ToolBaseProps {
  /** Language of the code, for example "python". */
  language?: string
  code?: string
  stdout?: string
  stderr?: string
  /** The value of the last expression, already formatted as text. */
  result?: string
  /** Extra output, for example a chart image or a generated file card. */
  attachments?: React.ReactNode
}

const LANGUAGE_NAMES: Record<string, string> = {
  python: "Python",
  py: "Python",
  javascript: "JavaScript",
  js: "JavaScript",
  typescript: "TypeScript",
  ts: "TypeScript",
  r: "R",
  sql: "SQL",
  bash: "Bash",
}

function OutputBlock({
  children,
  streaming,
  strong,
}: {
  children: React.ReactNode
  streaming?: boolean
  strong?: boolean
}) {
  return (
    <pre
      className={cn(
        "rounded-chatcn-md bg-chatcn-inset chatcn-text-12 chatcn-scroll max-h-56 overflow-auto px-3 py-2 font-mono leading-5",
        "[overflow-wrap:anywhere] whitespace-pre-wrap",
        strong ? "text-chatcn-fg" : "text-chatcn-fg-muted",
      )}
    >
      {children}
      {streaming ? <StreamingCaret /> : null}
    </pre>
  )
}

/**
 * Code run in a sandbox: the code with line numbers, then standard output, standard error and the
 * result, each only when present.
 */
function ToolCodeExec({
  name = "code_execution",
  language = "python",
  code,
  stdout,
  stderr,
  result,
  attachments,
  ...props
}: ToolCodeExecProps) {
  const running = isToolRunning(props.state, props.decision)
  const state = props.state
  const lang = LANGUAGE_NAMES[language.toLowerCase()] ?? language
  const showBody = code !== undefined && state !== "output-denied"
  const executing = running && state !== "input-streaming"

  const body = showBody ? (
    <>
      <ToolCallSection
        label="Code"
        action={
          state === "input-streaming" ? null : (
            <CopyButton size="icon-xs" value={code ?? ""} label="Copy code" />
          )
        }
      >
        <ToolCodePreview code={code ?? ""} />
      </ToolCallSection>
      {stdout || executing ? (
        <ToolCallSection label="Output">
          <OutputBlock streaming={executing}>{stdout}</OutputBlock>
        </ToolCallSection>
      ) : null}
      {stderr ? (
        <ToolCallSection
          label="Errors"
          action={
            // A failed run keeps its retry beside the error it explains.
            state === "output-error" && props.onRetry ? (
              <Button size="xs" onClick={props.onRetry}>
                <RotateCcwIcon />
                Run again
              </Button>
            ) : null
          }
        >
          <OutputBlock strong>{stderr}</OutputBlock>
        </ToolCallSection>
      ) : null}
      {result ? (
        <ToolCallSection label="Result">
          <OutputBlock strong>{result}</OutputBlock>
        </ToolCallSection>
      ) : null}
      {attachments}
    </>
  ) : undefined

  return (
    <ToolCall
      name={name}
      icon={<CodeXmlIcon />}
      title={
        running ? `Running ${lang}` : state === "output-available" ? `Ran ${lang}` : `Run ${lang}`
      }
      detail={<ToolDetail>{code ? code.split("\n").find((l) => l.trim()) : undefined}</ToolDetail>}
      {...props}
    >
      {state === "output-error" && !stderr ? undefined : body}
    </ToolCall>
  )
}

function ToolCodeExecPart(props: ToolRendererProps) {
  const { part } = props
  const output = part.output
  return (
    <ToolCodeExec
      {...toolBasePropsFromPart(props)}
      language={pickString(part.input, "language", "lang") ?? "python"}
      code={pickString(part.input, "code", "source", "script")}
      stdout={typeof output === "string" ? output : pickString(output, "stdout", "output", "logs")}
      stderr={pickString(output, "stderr", "error")}
      result={pickString(output, "result", "value", "return")}
    />
  )
}

/** Tool names this renderer handles. Spread into your renderer map. */
const toolCodeExecRenderers: ToolRendererMap = {
  code_execution: ToolCodeExecPart,
  code_interpreter: ToolCodeExecPart,
  run_code: ToolCodeExecPart,
  python: ToolCodeExecPart,
  execute_python: ToolCodeExecPart,
}

export type { ToolCodeExecProps }
export { ToolCodeExec, ToolCodeExecPart, toolCodeExecRenderers }
