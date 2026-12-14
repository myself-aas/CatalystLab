"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { StreamingCaret } from "@/components/ui/chatcn/streaming-caret"
import { formatChatcnDuration, useChatcnElapsed } from "@/hooks/use-chatcn-elapsed"
import { useChatcnStickToBottom } from "@/hooks/use-chatcn-stick-to-bottom"
import {
  BanIcon,
  CheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleXIcon,
  Columns3Icon,
  HandIcon,
  RotateCcwIcon,
  Undo2Icon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type AgentLaneStatus = "spawning" | "running" | "waiting" | "done" | "failed" | "discarded"

interface AgentLaneMetric {
  /** Row name in compare mode, for example "Duration" or "Tests". Keep the same order per lane. */
  label: string
  /** What to show. */
  value: React.ReactNode
  /** Number used to find the best lane for this row. */
  score?: number
  /** Which way is better. Default "lower". */
  better?: "lower" | "higher"
}

interface AgentLane {
  id: string
  /** Lane name: an attempt, a model or a persona. */
  name: string
  /** One or two characters that identify the lane without color. Defaults to the name's first. */
  monogram?: string
  /** The approach in a few words, under the name. */
  description?: string
  status: AgentLaneStatus
  /** What the agent is doing now. One line, crossfades on change. */
  step?: React.ReactNode
  /** The lane's answer. Strings render as text with fenced code blocks; nodes render as is. */
  output?: React.ReactNode
  /** Why it failed, and what to try. */
  error?: React.ReactNode
  startedAt?: number
  durationMs?: number
  metrics?: AgentLaneMetric[]
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const STATUS_LABEL: Record<AgentLaneStatus, string> = {
  spawning: "Starting",
  running: "Running",
  waiting: "Waiting",
  done: "Done",
  failed: "Failed",
  discarded: "Discarded",
}

const isActive = (s: AgentLaneStatus) => s === "spawning" || s === "running" || s === "waiting"

/** Best score per metric row across lanes. Ties all count as best. */
function bestByRow(lanes: AgentLane[]) {
  const rows = new Map<string, number>()
  for (const lane of lanes) {
    if (lane.status === "failed") continue
    for (const m of lane.metrics ?? []) {
      if (m.score === undefined) continue
      const prev = rows.get(m.label)
      const higher = m.better === "higher"
      if (prev === undefined || (higher ? m.score > prev : m.score < prev))
        rows.set(m.label, m.score)
    }
  }
  return rows
}

/** Plain text with ``` fences. Enough for lane answers; pass a node for full markdown. */
function LaneText({ text, streaming }: { text: string; streaming: boolean }) {
  const parts = text.split(/```[^\n]*\n?/)
  return (
    <>
      {parts.map((segment, i) => {
        let part = segment
        const code = i % 2 === 1
        const last = i === parts.length - 1
        // Code blocks carry their own margin; drop the blank lines around them.
        if (!code && i > 0) part = part.replace(/^\n+/, "")
        if (!code && !last) part = part.replace(/\n+$/, "")
        if (part === "" && !last) return null
        return code ? (
          <pre
            key={i}
            className="rounded-chatcn-md bg-chatcn-inset chatcn-text-12 text-chatcn-fg-muted my-2 px-3 py-2 font-mono [overflow-wrap:anywhere] whitespace-pre-wrap"
          >
            {part.replace(/\n$/, "")}
            {streaming && last ? <StreamingCaret /> : null}
          </pre>
        ) : (
          <span key={i} className="whitespace-pre-wrap">
            {part}
            {streaming && last ? <StreamingCaret /> : null}
          </span>
        )
      })}
    </>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Lane
 * -----------------------------------------------------------------------------------------------*/

/**
 * One running signal per lane. While the answer streams, the caret in the text is the motion and
 * the glyph holds still (a ring with a dot). With nothing streaming, the spinner carries it.
 */
function LaneGlyph({ status, streaming }: { status: AgentLaneStatus; streaming: boolean }) {
  const first = React.useRef(status)
  const changed = React.useRef(false)
  if (status !== first.current) changed.current = true
  const glyph =
    status === "running" && streaming ? (
      <CircleDotIcon />
    ) : status === "spawning" || status === "running" ? (
      <Spinner />
    ) : status === "waiting" ? (
      <HandIcon />
    ) : status === "done" ? (
      <CheckIcon />
    ) : status === "failed" ? (
      <CircleXIcon />
    ) : status === "discarded" ? (
      <BanIcon />
    ) : (
      <CircleDashedIcon />
    )
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-3.5 shrink-0 place-items-center [&_svg]:size-3.5",
        status === "failed"
          ? "text-chatcn-red"
          : status === "discarded"
            ? "text-chatcn-fg-subtle"
            : isActive(status) && status !== "waiting"
              ? "text-chatcn-blue"
              : status === "waiting"
                ? "text-chatcn-amber"
                : "text-chatcn-fg",
      )}
    >
      <span
        key={status === "running" && streaming ? "streaming" : status}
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

function Lane({
  lane,
  compare,
  best,
  winnerId,
  onPick,
  onUndo,
  onRetry,
  height,
}: {
  lane: AgentLane
  compare: boolean
  best: Map<string, number>
  winnerId?: string
  onPick?: (id: string) => void
  onUndo?: () => void
  onRetry?: (id: string) => void
  height: number | string
}) {
  const active = isActive(lane.status)
  const { ms } = useChatcnElapsed({
    running: active,
    startedAt: lane.startedAt,
    durationMs: lane.durationMs,
  })
  const time =
    ms !== undefined && (active ? ms >= 1000 : true)
      ? formatChatcnDuration(ms, { precise: !active })
      : undefined
  // Finished lanes open at the top so the answer reads from its first line.
  const stick = useChatcnStickToBottom({ anchor: false, threshold: 48, initial: active })
  const isWinner = winnerId === lane.id
  const decided = winnerId !== undefined
  const dimmed = decided && !isWinner
  const status: AgentLaneStatus = dimmed && lane.status === "done" ? "discarded" : lane.status
  const streaming = lane.status === "running" && typeof lane.output === "string"
  const titleId = React.useId()
  const monogram = (lane.monogram ?? lane.name.charAt(0)).slice(0, 2)

  return (
    <article
      aria-labelledby={titleId}
      data-slot="agent-lane"
      data-lane-status={status}
      data-winner={isWinner ? "" : undefined}
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card flex min-w-0 snap-start flex-col overflow-hidden",
        "ease-chatcn-standard transition-[opacity,box-shadow] duration-200",
        isWinner ? "shadow-[0_0_0_2px_var(--chatcn-fg)]" : "shadow-chatcn-sm",
        dimmed && "opacity-55",
        "forced-colors:outline-1 forced-colors:outline-solid",
      )}
      style={{ height }}
    >
      <header className="flex min-w-0 items-start gap-2.5 px-3 pt-3 pb-2.5">
        <span
          aria-hidden="true"
          className={cn(
            "rounded-chatcn-sm chatcn-text-12 grid size-6 shrink-0 place-items-center font-mono font-medium",
            isWinner ? "bg-chatcn-fg text-chatcn-bg" : "bg-chatcn-fill text-chatcn-fg",
          )}
        >
          {monogram}
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 id={titleId} className="chatcn-text-14 text-chatcn-fg font-medium">
            <span className="block truncate">{lane.name}</span>
          </h3>
          {lane.description ? (
            <div className="chatcn-text-12 text-chatcn-fg-subtle truncate">{lane.description}</div>
          ) : null}
        </div>
        <div className="chatcn-text-12 flex shrink-0 items-center gap-1.5 pt-0.5">
          <LaneGlyph status={status} streaming={streaming} />
          <span
            aria-live="polite"
            className={cn(
              "font-medium",
              status === "failed" ? "text-chatcn-red" : "text-chatcn-fg-muted",
            )}
          >
            {isWinner ? "Chosen" : STATUS_LABEL[status]}
          </span>
          {time ? <span className="text-chatcn-fg-subtle tabular-nums">{time}</span> : null}
        </div>
      </header>

      <div className="border-chatcn-border/70 chatcn-text-12 text-chatcn-fg-subtle grid h-8 min-w-0 shrink-0 items-center border-y px-3">
        <span
          key={typeof lane.step === "string" ? lane.step : status}
          className="ease-chatcn-out col-start-1 row-start-1 truncate transition-[opacity,translate] duration-200 starting:translate-y-1 starting:opacity-0 motion-reduce:starting:translate-y-0"
        >
          {lane.step ??
            (active ? "Working…" : lane.status === "failed" ? "Stopped with an error" : "Finished")}
        </span>
      </div>

      {compare && lane.metrics?.length ? (
        <dl
          data-slot="agent-lane-metrics"
          className="border-chatcn-border/70 chatcn-text-13 flex shrink-0 flex-col border-b px-3 py-2"
        >
          {lane.metrics.map((m) => {
            const isBest =
              m.score !== undefined && lane.status !== "failed" && best.get(m.label) === m.score
            return (
              <div key={m.label} className="flex h-7 items-center justify-between gap-3">
                <dt className="text-chatcn-fg-subtle truncate">{m.label}</dt>
                <dd
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 tabular-nums",
                    isBest ? "text-chatcn-fg font-medium" : "text-chatcn-fg-muted",
                  )}
                >
                  {isBest ? (
                    <>
                      <CheckIcon aria-hidden="true" className="size-3" />
                      <span className="sr-only">Best: </span>
                    </>
                  ) : null}
                  {m.value}
                </dd>
              </div>
            )
          })}
        </dl>
      ) : null}

      <section
        ref={stick.scrollRef}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable output must be reachable by keyboard
        tabIndex={0}
        aria-label={`${lane.name} output`}
        className="chatcn-text-13 text-chatcn-fg chatcn-scroll min-h-0 flex-1 overflow-y-auto px-3 py-3 leading-5 outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--chatcn-accent)]"
      >
        <div ref={stick.contentRef}>
          {lane.status === "spawning" && !lane.output ? (
            <div className="flex flex-col gap-2 pt-1" aria-hidden="true">
              <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-4/5" />
              <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-3/5" />
              <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-2/3" />
            </div>
          ) : typeof lane.output === "string" ? (
            <LaneText text={lane.output} streaming={streaming} />
          ) : (
            lane.output
          )}
          {lane.status === "failed" && lane.error ? (
            <p className="chatcn-text-13 text-chatcn-fg mt-3 flex items-start gap-2">
              <CircleXIcon
                aria-hidden="true"
                className="text-chatcn-red mt-0.5 size-3.5 shrink-0"
              />
              <span className="text-pretty">{lane.error}</span>
            </p>
          ) : null}
        </div>
        <div ref={stick.spacerRef} />
      </section>

      <footer className="border-chatcn-border/70 flex h-12 shrink-0 items-center gap-2 border-t px-3">
        {!compare && lane.metrics?.length ? (
          <span className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 flex-1 truncate tabular-nums">
            {lane.metrics.slice(0, 3).map((m, i) => (
              <React.Fragment key={m.label}>
                {i > 0 ? <span aria-hidden="true"> · </span> : null}
                {m.value}
              </React.Fragment>
            ))}
          </span>
        ) : (
          <span className="flex-1" />
        )}
        {isWinner ? (
          onUndo ? (
            <Button size="sm" onClick={onUndo}>
              <Undo2Icon />
              Undo
            </Button>
          ) : null
        ) : lane.status === "failed" && onRetry && !decided ? (
          // A failed lane offers its retry in place of the pick it can no longer win.
          <Button
            size="sm"
            variant="outline"
            onClick={() => onRetry(lane.id)}
            aria-describedby={titleId}
            className="pointer-coarse:h-11"
          >
            <RotateCcwIcon />
            Retry
          </Button>
        ) : onPick && !decided ? (
          <Button
            size="sm"
            variant="outline"
            disabled={lane.status !== "done"}
            onClick={() => onPick(lane.id)}
            aria-describedby={titleId}
            className="pointer-coarse:h-11"
          >
            Use this one
          </Button>
        ) : null}
      </footer>
    </article>
  )
}

/* -------------------------------------------------------------------------------------------------
 * AgentLanes
 * -----------------------------------------------------------------------------------------------*/

interface AgentLanesProps extends Omit<React.ComponentProps<"section">, "title"> {
  /** Two to four lanes. More scroll sideways. */
  lanes: AgentLane[]
  title?: React.ReactNode
  /** Chosen lane. Others dim to Discarded. */
  winnerId?: string
  onPick?: (id: string) => void
  /** Shows Undo on the chosen lane. */
  onUndoPick?: () => void
  /** Shows Retry on failed lanes, in place of the pick. Receives the lane id. */
  onRetry?: (id: string) => void
  compare?: boolean
  defaultCompare?: boolean
  onCompareChange?: (compare: boolean) => void
  /** Lane height. Outputs scroll inside. Default 26rem. */
  laneHeight?: number | string
}

/**
 * Parallel agents side by side: two to four lanes, each with a monogram, status, the step it is
 * on and its streaming output. Compare lines up the metrics and marks the best value per row.
 * Use this one picks a winner; the others dim, and Undo takes it back.
 */
function AgentLanes({
  lanes,
  title,
  winnerId,
  onPick,
  onUndoPick,
  onRetry,
  compare: compareProp,
  defaultCompare = false,
  onCompareChange,
  laneHeight = "26rem",
  className,
  ...props
}: AgentLanesProps) {
  const [compareState, setCompareState] = React.useState(defaultCompare)
  const compare = compareProp ?? compareState
  const setCompare = (next: boolean) => {
    if (compareProp === undefined) setCompareState(next)
    onCompareChange?.(next)
  }
  const best = React.useMemo(() => bestByRow(lanes), [lanes])
  const done = lanes.filter((l) => l.status === "done").length
  const running = lanes.filter((l) => isActive(l.status)).length
  const failed = lanes.filter((l) => l.status === "failed").length
  const hasMetrics = lanes.some((l) => l.metrics?.length)
  const headingId = React.useId()
  const cols = Math.min(4, Math.max(1, lanes.length))

  return (
    <section
      aria-labelledby={headingId}
      data-slot="agent-lanes"
      className={cn("flex min-w-0 flex-col gap-3", className)}
      {...props}
    >
      <header className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id={headingId} className="chatcn-text-14 text-chatcn-fg font-medium">
          {title ?? `${lanes.length} agents in parallel`}
        </h2>
        <p className="chatcn-text-12 text-chatcn-fg-subtle me-auto tabular-nums" aria-live="polite">
          {[
            running ? `${running} running` : null,
            done ? `${done} done` : null,
            failed ? `${failed} failed` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {hasMetrics ? (
          <Button
            size="sm"
            aria-pressed={compare}
            onClick={() => setCompare(!compare)}
            className={cn(compare && "bg-chatcn-fill text-chatcn-fg")}
          >
            <Columns3Icon />
            Compare
          </Button>
        ) : null}
      </header>

      <div
        data-slot="agent-lanes-grid"
        className="chatcn-scroll relative -mx-1 grid snap-x snap-mandatory auto-cols-[minmax(17rem,1fr)] grid-flow-col gap-2 overflow-x-auto px-1 pb-1"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(17rem, 1fr))` }}
      >
        {lanes.map((lane) => (
          <Lane
            key={lane.id}
            lane={lane}
            compare={compare}
            best={best}
            winnerId={winnerId}
            onPick={onPick}
            onUndo={onUndoPick}
            onRetry={onRetry}
            height={laneHeight}
          />
        ))}
      </div>
    </section>
  )
}

export type { AgentLane, AgentLaneMetric, AgentLaneStatus, AgentLanesProps }
export { AgentLanes }
