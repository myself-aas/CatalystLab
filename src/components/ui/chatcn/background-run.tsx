"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { formatChatcnDuration, useChatcnElapsed } from "@/hooks/use-chatcn-elapsed"
import {
  CheckIcon,
  ChevronRightIcon,
  CircleDashedIcon,
  CircleStopIcon,
  CircleXIcon,
  HandIcon,
  RotateCcwIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type BackgroundRunStatus = "queued" | "running" | "needs-input" | "done" | "failed" | "cancelled"

interface BackgroundRunData {
  id: string
  title: React.ReactNode
  status: BackgroundRunStatus
  /** Where it runs, set small under the title: repo and branch, a project, an environment. */
  context?: React.ReactNode
  /** The latest step, one line. Crossfades when it changes. */
  step?: React.ReactNode
  /** What the agent waits for in `needs-input`, for example "Approve pnpm db:migrate". */
  request?: React.ReactNode
  /** Outcome line for `done` and `cancelled`, for example "3 files changed, 12 tests pass". */
  summary?: React.ReactNode
  /** Why it failed, and how to fix it, for `failed`. */
  error?: React.ReactNode
  /** 0 to 1. Leave undefined for an indeterminate bar while running. */
  progress?: number
  /** Steps done and total. Sets `progress` and shows "3 of 7". */
  steps?: { done: number; total: number }
  /** Runs ahead of this one, for `queued`. */
  queuePosition?: number
  /** Epoch ms when the run started. */
  startedAt?: number
  /** Final run time in ms, for finished runs. */
  durationMs?: number
  /** New activity the user has not seen. Shows a static dot. Never pulses. */
  unread?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const STATUS_LABEL: Record<BackgroundRunStatus, string> = {
  queued: "Queued",
  running: "Running",
  "needs-input": "Needs input",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
}

const isActive = (status: BackgroundRunStatus) => status === "running" || status === "needs-input"

function progressOf(run: Pick<BackgroundRunData, "progress" | "steps">) {
  if (run.progress !== undefined) return Math.max(0, Math.min(1, run.progress))
  if (run.steps && run.steps.total > 0) return Math.min(1, run.steps.done / run.steps.total)
  return undefined
}

function useRunTime(run: Pick<BackgroundRunData, "status" | "startedAt" | "durationMs">) {
  const active = isActive(run.status)
  const { ms } = useChatcnElapsed({
    running: active,
    startedAt: run.startedAt,
    durationMs: run.durationMs,
  })
  if (run.status === "queued" || ms === undefined) return undefined
  if (active && ms < 1000) return undefined
  // Whole seconds while it ticks, a decimal once it is done (matches ToolCall).
  return formatChatcnDuration(ms, { precise: !active })
}

/* -------------------------------------------------------------------------------------------------
 * Small parts
 * -----------------------------------------------------------------------------------------------*/

/** Status glyph. Swaps with a 150 ms blur crossfade on real changes, never on first paint. */
function BackgroundRunGlyph({ status }: { status: BackgroundRunStatus }) {
  const first = React.useRef(status)
  const changed = React.useRef(false)
  if (status !== first.current) changed.current = true
  let glyph: React.ReactNode
  let tone = "text-chatcn-fg-subtle"
  switch (status) {
    case "running":
      glyph = <Spinner className="size-4" />
      tone = "text-chatcn-blue"
      break
    case "needs-input":
      glyph = <HandIcon />
      tone = "text-chatcn-amber"
      break
    case "done":
      glyph = <CheckIcon />
      tone = "text-chatcn-green"
      break
    case "failed":
      glyph = <CircleXIcon />
      tone = "text-chatcn-red"
      break
    case "cancelled":
      glyph = <CircleStopIcon />
      break
    default:
      glyph = <CircleDashedIcon />
  }
  return (
    <span
      aria-hidden="true"
      data-slot="background-run-glyph"
      className={cn("grid size-4 shrink-0 place-items-center [&_svg]:size-4", tone)}
    >
      <span
        key={status}
        className={cn(
          "grid place-items-center",
          changed.current && "motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]",
        )}
      >
        {glyph}
      </span>
    </span>
  )
}

/** The unread mark: a static 6 px dot. It never pulses; the dot itself is the news. */
function UnreadDot({ className }: { className?: string }) {
  return (
    <span
      data-slot="unread-dot"
      className={cn("bg-chatcn-fg block size-1.5 shrink-0 rounded-full", className)}
    />
  )
}

interface RunProgressProps extends React.ComponentProps<"div"> {
  /** 0 to 1. Undefined means indeterminate. */
  value?: number
  /** Accessible name. Default "Progress". */
  label?: string
}

/**
 * 2 px progress line. Determinate fills with a scaleX transform (280 ms, so jumps between steps
 * read as progress, not teleports). Indeterminate slides a third-width segment with the Web
 * Animations API; under reduced motion the segment sits still.
 */
function RunProgress({ value, label = "Progress", className, ...props }: RunProgressProps) {
  const segment = React.useRef<HTMLSpanElement>(null)
  const indeterminate = value === undefined

  React.useEffect(() => {
    const el = segment.current
    if (!indeterminate || !el || typeof el.animate !== "function") return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const rtl = getComputedStyle(el).direction === "rtl"
    const from = rtl ? "100%" : "-100%"
    const to = rtl ? "-300%" : "300%"
    const animation = el.animate(
      [{ transform: `translateX(${from})` }, { transform: `translateX(${to})` }],
      {
        duration: 1600,
        iterations: Number.POSITIVE_INFINITY,
        easing: "cubic-bezier(0.77, 0, 0.175, 1)",
      },
    )
    return () => animation.cancel()
  }, [indeterminate])

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(value * 100)}
      data-slot="run-progress"
      data-indeterminate={indeterminate ? "" : undefined}
      className={cn("bg-chatcn-alpha-200 relative h-0.5 overflow-hidden", className)}
      {...props}
    >
      {indeterminate ? (
        <span
          ref={segment}
          className="bg-chatcn-accent absolute inset-y-0 start-1/3 w-1/3 rounded-full motion-reduce:opacity-40"
        />
      ) : (
        <span
          className={cn(
            "bg-chatcn-accent absolute inset-0 origin-left rtl:origin-right",
            "ease-chatcn-out transition-transform duration-280 motion-reduce:transition-none",
          )}
          style={{ transform: `scaleX(${value})` }}
        />
      )}
    </div>
  )
}

/** One line that crossfades with a 4 px rise when its content changes. */
function StepLine({
  stepKey,
  wrap = false,
  className,
  children,
}: {
  stepKey: React.Key
  /** Settled lines (a result, an error, a request) get two lines; a moving step stays on one. */
  wrap?: boolean
  className?: string
  children: React.ReactNode
}) {
  return (
    <span className={cn("grid min-w-0", className)}>
      <span
        key={stepKey}
        className={cn(
          "col-start-1 row-start-1",
          wrap ? "line-clamp-2 text-pretty [overflow-wrap:anywhere]" : "truncate",
          "ease-chatcn-out transition-[opacity,translate] duration-200",
          "starting:translate-y-1 starting:opacity-0 motion-reduce:starting:translate-y-0",
        )}
      >
        {children}
      </span>
    </span>
  )
}

/** Stable key for a node, so the crossfade plays only when the text changes. */
function keyOf(node: React.ReactNode, fallback: string) {
  return typeof node === "string" || typeof node === "number" ? String(node) : fallback
}

function secondaryLine(run: BackgroundRunData) {
  switch (run.status) {
    case "queued":
      return run.queuePosition
        ? `Starts after ${run.queuePosition} ${run.queuePosition === 1 ? "run" : "runs"}`
        : (run.step ?? "Waiting for a machine")
    case "needs-input":
      return run.request ?? run.step ?? "Waiting for you"
    case "done":
    case "cancelled":
      return run.summary ?? run.step
    case "failed":
      return run.error ?? run.step
    default:
      return run.step
  }
}

/* -------------------------------------------------------------------------------------------------
 * BackgroundRun (card)
 * -----------------------------------------------------------------------------------------------*/

interface BackgroundRunProps
  extends Omit<React.ComponentProps<"article">, "title" | "id">,
    Omit<BackgroundRunData, "id"> {
  id?: string
  onOpen?: () => void
  onCancel?: () => void
  onRetry?: () => void
  /** Primary action for `needs-input`. Defaults to `onOpen` labelled Respond. */
  onRespond?: () => void
  /** Replace the default actions. */
  actions?: React.ReactNode
}

/**
 * Card for a detached agent task: what it is, where it runs, the latest step, a 2 px progress
 * line on the bottom edge and Open or Cancel. Queued, running, needs input, done, failed and
 * cancelled each get their own glyph, line and actions.
 */
function BackgroundRun({
  id,
  title,
  status,
  context,
  step,
  request,
  summary,
  error,
  progress,
  steps,
  queuePosition,
  startedAt,
  durationMs,
  unread,
  onOpen,
  onCancel,
  onRetry,
  onRespond,
  actions,
  className,
  ...props
}: BackgroundRunProps) {
  const run: BackgroundRunData = {
    id: id ?? "",
    title,
    status,
    context,
    step,
    request,
    summary,
    error,
    progress,
    steps,
    queuePosition,
    startedAt,
    durationMs,
  }
  const time = useRunTime(run)
  const value = progressOf(run)
  const line = secondaryLine(run)
  const titleId = React.useId()
  // One running signal per card: the spinner. The bar only shows progress it can measure, so an
  // unknown amount never adds a second, sliding motion beside the spinner.
  const showBar =
    status === "queued" ||
    ((status === "running" || status === "needs-input") && value !== undefined)

  return (
    <article
      aria-labelledby={titleId}
      data-slot="background-run"
      data-run-status={status}
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm relative flex flex-col overflow-hidden",
        "chatcn-text-14 text-chatcn-fg forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      <div className="flex flex-col gap-3 p-4 pb-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5">
            <BackgroundRunGlyph status={status} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex min-w-0 items-baseline gap-2">
              <h3 id={titleId} className="flex min-w-0 flex-1 items-center gap-2 font-medium">
                {/* Truncate on a span: headings can inherit text-wrap: balance, which beats nowrap. */}
                <span className="min-w-0 truncate">{title}</span>
                {unread ? (
                  <>
                    <UnreadDot />
                    <span className="sr-only">, unread</span>
                  </>
                ) : null}
              </h3>
              {time ? (
                <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
                  {time}
                </span>
              ) : null}
            </div>
            <div className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center gap-1.5">
              <span
                aria-live="polite"
                className={cn(
                  "shrink-0 font-medium",
                  status === "failed"
                    ? "text-chatcn-red"
                    : status === "needs-input"
                      ? "text-chatcn-fg"
                      : "text-chatcn-fg-muted",
                )}
              >
                {STATUS_LABEL[status]}
              </span>
              {steps && status !== "queued" ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0 tabular-nums">
                    {Math.min(steps.done, steps.total)} of {steps.total}
                  </span>
                </>
              ) : null}
              {context ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="min-w-0 truncate font-mono">{context}</span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        {line ? (
          <div
            data-slot="background-run-line"
            className={cn(
              "chatcn-text-13 flex min-w-0 items-start gap-2 ps-6.5",
              status === "needs-input" ? "text-chatcn-fg" : "text-chatcn-fg-muted",
            )}
          >
            {status === "needs-input" ? (
              // Sits in the gutter, so the text still lines up with the title.
              <span
                aria-hidden="true"
                className="bg-chatcn-fg my-[3px] -ms-2.5 w-0.5 shrink-0 self-stretch rounded-full"
              />
            ) : null}
            <StepLine
              stepKey={keyOf(line, status)}
              wrap={status !== "running" && status !== "queued"}
              className="flex-1"
            >
              {line}
            </StepLine>
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-1.5 ps-6.5 empty:hidden">
          {actions ?? (
            <>
              {isActive(status) || status === "queued"
                ? onCancel && (
                    <Button size="sm" onClick={onCancel}>
                      Cancel
                    </Button>
                  )
                : null}
              {status === "failed" && onRetry ? (
                <Button size="sm" onClick={onRetry}>
                  <RotateCcwIcon />
                  Retry
                </Button>
              ) : null}
              {status === "needs-input" && (onRespond ?? onOpen) ? (
                <Button size="sm" variant="solid" onClick={onRespond ?? onOpen}>
                  Respond
                </Button>
              ) : onOpen ? (
                <Button size="sm" variant="outline" onClick={onOpen}>
                  Open
                </Button>
              ) : null}
            </>
          )}
        </div>
      </div>

      {showBar ? (
        <RunProgress
          value={status === "queued" ? 0 : value}
          label={typeof title === "string" ? `${title} progress` : "Run progress"}
          className="absolute inset-x-0 bottom-0"
        />
      ) : null}
    </article>
  )
}

/* -------------------------------------------------------------------------------------------------
 * BackgroundRunRow (list)
 * -----------------------------------------------------------------------------------------------*/

interface BackgroundRunRowProps extends Omit<React.ComponentProps<"button">, "title"> {
  run: BackgroundRunData
  selected?: boolean
}

/**
 * One run as a list row for an inbox: unread dot, glyph, title, the latest line and the time.
 * The whole row is the button. Pair with `RunInbox` or your own list.
 */
function BackgroundRunRow({ run, selected, className, ...props }: BackgroundRunRowProps) {
  const time = useRunTime(run)
  const line = secondaryLine(run)
  return (
    <button
      type="button"
      data-slot="background-run-row"
      data-run-status={run.status}
      data-selected={selected ? "" : undefined}
      aria-current={selected ? "true" : undefined}
      className={cn(
        "group/run-row rounded-chatcn-md relative flex w-full min-w-0 items-start gap-2.5 py-2.5 ps-2 pe-2.5 text-start",
        "chatcn-text-14 text-chatcn-fg outline-none select-none",
        "ease-chatcn-standard hover:bg-chatcn-fill-hover transition-colors duration-150",
        "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
        "data-[selected]:bg-chatcn-fill",
        "pointer-coarse:min-h-14",
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className="grid h-5 w-1.5 shrink-0 place-items-center">
        {run.unread ? <UnreadDot /> : null}
      </span>
      <span className="mt-0.5">
        <BackgroundRunGlyph status={run.status} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className={cn("min-w-0 flex-1 truncate", run.unread && "font-medium")}>
            {run.title}
          </span>
          <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
            {run.status === "needs-input" ? (
              <span className="text-chatcn-fg font-medium">Needs input</span>
            ) : run.status === "failed" ? (
              <span className="text-chatcn-red font-medium">Failed</span>
            ) : run.status === "queued" ? (
              "Queued"
            ) : (
              time
            )}
          </span>
        </span>
        {line ? (
          <span
            className={cn(
              "chatcn-text-13 min-w-0",
              run.status === "needs-input" ? "text-chatcn-fg-muted" : "text-chatcn-fg-subtle",
            )}
          >
            <StepLine stepKey={keyOf(line, run.status)}>{line}</StepLine>
          </span>
        ) : null}
        {run.context ? (
          <span className="chatcn-text-12 text-chatcn-fg-subtle truncate font-mono">
            {run.context}
          </span>
        ) : null}
      </span>
      <ChevronRightIcon
        aria-hidden="true"
        className={cn(
          "text-chatcn-fg-subtle mt-0.5 size-4 shrink-0 opacity-0 transition-opacity duration-150 rtl:-scale-x-100",
          "group-hover/run-row:opacity-100 group-focus-visible/run-row:opacity-100 group-data-[selected]/run-row:opacity-100 pointer-coarse:opacity-100",
        )}
      />
      {run.unread ? <span className="sr-only">, unread</span> : null}
    </button>
  )
}

export type {
  BackgroundRunData,
  BackgroundRunProps,
  BackgroundRunRowProps,
  BackgroundRunStatus,
  RunProgressProps,
}
export { BackgroundRun, BackgroundRunGlyph, BackgroundRunRow, RunProgress, UnreadDot }
