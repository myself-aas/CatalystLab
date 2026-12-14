"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { StepTimer } from "@/components/ui/chatcn/step-timer"
import { type TaskStatus, TaskStatusGlyph } from "@/components/ui/chatcn/task"
import {
  ChevronDownIcon,
  CircleStopIcon,
  CircleXIcon,
  HandIcon,
  RotateCcwIcon,
  SubagentIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type SubagentStatus = "spawning" | "running" | "waiting" | "done" | "failed" | "cancelled"

interface SubagentStep {
  id: string
  /** What the step did: "Read", "Searched". */
  label: string
  /** Mono context: a path, a query, a command. */
  detail?: string
  status: TaskStatus
}

interface SubagentProps extends Omit<React.ComponentProps<"div">, "title"> {
  /** The subagent's name: "Explore agent". */
  name: React.ReactNode
  status: SubagentStatus
  /** What it was asked to do. Shown at the top of the expanded trace. */
  task?: React.ReactNode
  /**
   * What it is doing right now, one line: "Reading src/app/runs/page.tsx". Changes crossfade in
   * place. While done, the first line of `summary` takes this spot.
   */
  activity?: string
  /** The result it handed back. Shown when done or failed. */
  summary?: React.ReactNode
  /** One-line text for the folded row once done. Defaults to `summary` when it is a string. */
  summaryLine?: string
  /** Its steps, rendered as a compact trace. Pass `children` instead for a full custom trace. */
  steps?: SubagentStep[]
  /** Tool calls so far, shown as "8 tools" next to the timer. */
  toolCount?: number
  durationMs?: number
  startedAt?: number
  /** Replaces the glyph at rest (done). Defaults to the subagent icon. */
  icon?: React.ReactNode
  /** Retry a failed subagent. Shows Retry under its error, in place. */
  onRetry?: () => void
  /** The expanded trace. Nest `Subagent`s inside to show agents that spawn agents. */
  children?: React.ReactNode
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

/* -------------------------------------------------------------------------------------------------
 * Crossfading text
 * -----------------------------------------------------------------------------------------------*/

interface SwapItem {
  key: number
  text: string
  leaving: boolean
}

/**
 * One line of text that crossfades when it changes: the old line fades out over 110 ms while the
 * new one fades in over 150 ms in the same spot. No slide, no ticker, no layout shift.
 */
function CrossfadeText({ text, className }: { text: string; className?: string }) {
  const [items, setItems] = React.useState<SwapItem[]>(() => [{ key: 0, text, leaving: false }])
  const counter = React.useRef(0)

  React.useEffect(() => {
    setItems((prev) => {
      const current = prev[prev.length - 1]
      if (current && current.text === text && !current.leaving) return prev
      counter.current += 1
      return [
        ...prev.filter((i) => !i.leaving).map((i) => ({ ...i, leaving: true })),
        { key: counter.current, text, leaving: false },
      ]
    })
  }, [text])

  const hasLeaving = items.some((i) => i.leaving)
  React.useEffect(() => {
    if (!hasLeaving) return
    const id = window.setTimeout(() => setItems((prev) => prev.filter((i) => !i.leaving)), 160)
    return () => window.clearTimeout(id)
  }, [hasLeaving])

  return (
    <span data-slot="crossfade-text" className={cn("grid min-w-0", className)}>
      {items.map((item) => (
        <span
          key={item.key}
          aria-hidden={item.leaving || undefined}
          className={cn(
            "col-start-1 row-start-1 min-w-0 truncate",
            "ease-chatcn-out transition-opacity",
            item.leaving ? "opacity-0 duration-110" : "opacity-100 duration-150",
            item.key > 0 && "starting:opacity-0",
          )}
        >
          {item.text}
        </span>
      ))}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Parts
 * -----------------------------------------------------------------------------------------------*/

function SubagentGlyph({ status, icon }: { status: SubagentStatus; icon?: React.ReactNode }) {
  let glyph: React.ReactNode = icon ?? <SubagentIcon />
  let tone = "text-chatcn-fg-subtle"
  if (status === "running" || status === "spawning") {
    glyph = <Spinner />
    tone = "text-chatcn-blue"
  } else if (status === "waiting") {
    glyph = <HandIcon />
    tone = "text-chatcn-amber"
  } else if (status === "failed") {
    glyph = <CircleXIcon />
    tone = "text-chatcn-red"
  } else if (status === "cancelled") {
    glyph = <CircleStopIcon />
  }
  const key = status === "spawning" ? "running" : status
  return (
    <span
      aria-hidden="true"
      data-slot="subagent-status"
      className={cn("grid size-4 shrink-0 place-items-center [&_svg]:size-4", tone)}
    >
      <span
        key={key}
        className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
      >
        {glyph}
      </span>
    </span>
  )
}

const STATUS_TEXT: Record<SubagentStatus, string> = {
  spawning: "Starting",
  running: "Running",
  waiting: "Waiting for input",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
}

function firstLine(node: React.ReactNode) {
  return typeof node === "string" ? (node.split("\n")[0] ?? "") : undefined
}

/** A compact trace for `steps`: 28 px rows, status glyph, label, mono detail. */
function SubagentSteps({ steps }: { steps: SubagentStep[] }) {
  return (
    <ol data-slot="subagent-steps" className="flex flex-col">
      {steps.map((step) => (
        <li key={step.id} className="flex h-7 min-w-0 items-center gap-2.5">
          <TaskStatusGlyph status={step.status} />
          <span
            className={cn(
              "chatcn-text-13 shrink-0",
              step.status === "pending" ? "text-chatcn-fg-subtle" : "text-chatcn-fg",
            )}
          >
            {step.label}
          </span>
          {step.detail ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 truncate font-mono">
              {step.detail}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Subagent
 * -----------------------------------------------------------------------------------------------*/

/**
 * A subagent, folded to one line that says what it is doing right now. Expand it to see its own
 * trace on a rail, and its result once it is done. Nest them for agents that spawn agents.
 */
function Subagent({
  name,
  status,
  task,
  activity,
  summary,
  summaryLine,
  steps,
  toolCount,
  durationMs,
  startedAt,
  icon,
  onRetry,
  children,
  open,
  defaultOpen,
  onOpenChange,
  className,
  ...props
}: SubagentProps) {
  const working = status === "running" || status === "spawning"
  // Opened by the status it mounts with (a failure opens it); later status changes do not fight
  // an uncontrolled panel.
  const [initialOpen] = React.useState(
    () => defaultOpen ?? (status === "failed" || status === "waiting"),
  )
  const settled = status === "done" || status === "failed" || status === "cancelled"
  const line =
    status === "spawning"
      ? undefined
      : status === "waiting"
        ? (activity ?? "Waiting for input")
        : settled
          ? (summaryLine ?? firstLine(summary) ?? activity)
          : activity
  const hasTrace =
    (children !== undefined && children !== null && children !== false) ||
    (steps !== undefined && steps.length > 0) ||
    task !== undefined ||
    summary !== undefined ||
    (status === "failed" && onRetry !== undefined)

  let tail: React.ReactNode = null
  if (working || status === "done") {
    tail = (
      <StepTimer
        running={working}
        startedAt={startedAt}
        durationMs={durationMs}
        className="text-inherit"
      />
    )
  } else if (status === "failed") tail = <span className="text-chatcn-red">Failed</span>
  else if (status === "cancelled" || status === "waiting") tail = <span>{STATUS_TEXT[status]}</span>

  const meta = (
    <span className="chatcn-text-12 text-chatcn-fg-subtle flex shrink-0 items-center gap-1.5 tabular-nums">
      {toolCount !== undefined ? (
        <span>
          {toolCount} {toolCount === 1 ? "tool" : "tools"}
        </span>
      ) : null}
      {toolCount !== undefined && tail ? (
        // Hidden until something follows it: a timer renders nothing in its first second.
        <span aria-hidden="true" className="text-chatcn-fg-faint hidden [&:has(+*)]:inline">
          ·
        </span>
      ) : null}
      {tail}
    </span>
  )

  return (
    <Collapsible.Root
      open={open}
      defaultOpen={initialOpen}
      onOpenChange={onOpenChange}
      render={<div />}
      data-slot="subagent"
      data-subagent-status={status}
      data-subagent-expandable={hasTrace ? "" : undefined}
      className={cn("group/subagent chatcn-text-14 text-chatcn-fg min-w-0", className)}
      {...props}
    >
      <Collapsible.Trigger
        disabled={!hasTrace}
        className={cn(
          "rounded-chatcn-md flex h-8 w-full min-w-0 items-center gap-2.5 px-2 text-start outline-none select-none",
          "ease-chatcn-standard transition-colors duration-150",
          "enabled:hover:bg-chatcn-fill-hover focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
          "pointer-coarse:h-11",
          // Beside agents that expand, a static row keeps the chevron's slot so meta lines up.
          !hasTrace && "[:has(>[data-subagent-expandable])>*>&]:pe-[2.125rem]",
        )}
      >
        <SubagentGlyph status={status} icon={icon} />
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="shrink-0 font-medium">{name}</span>
          <span className="sr-only">, {STATUS_TEXT[status]}</span>
          {status === "spawning" ? (
            <ShimmerText className="chatcn-text-13">Starting</ShimmerText>
          ) : line ? (
            <CrossfadeText
              text={line}
              className={cn(
                "chatcn-text-13 flex-1",
                working ? "text-chatcn-fg-muted" : "text-chatcn-fg-subtle",
              )}
            />
          ) : null}
        </span>
        {meta}
        {hasTrace ? (
          <ChevronDownIcon
            aria-hidden="true"
            className={cn(
              "text-chatcn-fg-subtle ease-chatcn-out size-4 shrink-0 transition-transform duration-200",
              "motion-reduce:transition-none [[data-panel-open]>&]:rotate-180",
            )}
          />
        ) : null}
      </Collapsible.Trigger>

      {hasTrace ? (
        <Collapsible.Panel
          className={cn(
            "h-(--collapsible-panel-height) overflow-hidden",
            "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-none",
            "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[ending-style]:duration-150",
            "data-[starting-style]:h-0 data-[starting-style]:opacity-0",
          )}
        >
          {/* The rail lines up with the glyph above, so nested agents read as one tree. */}
          <div
            data-slot="subagent-trace"
            className="border-chatcn-border ms-[15.5px] mt-0.5 mb-1.5 flex flex-col gap-2 border-s ps-[17.5px] pt-1 pb-1"
          >
            {task ? (
              <div data-slot="subagent-task" className="flex flex-col gap-1">
                <span className="chatcn-text-12 text-chatcn-fg-subtle font-medium">Task</span>
                <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{task}</p>
              </div>
            ) : null}
            {children ?? (steps && steps.length > 0 ? <SubagentSteps steps={steps} /> : null)}
            {settled && summary ? (
              <div data-slot="subagent-result" className="flex flex-col gap-1">
                <span className="chatcn-text-12 text-chatcn-fg-subtle font-medium">
                  {status === "failed" ? "Error" : "Result"}
                </span>
                <div
                  className={cn(
                    "chatcn-text-13 text-pretty",
                    status === "failed" ? "text-chatcn-fg" : "text-chatcn-fg-muted",
                  )}
                >
                  {summary}
                </div>
              </div>
            ) : null}
            {status === "failed" && onRetry ? (
              <div className="-ms-2 flex">
                <Button
                  size="xs"
                  onClick={onRetry}
                  className="relative pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 pointer-coarse:after:content-['']"
                >
                  <RotateCcwIcon aria-hidden="true" />
                  Retry
                </Button>
              </div>
            ) : null}
          </div>
        </Collapsible.Panel>
      ) : null}
      <span aria-live="polite" className="sr-only">
        {settled
          ? `${typeof name === "string" ? name : "Subagent"} ${STATUS_TEXT[status].toLowerCase()}`
          : ""}
      </span>
    </Collapsible.Root>
  )
}

export type { SubagentProps, SubagentStatus, SubagentStep }
export { CrossfadeText, Subagent }
