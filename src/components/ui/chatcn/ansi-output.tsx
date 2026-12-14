"use client"

import * as React from "react"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { type AnsiLine, AnsiParser, type AnsiSpan, type AnsiStyle } from "@/lib/chatcn-ansi"
import { ArrowDownIcon, CircleXIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface AnsiOutputProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** Raw terminal output, escape codes included. While streaming, pass the whole text so far. */
  text: string
  /** The command that produced the output, shown in the header after a `$`. */
  command?: string
  /** Exit code once the process ends. Non-zero shows as a failure. */
  exitCode?: number | null
  /** The process is still running: shows a spinner and keeps the view pinned to new output. */
  streaming?: boolean
  /** Run time in ms, shown next to the exit code. */
  durationMs?: number
  /** Wrap long lines instead of scrolling sideways. Off by default, like a terminal. */
  wrap?: boolean
  /** Height of the scroll area. Number means px. Default 320. */
  maxHeight?: number | string
  /** Only the last `maxLines` lines render until the user asks for the full output. Default 500. */
  maxLines?: number
  /** Hide the header row. */
  hideHeader?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = "\u00a0"

function formatDuration(ms: number) {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}${NBSP}ms`
  const s = ms / 1000
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)}${NBSP}s`
  return formatLong(s)
}

/** A minute and up: "4 m 12 s", then "2 h 5 m", then "3 d 4 h", never "1 m 60 s". */
function formatLong(seconds: number) {
  const t = Math.round(seconds)
  if (t < 3600) return `${Math.floor(t / 60)}${NBSP}m ${t % 60}${NBSP}s`
  const h = Math.floor(t / 3600)
  if (h < 24) return `${h}${NBSP}h ${Math.floor((t % 3600) / 60)}${NBSP}m`
  return `${Math.floor(h / 24)}${NBSP}d ${h % 24}${NBSP}h`
}

const TONE: Record<NonNullable<AnsiStyle["tone"]>, string> = {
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

const BACKGROUND: Record<NonNullable<AnsiStyle["background"]>, string> = {
  fill: "bg-chatcn-fill-active",
  red: "bg-chatcn-red-bg",
  green: "bg-chatcn-green-bg",
  amber: "bg-chatcn-amber-bg",
  blue: "bg-chatcn-blue-bg",
  purple: "bg-chatcn-purple-bg",
  teal: "bg-chatcn-teal-bg",
}

/** Classes for one span: kit hues tuned for both themes, so any tool's colors stay readable. */
function spanClass(style: AnsiStyle) {
  if (style.inverse) {
    return cn("bg-chatcn-fg text-chatcn-bg rounded-[2px]", style.bold && "font-semibold")
  }
  return cn(
    style.tone ? TONE[style.tone] : undefined,
    style.dim && !style.tone && "text-chatcn-fg-subtle",
    style.dim && style.tone && "opacity-75",
    style.bold && "font-semibold",
    style.italic && "italic",
    style.underline && "underline decoration-1 underline-offset-2",
    style.strike && "line-through",
    style.background && cn(BACKGROUND[style.background], "rounded-[2px]"),
  )
}

function Span({ span }: { span: AnsiSpan }) {
  const className = spanClass(span.style) || undefined
  if (span.style.href && /^https?:\/\//.test(span.style.href)) {
    return (
      <a
        href={span.style.href}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(
          "chatcn-focus decoration-chatcn-border-strong hover:decoration-chatcn-fg underline underline-offset-2",
          className,
        )}
      >
        {span.text}
      </a>
    )
  }
  return className ? <span className={className}>{span.text}</span> : span.text
}

/** Finished lines are frozen objects, so memo skips them while new output streams in. */
const Line = React.memo(function Line({ line }: { line: AnsiLine }) {
  return (
    <div data-slot="ansi-line" className="min-h-5">
      {line.map((span, i) => (
        <Span key={i} span={span} />
      ))}
    </div>
  )
})

/**
 * Parses `text` incrementally. When the new text extends the old one, only the appended part is
 * read; anything else (a reset, a new command) starts over.
 */
function useAnsiLines(text: string) {
  const ref = React.useRef<{ parser: AnsiParser; text: string } | null>(null)
  return React.useMemo(() => {
    let state = ref.current
    const extends_ =
      state !== null &&
      text.length >= state.text.length &&
      text.slice(Math.max(0, state.text.length - 64), state.text.length) === state.text.slice(-64)
    if (!state || !extends_) {
      state = { parser: new AnsiParser(), text: "" }
      ref.current = state
    }
    state.parser.push(text.slice(state.text.length))
    state.text = text
    return { lines: state.parser.lines, parser: state.parser }
  }, [text])
}

/* -------------------------------------------------------------------------------------------------
 * AnsiOutput
 * -----------------------------------------------------------------------------------------------*/

function AnsiOutput({
  text,
  command,
  exitCode,
  streaming = false,
  durationMs,
  wrap = false,
  maxHeight = 320,
  maxLines = 500,
  hideHeader = false,
  className,
  ...props
}: AnsiOutputProps) {
  const { lines, parser } = useAnsiLines(text)
  const [showAll, setShowAll] = React.useState(false)
  const hidden = showAll ? 0 : Math.max(0, lines.length - maxLines)
  const shown = hidden > 0 ? lines.slice(hidden) : lines

  // Stick to the bottom while the user is there. Any upward scroll lets go immediately.
  const scrollRef = React.useRef<HTMLElement>(null)
  const stuck = React.useRef(true)
  const lastTop = React.useRef(0)
  const [detached, setDetached] = React.useState(false)

  const release = () => {
    stuck.current = false
    setDetached(true)
  }

  // Soft edges where the output continues: sideways past a long line, and above once earlier
  // lines scroll out of view. Attributes, not state: scrolling never re-renders the lines.
  const measureEdges = React.useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const start = Math.abs(el.scrollLeft)
    el.toggleAttribute("data-scroll-start", start > 1)
    el.toggleAttribute("data-scroll-end", start + el.clientWidth < el.scrollWidth - 1)
    el.toggleAttribute("data-scroll-top", el.scrollTop > 1)
  }, [])

  React.useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && stuck.current) el.scrollTop = el.scrollHeight
    measureEdges()
  })

  React.useEffect(() => {
    const el = scrollRef.current
    if (!el || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measureEdges)
    observer.observe(el)
    return () => observer.disconnect()
  }, [measureEdges])

  const failed = exitCode !== undefined && exitCode !== null && exitCode !== 0
  const finished = !streaming && exitCode !== undefined && exitCode !== null
  const empty = lines.length === 0

  return (
    <div
      data-slot="ansi-output"
      data-ansi-state={streaming ? "running" : failed ? "failed" : finished ? "done" : "idle"}
      className={cn(
        "rounded-chatcn-lg bg-chatcn-inset shadow-chatcn-border text-chatcn-fg relative overflow-hidden",
        "forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      {hideHeader ? null : (
        <div
          data-slot="ansi-output-header"
          className="border-chatcn-border/70 flex h-9 items-center gap-2 border-b ps-3 pe-1"
        >
          <span className="chatcn-text-12 flex min-w-0 flex-1 items-baseline gap-2 font-mono">
            {command ? (
              <>
                <span aria-hidden="true" className="text-chatcn-fg-subtle select-none">
                  $
                </span>
                <span className="text-chatcn-fg truncate">{command}</span>
              </>
            ) : (
              <span className="text-chatcn-fg-subtle font-sans">Output</span>
            )}
          </span>
          <span
            className={cn(
              "chatcn-text-12 flex shrink-0 items-center gap-1.5 tabular-nums",
              failed ? "text-chatcn-red" : "text-chatcn-fg-subtle",
            )}
          >
            {streaming ? (
              <>
                {/* Blue means running everywhere in the kit, the same as a tool call. */}
                <Spinner className="text-chatcn-blue" />
                Running
              </>
            ) : finished ? (
              <>
                {failed ? <CircleXIcon aria-hidden="true" className="size-3.5" /> : null}
                {`Exit ${exitCode}`}
                {durationMs !== undefined ? (
                  <span className="text-chatcn-fg-subtle">{formatDuration(durationMs)}</span>
                ) : null}
              </>
            ) : null}
          </span>
          <CopyButton
            size="icon-xs"
            label="Copy output"
            value={() => parser.toPlainText()}
            disabled={empty}
            className="pointer-coarse:size-11"
          />
        </div>
      )}

      <section
        ref={scrollRef}
        aria-label={command ? `Output of ${command}` : "Command output"}
        // Scrollable regions must be reachable by keyboard.
        // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region
        tabIndex={0}
        onWheel={(event) => {
          if (event.deltaY < 0) release()
        }}
        onScroll={(event) => {
          const el = event.currentTarget
          const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 8
          if (el.scrollTop < lastTop.current - 1 && !atBottom) release()
          else if (atBottom && !stuck.current) {
            stuck.current = true
            setDetached(false)
          }
          lastTop.current = el.scrollTop
          measureEdges()
        }}
        style={{ maxHeight }}
        className={cn(
          "chatcn-text-12 chatcn-scroll overflow-auto px-3 py-2.5 font-mono leading-5 [overflow-anchor:none]",
          "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
          wrap ? "break-all whitespace-pre-wrap" : "whitespace-pre",
          "[--edge-end:black] [--edge-start:black] [--edge-top:black] [--fade-end:0px] [--fade-start:0px] [--fade-top:0px]",
          "data-[scroll-start]:[--edge-start:transparent] data-[scroll-start]:[--fade-start:1.5rem]",
          "data-[scroll-end]:[--edge-end:transparent] data-[scroll-end]:[--fade-end:1.5rem]",
          "data-[scroll-top]:[--edge-top:transparent] data-[scroll-top]:[--fade-top:1.25rem]",
          "[mask-image:linear-gradient(to_right,var(--edge-start),black_var(--fade-start),black_calc(100%-var(--fade-end)),var(--edge-end)),linear-gradient(to_bottom,var(--edge-top),black_var(--fade-top))]",
          "rtl:[mask-image:linear-gradient(to_left,var(--edge-start),black_var(--fade-start),black_calc(100%-var(--fade-end)),var(--edge-end)),linear-gradient(to_bottom,var(--edge-top),black_var(--fade-top))]",
          "[mask-composite:intersect]",
          // The focus ring is drawn inside the box, so the fades step aside while it shows.
          "focus-visible:[mask-image:none]",
        )}
      >
        {hidden > 0 ? (
          <button
            type="button"
            onClick={() => {
              stuck.current = false
              setShowAll(true)
            }}
            className={cn(
              "chatcn-focus rounded-chatcn-xs chatcn-text-12 text-chatcn-fg-muted mb-1 font-sans",
              "decoration-chatcn-border-strong hover:text-chatcn-fg underline underline-offset-2",
            )}
          >
            {`Show full output (${hidden.toLocaleString()} earlier ${hidden === 1 ? "line" : "lines"})`}
          </button>
        ) : null}
        {empty ? (
          <div className="text-chatcn-fg-subtle min-h-5 font-sans">
            {streaming ? "Waiting for output…" : "No output"}
          </div>
        ) : (
          <div className="w-max min-w-full">
            {shown.map((line, i) => (
              <Line key={hidden + i} line={line} />
            ))}
          </div>
        )}
      </section>

      {streaming ? (
        <button
          type="button"
          tabIndex={detached ? 0 : -1}
          aria-hidden={!detached}
          onClick={() => {
            const el = scrollRef.current
            stuck.current = true
            setDetached(false)
            if (el) el.scrollTop = el.scrollHeight
          }}
          className={cn(
            "chatcn-focus chatcn-press bg-chatcn-surface shadow-chatcn-md chatcn-text-12 text-chatcn-fg absolute end-3 bottom-3",
            "rounded-chatcn-sm inline-flex h-7 items-center gap-1.5 px-2.5 font-medium [&_svg]:size-3.5",
            "ease-chatcn-out transition-[opacity,translate,scale] duration-150",
            detached ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-1 opacity-0",
            "motion-reduce:translate-y-0",
          )}
        >
          <ArrowDownIcon />
          Latest output
        </button>
      ) : null}

      {/* Announce the end, not every line. */}
      <span aria-live="polite" className="sr-only">
        {finished
          ? failed
            ? `Command failed with exit code ${exitCode}`
            : "Command finished"
          : ""}
      </span>
    </div>
  )
}

export type { AnsiOutputProps }
export { AnsiOutput }
