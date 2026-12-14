"use client"

import * as React from "react"
import { ArrowDownRightIcon, ArrowUpRightIcon, MinusIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type StatValueFormat = "number" | "compact" | "percent" | "currency"

interface StatDelta {
  /** Signed change. `0.124` with `format="percent"` reads +12.4%. */
  value: number
  format?: StatValueFormat
  /** The period it compares against: "vs last week". */
  label?: string
}

interface StatTarget {
  /** The goal or limit the value is measured against, in the value's own units. */
  value: number
  /** What the target is: "monthly budget". Defaults to "target". */
  label?: string
}

interface StatCardProps extends Omit<React.ComponentProps<"div">, "children"> {
  label: React.ReactNode
  /** The figure. Numbers are formatted with `format`; strings render as is. */
  value?: number | string | null
  format?: StatValueFormat
  /** Unit after the value, joined with a non-breaking space. */
  unit?: string
  currency?: string
  locale?: string
  delta?: StatDelta
  /** Which direction is good news. Picks the delta tone. Defaults to `up`. */
  goodDirection?: "up" | "down" | "neutral"
  /** Recent values, oldest first. Drawn as a sparkline; the last point is the current value. */
  trend?: number[]
  /** How the trend draws: a gradient line, or one rounded bar per period. Defaults to `line`. */
  trendStyle?: "line" | "bars"
  /** Show progress toward a goal or limit under the value. Needs a numeric `value`. */
  target?: number | StatTarget
  /** One quiet line under the value. */
  hint?: React.ReactNode
  loading?: boolean
  streaming?: boolean
  size?: "default" | "lg"
  variant?: "card" | "plain"
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "
const SPARK = "var(--chatcn-chart-1)"

function formatValue(
  value: number,
  format: StatValueFormat = "number",
  { currency = "USD", locale = "en-US", signed = false } = {},
) {
  const options: Intl.NumberFormatOptions =
    format === "currency"
      ? { style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }
      : format === "percent"
        ? { style: "percent", maximumFractionDigits: 1 }
        : format === "compact"
          ? { notation: "compact", maximumFractionDigits: 1 }
          : { maximumFractionDigits: 2 }
  return new Intl.NumberFormat(locale, {
    ...options,
    ...(signed ? { signDisplay: "exceptZero" } : {}),
  }).format(value)
}

/** A color mixed toward the card, for the quiet bars in a bar sparkline. */
function tint(color: string, amount: string) {
  return `color-mix(in oklab, ${color} ${amount}, var(--chatcn-card))`
}

/** A monotone cubic through the points: it bends between them but never overshoots a value. */
function smoothPath(points: [number, number][]) {
  const n = points.length
  const start = `M${points[0]?.[0]},${points[0]?.[1]}`
  if (n < 3)
    return (
      start +
      points
        .slice(1)
        .map(([x, y]) => `L${x},${y}`)
        .join("")
    )
  const sign = (v: number) => (v < 0 ? -1 : 1)
  const slope = (i: number) => {
    const [x0, y0] = points[i] as [number, number]
    const [x1, y1] = points[i + 1] as [number, number]
    return (y1 - y0) / (x1 - x0 || 1)
  }
  const t: number[] = new Array(n).fill(0)
  for (let i = 1; i < n - 1; i++) {
    const s0 = slope(i - 1)
    const s1 = slope(i)
    t[i] =
      (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs((s0 + s1) / 2)) ||
      0
  }
  t[0] = slope(0)
  t[n - 1] = slope(n - 2)
  let d = start
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i] as [number, number]
    const [x1, y1] = points[i + 1] as [number, number]
    const dx = (x1 - x0) / 3
    d += `C${x0 + dx},${y0 + (t[i] as number) * dx} ${x1 - dx},${y1 - (t[i + 1] as number) * dx} ${x1},${y1}`
  }
  return d
}

const statCss = `
:root { --stat-spark-rest: 38% }
.dark { --stat-spark-rest: 56% }
@keyframes chatcn-stat-draw { from { clip-path: inset(0 100% 0 0) } to { clip-path: inset(0 0 0 0) } }
@keyframes chatcn-stat-rise { from { clip-path: inset(100% 0 0 0) } to { clip-path: inset(0 0 0 0) } }
@keyframes chatcn-stat-fade { from { opacity: 0 } to { opacity: 1 } }
[data-slot=sparkline] [data-enter=draw], [data-slot=stat-card-progress] [data-enter=draw] { animation: chatcn-stat-draw 640ms var(--chatcn-ease-out) both }
[data-slot=sparkline] [data-enter=fade] { animation: chatcn-stat-fade 240ms var(--chatcn-ease-out) 480ms both }
[data-slot=spark-bars] [data-enter=rise] { animation: chatcn-stat-rise 360ms var(--chatcn-ease-out) both }
@media (prefers-reduced-motion: reduce) {
  [data-slot=sparkline] [data-enter], [data-slot=spark-bars] [data-enter], [data-slot=stat-card-progress] [data-enter] { animation: none }
}
`

function StatStyle() {
  return (
    <style href="chatcn-stat-card" precedence="default">
      {statCss}
    </style>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Sparkline
 * -----------------------------------------------------------------------------------------------*/

interface SparklineProps extends Omit<React.ComponentProps<"svg">, "values"> {
  values: number[]
  /** Draw a gradient wash under the line, fading to the baseline. */
  area?: boolean
  /** Line color. Defaults to the first chart color. */
  color?: string
  /**
   * `smooth` bends through the points without overshooting them. Defaults to `linear`, the
   * straight segments a standalone sparkline has always drawn; `StatCard` asks for `smooth`.
   */
  curve?: "smooth" | "linear"
}

/**
 * A 1.75 px line with a gradient wash and the latest point ringed by a soft halo. It scales to its
 * box without stretching strokes or the end dot.
 */
function Sparkline({
  values,
  area = true,
  color = SPARK,
  curve = "linear",
  className,
  ...props
}: SparklineProps) {
  const id = React.useId()
  const points = values.filter((v) => Number.isFinite(v))
  if (points.length < 2) {
    return <svg aria-hidden="true" className={cn("h-8 w-24", className)} {...props} />
  }
  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min || 1
  // 100 x 32 box with air so the end dot and its halo are never clipped.
  const xy = points.map(
    (v, i) =>
      [(i / (points.length - 1)) * 94 + 3, 28 - ((v - min) / span) * 24] as [number, number],
  )
  const d =
    curve === "smooth"
      ? smoothPath(xy)
      : xy.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x},${y}`).join("")
  const [lx, ly] = xy[xy.length - 1] as [number, number]
  const [fx] = xy[0] as [number, number]
  const dot = `M${lx},${ly}h0`
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      data-slot="sparkline"
      className={cn("h-8 w-24 overflow-visible", className)}
      {...props}
    >
      <defs>
        <linearGradient id={`${id}-wash`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <g data-enter="draw">
        {area ? (
          <path
            data-slot="sparkline-area"
            d={`${d}L${lx},32L${fx},32Z`}
            fill={`url(#${id}-wash)`}
          />
        ) : null}
        <path
          d={d}
          fill="none"
          stroke={color}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </g>
      {/* Non-scaling dots: zero-length round-capped lines keep their shape in a stretched box. */}
      <g data-enter="fade" data-slot="sparkline-end">
        <path
          d={dot}
          stroke={color}
          strokeOpacity="0.2"
          strokeWidth="13"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={dot}
          stroke="var(--chatcn-card)"
          strokeWidth="8"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={dot}
          stroke={color}
          strokeWidth="5"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </g>
    </svg>
  )
}

interface SparkBarsProps extends React.ComponentProps<"div"> {
  values: number[]
  /** Bar color. The latest bar takes it at full strength; earlier bars sit as a tint. */
  color?: string
}

/** One rounded bar per period, the latest in full color. Reads counts better than a line. */
function SparkBars({ values, color = SPARK, className, ...props }: SparkBarsProps) {
  const points = values.filter((v) => Number.isFinite(v))
  const max = Math.max(...points.map((v) => Math.abs(v)), 0) || 1
  return (
    <div
      aria-hidden="true"
      data-slot="spark-bars"
      className={cn("flex h-8 w-24 items-end gap-[2px]", className)}
      {...props}
    >
      <StatStyle />
      {points.map((v, i) => {
        const last = i === points.length - 1
        return (
          <span
            key={i}
            data-enter="rise"
            data-last={last ? "" : undefined}
            className="min-w-px flex-1 rounded-[2px]"
            style={{
              // A floor of 8 percent keeps a zero visible as a sliver instead of a hole.
              height: `${Math.max(8, (Math.abs(v) / max) * 100)}%`,
              background: last ? color : tint(color, "var(--stat-spark-rest, 38%)"),
              animationDelay: `${i * 24}ms`,
            }}
          />
        )
      })}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * StatCard
 * -----------------------------------------------------------------------------------------------*/

function StatCard({
  label,
  value,
  format = "number",
  unit,
  currency,
  locale,
  delta,
  goodDirection = "up",
  trend,
  trendStyle = "line",
  target,
  hint,
  loading = false,
  streaming = false,
  size = "default",
  variant = "card",
  className,
  ...props
}: StatCardProps) {
  const hasValue = value !== undefined && value !== null && value !== ""
  const shown =
    typeof value === "number"
      ? formatValue(value, format, { currency, locale })
      : String(value ?? "")
  const pending = loading || (!hasValue && streaming)

  let tone: "good" | "bad" | "neutral" = "neutral"
  let DeltaIcon = MinusIcon
  let deltaWord = "No change"
  if (delta && delta.value !== 0) {
    const up = delta.value > 0
    DeltaIcon = up ? ArrowUpRightIcon : ArrowDownRightIcon
    deltaWord = up ? "Up" : "Down"
    // Green for good news, red for bad; the arrow and the screen reader word carry it without color.
    if (goodDirection !== "neutral") tone = (goodDirection === "up") === up ? "good" : "bad"
  }
  const deltaText = delta
    ? formatValue(delta.value, delta.format ?? "percent", { currency, locale, signed: true })
    : ""

  const trendLabel =
    trend && trend.length > 1
      ? `Trend over ${trend.length} periods, from ${formatValue(trend[0] as number, format, { currency, locale })} to ${formatValue(trend[trend.length - 1] as number, format, { currency, locale })}.`
      : undefined

  const goal = typeof target === "number" ? { value: target } : target
  const progress =
    goal && typeof value === "number" && goal.value > 0 ? value / goal.value : undefined

  return (
    <div
      data-slot="stat-card"
      aria-busy={pending || undefined}
      className={cn(
        "chatcn-text-14 text-chatcn-fg flex min-w-0 flex-col gap-1",
        variant === "card" && "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm p-4",
        className,
      )}
      {...props}
    >
      <StatStyle />
      <div className="chatcn-text-13 text-chatcn-fg-subtle flex min-w-0 items-center gap-2">
        <span className="truncate">{label}</span>
      </div>
      {/* Value and sparkline share a row; the delta gets the full width under them. */}
      <div className="flex min-w-0 items-end justify-between gap-3">
        {pending ? (
          <span
            aria-hidden="true"
            className={cn(
              "bg-chatcn-fill rounded-chatcn-xs block",
              // Bars sit in the figure's own line box (44 / 32 px), so the card keeps its height when data lands.
              size === "lg" ? "my-1.5 h-8 w-28" : "my-1 h-6 w-20",
            )}
          />
        ) : (
          <span
            data-slot="stat-card-value"
            className={cn(
              // The figure wins the row and never truncates: the sparkline gives up its width first.
              "text-chatcn-fg shrink-0 font-semibold tracking-tight whitespace-nowrap tabular-nums",
              size === "lg" ? "chatcn-text-40" : "chatcn-text-24",
            )}
          >
            {hasValue ? shown : "-"}
            {unit && hasValue ? (
              <span className="chatcn-text-14 text-chatcn-fg-subtle ms-0.5 font-normal tracking-normal">
                {NBSP}
                {unit}
              </span>
            ) : null}
          </span>
        )}
        {trend && trend.length > 1 ? (
          <>
            {trendStyle === "bars" ? (
              <SparkBars
                values={trend}
                className={cn(
                  "mb-1 min-w-6 flex-1",
                  size === "lg" ? "h-10 max-w-32" : "h-7 max-w-24",
                )}
              />
            ) : (
              <Sparkline
                values={trend}
                curve="smooth"
                className={cn(
                  "mb-1.5 min-w-6 flex-1",
                  size === "lg" ? "h-10 max-w-32" : "h-7 max-w-24",
                )}
              />
            )}
            <span className="sr-only">{trendLabel}</span>
          </>
        ) : null}
      </div>
      {goal && progress !== undefined && !pending ? (
        <StatProgress
          progress={progress}
          goal={goal}
          goodDirection={goodDirection}
          format={(v) => formatValue(v, format, { currency, locale })}
          unit={unit}
        />
      ) : goal && pending ? (
        <span
          aria-hidden="true"
          className="bg-chatcn-fill my-1.5 block h-1.5 w-full rounded-full"
        />
      ) : null}
      {delta ? (
        <span className="chatcn-text-13 mt-0.5 flex min-w-0 items-center gap-1.5 tabular-nums">
          <span
            data-slot="stat-card-delta"
            data-tone={tone}
            className={cn(
              "chatcn-text-12 inline-flex h-5 shrink-0 items-center gap-0.5 rounded-full ps-1 pe-1.5 font-medium",
              tone === "good" && "bg-chatcn-green-bg text-chatcn-green",
              tone === "bad" && "bg-chatcn-red-bg text-chatcn-red",
              tone === "neutral" && "bg-chatcn-fill text-chatcn-fg-muted",
            )}
          >
            <DeltaIcon aria-hidden="true" className="size-3 shrink-0" />
            <span className="sr-only">{deltaWord}</span>
            {/* Signed figures keep their sign in front in right-to-left pages too. */}
            <span dir="ltr">{deltaText}</span>
          </span>
          {delta.label ? (
            <span className="text-chatcn-fg-subtle chatcn-text-12 truncate">{delta.label}</span>
          ) : null}
        </span>
      ) : pending ? (
        <span aria-hidden="true" className="bg-chatcn-fill rounded-chatcn-xs my-1 block h-3 w-24" />
      ) : null}
      {hint ? <p className="chatcn-text-12 text-chatcn-fg-subtle text-pretty">{hint}</p> : null}
    </div>
  )
}

/**
 * Progress toward a target: a pill track filled to the share reached. Past the target the track
 * rescales so the target becomes a tick, and the fill turns green or red by `goodDirection`.
 */
function StatProgress({
  progress,
  goal,
  goodDirection,
  format,
  unit,
}: {
  progress: number
  goal: StatTarget
  goodDirection: "up" | "down" | "neutral"
  format: (v: number) => string
  unit?: string
}) {
  const over = progress > 1
  const fill = over ? 1 : Math.max(0, progress)
  const tick = over ? 1 / progress : null
  const tone =
    !over || goodDirection === "neutral" ? "neutral" : goodDirection === "up" ? "good" : "bad"
  const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 0 })
  const goalText = `${format(goal.value)}${unit ? `${NBSP}${unit}` : ""}`
  return (
    <div data-slot="stat-card-progress" data-tone={tone} className="mt-1 flex flex-col gap-1.5">
      {/* biome-ignore lint/a11y/useSemanticElements: a styled track with a target tick, which <meter> cannot draw */}
      <div
        role="meter"
        aria-label={`${percent.format(progress)} of ${goal.label ?? "target"}`}
        aria-valuemin={0}
        // Past the target the value runs over, so the maximum grows with it and stays valid.
        aria-valuemax={Math.max(goal.value, Math.round(progress * goal.value * 100) / 100)}
        aria-valuenow={Math.round(progress * goal.value * 100) / 100}
        aria-valuetext={`${percent.format(progress)} of ${goalText} ${goal.label ?? "target"}`}
        className="bg-chatcn-fill relative h-1.5 w-full overflow-visible rounded-full"
      >
        <span
          data-enter="draw"
          className={cn(
            "absolute inset-y-0 start-0 rounded-full",
            tone === "good" && "bg-chatcn-green",
            tone === "bad" && "bg-chatcn-red",
            tone === "neutral" && "bg-chatcn-chart-1",
          )}
          style={{ width: `${fill * 100}%` }}
        />
        {tick !== null ? (
          <span
            aria-hidden="true"
            data-slot="stat-card-target"
            className="bg-chatcn-fg absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full rtl:translate-x-1/2"
            style={{ insetInlineStart: `${tick * 100}%` }}
          />
        ) : null}
      </div>
      <span className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-baseline gap-1 tabular-nums">
        <span
          className={cn(
            "font-medium",
            tone === "good" && "text-chatcn-green",
            tone === "bad" && "text-chatcn-red",
            tone === "neutral" && "text-chatcn-fg-muted",
          )}
        >
          {percent.format(progress)}
        </span>
        <span className="truncate">
          of {goalText} {goal.label ?? "target"}
        </span>
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Group: a row of stats split by hairlines instead of nested cards.
 * -----------------------------------------------------------------------------------------------*/

function StatCardGroup({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of figures, not form controls
    <div
      data-slot="stat-card-group"
      role="group"
      className={cn(
        "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex min-w-0 flex-wrap overflow-hidden",
        // Hairlines between cells, however they wrap: every cell draws its start and top edge and
        // pulls back 1 px, so the outer edges fall outside the clip.
        "[&>[data-slot=stat-card]]:-ms-px [&>[data-slot=stat-card]]:-mt-px [&>[data-slot=stat-card]]:flex-[1_1_11rem]",
        "[&>[data-slot=stat-card]]:border-chatcn-border [&>[data-slot=stat-card]]:border-s [&>[data-slot=stat-card]]:border-t",
        "[&>[data-slot=stat-card]]:rounded-none [&>[data-slot=stat-card]]:shadow-none",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

export type {
  SparkBarsProps,
  SparklineProps,
  StatCardProps,
  StatDelta,
  StatTarget,
  StatValueFormat,
}
export { SparkBars, Sparkline, StatCard, StatCardGroup }
