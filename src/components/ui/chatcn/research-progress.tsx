"use client"

import { Collapsible } from "@base-ui/react/collapsible"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { getSourceDomain, SourceTile } from "@/components/ui/chatcn/sources"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  formatChatcnDuration,
  speakChatcnDuration,
  useChatcnElapsed,
} from "@/hooks/use-chatcn-elapsed"
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  CircleDotIcon,
  CircleIcon,
  CircleStopIcon,
  CircleXIcon,
  FileTextIcon,
  GlobeIcon,
  PenLineIcon,
  RotateCcwIcon,
  SearchIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ResearchPhase = "planning" | "searching" | "reading" | "writing"

type ResearchStatus = "queued" | "running" | "complete" | "failed" | "cancelled"

type ResearchStepStatus = "pending" | "active" | "done" | "skipped"

interface ResearchPlanStep {
  id: string
  title: React.ReactNode
  status?: ResearchStepStatus
}

type ResearchActivityKind = "plan" | "search" | "read" | "write"

/** What the agent is doing right now, shown on the live line. */
interface ResearchCurrent {
  kind: ResearchActivityKind
  /** A search query, a page title or the section being written. */
  text: string
  /** For reads: the page URL, which also gives the site. */
  url?: string
  favicon?: string
}

interface ResearchActivity extends ResearchCurrent {
  id: string
}

interface ResearchProgressProps extends Omit<React.ComponentProps<"section">, "title"> {
  /** The question or topic being researched. */
  title: React.ReactNode
  status: ResearchStatus
  /** Current phase while running. Phases before it read as done. */
  phase?: ResearchPhase
  /** Rename the four phases, for example for a localized UI. */
  phaseLabels?: Partial<Record<ResearchPhase, string>>
  plan?: ResearchPlanStep[]
  /** Sources the agent has finished reading. Renders as is, once per update: no count-up. */
  sourcesRead?: number
  /** Sources found by searches so far. */
  sourcesFound?: number
  current?: ResearchCurrent
  /** Recent searches and reads, oldest first. Shown in a collapsed log. */
  activity?: ResearchActivity[]
  /** Epoch ms when the run started. Drives the elapsed counter. */
  startedAt?: number
  /** Final duration. Measured automatically when omitted. */
  durationMs?: number
  /** Shown on `failed`. Say what to do about it. */
  error?: React.ReactNode
  /** One line under the title once the run is complete, for example the word count. */
  summary?: React.ReactNode
  onCancel?: () => void
  onRetry?: () => void
  /** Shows the report button on `complete`, and on `cancelled` for a partial report. */
  onOpenReport?: () => void
  reportLabel?: React.ReactNode
  /**
   * `card` (default) draws its own surface. `plain` drops the surface and padding, for a side
   * panel or any container that already frames it, so it never reads as a card inside a card.
   */
  variant?: "card" | "plain"
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const PHASES: ResearchPhase[] = ["planning", "searching", "reading", "writing"]

const DEFAULT_LABELS: Record<ResearchPhase, string> = {
  planning: "Planning",
  searching: "Searching",
  reading: "Reading",
  writing: "Writing",
}

const LIVE_VERB: Record<ResearchPhase, string> = {
  planning: "Planning the research",
  searching: "Searching the web",
  reading: "Reading sources",
  writing: "Writing the report",
}

const KIND_ICON: Record<ResearchActivityKind, React.ReactNode> = {
  plan: <FileTextIcon />,
  search: <SearchIcon />,
  read: <GlobeIcon />,
  write: <PenLineIcon />,
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

type PhaseState = "done" | "current" | "upcoming"

function phaseStateOf(phase: ResearchPhase, status: ResearchStatus, current?: ResearchPhase) {
  if (status === "complete") return "done"
  if (status === "queued" || !current) return "upcoming"
  const at = PHASES.indexOf(current)
  const i = PHASES.indexOf(phase)
  if (i < at) return "done"
  if (i === at) return "current"
  return "upcoming"
}

/* -------------------------------------------------------------------------------------------------
 * Phase rail
 * -----------------------------------------------------------------------------------------------*/

function ResearchPhases({
  status,
  phase,
  labels,
  readFraction,
}: {
  status: ResearchStatus
  phase?: ResearchPhase
  labels: Record<ResearchPhase, string>
  /** Sources read over sources found while reading: the reading segment fills to the real count. */
  readFraction?: number
}) {
  const stopped = status === "failed" || status === "cancelled"
  return (
    <ol
      data-slot="research-phases"
      aria-label="Research phases"
      className="grid grid-cols-4 gap-1.5"
    >
      {PHASES.map((p) => {
        const state: PhaseState = phaseStateOf(p, status, phase)
        return (
          <li
            key={p}
            aria-current={state === "current" ? "step" : undefined}
            data-phase-state={state}
            className="flex min-w-0 flex-col gap-2"
          >
            {state === "current" && p === "reading" && !stopped && readFraction !== undefined ? (
              // The one segment that knows how far along it is: ink fills to sources read.
              <span
                aria-hidden="true"
                data-slot="research-phase-fill"
                className="bg-chatcn-fill block h-0.5 overflow-hidden rounded-full"
              >
                <span
                  className="bg-chatcn-fg ease-chatcn-out block h-full origin-left rounded-full transition-transform duration-300 motion-reduce:transition-none rtl:origin-right"
                  style={{ transform: `scaleX(${Math.min(1, Math.max(0.04, readFraction))})` }}
                />
              </span>
            ) : (
              <span
                aria-hidden="true"
                className={cn(
                  "block h-0.5 rounded-full",
                  "ease-chatcn-standard transition-[background-color] duration-150",
                  state === "done" && "bg-chatcn-fg-subtle",
                  state === "current" && (stopped ? "bg-chatcn-fg-subtle" : "bg-chatcn-fg"),
                  state === "upcoming" && "bg-chatcn-fill",
                )}
              />
            )}
            <span
              className={cn(
                "chatcn-text-12 flex min-w-0 items-center gap-1",
                state === "current" && "text-chatcn-fg font-medium",
                state === "done" && "text-chatcn-fg-muted",
                state === "upcoming" && "text-chatcn-fg-subtle",
              )}
            >
              <span className="truncate">{labels[p]}</span>
              {state === "done" ? (
                <>
                  <CheckIcon
                    aria-hidden="true"
                    className="text-chatcn-fg-subtle size-3 shrink-0 @max-sm:hidden"
                  />
                  <span className="sr-only">, done</span>
                </>
              ) : null}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Live line
 * -----------------------------------------------------------------------------------------------*/

function ResearchLiveLine({ phase, current }: { phase: ResearchPhase; current?: ResearchCurrent }) {
  const domain = current?.url ? getSourceDomain(current.url) : undefined
  // Re-keyed per item, so each new page crossfades in from a 2 px blur: one line changing, not
  // a list scrolling past. Opacity only under reduced motion.
  const key = current ? `${current.kind}:${current.url ?? current.text}` : phase
  return (
    <div data-slot="research-live" className="flex h-6 min-w-0 items-center gap-2">
      <ShimmerText className="chatcn-text-13 shrink-0">{LIVE_VERB[phase]}</ShimmerText>
      {current ? (
        <span
          key={key}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2",
            "ease-chatcn-out transition-[opacity,filter] duration-150",
            "starting:opacity-0 starting:blur-[2px] motion-reduce:starting:blur-none",
          )}
        >
          {current.kind === "read" && current.url ? (
            <SourceTile
              source={{ url: current.url, favicon: current.favicon }}
              className="size-4"
            />
          ) : (
            <span aria-hidden="true" className="text-chatcn-fg-subtle shrink-0 [&_svg]:size-3.5">
              {KIND_ICON[current.kind]}
            </span>
          )}
          <span className="chatcn-text-13 text-chatcn-fg min-w-0 truncate">{current.text}</span>
          {domain ? (
            <span
              className="chatcn-text-12 text-chatcn-fg-subtle hidden shrink-0 sm:inline"
              dir="ltr"
            >
              {domain}
            </span>
          ) : null}
        </span>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Plan and activity
 * -----------------------------------------------------------------------------------------------*/

function ResearchPlan({ steps, stopped }: { steps: ResearchPlanStep[]; stopped: boolean }) {
  return (
    <ol data-slot="research-plan" aria-label="Research plan" className="flex flex-col gap-0.5">
      {steps.map((step) => {
        const status = step.status ?? "pending"
        return (
          <li
            key={step.id}
            data-step-status={status}
            aria-current={status === "active" ? "step" : undefined}
            className="flex min-h-7 items-start gap-2.5 py-1"
          >
            <span
              aria-hidden="true"
              className={cn(
                "grid h-5 shrink-0 place-items-center [&_svg]:size-4",
                status === "done" && "text-chatcn-fg-subtle",
                status === "active" && (stopped ? "text-chatcn-fg-subtle" : "text-chatcn-fg"),
                (status === "pending" || status === "skipped") && "text-chatcn-fg-faint",
              )}
            >
              <span
                key={status}
                className="grid motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
              >
                {status === "done" ? (
                  <CircleCheckIcon />
                ) : status === "active" ? (
                  <CircleDotIcon />
                ) : (
                  <CircleIcon />
                )}
              </span>
            </span>
            <span
              className={cn(
                "chatcn-text-13 min-w-0 text-pretty",
                status === "active" && "text-chatcn-fg font-medium",
                status === "done" && "text-chatcn-fg-muted",
                status === "pending" && "text-chatcn-fg-subtle",
                status === "skipped" && "text-chatcn-fg-subtle line-through",
              )}
            >
              {step.title}
              <span className="sr-only">
                {status === "done" ? ", done" : status === "active" ? ", in progress" : ""}
              </span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function ResearchActivityLog({ items }: { items: ResearchActivity[] }) {
  const listRef = React.useRef<HTMLOListElement>(null)
  const stick = React.useRef(true)
  // Follows new entries only while the reader is at the bottom of the log.
  React.useLayoutEffect(() => {
    const el = listRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [items.length])

  return (
    <Collapsible.Root render={<div />} className="group/activity min-w-0">
      <Collapsible.Trigger
        className={cn(
          "chatcn-focus rounded-chatcn-sm -ms-1.5 inline-flex h-7 items-center gap-1.5 ps-1.5 pe-2",
          "chatcn-text-12 text-chatcn-fg-subtle hover:text-chatcn-fg ease-chatcn-standard transition-colors duration-150",
          "pointer-coarse:h-11",
        )}
      >
        Activity
        <span className="tabular-nums">{items.length}</span>
        <ChevronDownIcon
          aria-hidden="true"
          className={cn(
            "ease-chatcn-out size-3.5 transition-[rotate] duration-200 motion-reduce:transition-none",
            "group-data-[open]/activity:rotate-180",
          )}
        />
      </Collapsible.Trigger>
      <Collapsible.Panel
        className={cn(
          "h-(--collapsible-panel-height) overflow-hidden",
          "ease-chatcn-out transition-[height,opacity] duration-200 motion-reduce:transition-none",
          "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[ending-style]:duration-150",
          "data-[starting-style]:h-0 data-[starting-style]:opacity-0",
        )}
      >
        <ol
          ref={listRef}
          onScroll={(event) => {
            const el = event.currentTarget
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 16
          }}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the log scrolls, so it must take focus
          tabIndex={0}
          aria-label="Research activity"
          className="chatcn-focus rounded-chatcn-sm chatcn-scroll flex max-h-44 flex-col overflow-y-auto pt-1 outline-none"
        >
          {items.map((item) => (
            <li key={item.id} className="flex h-7 min-w-0 shrink-0 items-center gap-2">
              {item.kind === "read" && item.url ? (
                <SourceTile
                  source={{ url: item.url, favicon: item.favicon }}
                  className="size-3.5"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="text-chatcn-fg-subtle shrink-0 [&_svg]:size-3.5"
                >
                  {KIND_ICON[item.kind]}
                </span>
              )}
              <span className="chatcn-text-12 text-chatcn-fg-muted min-w-0 truncate">
                {item.kind === "search" ? `Searched ${item.text}` : item.text}
              </span>
              {item.url ? (
                <span className="chatcn-text-12 text-chatcn-fg-subtle ms-auto shrink-0" dir="ltr">
                  {getSourceDomain(item.url)}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ResearchProgress
 * -----------------------------------------------------------------------------------------------*/

/**
 * A deep research run from start to report: the plan, four phases with the current one in ink,
 * a sources-read count that changes once per update, elapsed time, the page being read right
 * now and Cancel. Complete, failed and cancelled runs settle into one line with the next action.
 */
function ResearchProgress({
  title,
  status,
  phase,
  phaseLabels,
  plan,
  sourcesRead,
  sourcesFound,
  current,
  activity,
  startedAt,
  durationMs,
  error,
  summary,
  onCancel,
  onRetry,
  onOpenReport,
  reportLabel,
  variant = "card",
  className,
  ...props
}: ResearchProgressProps) {
  const running = status === "running"
  const elapsed = useChatcnElapsed({ running, startedAt, durationMs })
  const labels = { ...DEFAULT_LABELS, ...phaseLabels }
  const stopped = status === "failed" || status === "cancelled"
  const livePhase = phase ?? "planning"

  // One polite announcement per phase change and one at the end, never per source.
  const announcement =
    status === "running"
      ? LIVE_VERB[livePhase]
      : status === "complete"
        ? `Research complete${elapsed.ms ? ` in ${speakChatcnDuration(elapsed.ms)}` : ""}${
            sourcesRead !== undefined ? `, ${plural(sourcesRead, "source")} read` : ""
          }`
        : status === "failed"
          ? "Research failed"
          : status === "cancelled"
            ? "Research cancelled"
            : "Research queued"

  const icon =
    status === "running" ? (
      <Spinner className="size-4" />
    ) : status === "queued" ? (
      <CircleIcon className="text-chatcn-fg-faint" />
    ) : status === "complete" ? (
      <CircleCheckIcon />
    ) : status === "failed" ? (
      <CircleXIcon className="text-chatcn-red" />
    ) : (
      <CircleStopIcon className="text-chatcn-fg-subtle" />
    )

  const meta: { key: string; node: React.ReactNode; className?: string }[] = []
  if (status === "queued")
    meta.push({ key: "s", node: "Queued, starts when a research slot frees up" })
  if (status === "complete")
    meta.push({ key: "s", node: "Research complete", className: "text-chatcn-fg-muted" })
  if (status === "cancelled")
    meta.push({ key: "s", node: "Cancelled", className: "text-chatcn-fg-muted" })
  if (status === "failed") meta.push({ key: "s", node: "Failed", className: "text-chatcn-red" })
  if (elapsed.ms !== undefined && status !== "queued") {
    meta.push({ key: "t", node: formatChatcnDuration(elapsed.ms, { precise: false }) })
  }
  // Nothing found yet (still planning) reads as noise, so the count waits for the first source.
  const nothingYet = running && !sourcesRead && !sourcesFound
  if (sourcesRead !== undefined && status !== "queued" && !nothingYet) {
    meta.push({
      key: "n",
      node:
        running && sourcesFound !== undefined
          ? `${sourcesRead} of ${sourcesFound} sources read`
          : `${plural(sourcesRead, "source")} read`,
    })
  }

  return (
    <section
      data-slot="research-progress"
      data-research-status={status}
      data-research-phase={phase}
      data-variant={variant}
      aria-label="Research progress"
      className={cn(
        "chatcn-text-14 text-chatcn-fg @container flex min-w-0 flex-col gap-4",
        variant === "card" &&
          "rounded-chatcn-xl bg-chatcn-card shadow-chatcn-sm p-4 forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      <header className="flex min-w-0 items-start gap-3">
        <span className="grid h-6 shrink-0 place-items-center [&_svg]:size-4">
          <span
            key={status}
            className="grid motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
          >
            {icon}
          </span>
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="chatcn-text-14 text-chatcn-fg leading-6 font-medium text-pretty">
            {title}
          </h3>
          <p className="chatcn-text-12 text-chatcn-fg-subtle flex flex-wrap gap-x-1.5 tabular-nums">
            {meta.map((m, i) => (
              <React.Fragment key={m.key}>
                {i > 0 ? (
                  <span aria-hidden="true" className="text-chatcn-fg-faint">
                    ·
                  </span>
                ) : null}
                <span className={m.className}>{m.node}</span>
              </React.Fragment>
            ))}
          </p>
        </div>
        {running || status === "queued" ? (
          onCancel ? (
            <Button size="sm" onClick={onCancel} className="-me-2 pointer-coarse:h-11">
              Cancel
            </Button>
          ) : null
        ) : null}
      </header>

      <ResearchPhases
        status={status}
        phase={phase}
        labels={labels}
        readFraction={running && sourcesFound ? (sourcesRead ?? 0) / sourcesFound : undefined}
      />

      {running ? <ResearchLiveLine phase={livePhase} current={current} /> : null}

      {status === "failed" && error ? (
        <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{error}</p>
      ) : null}

      {plan && plan.length > 0 && status !== "complete" ? (
        <ResearchPlan steps={plan} stopped={stopped} />
      ) : null}

      {status === "complete" ||
      (status === "cancelled" && onOpenReport) ||
      (status === "failed" && onRetry) ? (
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          {summary && status === "complete" ? (
            <p className="chatcn-text-13 text-chatcn-fg-muted min-w-0 flex-1 text-pretty">
              {summary}
            </p>
          ) : (
            <span className="flex-1" />
          )}
          {status === "failed" && onRetry ? (
            <Button size="sm" variant="outline" onClick={onRetry} className="pointer-coarse:h-11">
              <RotateCcwIcon />
              Retry research
            </Button>
          ) : null}
          {onOpenReport && status !== "failed" ? (
            <Button
              size="sm"
              variant={status === "complete" ? "solid" : "outline"}
              onClick={onOpenReport}
              className="pointer-coarse:h-11"
            >
              {reportLabel ?? (status === "complete" ? "Open report" : "Open partial report")}
              <ArrowRightIcon className="rtl:-scale-x-100" />
            </Button>
          ) : null}
        </div>
      ) : null}

      {activity && activity.length > 0 ? <ResearchActivityLog items={activity} /> : null}

      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </section>
  )
}

export type {
  ResearchActivity,
  ResearchActivityKind,
  ResearchCurrent,
  ResearchPhase,
  ResearchPlanStep,
  ResearchProgressProps,
  ResearchStatus,
  ResearchStepStatus,
}
export { ResearchProgress }
