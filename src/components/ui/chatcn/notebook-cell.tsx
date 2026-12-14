"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { StreamingCaret } from "@/components/ui/chatcn/streaming-caret"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { formatChatcnDuration, useChatcnElapsed } from "@/hooks/use-chatcn-elapsed"
import { useChatcnHighlight } from "@/hooks/use-chatcn-highlight"
import { type AnsiLine, type AnsiStyle, parseAnsi } from "@/lib/chatcn-ansi"
import { type ChatcnTokenLine, chatcnTokenClass, languageLabel } from "@/lib/chatcn-highlighter"
import {
  ChevronDownIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleStopIcon,
  CircleXIcon,
  CodeXmlIcon,
  ImageOffIcon,
  PlayIcon,
  RotateCcwIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types: outputs follow nbformat, flattened to plain props.
 * -----------------------------------------------------------------------------------------------*/

type NotebookCellStatus = "idle" | "queued" | "running" | "done" | "error"

/** One table cell. `null` shows a NULL badge, `NaN` a NaN badge. */
type NotebookCellValue = string | number | boolean | null | undefined

interface NotebookTableColumn {
  name: string
  /** Numbers align to the end by default, everything else to the start. */
  align?: "start" | "end"
}

interface NotebookStreamOutput {
  type: "stream"
  name: "stdout" | "stderr"
  /** Raw text. ANSI colors and carriage returns (progress bars) are honored. */
  text: string
}

interface NotebookTextOutput {
  /** An `execute_result` or `display_data` with only `text/plain`. */
  type: "text"
  text: string
}

interface NotebookTableOutput {
  /** A DataFrame, the way pandas prints one: index column, typed cells, size footer. */
  type: "table"
  columns: Array<string | NotebookTableColumn>
  rows: NotebookCellValue[][]
  /** Index labels. Defaults to 0, 1, 2 and so on. `false` hides the index. */
  index?: Array<string | number> | false
  /** Header above the index column, for example `plan`. */
  indexName?: string
  /** Full size of the frame when `rows` is a sample. Shows the "611 rows x 6 columns" footer. */
  totalRows?: number
  totalColumns?: number
  /**
   * `rows` holds a head and a tail: the first `headRows` rows, then the last ones. A quiet
   * ellipsis row marks the gap, like pandas.
   */
  headRows?: number
}

interface NotebookImageOutput {
  /** `image/png`, `image/svg+xml` or any image URL. Width and height reserve the space. */
  type: "image"
  src: string
  alt: string
  width: number
  height: number
}

interface NotebookErrorOutput {
  type: "error"
  /** Exception name, for example `KeyError`. */
  ename: string
  evalue: string
  /** Traceback lines as the kernel sends them, ANSI escapes included. */
  traceback?: string[]
}

type NotebookOutput =
  | NotebookStreamOutput
  | NotebookTextOutput
  | NotebookTableOutput
  | NotebookImageOutput
  | NotebookErrorOutput

interface NotebookCellProps extends Omit<React.ComponentProps<"div">, "children"> {
  code: string
  /** Kernel language. Defaults to `python`. */
  language?: string
  /** `idle` has never run. Defaults to `idle`. */
  status?: NotebookCellStatus
  /** The `[3]` counter. Shown as `[*]` while queued or running. */
  executionCount?: number | null
  outputs?: NotebookOutput[]
  /** The agent is still writing the code: highlights as it arrives, shows the caret, hides Run. */
  streaming?: boolean
  /** Epoch ms when the run started. Measured automatically when omitted. */
  startedAt?: number
  /** Run time in ms, shown once the cell finishes. */
  durationMs?: number
  /** Run or re-run. Also bound to Shift Enter while the cell has focus. */
  onRun?: () => void
  /** Stop a queued or running cell, like Interrupt kernel. */
  onInterrupt?: () => void
  codeCollapsed?: boolean
  defaultCodeCollapsed?: boolean
  onCodeCollapsedChange?: (collapsed: boolean) => void
  outputCollapsed?: boolean
  defaultOutputCollapsed?: boolean
  onOutputCollapsedChange?: (collapsed: boolean) => void
  /** Outputs taller than this scroll. Number means px. Default 320. */
  maxOutputHeight?: number | string
  /** Extra header actions, placed before Copy. */
  actions?: React.ReactNode
  /** `plain` drops the card surface, for a cell inside a panel you already have. */
  variant?: "card" | "plain"
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

function useControllable<T>(value: T | undefined, initial: T, onChange?: (v: T) => void) {
  const [inner, setInner] = React.useState(initial)
  const current = value ?? inner
  const set = React.useCallback(
    (next: T) => {
      if (value === undefined) setInner(next)
      onChange?.(next)
    },
    [value, onChange],
  )
  return [current, set] as const
}

function countLabel(status: NotebookCellStatus, count?: number | null) {
  if (status === "queued" || status === "running") return "[*]"
  return count === undefined || count === null ? "[ ]" : `[${count}]`
}

function countName(status: NotebookCellStatus, count?: number | null) {
  if (status === "queued") return "Queued cell"
  if (status === "running") return "Running cell"
  return count === undefined || count === null ? "Cell, not run" : `Cell ${count}`
}

const NotebookContext = React.createContext(false)

/* -------------------------------------------------------------------------------------------------
 * Status glyph: swaps with the kit's blur crossfade, like ToolCall and CommitCard.
 * -----------------------------------------------------------------------------------------------*/

function NotebookCellGlyph({ status }: { status: NotebookCellStatus }) {
  let glyph: React.ReactNode = <CodeXmlIcon />
  let tone = "text-chatcn-fg-subtle"
  if (status === "queued") glyph = <CircleDashedIcon />
  else if (status === "running") {
    glyph = <Spinner className="size-4" />
    tone = "text-chatcn-blue"
  } else if (status === "done") {
    glyph = <CircleCheckIcon />
    tone = "text-chatcn-green"
  } else if (status === "error") {
    glyph = <CircleXIcon />
    tone = "text-chatcn-red"
  }
  return (
    <span
      data-slot="notebook-cell-status"
      className={cn("grid size-4 shrink-0 place-items-center [&_svg]:size-4", tone)}
    >
      <span
        key={status}
        className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
      >
        {glyph}
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Code
 * -----------------------------------------------------------------------------------------------*/

const sameTokens = (a: ChatcnTokenLine, b: ChatcnTokenLine) =>
  a === b ||
  (a.length === b.length && a.every((t, i) => t.content === b[i]?.content && t.role === b[i]?.role))

// Finished lines keep their props, so streaming code only re-renders the line being written.
const CodeLine = React.memo(
  function CodeLine({ tokens, caret }: { tokens: ChatcnTokenLine; caret: boolean }) {
    return (
      <span className="block min-h-5">
        {tokens.map((token, i) => (
          <span key={i} className={chatcnTokenClass[token.role]}>
            {token.content}
          </span>
        ))}
        {caret ? <StreamingCaret /> : null}
      </span>
    )
  },
  (a, b) => a.caret === b.caret && sameTokens(a.tokens, b.tokens),
)

function NotebookCellCode({
  code,
  language,
  streaming,
  collapsed,
  onExpand,
  id,
}: {
  code: string
  language: string
  streaming: boolean
  collapsed: boolean
  onExpand: () => void
  id: string
}) {
  const source = code.endsWith("\n") ? code.slice(0, -1) : code
  const { lines } = useChatcnHighlight(source, language, { streaming })

  if (collapsed) {
    const first = lines.findIndex((l) => l.some((t) => t.content.trim()))
    const shown = lines[Math.max(0, first)] ?? []
    const rest = lines.length - 1
    return (
      <button
        id={id}
        type="button"
        dir="ltr"
        onClick={onExpand}
        className={cn(
          "chatcn-text-13 hover:bg-chatcn-alpha-100 flex h-9 w-full min-w-0 items-center gap-3 px-3.5 text-start font-mono",
          "ease-chatcn-standard transition-colors duration-150 outline-none",
          "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
        )}
      >
        <span className="min-w-0 flex-1 truncate opacity-70">
          {shown.map((token, i) => (
            <span key={i} className={chatcnTokenClass[token.role]}>
              {token.content}
            </span>
          ))}
        </span>
        {rest > 0 ? (
          <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 font-sans tabular-nums">
            {rest} more {rest === 1 ? "line" : "lines"}
          </span>
        ) : null}
        {/* Named by what it shows, then what it does: "by_plan = ( 6 more lines. Show code". */}
        <span className="sr-only">. Show code</span>
      </button>
    )
  }

  return (
    <section id={id} aria-label={`${languageLabel(language)} code`}>
      <pre
        dir="ltr"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be reachable by keyboard
        tabIndex={0}
        className={cn(
          "chatcn-scroll chatcn-text-13 relative overflow-x-auto overscroll-x-contain px-3.5 pb-3 font-mono whitespace-pre outline-none",
          "focus-visible:shadow-[inset_0_0_0_2px_var(--chatcn-accent)]",
        )}
      >
        <code className="block w-max min-w-full">
          {lines.map((tokens, i) => (
            <CodeLine key={i} tokens={tokens} caret={streaming && i === lines.length - 1} />
          ))}
        </code>
      </pre>
    </section>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Outputs
 * -----------------------------------------------------------------------------------------------*/

const ANSI_TONE: Record<NonNullable<AnsiStyle["tone"]>, string> = {
  strong: "text-chatcn-fg font-medium",
  default: "text-chatcn-fg",
  muted: "text-chatcn-fg-muted",
  subtle: "text-chatcn-fg-subtle",
  red: "text-chatcn-red",
  green: "text-chatcn-green",
  amber: "text-chatcn-amber",
  blue: "text-chatcn-blue",
  purple: "text-chatcn-purple",
  teal: "text-chatcn-teal",
}

function ansiClass(style: AnsiStyle) {
  return cn(
    style.tone ? ANSI_TONE[style.tone] : undefined,
    style.dim && "opacity-75",
    style.bold && "font-semibold",
    style.italic && "italic",
    style.underline && "underline underline-offset-2",
  )
}

const AnsiRow = React.memo(function AnsiRow({ line }: { line: AnsiLine }) {
  return (
    <div className="min-h-5">
      {line.map((span, i) => {
        const className = ansiClass(span.style)
        return className ? (
          <span key={i} className={className}>
            {span.text}
          </span>
        ) : (
          <React.Fragment key={i}>{span.text}</React.Fragment>
        )
      })}
    </div>
  )
})

const OutputContext = React.createContext<{ maxHeight: number | string; running: boolean }>({
  maxHeight: 320,
  running: false,
})

/**
 * One output's own scroll area, capped at `maxOutputHeight`. While the cell runs it follows the
 * newest line until the reader scrolls up, and follows again once they return to the bottom.
 */
function OutputScroll({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: React.ReactNode
}) {
  const { maxHeight, running } = React.useContext(OutputContext)
  const ref = React.useRef<HTMLElement>(null)
  const stuck = React.useRef(true)
  React.useLayoutEffect(() => {
    const el = ref.current
    if (el && running && stuck.current) el.scrollTop = el.scrollHeight
  })
  return (
    <section
      ref={ref}
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be reachable by keyboard
      tabIndex={0}
      onScroll={(event) => {
        const el = event.currentTarget
        stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8
      }}
      style={{ maxHeight }}
      className={cn(
        "chatcn-scroll relative overflow-auto overscroll-contain outline-none [overflow-anchor:none]",
        "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:outline-offset-2",
        className,
      )}
    >
      {children}
    </section>
  )
}

function AnsiText({ text, className }: { text: string; className?: string }) {
  const lines = React.useMemo(() => parseAnsi(text.replace(/\n$/, "")), [text])
  return (
    <div
      dir="ltr"
      className={cn(
        "chatcn-text-12 font-mono leading-5 [overflow-wrap:anywhere] whitespace-pre-wrap",
        className,
      )}
    >
      {lines.map((line, i) => (
        <AnsiRow key={i} line={line} />
      ))}
    </div>
  )
}

function StreamOutput({ output }: { output: NotebookStreamOutput }) {
  if (output.name === "stderr") {
    // Standard error is usually warnings: amber tint, never the red of a failure.
    return (
      <div
        data-slot="notebook-output"
        data-output-type="stderr"
        className="bg-chatcn-amber-bg rounded-chatcn-md px-3 py-2 shadow-[inset_0_0_0_1px_var(--chatcn-amber-border)]"
      >
        <OutputScroll label="Standard error">
          <AnsiText text={output.text} className="text-chatcn-fg" />
        </OutputScroll>
      </div>
    )
  }
  return (
    <div data-slot="notebook-output" data-output-type="stdout">
      <OutputScroll label="Standard output">
        <AnsiText text={output.text} className="text-chatcn-fg" />
      </OutputScroll>
    </div>
  )
}

function NullBadge({ label = "NULL" }: { label?: string }) {
  return (
    <span className="rounded-chatcn-xs bg-chatcn-fill text-chatcn-fg-subtle chatcn-text-12 px-1 font-mono">
      <span aria-hidden="true">{label}</span>
      <span className="sr-only">{label === "NULL" ? "null" : "not a number"}</span>
    </span>
  )
}

function formatValue(value: NotebookCellValue): React.ReactNode {
  if (value === null || value === undefined) return <NullBadge />
  if (typeof value === "number") {
    if (Number.isNaN(value)) return <NullBadge label="NaN" />
    return value.toLocaleString("en-US", { maximumFractionDigits: 6 })
  }
  if (typeof value === "boolean") return value ? "True" : "False"
  return value
}

const isNumeric = (v: NotebookCellValue) => typeof v === "number"

function TableOutput({ output }: { output: NotebookTableOutput }) {
  const { maxHeight } = React.useContext(OutputContext)
  const columns = output.columns.map((c) => (typeof c === "string" ? { name: c } : c))
  const align = columns.map((col, c) => {
    if (col.align) return col.align
    const values = output.rows.map((r) => r[c]).filter((v) => v !== null && v !== undefined)
    return values.length > 0 && values.every(isNumeric) ? "end" : "start"
  })
  const showIndex = output.index !== false
  const index = output.index === false ? [] : (output.index ?? output.rows.map((_, i) => i))
  const totalRows = output.totalRows ?? output.rows.length
  const totalColumns = output.totalColumns ?? columns.length
  const truncated = totalRows > output.rows.length || totalColumns > columns.length
  const gapAt =
    output.headRows !== undefined && truncated && output.headRows < output.rows.length
      ? output.headRows
      : -1

  const th = cn(
    "chatcn-text-12 text-chatcn-fg-muted bg-chatcn-bg-subtle border-chatcn-border sticky top-0 z-[1] h-8 border-b px-3 font-medium whitespace-nowrap",
  )
  const td = "border-chatcn-border chatcn-text-13 h-7 border-b px-3 whitespace-nowrap"

  return (
    <figure data-slot="notebook-output" data-output-type="table" className="flex flex-col gap-1.5">
      <section
        aria-label="Table"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be reachable by keyboard
        tabIndex={0}
        style={{ maxHeight }}
        className={cn(
          "rounded-chatcn-md shadow-chatcn-border chatcn-scroll relative max-w-full overflow-auto overscroll-contain outline-none",
          "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:outline-offset-2",
        )}
      >
        <table className="w-max min-w-full border-separate border-spacing-0 tabular-nums">
          <thead>
            <tr>
              {showIndex ? (
                <th scope="col" className={cn(th, "text-start")}>
                  {output.indexName ?? <span className="sr-only">Index</span>}
                </th>
              ) : null}
              {columns.map((col, c) => (
                <th
                  key={c}
                  scope="col"
                  className={cn(th, align[c] === "end" ? "text-end" : "text-start")}
                >
                  {col.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="[&_tr:last-child>*]:border-b-0">
            {output.rows.map((row, r) => (
              <React.Fragment key={r}>
                {r === gapAt ? (
                  <tr data-slot="notebook-table-gap">
                    {showIndex ? (
                      <td className={cn(td, "text-chatcn-fg-subtle")}>
                        <span aria-hidden="true">…</span>
                        <span className="sr-only">Rows omitted</span>
                      </td>
                    ) : null}
                    {columns.map((_, c) => (
                      <td
                        key={c}
                        className={cn(
                          td,
                          "text-chatcn-fg-subtle",
                          align[c] === "end" ? "text-end" : "text-start",
                        )}
                      >
                        <span aria-hidden="true">…</span>
                      </td>
                    ))}
                  </tr>
                ) : null}
                <tr>
                  {showIndex ? (
                    <th
                      scope="row"
                      className={cn(td, "text-chatcn-fg-muted text-start font-medium")}
                    >
                      {index[r] ?? r}
                    </th>
                  ) : null}
                  {columns.map((_, c) => (
                    <td
                      key={c}
                      className={cn(
                        td,
                        "text-chatcn-fg max-w-72 truncate",
                        align[c] === "end" ? "text-end" : "text-start",
                      )}
                      title={typeof row[c] === "string" ? (row[c] as string) : undefined}
                    >
                      {formatValue(row[c])}
                    </td>
                  ))}
                </tr>
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </section>
      {truncated ? (
        <figcaption className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">
          {totalRows.toLocaleString("en-US")} {totalRows === 1 ? "row" : "rows"} x{" "}
          {totalColumns.toLocaleString("en-US")} {totalColumns === 1 ? "column" : "columns"}
        </figcaption>
      ) : null}
    </figure>
  )
}

function ImageOutput({ output }: { output: NotebookImageOutput }) {
  const [state, setState] = React.useState<"loading" | "loaded" | "error">("loading")
  const ref = React.useRef<HTMLImageElement>(null)
  // A cached image can finish before React attaches onLoad.
  React.useEffect(() => {
    const img = ref.current
    if (img?.complete && img.naturalWidth > 0) setState("loaded")
  }, [])

  return (
    <div
      data-slot="notebook-output"
      data-output-type="image"
      className={cn(
        "rounded-chatcn-md relative max-w-full overflow-hidden",
        state !== "loaded" && "bg-chatcn-fill",
      )}
      style={{ width: output.width, aspectRatio: `${output.width} / ${output.height}` }}
    >
      {state === "error" ? (
        <div className="chatcn-text-12 text-chatcn-fg-subtle absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-4 text-center">
          <ImageOffIcon aria-hidden="true" className="size-4" />
          <span>The image could not load. Re-run the cell to render it again.</span>
        </div>
      ) : (
        <img
          ref={ref}
          src={output.src}
          alt={output.alt}
          width={output.width}
          height={output.height}
          draggable={false}
          onLoad={() => setState("loaded")}
          onError={() => setState("error")}
          className={cn(
            "ease-chatcn-out block size-full object-contain transition-opacity duration-200",
            state === "loaded" ? "opacity-100" : "opacity-0",
          )}
        />
      )}
      {/* Hairline so a light chart never bleeds into the surface. */}
      <span className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_var(--chatcn-alpha-400)]" />
    </div>
  )
}

function ErrorOutput({ output }: { output: NotebookErrorOutput }) {
  const traceback = output.traceback?.join("\n") ?? ""
  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of text, not a form fieldset
    <div
      data-slot="notebook-output"
      data-output-type="error"
      role="group"
      aria-label={`${output.ename}: ${output.evalue}`}
      // A neutral well, as in the terminal: the red name line says what failed and the
      // traceback stays readable instead of sitting in a block of color.
      className="bg-chatcn-inset rounded-chatcn-md flex flex-col gap-2 px-3 py-2.5"
    >
      <p
        dir="ltr"
        className="chatcn-text-13 text-chatcn-fg flex min-w-0 items-baseline gap-2 font-mono [overflow-wrap:anywhere]"
      >
        <span className="text-chatcn-red shrink-0 font-medium">{output.ename}:</span>
        <span className="min-w-0">{output.evalue}</span>
      </p>
      {traceback ? (
        <OutputScroll label="Traceback">
          <AnsiText text={traceback} className="text-chatcn-fg-muted" />
        </OutputScroll>
      ) : null}
    </div>
  )
}

function NotebookOutputView({ output }: { output: NotebookOutput }) {
  switch (output.type) {
    case "stream":
      return <StreamOutput output={output} />
    case "text":
      return (
        <div data-slot="notebook-output" data-output-type="text">
          <OutputScroll label="Result">
            <AnsiText text={output.text} className="text-chatcn-fg" />
          </OutputScroll>
        </div>
      )
    case "table":
      return <TableOutput output={output} />
    case "image":
      return <ImageOutput output={output} />
    case "error":
      return <ErrorOutput output={output} />
    default: {
      // Unknown mime bundles never crash the cell: show them as JSON text.
      const unknown = output as { type?: unknown }
      let text: string
      try {
        text = JSON.stringify(unknown, null, 2)
      } catch {
        text = String(unknown)
      }
      return (
        <div data-slot="notebook-output" data-output-type="unknown" className="flex flex-col gap-1">
          <span className="chatcn-text-12 text-chatcn-fg-subtle">
            {`This output type (${String(unknown.type)}) has no viewer. Showing it as text.`}
          </span>
          <AnsiText text={text} className="text-chatcn-fg-muted" />
        </div>
      )
    }
  }
}

/** Joins consecutive stream chunks of the same name, the way Jupyter prints them. */
function mergeStreams(outputs: NotebookOutput[]) {
  const out: NotebookOutput[] = []
  for (const output of outputs) {
    const last = out.at(-1)
    if (output.type === "stream" && last?.type === "stream" && last.name === output.name) {
      out[out.length - 1] = { ...last, text: last.text + output.text }
    } else out.push(output)
  }
  return out
}

function outputSummary(outputs: NotebookOutput[]) {
  if (outputs.some((o) => o.type === "error")) return "Error"
  const kinds = new Set(outputs.map((o) => o.type))
  if (kinds.size === 1) {
    if (kinds.has("image")) return outputs.length === 1 ? "1 image" : `${outputs.length} images`
    if (kinds.has("table")) return outputs.length === 1 ? "1 table" : `${outputs.length} tables`
  }
  const lines = outputs
    .filter((o): o is NotebookStreamOutput | NotebookTextOutput => "text" in o)
    .reduce((n, o) => n + o.text.replace(/\n$/, "").split("\n").length, 0)
  const rest = outputs.filter((o) => o.type !== "stream" && o.type !== "text").length
  const parts = []
  if (lines) parts.push(`${lines} ${lines === 1 ? "line" : "lines"}`)
  if (rest) parts.push(`${rest} more ${rest === 1 ? "item" : "items"}`)
  return parts.join(", ")
}

/* -------------------------------------------------------------------------------------------------
 * NotebookCell
 * -----------------------------------------------------------------------------------------------*/

/**
 * One cell a data agent ran: execution count, highlighted code, status with a live timer, and
 * nbformat-style outputs (streams, results, DataFrames, charts and tracebacks). Code and output
 * collapse independently. Shift Enter runs the focused cell.
 */
function NotebookCell({
  code,
  language = "python",
  status = "idle",
  executionCount,
  outputs = [],
  streaming = false,
  startedAt,
  durationMs,
  onRun,
  onInterrupt,
  codeCollapsed: codeCollapsedProp,
  defaultCodeCollapsed = false,
  onCodeCollapsedChange,
  outputCollapsed: outputCollapsedProp,
  defaultOutputCollapsed = false,
  onOutputCollapsedChange,
  maxOutputHeight = 320,
  actions,
  variant = "card",
  className,
  onKeyDown,
  ...props
}: NotebookCellProps) {
  const inNotebook = React.useContext(NotebookContext)
  const id = React.useId()
  const [codeCollapsed, setCodeCollapsed] = useControllable(
    codeCollapsedProp,
    defaultCodeCollapsed,
    onCodeCollapsedChange,
  )
  const [outputCollapsed, setOutputCollapsed] = useControllable(
    outputCollapsedProp,
    defaultOutputCollapsed,
    onOutputCollapsedChange,
  )

  const running = status === "running"
  const busy = running || status === "queued"
  const elapsed = useChatcnElapsed({ running, startedAt, durationMs })
  const merged = React.useMemo(() => mergeStreams(outputs), [outputs])
  const hasOutputs = merged.length > 0
  const error = merged.find((o): o is NotebookErrorOutput => o.type === "error")
  const label = languageLabel(language)
  const count = countLabel(status, executionCount)

  const outputContext = React.useMemo(
    () => ({ maxHeight: maxOutputHeight, running }),
    [maxOutputHeight, running],
  )

  let meta: React.ReactNode = null
  if (streaming) meta = <ShimmerText>Writing</ShimmerText>
  else if (status === "queued") meta = "Queued"
  else if (running)
    meta =
      elapsed.ms !== undefined && elapsed.ms >= 1000 ? (
        <span dir="ltr">{formatChatcnDuration(elapsed.ms, { precise: false })}</span>
      ) : (
        <ShimmerText>Running</ShimmerText>
      )
  else if (status === "done" || status === "error") {
    const time =
      elapsed.ms !== undefined ? <span dir="ltr">{formatChatcnDuration(elapsed.ms)}</span> : null
    meta =
      status === "error" ? (
        <>
          <span className="text-chatcn-red">Failed</span>
          {time}
        </>
      ) : (
        (time ?? "Done")
      )
  } else meta = "Not run"

  const announcement =
    status === "done"
      ? `${countName(status, executionCount)} finished${
          elapsed.ms !== undefined ? ` in ${formatChatcnDuration(elapsed.ms)}` : ""
        }`
      : status === "error"
        ? `${countName(status, executionCount)} failed${error ? `: ${error.ename}` : ""}`
        : ""

  const runButton = streaming ? null : busy ? (
    onInterrupt ? (
      <Tooltip content={running ? "Interrupt" : "Remove from queue"}>
        <Button
          size="icon-sm"
          aria-label={running ? "Interrupt cell" : "Remove from queue"}
          onClick={onInterrupt}
        >
          <CircleStopIcon />
        </Button>
      </Tooltip>
    ) : null
  ) : onRun ? (
    <Tooltip content={status === "idle" ? "Run cell" : "Re-run cell"} shortcut="Shift Enter">
      <Button
        size="icon-sm"
        aria-label={status === "idle" ? "Run cell" : "Re-run cell"}
        onClick={onRun}
      >
        {status === "idle" ? <PlayIcon /> : <RotateCcwIcon />}
      </Button>
    </Tooltip>
  ) : null

  const showOutputRegion = hasOutputs || running

  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of text, not a form fieldset
    <div
      role="group"
      aria-label={`${countName(status, executionCount)}, ${label}`}
      aria-busy={busy || streaming || undefined}
      data-slot="notebook-cell"
      data-notebook-cell-state={status}
      data-variant={variant}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.defaultPrevented) return
        const target = event.target as HTMLElement
        if (
          event.key === "Enter" &&
          event.shiftKey &&
          !event.nativeEvent.isComposing &&
          target.tagName !== "BUTTON" &&
          onRun &&
          !busy &&
          !streaming
        ) {
          event.preventDefault()
          onRun()
        }
      }}
      className={cn(
        "group/notebook-cell chatcn-text-14 text-chatcn-fg min-w-0",
        inNotebook && "grid grid-cols-[3rem_minmax(0,1fr)] gap-x-2",
        className,
      )}
      {...props}
    >
      {inNotebook ? (
        <span
          aria-hidden="true"
          className={cn(
            "chatcn-text-12 h-10 text-end font-mono leading-10 tabular-nums select-none",
            busy ? "text-chatcn-blue" : "text-chatcn-fg-subtle",
          )}
        >
          {count}
        </span>
      ) : null}

      <div
        className={cn(
          "min-w-0",
          variant === "card" &&
            "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm overflow-hidden forced-colors:outline-1 forced-colors:outline-solid",
        )}
      >
        <div
          data-slot="notebook-cell-header"
          className="flex h-10 min-w-0 items-center gap-2.5 ps-3.5 pe-1.5 pointer-coarse:h-11"
        >
          <NotebookCellGlyph status={status} />
          <span className="flex min-w-0 flex-1 items-baseline gap-2">
            {inNotebook ? null : (
              <span
                aria-hidden="true"
                className={cn(
                  "chatcn-text-12 shrink-0 font-mono tabular-nums",
                  busy ? "text-chatcn-blue" : "text-chatcn-fg-subtle",
                )}
              >
                {count}
              </span>
            )}
            <span className="truncate font-medium">{label}</span>
          </span>
          <span className="chatcn-text-12 text-chatcn-fg-subtle flex shrink-0 items-center gap-1.5 tabular-nums">
            {meta}
          </span>
          <div className="flex shrink-0 items-center gap-0.5">
            {actions}
            <Tooltip content={codeCollapsed ? "Show code" : "Collapse code"}>
              <Button
                size="icon-sm"
                aria-label={codeCollapsed ? "Show code" : "Collapse code"}
                aria-expanded={!codeCollapsed}
                aria-controls={`${id}-code`}
                onClick={() => setCodeCollapsed(!codeCollapsed)}
              >
                {codeCollapsed ? <ChevronsUpDownIcon /> : <ChevronsDownUpIcon />}
              </Button>
            </Tooltip>
            {streaming ? null : <CopyButton value={code.replace(/\n$/, "")} label="Copy code" />}
            {runButton}
          </div>
        </div>

        <NotebookCellCode
          id={`${id}-code`}
          code={code}
          language={language}
          streaming={streaming}
          collapsed={codeCollapsed}
          onExpand={() => setCodeCollapsed(false)}
        />

        {showOutputRegion ? (
          <Collapsible.Root
            open={!outputCollapsed}
            onOpenChange={(open) => setOutputCollapsed(!open)}
            render={<div />}
            data-slot="notebook-cell-outputs"
            className="border-chatcn-border group/outputs border-t"
          >
            <Collapsible.Trigger
              className={cn(
                "chatcn-text-12 text-chatcn-fg-subtle hover:text-chatcn-fg flex h-8 w-full items-center gap-1.5 ps-3.5 pe-3 text-start outline-none select-none pointer-coarse:h-11",
                "ease-chatcn-standard transition-colors duration-150",
                "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
              )}
            >
              <ChevronDownIcon
                aria-hidden="true"
                className={cn(
                  "ease-chatcn-out size-3.5 shrink-0 -rotate-90 transition-transform duration-150 motion-reduce:transition-none rtl:rotate-90",
                  "group-data-[open]/outputs:rotate-0",
                )}
              />
              <span className="font-medium">{error ? "Error" : "Output"}</span>
              {outputCollapsed && hasOutputs ? (
                <span className="truncate tabular-nums">{outputSummary(merged)}</span>
              ) : null}
            </Collapsible.Trigger>
            <Collapsible.Panel
              className={cn(
                "h-(--collapsible-panel-height) overflow-hidden",
                "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-none",
                "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0",
              )}
            >
              <OutputContext.Provider value={outputContext}>
                <div className="flex flex-col gap-3 px-3.5 pt-0.5 pb-3.5">
                  {hasOutputs ? (
                    merged.map((output, i) => <NotebookOutputView key={i} output={output} />)
                  ) : (
                    <p className="chatcn-text-12 text-chatcn-fg-subtle min-h-5 leading-5">
                      Waiting for output…
                    </p>
                  )}
                </div>
              </OutputContext.Provider>
            </Collapsible.Panel>
          </Collapsible.Root>
        ) : status === "done" ? (
          <p className="chatcn-text-12 text-chatcn-fg-subtle border-chatcn-border border-t px-3.5 py-2">
            No output
          </p>
        ) : null}
      </div>

      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Notebook: cells stacked with their counters in one aligned gutter.
 * -----------------------------------------------------------------------------------------------*/

interface NotebookProps extends Omit<React.ComponentProps<"div">, "title"> {
  /** File name, for example `churn-march-2026.ipynb`. */
  title?: React.ReactNode
  /** Kernel line, for example `Python 3.12`. */
  kernel?: React.ReactNode
  /** Kernel state shown next to the kernel name. */
  kernelStatus?: "idle" | "busy" | "disconnected"
  /** Header actions, such as Run all. */
  actions?: React.ReactNode
}

function Notebook({
  title,
  kernel,
  kernelStatus = "idle",
  actions,
  className,
  children,
  ...props
}: NotebookProps) {
  const hasHeader = title !== undefined || kernel !== undefined || actions !== undefined
  return (
    <NotebookContext.Provider value={true}>
      <div
        data-slot="notebook"
        data-kernel-state={kernelStatus}
        className={cn("flex min-w-0 flex-col gap-3", className)}
        {...props}
      >
        {hasHeader ? (
          <div className="flex min-h-9 min-w-0 items-center gap-3 ps-14">
            {title !== undefined ? (
              <h3 className="chatcn-text-14 min-w-0 truncate font-mono font-medium">{title}</h3>
            ) : null}
            {kernel !== undefined ? (
              <span className="chatcn-text-12 text-chatcn-fg-subtle flex shrink-0 items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-1.5 rounded-full",
                    kernelStatus === "busy"
                      ? "bg-chatcn-blue"
                      : kernelStatus === "disconnected"
                        ? "bg-chatcn-red"
                        : "bg-chatcn-green",
                  )}
                />
                {kernel}
                <span>
                  {kernelStatus === "busy"
                    ? "Busy"
                    : kernelStatus === "disconnected"
                      ? "Disconnected"
                      : "Idle"}
                </span>
              </span>
            ) : null}
            <span className="flex-1" />
            {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
          </div>
        ) : null}
        {children}
      </div>
    </NotebookContext.Provider>
  )
}

export type {
  NotebookCellProps,
  NotebookCellStatus,
  NotebookCellValue,
  NotebookErrorOutput,
  NotebookImageOutput,
  NotebookOutput,
  NotebookProps,
  NotebookStreamOutput,
  NotebookTableColumn,
  NotebookTableOutput,
  NotebookTextOutput,
}
export { Notebook, NotebookCell, NotebookOutputView }
