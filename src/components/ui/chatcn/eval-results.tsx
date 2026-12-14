"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { formatCost } from "@/components/ui/chatcn/cost-display"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronRightIcon,
  CircleIcon,
  CircleXIcon,
  MinusIcon,
  RotateCcwIcon,
  TriangleAlertIcon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type EvalCaseStatus = "passed" | "failed" | "error" | "running" | "queued"

interface EvalCase {
  id: string
  /** The prompt or input given to the system under test. */
  input: string
  /** Reference answer, when the dataset has one. */
  expected?: string
  /** What the system produced. */
  output?: string
  /** Grader score from 0 to 1. */
  score?: number
  status: EvalCaseStatus
  latencyMs?: number
  /** Cost of this case in `currency`. Summed into the run cost. */
  cost?: number
  /** Grader name, set in mono: `llm-judge/correctness`, `exact-match`. */
  grader?: string
  /** Why the grader scored it this way. */
  reasoning?: string
  /** For `error`: what went wrong and how to fix it. */
  errorText?: string
}

interface EvalMetrics {
  /** 0 to 1. */
  passRate?: number
  /** 0 to 1. */
  avgScore?: number
  cost?: number
  durationMs?: number
}

interface EvalBaseline extends EvalMetrics {
  /** What the run is compared with: "main, run 212". */
  label: string
}

type EvalFilter = "all" | "passed" | "failed"
type EvalSortKey = "index" | "score" | "latency"
interface EvalSort {
  key: EvalSortKey
  direction: "asc" | "desc"
}

interface EvalResultsProps extends Omit<React.ComponentProps<"div">, "children" | "title"> {
  cases: EvalCase[]
  /** Run name. Default "Eval results". */
  title?: React.ReactNode
  /** Quiet context after the title, such as the dataset and model. */
  meta?: React.ReactNode
  /** Run metrics. Anything left out is computed from `cases`; duration is never guessed. */
  metrics?: EvalMetrics
  /** The run to compare with. Deltas show green up or red down, with arrows as backup. */
  baseline?: EvalBaseline
  /** Cases are still finishing: progress, spinners, and rows fill in as results arrive. */
  running?: boolean
  /** Cases expected in total, for progress. Defaults to `cases.length`. */
  total?: number
  /** Loading a past run: skeleton summary and rows. */
  loading?: boolean
  /** The run failed or stopped. Say what happened and how to fix it. */
  error?: React.ReactNode
  onRetry?: () => void
  /** Score at or above which a case passes, shown next to the grader's score. */
  threshold?: number
  filter?: EvalFilter
  defaultFilter?: EvalFilter
  onFilterChange?: (filter: EvalFilter) => void
  sort?: EvalSort
  defaultSort?: EvalSort
  onSortChange?: (sort: EvalSort) => void
  /** Ids of the expanded cases. */
  expanded?: string[]
  defaultExpanded?: string[]
  onExpandedChange?: (expanded: string[]) => void
  /** Shown when the run has no cases. */
  emptyState?: React.ReactNode
  /** ISO 4217 code. Default `USD`. */
  currency?: string
  locale?: string
  /** Height of the table scroll area. */
  maxHeight?: number | string
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "

function formatDuration(ms: number) {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}${NBSP}ms`
  const s = ms / 1000
  if (s < 10) return `${s.toFixed(2)}${NBSP}s`
  if (s < 60) return `${s.toFixed(1)}${NBSP}s`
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

function formatPercent(value: number, locale?: string) {
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(value)
}

function formatScore(value: number) {
  return value.toFixed(2)
}

function useControllable<T>(value: T | undefined, defaultValue: T, onChange?: (next: T) => void) {
  const [state, setState] = React.useState(defaultValue)
  const current = value ?? state
  const set = React.useCallback(
    (next: T) => {
      if (value === undefined) setState(next)
      onChange?.(next)
    },
    [value, onChange],
  )
  return [current, set] as const
}

const isFinished = (c: EvalCase) =>
  c.status === "passed" || c.status === "failed" || c.status === "error"

function computeMetrics(cases: EvalCase[], given?: EvalMetrics): EvalMetrics {
  const finished = cases.filter(isFinished)
  const passed = finished.filter((c) => c.status === "passed").length
  const scores = cases.map((c) => c.score).filter((s): s is number => typeof s === "number")
  const costs = cases.map((c) => c.cost).filter((s): s is number => typeof s === "number")
  return {
    passRate: given?.passRate ?? (finished.length ? passed / finished.length : undefined),
    avgScore:
      given?.avgScore ??
      (scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : undefined),
    cost: given?.cost ?? (costs.length ? costs.reduce((a, b) => a + b, 0) : undefined),
    durationMs: given?.durationMs,
  }
}

function sortCases(indexed: { c: EvalCase; i: number }[], sort: EvalSort) {
  const list = [...indexed]
  if (sort.key === "index") {
    if (sort.direction === "desc") list.reverse()
    return list
  }
  const pick = (c: EvalCase) => (sort.key === "score" ? c.score : c.latencyMs)
  const dir = sort.direction === "asc" ? 1 : -1
  return list.sort((a, b) => {
    const x = pick(a.c)
    const y = pick(b.c)
    // Cases without the figure (still running, or errored) always sit at the end.
    if (x === undefined && y === undefined) return a.i - b.i
    if (x === undefined) return 1
    if (y === undefined) return -1
    return (x - y) * dir || a.i - b.i
  })
}

/* -------------------------------------------------------------------------------------------------
 * Summary
 * -----------------------------------------------------------------------------------------------*/

interface MetricSpec {
  key: keyof EvalMetrics
  label: string
  /** Which direction is good news. */
  good: "up" | "down"
  format: (value: number) => string
  /** A running total (cost, duration): a delta mid-run would compare part of a run to all of one. */
  cumulative?: boolean
  /** The delta against the baseline, formatted. */
  delta: (current: number, base: number) => { value: number; text: string }
}

function metricSpecs(currency: string, locale?: string): MetricSpec[] {
  const signed = (n: number, digits: number) =>
    `${n > 0 ? "+" : n < 0 ? "-" : ""}${Math.abs(n).toFixed(digits)}`
  const relative = (current: number, base: number) => {
    const value = base === 0 ? 0 : (current - base) / base
    return { value, text: `${signed(value * 100, Math.abs(value) < 0.1 ? 1 : 0)}%` }
  }
  return [
    {
      key: "passRate",
      label: "Pass rate",
      good: "up",
      format: (v) => formatPercent(v, locale),
      delta: (c, b) => {
        const value = (c - b) * 100
        return { value, text: `${signed(value, 1)}${NBSP}pts` }
      },
    },
    {
      key: "avgScore",
      label: "Average score",
      good: "up",
      format: formatScore,
      delta: (c, b) => ({ value: c - b, text: signed(c - b, 2) }),
    },
    {
      key: "cost",
      label: "Cost",
      good: "down",
      format: (v) => formatCost(v, currency, locale),
      cumulative: true,
      delta: relative,
    },
    {
      key: "durationMs",
      label: "Duration",
      good: "down",
      format: formatDuration,
      cumulative: true,
      delta: relative,
    },
  ]
}

function Delta({ spec, current, base }: { spec: MetricSpec; current: number; base: number }) {
  const { value, text } = spec.delta(current, base)
  // Rounds to nothing: say so in gray rather than flash a colored +0.0.
  if (Number(text.replace(/[^\d.]/g, "")) === 0) {
    return (
      <span className="text-chatcn-fg-subtle inline-flex items-center gap-1">
        <MinusIcon aria-hidden="true" className="size-3 shrink-0" />
        No change
      </span>
    )
  }
  const up = value > 0
  const good = (spec.good === "up") === up
  const Arrow = up ? ArrowUpIcon : ArrowDownIcon
  return (
    <span
      data-delta={good ? "better" : "worse"}
      className={cn(
        "inline-flex items-center gap-0.5 font-medium",
        good ? "text-chatcn-green" : "text-chatcn-red",
      )}
    >
      <Arrow aria-hidden="true" className="size-3 shrink-0" />
      <span className="sr-only">{good ? "Better: " : "Worse: "}</span>
      <span dir="ltr">{text}</span>
    </span>
  )
}

function Summary({
  metrics,
  baseline,
  loading,
  running,
  currency,
  locale,
}: {
  metrics: EvalMetrics
  baseline?: EvalBaseline
  loading: boolean
  running: boolean
  currency: string
  locale?: string
}) {
  const specs = metricSpecs(currency, locale)
  return (
    <dl
      data-slot="eval-results-summary"
      className="grid grid-cols-4 gap-x-6 gap-y-4 px-4 py-3.5 @max-[36rem]:grid-cols-2"
    >
      {specs.map((spec) => {
        const value = metrics[spec.key]
        const base = baseline?.[spec.key]
        return (
          <div key={spec.key} data-metric={spec.key} className="flex min-w-0 flex-col gap-0.5">
            <dt className="chatcn-text-12 text-chatcn-fg-subtle truncate">{spec.label}</dt>
            <dd className="flex min-w-0 flex-col gap-0.5">
              {loading ? (
                <>
                  <span
                    aria-hidden="true"
                    className="bg-chatcn-fill rounded-chatcn-xs my-1 block h-5 w-16"
                  />
                  <span
                    aria-hidden="true"
                    className="bg-chatcn-fill rounded-chatcn-xs block h-3 w-12"
                  />
                </>
              ) : (
                <>
                  <span
                    dir="ltr"
                    className={cn(
                      "chatcn-text-20 self-start font-medium tracking-[-0.01em] tabular-nums",
                      value === undefined ? "text-chatcn-fg-subtle" : "text-chatcn-fg",
                    )}
                  >
                    {value === undefined ? "-" : spec.format(value)}
                  </span>
                  {baseline ? (
                    <span className="chatcn-text-12 flex h-4 items-center tabular-nums">
                      {running && spec.cumulative ? (
                        <span className="text-chatcn-fg-subtle">So far</span>
                      ) : value !== undefined && base !== undefined ? (
                        <Delta spec={spec} current={value} base={base} />
                      ) : (
                        <span className="text-chatcn-fg-subtle">No baseline</span>
                      )}
                    </span>
                  ) : null}
                </>
              )}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Cells
 * -----------------------------------------------------------------------------------------------*/

// Status is a glyph tinted with its hue plus a plain word: no pill, so a column of results reads as
// text and the failures stand out by their ink, not by a box.
const RESULT: Record<
  EvalCaseStatus,
  { label: string; className: string; icon: React.ReactNode } | undefined
> = {
  passed: {
    label: "Pass",
    className: "text-chatcn-fg-muted [&_svg]:text-chatcn-green",
    icon: <CheckIcon strokeWidth={2} />,
  },
  failed: {
    label: "Fail",
    className: "text-chatcn-fg font-medium [&_svg]:text-chatcn-red",
    icon: <XIcon strokeWidth={2} />,
  },
  error: {
    label: "Error",
    className: "text-chatcn-fg font-medium [&_svg]:text-chatcn-red",
    icon: <TriangleAlertIcon />,
  },
  running: undefined,
  queued: undefined,
}

function ResultBadge({ status }: { status: EvalCaseStatus }) {
  if (status === "running") {
    return (
      <span className="chatcn-text-12 text-chatcn-fg-subtle inline-flex h-5 items-center gap-1.5">
        <Spinner className="text-chatcn-blue size-3" />
        Running
      </span>
    )
  }
  if (status === "queued") {
    return (
      <span className="chatcn-text-12 text-chatcn-fg-subtle inline-flex h-5 items-center gap-1.5">
        <CircleIcon aria-hidden="true" className="size-2.5" />
        Queued
      </span>
    )
  }
  const result = RESULT[status]
  if (!result) return null
  return (
    <span
      key={status}
      data-slot="eval-results-badge"
      data-status={status}
      className={cn(
        "chatcn-text-12 inline-flex h-5 items-center gap-1.5 [&_svg]:size-3 [&_svg]:shrink-0",
        "motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]",
        result.className,
      )}
    >
      {result.icon}
      {result.label}
    </span>
  )
}

/**
 * Score as a figure and a 48 px bar on a shared 0 to 1 scale. The bar is ink; a tick marks the
 * pass mark, so down a column you see at a glance which side of the line each case landed on.
 */
function ScoreCell({ score, threshold }: { score?: number; threshold?: number }) {
  if (score === undefined) return <span className="text-chatcn-fg-subtle">-</span>
  const clamped = Math.min(1, Math.max(0, score))
  const below = threshold !== undefined && score < threshold
  return (
    <span className="inline-flex items-center gap-2">
      <span className="text-chatcn-fg w-8 text-start tabular-nums">{formatScore(score)}</span>
      <span
        aria-hidden="true"
        data-slot="eval-results-score-bar"
        className="relative flex h-2.5 w-12 items-center @max-[30rem]:hidden"
      >
        <span className="bg-chatcn-fill-active relative h-1 w-full overflow-hidden rounded-full">
          <span
            className={cn(
              "absolute inset-y-0 start-0 rounded-full forced-colors:bg-[CanvasText]",
              below ? "bg-chatcn-fg-subtle" : "bg-chatcn-fg-muted",
            )}
            style={{ width: `${clamped * 100}%` }}
          />
        </span>
        {threshold !== undefined ? (
          <span
            data-slot="eval-results-threshold"
            className="bg-chatcn-fg absolute inset-y-0 w-px -translate-x-1/2 rtl:translate-x-1/2 forced-colors:bg-[CanvasText]"
            style={{ insetInlineStart: `${Math.min(1, Math.max(0, threshold)) * 100}%` }}
          />
        ) : null}
      </span>
    </span>
  )
}

function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
  className,
  align = "start",
}: {
  label: string
  sortKey: EvalSortKey
  sort: EvalSort
  onSort: (key: EvalSortKey) => void
  className?: string
  align?: "start" | "end"
}) {
  const active = sort.key === sortKey
  const Icon = !active ? ArrowUpDownIcon : sort.direction === "asc" ? ArrowUpIcon : ArrowDownIcon
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}
      className={cn("font-normal", className)}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={cn(
          "chatcn-focus group/sort rounded-chatcn-xs -mx-1 inline-flex h-6 items-center gap-1 px-1",
          "hover:text-chatcn-fg ease-chatcn-standard transition-colors duration-150",
          active && "text-chatcn-fg",
          align === "end" && "flex-row-reverse",
        )}
      >
        {label}
        <Icon
          aria-hidden="true"
          className={cn(
            "size-3 shrink-0",
            !active &&
              "opacity-0 transition-opacity duration-150 group-hover/sort:opacity-100 group-focus-visible/sort:opacity-100",
          )}
        />
      </button>
    </th>
  )
}

function DetailBlock({
  label,
  children,
  copy,
  copyLabel,
  className,
}: {
  label: React.ReactNode
  children: React.ReactNode
  copy?: string
  copyLabel?: string
  className?: string
}) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <div className="flex h-6 items-center justify-between gap-2">
        <h4 className="chatcn-text-12 text-chatcn-fg-subtle font-medium">{label}</h4>
        {copy ? <CopyButton size="icon-xs" value={copy} label={copyLabel} /> : null}
      </div>
      {children}
    </section>
  )
}

function CaseDetails({ item, threshold }: { item: EvalCase; threshold?: number }) {
  const text =
    "rounded-chatcn-md bg-chatcn-inset chatcn-scroll chatcn-text-13 text-chatcn-fg max-h-60 overflow-auto px-3 py-2.5 whitespace-pre-wrap [overflow-wrap:anywhere]"
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-3 ps-9 pe-4 pt-1 pb-4 @max-[36rem]:grid-cols-1 @max-[36rem]:ps-4">
      <DetailBlock label="Input" className="col-span-full" copy={item.input} copyLabel="Copy input">
        <div className={text}>{item.input}</div>
      </DetailBlock>
      <DetailBlock label="Expected">
        {item.expected !== undefined ? (
          <div className={text}>{item.expected}</div>
        ) : (
          <p className="chatcn-text-13 text-chatcn-fg-subtle">No reference answer.</p>
        )}
      </DetailBlock>
      <DetailBlock label="Output" copy={item.output} copyLabel="Copy output">
        {item.status === "error" ? (
          <div className={cn(text, "text-chatcn-red")}>
            {item.errorText ?? "The case failed without a message. Rerun it to see the error."}
          </div>
        ) : item.output !== undefined ? (
          <div className={text}>{item.output}</div>
        ) : (
          <p className="chatcn-text-13 text-chatcn-fg-subtle">
            {item.status === "running" ? "Waiting for the output…" : "Not run yet."}
          </p>
        )}
      </DetailBlock>
      {item.reasoning || item.grader ? (
        <DetailBlock
          className="col-span-full"
          label={
            <span className="inline-flex items-baseline gap-2">
              Grader reasoning
              {item.grader ? (
                <span className="text-chatcn-fg-subtle font-mono font-normal">{item.grader}</span>
              ) : null}
            </span>
          }
        >
          {item.score !== undefined ? (
            <p className="chatcn-text-13 text-chatcn-fg-muted tabular-nums">
              Scored <span className="text-chatcn-fg font-medium">{formatScore(item.score)}</span>
              {threshold !== undefined
                ? item.score >= threshold
                  ? `, at or above the ${formatScore(threshold)} pass mark`
                  : `, below the ${formatScore(threshold)} pass mark`
                : null}
            </p>
          ) : null}
          {item.reasoning ? (
            <p className="chatcn-text-13 text-chatcn-fg max-w-[70ch] text-pretty">
              {item.reasoning}
            </p>
          ) : null}
        </DetailBlock>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Filter
 * -----------------------------------------------------------------------------------------------*/

function FilterButton({
  label,
  count,
  pressed,
  tone,
  onPress,
}: {
  label: string
  count: number
  pressed: boolean
  tone?: "red"
  onPress: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onPress}
      className={cn(
        "chatcn-focus rounded-chatcn-sm chatcn-text-13 inline-flex h-7 items-center gap-1.5 px-2 tabular-nums pointer-coarse:h-11",
        "text-chatcn-fg-muted hover:bg-chatcn-fill-hover hover:text-chatcn-fg ease-chatcn-standard transition-colors duration-150",
        pressed && "bg-chatcn-fill-active text-chatcn-fg hover:bg-chatcn-fill-active",
      )}
    >
      {label}
      <span
        className={cn(
          "font-medium",
          tone === "red" && count > 0 ? "text-chatcn-red" : "text-chatcn-fg-subtle",
          pressed && tone !== "red" && "text-chatcn-fg",
        )}
      >
        {count}
      </span>
    </button>
  )
}

/* -------------------------------------------------------------------------------------------------
 * EvalResults
 * -----------------------------------------------------------------------------------------------*/

const FIRST_DIRECTION: Record<EvalSortKey, EvalSort["direction"]> = {
  index: "asc",
  // Worst first and slowest first: the cases worth reading.
  score: "asc",
  latency: "desc",
}

/**
 * The results of an eval run: pass rate, average score, cost and duration against a baseline, and
 * every case with its score, latency and pass or fail. Filter by result, sort by score or latency,
 * and expand a case for the full input, output and the grader's reasoning. While running, rows
 * fill in as cases finish.
 */
function EvalResults({
  cases,
  title = "Eval results",
  meta,
  metrics: metricsProp,
  baseline,
  running = false,
  total,
  loading = false,
  error,
  onRetry,
  threshold,
  filter: filterProp,
  defaultFilter = "all",
  onFilterChange,
  sort: sortProp,
  defaultSort = { key: "index", direction: "asc" },
  onSortChange,
  expanded: expandedProp,
  defaultExpanded = [],
  onExpandedChange,
  emptyState,
  currency = "USD",
  locale,
  maxHeight,
  className,
  ...props
}: EvalResultsProps) {
  const [filter, setFilter] = useControllable(filterProp, defaultFilter, onFilterChange)
  const [sort, setSort] = useControllable(sortProp, defaultSort, onSortChange)
  const [expanded, setExpanded] = useControllable(expandedProp, defaultExpanded, onExpandedChange)
  const bodyRef = React.useRef<HTMLTableSectionElement>(null)
  const baseId = React.useId()

  const metrics = React.useMemo(() => computeMetrics(cases, metricsProp), [cases, metricsProp])
  const counts = React.useMemo(() => {
    let passed = 0
    let failed = 0
    for (const c of cases) {
      if (c.status === "passed") passed++
      else if (c.status === "failed" || c.status === "error") failed++
    }
    return { passed, failed }
  }, [cases])
  const finished = counts.passed + counts.failed
  const expected = Math.max(total ?? cases.length, cases.length, 1)
  const progress = Math.min(1, finished / expected)

  const rows = React.useMemo(() => {
    // Case numbers come from the run order, so they stay put under any filter or sort.
    const shown = cases
      .map((c, i) => ({ c, i }))
      .filter(({ c }) =>
        filter === "all"
          ? true
          : filter === "passed"
            ? c.status === "passed"
            : c.status === "failed" || c.status === "error",
      )
    return sortCases(shown, sort)
  }, [cases, filter, sort])

  const onSort = (key: EvalSortKey) =>
    setSort(
      sort.key === key
        ? { key, direction: sort.direction === "asc" ? "desc" : "asc" }
        : { key, direction: FIRST_DIRECTION[key] },
    )

  const toggle = (id: string) =>
    setExpanded(expanded.includes(id) ? expanded.filter((x) => x !== id) : [...expanded, id])

  // Arrow keys move between case rows; Home and End jump. Instant, never animated.
  const onBodyKeyDown = (event: React.KeyboardEvent) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return
    const buttons = Array.from(
      bodyRef.current?.querySelectorAll<HTMLButtonElement>("[data-slot='eval-results-toggle']") ??
        [],
    )
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (at === -1) return
    event.preventDefault()
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? buttons.length - 1
          : Math.min(buttons.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)))
    buttons[next]?.focus()
  }

  const state = loading
    ? "loading"
    : error
      ? "error"
      : running
        ? "running"
        : cases.length === 0
          ? "empty"
          : "done"

  // Narrow tables collapse columns to zero width instead of removing them, so the details row's
  // colSpan always matches and no empty phantom columns take the case text's room. Output gives
  // way first (it also shows in the expanded row).
  const hiddenWide = "@max-[52rem]:invisible @max-[52rem]:w-0 @max-[52rem]:p-0"
  const hidden = "@max-[44rem]:invisible @max-[44rem]:w-0 @max-[44rem]:p-0"
  const hiddenNarrow = "@max-[30rem]:invisible @max-[30rem]:w-0 @max-[30rem]:p-0"

  return (
    <div
      data-slot="eval-results"
      data-eval-state={state}
      aria-busy={running || loading || undefined}
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm text-chatcn-fg @container relative flex min-w-0 flex-col overflow-hidden",
        "forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      {/* Header */}
      <div
        data-slot="eval-results-header"
        className="border-chatcn-border/70 relative flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b py-2 ps-4 pe-3"
      >
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <h3 className="chatcn-text-14 shrink-0 font-medium">{title}</h3>
          {meta ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 truncate font-mono">
              {meta}
            </span>
          ) : null}
        </div>
        {running ? (
          <span className="chatcn-text-13 text-chatcn-fg-muted inline-flex shrink-0 items-center gap-1.5 tabular-nums">
            <Spinner className="text-chatcn-blue" />
            {`${finished} of ${expected}`}
          </span>
        ) : baseline ? (
          <span className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 shrink truncate">
            Compared with <span className="text-chatcn-fg-muted">{baseline.label}</span>
          </span>
        ) : null}
        {/* Determinate progress: 2 px of accent, scaled rather than resized. */}
        <span
          aria-hidden="true"
          className={cn(
            "bg-chatcn-fill absolute inset-x-0 -bottom-px h-0.5 overflow-hidden",
            "ease-chatcn-out transition-opacity duration-150",
            running ? "opacity-100" : "opacity-0",
          )}
        >
          <span
            className="bg-chatcn-accent block h-full origin-left transition-transform duration-300 ease-linear rtl:origin-right"
            style={{ transform: `scaleX(${progress})` }}
          />
        </span>
        {running ? (
          <span
            role="progressbar"
            aria-label="Cases finished"
            aria-valuemin={0}
            aria-valuemax={expected}
            aria-valuenow={finished}
            className="sr-only"
          />
        ) : null}
      </div>

      <Summary
        metrics={metrics}
        baseline={baseline}
        loading={loading}
        running={running}
        currency={currency}
        locale={locale}
      />

      {error ? (
        <div
          role="alert"
          data-slot="eval-results-error"
          className="border-chatcn-border/70 bg-chatcn-red-bg flex items-start gap-2.5 border-t py-2.5 ps-4 pe-3"
        >
          <CircleXIcon aria-hidden="true" className="text-chatcn-red mt-0.5 size-4 shrink-0" />
          <div className="chatcn-text-13 text-chatcn-fg min-w-0 flex-1 text-pretty">{error}</div>
          {onRetry ? (
            <Button size="xs" variant="outline" onClick={onRetry} className="pointer-coarse:h-11">
              <RotateCcwIcon />
              Resume run
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Toolbar */}
      {cases.length > 0 && !loading ? (
        <div className="border-chatcn-border/70 flex items-center gap-1 border-t px-2.5 py-1.5">
          {/* biome-ignore lint/a11y/useSemanticElements: a set of toggle buttons, not form controls */}
          <span role="group" aria-label="Filter by result" className="flex items-center gap-0.5">
            <FilterButton
              label="All"
              count={cases.length}
              pressed={filter === "all"}
              onPress={() => setFilter("all")}
            />
            <FilterButton
              label="Passed"
              count={counts.passed}
              pressed={filter === "passed"}
              onPress={() => setFilter(filter === "passed" ? "all" : "passed")}
            />
            <FilterButton
              label="Failed"
              count={counts.failed}
              tone="red"
              pressed={filter === "failed"}
              onPress={() => setFilter(filter === "failed" ? "all" : "failed")}
            />
          </span>
          <span className="flex-1" />
          {threshold !== undefined ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle pe-1.5 tabular-nums">
              Pass at {formatScore(threshold)}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Table */}
      {cases.length === 0 && !loading ? (
        error ? null : (
          <div className="border-chatcn-border/70 flex flex-col items-center gap-1 border-t px-4 py-10 text-center">
            {emptyState ?? (
              <>
                <p className="chatcn-text-14 text-chatcn-fg font-medium">
                  {running ? "Loading the dataset…" : "No cases in this run"}
                </p>
                {running ? null : (
                  <p className="chatcn-text-13 text-chatcn-fg-subtle max-w-sm text-pretty">
                    Add cases to the dataset, then run the eval again.
                  </p>
                )}
              </>
            )}
          </div>
        )
      ) : (
        <div style={{ maxHeight }} className="chatcn-scroll min-h-0 overflow-auto">
          <table className="chatcn-text-13 w-full table-fixed border-collapse">
            <thead className="bg-chatcn-card sticky top-0 z-[1]">
              <tr className="chatcn-text-12 text-chatcn-fg-subtle shadow-[inset_0_-1px_0_var(--chatcn-border)] [&>th]:h-8 [&>th]:text-start">
                <SortHeader
                  label="Case"
                  sortKey="index"
                  sort={sort}
                  onSort={onSort}
                  className="ps-4"
                />
                <th scope="col" className={cn("w-[18%] ps-3 font-normal", hiddenWide)}>
                  Expected
                </th>
                <th scope="col" className={cn("w-[24%] ps-3 font-normal", hidden)}>
                  Output
                </th>
                <SortHeader
                  label="Score"
                  sortKey="score"
                  sort={sort}
                  onSort={onSort}
                  className="w-28 ps-3 @max-[30rem]:w-16"
                />
                <SortHeader
                  label="Latency"
                  sortKey="latency"
                  sort={sort}
                  onSort={onSort}
                  className={cn("w-20 ps-3", hiddenNarrow)}
                />
                <th scope="col" className="w-[5.5rem] ps-3 pe-4 font-normal">
                  Result
                </th>
              </tr>
            </thead>
            <tbody ref={bodyRef} onKeyDown={onBodyKeyDown}>
              {loading
                ? Array.from({ length: 5 }, (_, i) => (
                    <tr key={i} className="h-10 shadow-[inset_0_-1px_0_var(--chatcn-border)]">
                      <td className="ps-4">
                        <span
                          className="bg-chatcn-fill rounded-chatcn-xs block h-3"
                          style={{ width: `${70 - i * 8}%` }}
                        />
                      </td>
                      <td className={cn("ps-3", hiddenWide)}>
                        <span className="bg-chatcn-fill rounded-chatcn-xs block h-3 w-3/4" />
                      </td>
                      <td className={cn("ps-3", hidden)}>
                        <span className="bg-chatcn-fill rounded-chatcn-xs block h-3 w-4/5" />
                      </td>
                      <td className="ps-3">
                        <span className="bg-chatcn-fill rounded-chatcn-xs block h-3 w-8" />
                      </td>
                      <td className={cn("ps-3", hiddenNarrow)}>
                        <span className="bg-chatcn-fill rounded-chatcn-xs block h-3 w-10" />
                      </td>
                      <td className="ps-3 pe-4">
                        <span className="bg-chatcn-fill rounded-chatcn-xs block h-5 w-11" />
                      </td>
                    </tr>
                  ))
                : null}
              {!loading && rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="chatcn-text-13 text-chatcn-fg-subtle px-4 py-8 text-center"
                  >
                    {filter === "passed" ? "No passed cases yet." : "No failed cases."}{" "}
                    <button
                      type="button"
                      onClick={() => setFilter("all")}
                      className="chatcn-focus rounded-chatcn-xs text-chatcn-fg underline underline-offset-2"
                    >
                      Show all
                    </button>
                  </td>
                </tr>
              ) : null}
              {loading
                ? null
                : rows.map(({ c, i }) => {
                    const open = expanded.includes(c.id)
                    const detailsId = `${baseId}-${c.id}`
                    return (
                      <React.Fragment key={c.id}>
                        <tr
                          data-slot="eval-results-case"
                          data-eval-status={c.status}
                          data-open={open ? "" : undefined}
                          className={cn(
                            "group/case relative h-10 align-middle",
                            "hover:bg-chatcn-fill-hover ease-chatcn-standard transition-colors duration-150",
                            !open && "shadow-[inset_0_-1px_0_var(--chatcn-border)]",
                          )}
                        >
                          <td className="ps-2">
                            <button
                              type="button"
                              data-slot="eval-results-toggle"
                              aria-expanded={open}
                              aria-controls={open ? detailsId : undefined}
                              onClick={() => toggle(c.id)}
                              className={cn(
                                "rounded-chatcn-sm flex h-8 w-full min-w-0 items-center gap-1.5 ps-1 text-start outline-none",
                                "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
                                // The whole row is the hit area; the button stays the one focus stop.
                                "after:absolute after:inset-0 after:content-['']",
                              )}
                            >
                              <ChevronRightIcon
                                aria-hidden="true"
                                className={cn(
                                  "text-chatcn-fg-subtle size-3.5 shrink-0 rtl:-scale-x-100",
                                  "ease-chatcn-out transition-transform duration-150 motion-reduce:transition-none",
                                  open && "rotate-90 rtl:-rotate-90",
                                )}
                              />
                              <span className="chatcn-text-12 text-chatcn-fg-subtle w-6 shrink-0 tabular-nums">
                                {i + 1}
                              </span>
                              <span
                                dir="auto"
                                className="text-chatcn-fg min-w-0 flex-1 truncate text-start"
                              >
                                {c.input}
                              </span>
                            </button>
                          </td>
                          <td
                            dir="auto"
                            className={cn(
                              "text-chatcn-fg-muted truncate ps-3 text-start",
                              hiddenWide,
                            )}
                          >
                            {c.expected ?? <span className="text-chatcn-fg-subtle">-</span>}
                          </td>
                          <td dir="auto" className={cn("truncate ps-3 text-start", hidden)}>
                            {c.status === "error" ? (
                              <span className="text-chatcn-red">
                                {c.errorText ?? "Failed to run"}
                              </span>
                            ) : c.output !== undefined ? (
                              <span className="text-chatcn-fg">{c.output}</span>
                            ) : c.status === "running" ? (
                              <span className="text-chatcn-fg-subtle">Generating…</span>
                            ) : (
                              <span className="text-chatcn-fg-subtle">-</span>
                            )}
                          </td>
                          <td className="ps-3">
                            <ScoreCell score={c.score} threshold={threshold} />
                          </td>
                          <td
                            className={cn("text-chatcn-fg-muted ps-3 tabular-nums", hiddenNarrow)}
                          >
                            {c.latencyMs !== undefined ? (
                              <span dir="ltr">{formatDuration(c.latencyMs)}</span>
                            ) : (
                              <span className="text-chatcn-fg-subtle">-</span>
                            )}
                          </td>
                          <td className="ps-3 pe-4">
                            <ResultBadge status={c.status} />
                          </td>
                        </tr>
                        {open ? (
                          <tr
                            id={detailsId}
                            data-slot="eval-results-details"
                            className="shadow-[inset_0_-1px_0_var(--chatcn-border)]"
                          >
                            <td colSpan={6} className="p-0">
                              <CaseDetails item={c} threshold={threshold} />
                            </td>
                          </tr>
                        ) : null}
                      </React.Fragment>
                    )
                  })}
            </tbody>
          </table>
        </div>
      )}

      <span aria-live="polite" className="sr-only">
        {!running && !loading && cases.length > 0
          ? `${counts.passed} passed, ${counts.failed} failed`
          : ""}
      </span>
    </div>
  )
}

export type {
  EvalBaseline,
  EvalCase,
  EvalCaseStatus,
  EvalFilter,
  EvalMetrics,
  EvalResultsProps,
  EvalSort,
  EvalSortKey,
}
export { EvalResults }
