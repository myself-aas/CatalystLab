"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import {
  ArrowDownRightIcon,
  ArrowUpRightIcon,
  ChartAreaIcon,
  ChartBarIcon,
  ChartColumnIcon,
  ChartLineIcon,
  MinusIcon,
  TableIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ChartType = "bar" | "line" | "area" | "proportion"
type ChartValueFormat = "number" | "compact" | "percent" | "currency"
type ChartDatum = Record<string, string | number | null | undefined>

interface ChartSeries {
  /** Field in each datum that holds this series' value. */
  key: string
  /** Name shown in the legend, tooltip and table. Defaults to a readable `key`. */
  label?: string
}

/** The one number the chart is about, drawn large above the plot. */
interface ChartHeadline {
  /** The figure. Numbers format like the chart's values, with the unit set small after them. */
  value: number | string
  /** Signed change. `0.124` reads +12.4% with the default `deltaFormat`. */
  delta?: number
  /** Format of `delta`. Defaults to `percent`. */
  deltaFormat?: ChartValueFormat
  /** The period it compares against: "vs last week". */
  label?: string
  /** Which direction is good news. Picks the delta tone. Defaults to `up`. */
  goodDirection?: "up" | "down" | "neutral"
}

interface ChartProps extends Omit<React.ComponentProps<"figure">, "title"> {
  type?: ChartType
  /** One object per category or point. Partial arrays render as they stream. */
  data?: ChartDatum[]
  /** Field that holds the category or x value. Defaults to `label`. */
  xKey?: string
  /** Value fields. Defaults to `["value"]`. At most six series are encoded. */
  series?: Array<string | ChartSeries>
  title?: React.ReactNode
  description?: React.ReactNode
  /** A big number with a delta chip above the plot. */
  headline?: ChartHeadline
  /** `horizontal` bars suit long category names and rankings. */
  layout?: "vertical" | "horizontal"
  /** Stack bar series instead of grouping them. */
  stacked?: boolean
  /** Line and area shape. `smooth` is a monotone curve that never overshoots a value. */
  curve?: "smooth" | "linear"
  /** How `type="proportion"` draws: one segmented bar, or a donut with the total in its center. */
  proportionStyle?: "bar" | "donut"
  /** Plot height in px. The frame holds it from the first paint, so nothing shifts. */
  height?: number
  valueFormat?: ChartValueFormat
  /** Unit after each value, joined with a non-breaking space: `ms`, `MB`. */
  unit?: string
  /** ISO currency for `valueFormat="currency"`. Defaults to USD. */
  currency?: string
  /** Custom value formatter. Wins over `valueFormat` and `unit`. */
  format?: (value: number) => string
  locale?: string
  /** Fixed value domain. Pass one while streaming so the axis never rescales under the reader. */
  domain?: [number, number]
  /** Slots to reserve while points stream in, so earlier points never move. */
  expectedCount?: number
  /** Direct value labels. `auto` labels when every label fits. */
  valueLabels?: "auto" | "all" | "none"
  /** Category to emphasize. It keeps its full color while the rest step back. */
  highlight?: string
  /** One sentence for screen readers. Generated from the data when omitted. */
  summary?: string
  /** Nothing to draw yet: a static skeleton at the final size. */
  loading?: boolean
  /** More points may arrive. New marks reveal once, old ones stay put. */
  streaming?: boolean
  /** Rendering failed. The table stays available when there is data. */
  error?: React.ReactNode
  /** Shown when the data is empty and nothing is streaming. */
  empty?: React.ReactNode
  /** Source line under the plot. */
  footer?: React.ReactNode
  variant?: "card" | "plain"
  view?: "chart" | "table"
  defaultView?: "chart" | "table"
  onViewChange?: (view: "chart" | "table") => void
}

/* -------------------------------------------------------------------------------------------------
 * Encodings
 *
 * Series take the categorical chart palette (`--chatcn-chart-1` to `-6`): hues picked to stay
 * distinct for the common color blindness types. Lines also keep distinct dash patterns and end
 * markers, and every chart has a legend and a data table, so no series depends on hue alone.
 *
 * Marks sit as quiet tints of their color and take the full color when pointed at or highlighted,
 * so one chart never shouts everywhere at once.
 * -----------------------------------------------------------------------------------------------*/

const COLORS = [1, 2, 3, 4, 5, 6].map((n) => `var(--chatcn-chart-${n})`)

type Marker = "circle" | "square" | "diamond" | "triangle"

const STROKES: { color: string; dash?: string; marker: Marker }[] = [
  { color: "var(--chatcn-chart-1)", marker: "circle" },
  { color: "var(--chatcn-chart-2)", marker: "square" },
  { color: "var(--chatcn-chart-3)", dash: "6 4", marker: "diamond" },
  { color: "var(--chatcn-chart-4)", dash: "1.5 4", marker: "triangle" },
  { color: "var(--chatcn-chart-5)", marker: "circle" },
  { color: "var(--chatcn-chart-6)", dash: "6 4", marker: "square" },
]

/**
 * Resting strength of a filled mark, and its strength while another mark is pointed at. The
 * percentages live in CSS variables so dark mode can keep tints from turning muddy.
 */
const REST = 0.62
const DIM = 0.3

const MAX_SERIES = 6
const NBSP = " "
const AXIS_SIZE = 11
const AXIS_FONT = `${AXIS_SIZE}px Geist, ui-sans-serif, system-ui, sans-serif`

function colorOf(index: number) {
  return COLORS[index % COLORS.length] as string
}

/** A color mixed toward the card: `tint(c, 0.4)` is the color at 40 percent. */
function tint(color: string, amount: number) {
  if (amount >= 1) return color
  const pct =
    amount === REST
      ? "var(--chart-rest, 62%)"
      : amount === DIM
        ? "var(--chart-dim, 30%)"
        : `${Math.round(Math.max(0, amount) * 100)}%`
  return `color-mix(in oklab, ${color} ${pct}, var(--chatcn-card))`
}

/** Full color when emphasized, stepped back while something else is, quiet at rest. */
function strength(emphasized: boolean, anyEmphasis: boolean) {
  return anyEmphasis ? (emphasized ? 1 : DIM) : REST
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

function humanize(key: string) {
  const words = key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase()
}

function normalizeSeries(series: ChartProps["series"]): Required<ChartSeries>[] {
  const list = series && series.length > 0 ? series : ["value"]
  return list
    .slice(0, MAX_SERIES)
    .map((s) =>
      typeof s === "string"
        ? { key: s, label: humanize(s) }
        : { key: s.key, label: s.label ?? humanize(s.key) },
    )
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function numberOptions(valueFormat: ChartValueFormat, currency: string): Intl.NumberFormatOptions {
  return valueFormat === "currency"
    ? { style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }
    : valueFormat === "percent"
      ? { style: "percent", maximumFractionDigits: 1 }
      : valueFormat === "compact"
        ? { notation: "compact", maximumFractionDigits: 1 }
        : { maximumFractionDigits: 2 }
}

function makeFormatter({
  format,
  valueFormat = "number",
  unit,
  currency = "USD",
  locale = "en-US",
}: Pick<ChartProps, "format" | "valueFormat" | "unit" | "currency" | "locale">) {
  if (format) return { full: format, tick: format, bare: format, unit: undefined }
  const options = numberOptions(valueFormat === "compact" ? "number" : valueFormat, currency)
  const full = new Intl.NumberFormat(locale, options)
  const compact = new Intl.NumberFormat(locale, {
    ...options,
    notation: "compact",
    maximumFractionDigits: 1,
  })
  const suffix = unit ? `${NBSP}${unit}` : ""
  const useCompact = valueFormat === "compact"
  const bare = (v: number) => (useCompact ? compact : full).format(v)
  return {
    full: (v: number) => `${bare(v)}${suffix}`,
    // Ticks compact from 1,000 up so the gutter stays narrow.
    tick: (v: number) => `${(Math.abs(v) >= 1000 ? compact : full).format(v)}${suffix}`,
    /** The figure without its unit, for the headline that sets the unit apart. */
    bare,
    unit,
  }
}

type Formatter = ReturnType<typeof makeFormatter>

/** Round numbers for an axis: steps of 1, 2, 2.5 or 5 times a power of ten. */
function niceTicks(min: number, max: number, count = 4) {
  if (min === max) max = min + 1
  const span = max - min
  const raw = span / count
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw) ?? 10) * power
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toFixed(10)))
  return { ticks, lo, hi }
}

let measureCtx: CanvasRenderingContext2D | null | undefined
/** Text width for label fitting. Falls back to an average glyph width outside the browser. */
function textWidth(text: string, font = AXIS_FONT) {
  if (measureCtx === undefined) {
    measureCtx =
      typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d")
  }
  if (!measureCtx) return text.length * 6.1
  measureCtx.font = font
  return measureCtx.measureText(text).width
}

function truncate(text: string, max: number) {
  if (textWidth(text) <= max) return text
  let t = text
  while (t.length > 1 && textWidth(`${t}…`) > max) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

/**
 * A rectangle with a radius per corner, `[topLeft, topRight, bottomRight, bottomLeft]`. Radii
 * clamp to half the shorter side, so a narrow bar becomes a pill and a tiny one never inverts.
 */
function rectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  radii: [number, number, number, number],
) {
  if (w <= 0 || h <= 0) return ""
  const max = Math.min(w, h) / 2
  const [tl, tr, br, bl] = radii.map((r) => Math.max(0, Math.min(r, max))) as [
    number,
    number,
    number,
    number,
  ]
  return [
    `M${x + tl},${y}`,
    `H${x + w - tr}`,
    tr ? `A${tr},${tr} 0 0 1 ${x + w},${y + tr}` : "",
    `V${y + h - br}`,
    br ? `A${br},${br} 0 0 1 ${x + w - br},${y + h}` : "",
    `H${x + bl}`,
    bl ? `A${bl},${bl} 0 0 1 ${x},${y + h - bl}` : "",
    `V${y + tl}`,
    tl ? `A${tl},${tl} 0 0 1 ${x + tl},${y}` : "",
    "Z",
  ].join("")
}

const CAP = 4

/** Radii for a bar: a 4 px cap at the data end (a pill when narrow), square at the baseline. */
function capRadii(end: "top" | "bottom" | "right" | "left", r = CAP, base = 0) {
  switch (end) {
    case "top":
      return [r, r, base, base] as [number, number, number, number]
    case "bottom":
      return [base, base, r, r] as [number, number, number, number]
    case "right":
      return [base, r, r, base] as [number, number, number, number]
    case "left":
      return [r, base, base, r] as [number, number, number, number]
  }
}

type Point = [number, number]

/**
 * A line through the points. `smooth` is a monotone cubic (the same family as d3's monotoneX):
 * it bends between points but never overshoots a value, so peaks and troughs stay true.
 */
function curvePath(points: Point[], smooth: boolean) {
  const n = points.length
  if (n === 0) return ""
  const move = `M${points[0]?.[0]},${points[0]?.[1]}`
  if (!smooth || n < 3)
    return (
      move +
      points
        .slice(1)
        .map(([x, y]) => `L${x},${y}`)
        .join("")
    )
  const sign = (v: number) => (v < 0 ? -1 : 1)
  const slopes: number[] = []
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i] as Point
    const [x1, y1] = points[i + 1] as Point
    slopes.push((y1 - y0) / (x1 - x0 || 1))
  }
  const tangents: number[] = new Array(n).fill(0)
  for (let i = 1; i < n - 1; i++) {
    const h0 = (points[i] as Point)[0] - (points[i - 1] as Point)[0]
    const h1 = (points[i + 1] as Point)[0] - (points[i] as Point)[0]
    const s0 = slopes[i - 1] as number
    const s1 = slopes[i] as number
    const p = (s0 * h1 + s1 * h0) / (h0 + h1 || 1)
    tangents[i] =
      (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0
  }
  tangents[0] = (3 * (slopes[0] as number) - (tangents[1] as number)) / 2
  tangents[n - 1] = (3 * (slopes[n - 2] as number) - (tangents[n - 2] as number)) / 2
  // Keep the end tangents from overshooting too.
  if (sign(tangents[0] as number) !== sign(slopes[0] as number)) tangents[0] = 0
  if (sign(tangents[n - 1] as number) !== sign(slopes[n - 2] as number)) tangents[n - 1] = 0
  let d = move
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i] as Point
    const [x1, y1] = points[i + 1] as Point
    const dx = (x1 - x0) / 3
    d += `C${x0 + dx},${y0 + (tangents[i] as number) * dx} ${x1 - dx},${y1 - (tangents[i + 1] as number) * dx} ${x1},${y1}`
  }
  return d
}

function useWidth<T extends HTMLElement>() {
  const [node, setNode] = React.useState<T | null>(null)
  const [width, setWidth] = React.useState(0)
  React.useLayoutEffect(() => {
    if (!node) return
    setWidth(node.getBoundingClientRect().width)
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [node])
  return [setNode, width] as const
}

function deltaParts(
  value: number | undefined,
  goodDirection: "up" | "down" | "neutral" = "up",
): { tone: "good" | "bad" | "neutral"; word: string; Icon: typeof MinusIcon } {
  if (value === undefined || value === 0)
    return { tone: "neutral", word: "No change", Icon: MinusIcon }
  const up = value > 0
  const tone =
    goodDirection === "neutral" ? "neutral" : (goodDirection === "up") === up ? "good" : "bad"
  return { tone, word: up ? "Up" : "Down", Icon: up ? ArrowUpRightIcon : ArrowDownRightIcon }
}

/* -------------------------------------------------------------------------------------------------
 * Swatches and markers
 * -----------------------------------------------------------------------------------------------*/

/** Legend and tooltip key. Mirrors the mark: a rounded square for fills, a short stroke for lines. */
function SeriesKey({
  index,
  kind,
  amount = 1,
}: {
  index: number
  kind: "fill" | "line"
  /** Fill strength, so a legend key matches resting marks. */
  amount?: number
}) {
  if (kind === "line") {
    const stroke = STROKES[index % STROKES.length] as (typeof STROKES)[number]
    return (
      <svg aria-hidden="true" width="14" height="8" className="shrink-0 overflow-visible">
        <line
          x1="1"
          y1="4"
          x2="13"
          y2="4"
          stroke={stroke.color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={stroke.dash ? stroke.dash.replace("6 4", "4 3") : undefined}
        />
      </svg>
    )
  }
  return (
    <span
      aria-hidden="true"
      data-slot="chart-swatch"
      className="size-2 shrink-0 rounded-[2.5px]"
      style={{ background: tint(colorOf(index), amount) }}
    />
  )
}

function MarkerShape({
  marker,
  x,
  y,
  color,
  r = 3.5,
}: {
  marker: Marker
  x: number
  y: number
  color: string
  r?: number
}) {
  // Every marker wears a 2 px ring in the surface color so it stays legible where lines cross.
  const ring = { stroke: "var(--chatcn-card)", strokeWidth: 2, paintOrder: "stroke" as const }
  switch (marker) {
    case "square":
      return (
        <rect
          x={x - r * 0.85}
          y={y - r * 0.85}
          width={r * 1.7}
          height={r * 1.7}
          rx={1}
          fill={color}
          {...ring}
        />
      )
    case "diamond":
      return (
        <path
          d={`M${x},${y - r * 1.2}L${x + r * 1.2},${y}L${x},${y + r * 1.2}L${x - r * 1.2},${y}Z`}
          fill={color}
          strokeLinejoin="round"
          {...ring}
        />
      )
    case "triangle":
      return (
        <path
          d={`M${x},${y - r * 1.15}L${x + r * 1.15},${y + r * 0.85}L${x - r * 1.15},${y + r * 0.85}Z`}
          fill={color}
          strokeLinejoin="round"
          {...ring}
        />
      )
    default:
      return <circle cx={x} cy={y} r={r} fill={color} {...ring} />
  }
}

/* -------------------------------------------------------------------------------------------------
 * Motion: each mark reveals from its baseline with clip-path when it is inserted. CSS animations
 * run on insert only, so re-renders never replay them and streamed points reveal on their own.
 * -----------------------------------------------------------------------------------------------*/

const chartCss = `
:root { --chart-rest: 62%; --chart-dim: 30% }
.dark { --chart-rest: 92%; --chart-dim: 38% }
@keyframes chatcn-chart-rise { from { clip-path: inset(100% 0 0 0) } to { clip-path: inset(0 0 0 0) } }
@keyframes chatcn-chart-grow { from { clip-path: inset(0 100% 0 0) } to { clip-path: inset(0 0 0 0) } }
@keyframes chatcn-chart-fade { from { opacity: 0 } to { opacity: 1 } }
@keyframes chatcn-chart-sweep { from { stroke-dashoffset: 1 } to { stroke-dashoffset: 0 } }
[data-slot=chart-mark][data-enter=rise] { animation: chatcn-chart-rise 420ms var(--chatcn-ease-out) both }
[data-slot=chart-mark][data-enter=grow] { animation: chatcn-chart-grow 420ms var(--chatcn-ease-out) both }
[data-slot=chart-mark][data-enter=draw] { animation: chatcn-chart-grow 700ms var(--chatcn-ease-out) both }
[data-slot=chart-mark][data-enter=fade] { animation: chatcn-chart-fade 200ms var(--chatcn-ease-out) both }
[data-slot=chart-mark][data-enter=sweep] { animation: chatcn-chart-sweep 640ms var(--chatcn-ease-out) both }
[data-slot=chart-line] { transition: filter 200ms var(--chatcn-ease-out) }
:where(.dark) [data-slot=chart-plot][data-active] [data-slot=chart-line] {
  filter: drop-shadow(0 0 4px color-mix(in oklab, currentColor 55%, transparent))
}
[data-slot=chart-arc] { transition: transform 180ms var(--chatcn-ease-out), stroke 150ms var(--chatcn-ease-out) }
[data-slot=chart-arc][data-active] { transform: scale(1.045) }
@media (prefers-reduced-motion: reduce) {
  [data-slot=chart-mark][data-enter] { animation: chatcn-chart-fade 150ms linear both }
  [data-slot=chart-arc] { transition: stroke 150ms linear }
  [data-slot=chart-arc][data-active] { transform: none }
}
`

/** Stagger for marks that reveal together on first paint. Streamed marks reveal on their own. */
function stagger(index: number, streaming: boolean): React.CSSProperties | undefined {
  return streaming ? undefined : { animationDelay: `${Math.min(index * 32, 320)}ms` }
}

/* -------------------------------------------------------------------------------------------------
 * Tooltip: a card that floats beside the mark it describes and flips near the edges.
 * -----------------------------------------------------------------------------------------------*/

interface TooltipRow {
  index: number
  label: string
  value: string
}

function ChartTooltip({
  title,
  rows,
  total,
  kind,
  x,
  reach = 0,
  y,
  width,
  height,
  instant,
  stackWhenFlipped = false,
}: {
  title: string
  rows: TooltipRow[]
  /** A total row under a hairline, for stacks. */
  total?: string
  kind: "fill" | "line"
  /** Anchor in plot coordinates: the card sits `reach` past it on either side. */
  x: number
  reach?: number
  /** Vertical center the card tries to sit on. */
  y: number
  width: number
  height: number
  instant: boolean
  /**
   * Horizontal bars: when the card cannot sit past the tip, it moves under (or over) the row
   * instead of flipping back across the bar it describes. `reach` is then half the row height.
   */
  stackWhenFlipped?: boolean
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [size, setSize] = React.useState({ w: 140, h: 56 })
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    setSize((s) => (s.w === w && s.h === h ? s : { w, h }))
  })
  const gap = 12
  let flip = false
  let left: number
  let top: number
  if (stackWhenFlipped) {
    const fits = x + gap + size.w <= width
    left = fits ? x + gap : Math.max(0, Math.min(width - size.w, x - size.w / 2))
    top = fits
      ? y - size.h / 2
      : y + reach + 4 + size.h <= height
        ? y + reach + 4
        : y - reach - 4 - size.h
    flip = !fits
  } else {
    flip = x + reach + gap + size.w > width
    left = flip ? Math.max(0, x - reach - gap - size.w) : x + reach + gap
    top = Math.max(0, Math.min(Math.max(0, height - size.h), y - size.h / 2))
  }
  const single = rows.length === 1
  return (
    <div
      ref={ref}
      data-slot="chart-tooltip"
      data-side={flip ? "start" : "end"}
      aria-hidden="true"
      // Physical left: the plot is drawn left to right in every direction.
      style={{ transform: `translate(${left}px, ${top}px)` }}
      className={cn(
        "rounded-chatcn-md bg-chatcn-card shadow-chatcn-md pointer-events-none absolute top-0 left-0 z-10 flex min-w-32 flex-col gap-1 px-2.5 py-2",
        "dark:shadow-chatcn-border chatcn-text-12 tabular-nums",
        "transition-transform duration-100 ease-out motion-reduce:transition-none",
        !instant && "motion-safe:animate-[chatcn-tooltip-in_125ms_var(--chatcn-ease-out)]",
      )}
    >
      <p className="text-chatcn-fg-subtle whitespace-nowrap">{title}</p>
      {rows.map((row) => (
        <p key={row.index} className="flex items-center gap-2 whitespace-nowrap">
          <SeriesKey index={row.index} kind={kind} />
          {single ? null : <span className="text-chatcn-fg-muted flex-1">{row.label}</span>}
          <span
            dir="ltr"
            className={cn("text-chatcn-fg font-medium", single ? "chatcn-text-13" : "ms-auto ps-3")}
          >
            {row.value}
          </span>
        </p>
      ))}
      {total ? (
        <p className="border-chatcn-border mt-0.5 flex items-center gap-2 border-t pt-1 whitespace-nowrap">
          <span className="text-chatcn-fg-muted flex-1">Total</span>
          <span dir="ltr" className="text-chatcn-fg ms-auto ps-3 font-medium">
            {total}
          </span>
        </p>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Headline and delta chip
 * -----------------------------------------------------------------------------------------------*/

function DeltaChip({
  value,
  text,
  goodDirection,
  className,
}: {
  value?: number
  text: string
  goodDirection?: "up" | "down" | "neutral"
  className?: string
}) {
  const { tone, word, Icon } = deltaParts(value, goodDirection)
  return (
    <span
      data-slot="chart-delta"
      data-tone={tone}
      className={cn(
        "chatcn-text-12 inline-flex h-5 shrink-0 items-center gap-0.5 rounded-full ps-1 pe-1.5 font-medium tabular-nums",
        tone === "good" && "bg-chatcn-green-bg text-chatcn-green",
        tone === "bad" && "bg-chatcn-red-bg text-chatcn-red",
        tone === "neutral" && "bg-chatcn-fill text-chatcn-fg-muted",
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-3 shrink-0" />
      <span className="sr-only">{word}</span>
      {/* Signed figures keep their sign in front in right-to-left pages too. */}
      <span dir="ltr">{text}</span>
    </span>
  )
}

function Headline({
  headline,
  fmt,
  currency = "USD",
  locale = "en-US",
}: {
  headline: ChartHeadline
  fmt: Formatter
  currency?: string
  locale?: string
}) {
  const figure =
    typeof headline.value === "number" ? fmt.bare(headline.value) : String(headline.value)
  const deltaText =
    headline.delta === undefined
      ? ""
      : new Intl.NumberFormat(locale, {
          ...numberOptions(headline.deltaFormat ?? "percent", currency),
          signDisplay: "exceptZero",
        }).format(headline.delta)
  return (
    <div
      data-slot="chart-headline"
      className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1"
    >
      <span className="text-chatcn-fg chatcn-text-32 leading-none font-semibold tracking-tight whitespace-nowrap tabular-nums">
        {figure}
        {fmt.unit && typeof headline.value === "number" ? (
          <span className="chatcn-text-14 text-chatcn-fg-subtle ms-1 font-normal tracking-normal">
            {fmt.unit}
          </span>
        ) : null}
      </span>
      {headline.delta !== undefined ? (
        <DeltaChip value={headline.delta} text={deltaText} goodDirection={headline.goodDirection} />
      ) : null}
      {headline.label ? (
        <span className="chatcn-text-12 text-chatcn-fg-subtle">{headline.label}</span>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Table view (the text alternative, visible on demand)
 * -----------------------------------------------------------------------------------------------*/

function ChartTable({
  data,
  xKey,
  series,
  format,
  caption,
  hidden,
  id,
}: {
  data: ChartDatum[]
  xKey: string
  series: Required<ChartSeries>[]
  format: (v: number) => string
  caption: string
  hidden: boolean
  id?: string
}) {
  return (
    <div
      data-slot="chart-table"
      className={cn(hidden ? "sr-only" : "chatcn-scroll max-h-80 overflow-auto")}
      tabIndex={hidden ? undefined : 0}
    >
      <table id={id} className="chatcn-text-13 w-full border-collapse">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-chatcn-border border-b">
            <th
              scope="col"
              className="text-chatcn-fg-subtle chatcn-text-12 py-1.5 pe-3 text-start font-medium"
            >
              {humanize(xKey)}
            </th>
            {series.map((s) => (
              <th
                key={s.key}
                scope="col"
                className="text-chatcn-fg-subtle chatcn-text-12 py-1.5 ps-3 text-end font-medium"
              >
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((d, i) => (
            <tr key={i} className="border-chatcn-border/60 border-b last:border-b-0">
              <th scope="row" className="text-chatcn-fg py-1.5 pe-3 text-start font-normal">
                {String(d[xKey] ?? "")}
              </th>
              {series.map((s) => {
                const v = toNumber(d[s.key])
                return (
                  <td key={s.key} className="text-chatcn-fg py-1.5 ps-3 text-end tabular-nums">
                    {v === null ? <span className="text-chatcn-fg-subtle">-</span> : format(v)}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Proportion: the pie alternative. A segmented pill bar or a donut, plus labelled rows.
 * -----------------------------------------------------------------------------------------------*/

interface ProportionItem {
  label: string
  value: number
}

interface ProportionBarProps extends React.ComponentProps<"div"> {
  items: ProportionItem[]
  format?: (value: number) => string
  /** Bar thickness in px. */
  size?: number
  /** Hide the labelled rows under the bar. */
  hideLabels?: boolean
  streaming?: boolean
  highlight?: string
}

const percentFormat = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 0 })

/** Labelled rows shared by the bar and the donut. Pointing at a row lights its segment. */
function ProportionRows({
  items,
  total,
  format,
  active,
  emphasis,
  onActive,
  className,
}: {
  items: ProportionItem[]
  total: number
  format: (v: number) => string
  active: string | null
  emphasis: (label: string) => number
  onActive: (label: string | null) => void
  className?: string
}) {
  return (
    <ul
      data-slot="proportion-rows"
      className={cn(
        // A narrow list (a donut beside its rows) drops the raw values; the table keeps them.
        "@container grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-x-4 gap-y-0.5",
        className,
      )}
    >
      {items.map((it, i) => (
        <li
          key={it.label}
          data-active={active === it.label ? "" : undefined}
          onPointerEnter={() => onActive(it.label)}
          onPointerLeave={() => onActive(null)}
          className={cn(
            "chatcn-text-13 rounded-chatcn-sm -mx-1.5 flex min-w-0 items-center gap-2 px-1.5 py-1 transition-colors duration-150",
            active === it.label && "bg-chatcn-fill",
          )}
        >
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full transition-colors duration-150"
            style={{ background: tint(colorOf(i), Math.max(emphasis(it.label), 0.75)) }}
          />
          <span className="text-chatcn-fg-muted min-w-0 truncate">{it.label}</span>
          <span className="text-chatcn-fg ms-auto shrink-0 font-medium tabular-nums">
            {total > 0 ? percentFormat.format(Math.max(0, it.value) / total) : "-"}
          </span>
          <span className="text-chatcn-fg-subtle chatcn-text-12 hidden min-w-10 shrink-0 text-end tabular-nums @[15rem]:inline">
            {format(it.value)}
          </span>
        </li>
      ))}
    </ul>
  )
}

function ProportionBar({
  items,
  format = (v) => String(v),
  size = 12,
  hideLabels,
  streaming,
  highlight,
  className,
  ...props
}: ProportionBarProps) {
  const [active, setActive] = React.useState<string | null>(null)
  const positive = items.filter((it) => it.value > 0)
  const total = positive.reduce((n, it) => n + it.value, 0)
  const any =
    active !== null || (highlight !== undefined && items.some((i) => i.label === highlight))
  const emphasis = (label: string) => strength(label === active || label === highlight, any)
  return (
    <div data-slot="proportion-bar" className={cn("flex flex-col gap-3", className)} {...props}>
      <style href="chatcn-chart" precedence="default">
        {chartCss}
      </style>
      <div className="flex w-full gap-[3px]" style={{ height: size }}>
        {total === 0 ? (
          <div className="bg-chatcn-fill h-full flex-1 rounded-full" />
        ) : (
          positive.map((it, i) => (
            <div
              key={it.label}
              aria-hidden="true"
              data-slot="chart-mark"
              data-enter={streaming ? "fade" : "grow"}
              data-active={active === it.label ? "" : undefined}
              onPointerEnter={() => setActive(it.label)}
              onPointerLeave={() => setActive(null)}
              className="h-full min-w-1 shrink-0 rounded-full transition-colors duration-150"
              style={{
                flexBasis: `calc(${(it.value / total) * 100}% - 3px)`,
                flexGrow: 1,
                background: tint(colorOf(items.indexOf(it)), emphasis(it.label)),
                ...stagger(i, Boolean(streaming)),
              }}
            />
          ))
        )}
      </div>
      {hideLabels ? null : (
        <ProportionRows
          items={items}
          total={total}
          format={format}
          active={active}
          emphasis={emphasis}
          onActive={setActive}
        />
      )}
    </div>
  )
}

interface ProportionDonutProps extends React.ComponentProps<"div"> {
  items: ProportionItem[]
  format?: (value: number) => string
  /** Diameter in px. */
  size?: number
  /** Ring thickness in px. */
  thickness?: number
  /** Word under the total in the center. */
  totalLabel?: string
  /** Hide the labelled rows beside the donut. */
  hideLabels?: boolean
  streaming?: boolean
  highlight?: string
}

/** A segmented donut: rounded arcs with gaps, the total in the center, rows beside it. */
function ProportionDonut({
  items,
  format = (v) => String(v),
  size = 168,
  thickness = 16,
  totalLabel = "Total",
  hideLabels,
  streaming,
  highlight,
  className,
  ...props
}: ProportionDonutProps) {
  const [active, setActive] = React.useState<string | null>(null)
  const positive = items.filter((it) => it.value > 0)
  const total = positive.reduce((n, it) => n + it.value, 0)
  const any =
    active !== null || (highlight !== undefined && items.some((i) => i.label === highlight))
  const emphasis = (label: string) => strength(label === active || label === highlight, any)
  const c = size / 2
  // Room for the active arc to swell without clipping.
  const r = c - thickness / 2 - 4
  // Each round cap reaches thickness / 2 past its arc end; trim both ends so 3 px stays between.
  const trim = (thickness / 2 + 1.5) / r
  const focus =
    active ?? (highlight && positive.some((p) => p.label === highlight) ? highlight : null)
  const focused = focus ? items.find((it) => it.label === focus) : undefined
  let angle = -Math.PI / 2
  const arcs = positive.map((it) => {
    const sweep = (it.value / total) * Math.PI * 2
    const a0 = angle
    angle += sweep
    return { it, a0, a1: angle, sweep }
  })
  const point = (a: number) => `${c + r * Math.cos(a)},${c + r * Math.sin(a)}`
  return (
    <div
      data-slot="proportion-donut"
      className={cn("flex flex-wrap items-center gap-x-5 gap-y-4", className)}
      {...props}
    >
      <style href="chatcn-chart" precedence="default">
        {chartCss}
      </style>
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg
          aria-hidden="true"
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="block overflow-visible"
          style={{ direction: "ltr" }}
        >
          <circle
            cx={c}
            cy={c}
            r={r}
            fill="none"
            stroke="var(--chatcn-fill)"
            strokeWidth={thickness}
            opacity={total === 0 ? 1 : 0}
          />
          {arcs.map(({ it, a0, a1, sweep }, i) => {
            const color = tint(colorOf(items.indexOf(it)), emphasis(it.label))
            const whole = arcs.length === 1
            const tiny = sweep <= trim * 2
            const s = a0 + (whole ? 0 : trim)
            const e = a1 - (whole ? 0 : trim)
            const mid = (a0 + a1) / 2
            const d = whole
              ? `M${c},${c - r}A${r},${r} 0 1 1 ${c - 0.01},${c - r}`
              : tiny
                ? `M${point(mid)}L${point(mid)}`
                : `M${point(s)}A${r},${r} 0 ${e - s > Math.PI ? 1 : 0} 1 ${point(e)}`
            return (
              <g
                key={it.label}
                data-slot="chart-arc"
                data-active={focus === it.label ? "" : undefined}
                style={{ transformOrigin: `${c}px ${c}px` }}
                onPointerEnter={() => setActive(it.label)}
                onPointerLeave={() => setActive(null)}
              >
                <path
                  data-slot="chart-mark"
                  data-enter={streaming ? "fade" : tiny ? "fade" : "sweep"}
                  d={d}
                  pathLength={tiny ? undefined : 1}
                  strokeDasharray={tiny ? undefined : "1 1"}
                  fill="none"
                  stroke={color}
                  strokeWidth={thickness}
                  strokeLinecap="round"
                  style={stagger(i * 2, Boolean(streaming))}
                />
              </g>
            )
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <span className="chatcn-text-12 text-chatcn-fg-subtle max-w-full truncate">
            {focused ? focused.label : totalLabel}
          </span>
          <span className="chatcn-text-20 text-chatcn-fg font-semibold tracking-tight whitespace-nowrap tabular-nums">
            {format(focused ? focused.value : total)}
          </span>
          {focused ? (
            <span className="chatcn-text-12 text-chatcn-fg-muted tabular-nums">
              {total > 0 ? percentFormat.format(Math.max(0, focused.value) / total) : "-"}
            </span>
          ) : null}
        </div>
      </div>
      {hideLabels ? null : (
        <ProportionRows
          items={items}
          total={total}
          format={format}
          active={active}
          emphasis={emphasis}
          onActive={setActive}
          className="min-w-40 flex-1 grid-cols-1"
        />
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Skeleton: static blocks in the shape of the chart. No shimmer.
 * -----------------------------------------------------------------------------------------------*/

const SKELETON_BARS = [0.42, 0.66, 0.5, 0.82, 0.58, 0.74, 0.36]

function ChartSkeleton({
  type,
  height,
  layout,
  donut,
}: {
  type: ChartType
  height: number
  layout: string
  donut: boolean
}) {
  if (type === "proportion" && donut) {
    const size = Math.min(168, height)
    return (
      <div aria-hidden="true" className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <div
          className="border-chatcn-fill shrink-0 rounded-full border-[16px]"
          style={{ width: size - 8, height: size - 8, margin: 4 }}
        />
        <div className="flex min-w-48 flex-1 flex-col gap-2.5">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-chatcn-fill rounded-chatcn-xs h-3.5"
              style={{ width: `${86 - i * 10}%` }}
            />
          ))}
        </div>
      </div>
    )
  }
  if (type === "proportion") {
    return (
      <div aria-hidden="true" className="flex flex-col gap-3">
        <div className="bg-chatcn-fill h-3 w-full rounded-full" />
        <div className="grid grid-cols-2 gap-2">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-chatcn-fill rounded-chatcn-xs h-3.5"
              style={{ width: `${70 - i * 9}%` }}
            />
          ))}
        </div>
      </div>
    )
  }
  if (type === "bar" && layout === "horizontal") {
    return (
      <div aria-hidden="true" className="flex flex-col justify-around" style={{ height }}>
        {SKELETON_BARS.slice(0, 5).map((v, i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="bg-chatcn-fill rounded-chatcn-xs h-3 w-20 shrink-0" />
            <div className="bg-chatcn-fill h-4 rounded-e-[4px]" style={{ width: `${v * 70}%` }} />
          </div>
        ))}
      </div>
    )
  }
  return (
    <div aria-hidden="true" className="relative flex gap-3" style={{ height }}>
      <div className="flex w-8 shrink-0 flex-col justify-between py-0.5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="bg-chatcn-fill rounded-chatcn-xs ms-auto h-2.5 w-6" />
        ))}
      </div>
      <div className="border-chatcn-border relative flex flex-1 items-end justify-around gap-2 border-b pb-px">
        {type === "bar" ? (
          SKELETON_BARS.map((v, i) => (
            <div
              key={i}
              className="bg-chatcn-fill w-full max-w-6 rounded-t-[4px]"
              style={{ height: `${v * 100}%` }}
            />
          ))
        ) : (
          <svg
            aria-hidden="true"
            className="absolute inset-0 size-full"
            preserveAspectRatio="none"
            viewBox="0 0 100 100"
          >
            <path
              d="M0,70 C15,62 25,66 38,52 C50,40 62,48 74,36 C84,27 92,30 100,22"
              fill="none"
              stroke="var(--chatcn-gray-300)"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Plot
 * -----------------------------------------------------------------------------------------------*/

interface PlotProps {
  type: Exclude<ChartType, "proportion">
  data: ChartDatum[]
  xKey: string
  series: Required<ChartSeries>[]
  layout: "vertical" | "horizontal"
  stacked: boolean
  smooth: boolean
  height: number
  width: number
  fmt: Formatter
  domain?: [number, number]
  expectedCount?: number
  valueLabels: "auto" | "all" | "none"
  highlight?: string
  streaming: boolean
  summary: string
  tableId: string
  /** Reports whether line end labels fit, so the legend can step aside. */
  onEndLabels?: (fit: boolean) => void
}

const PAD_TOP = 8
const X_AXIS = 24
const BAR_GAP = 2

function Plot(props: PlotProps) {
  const {
    type,
    data,
    xKey,
    series,
    layout,
    stacked,
    smooth,
    height,
    width,
    fmt,
    domain,
    expectedCount,
    valueLabels,
    highlight,
    streaming,
    summary,
    tableId,
    onEndLabels,
  } = props
  const id = React.useId()
  const [active, setActive] = React.useState<number | null>(null)
  const [pointer, setPointer] = React.useState<number | null>(null)
  const [viaKeyboard, setViaKeyboard] = React.useState(false)
  const [shownOnce, setShownOnce] = React.useState(false)
  const horizontal = type === "bar" && layout === "horizontal"
  const isLine = type === "line" || type === "area"
  const multi = series.length > 1

  // Value domain: zero-based for bars and areas, data-fitted for lines.
  const values: number[] = []
  for (const d of data) {
    if (stacked && type === "bar") {
      let pos = 0
      let neg = 0
      for (const s of series) {
        const v = toNumber(d[s.key]) ?? 0
        if (v >= 0) pos += v
        else neg += v
      }
      values.push(pos, neg)
    } else
      for (const s of series) {
        // A missing value is a gap, not a zero: it must not stretch the axis down.
        const v = toNumber(d[s.key])
        if (v !== null) values.push(v)
      }
  }
  const dataMin = values.length ? Math.min(...values) : 0
  const dataMax = values.length ? Math.max(...values) : 1
  let lo = domain?.[0] ?? Math.min(0, dataMin)
  let hi = domain?.[1] ?? Math.max(0, dataMax)
  if (type === "line" && !domain && dataMin > 0) {
    // Lines need not start at zero; leave a little air under the lowest point.
    lo = Math.max(0, dataMin - (dataMax - dataMin) * 0.25)
  }
  const nice = niceTicks(lo, hi, horizontal ? 4 : height < 160 ? 3 : 4)
  if (!domain) {
    lo = nice.lo
    hi = nice.hi
  }
  const ticks = nice.ticks.filter((t) => t >= lo - 1e-9 && t <= hi + 1e-9)

  const count = Math.max(data.length, expectedCount ?? 0, 1)
  const labels = data.map((d) => String(d[xKey] ?? ""))
  const highlightIndex = highlight === undefined ? -1 : labels.indexOf(highlight)
  const anyEmphasis = active !== null || highlightIndex >= 0
  const emphasisOf = (i: number) => strength(i === active || i === highlightIndex, anyEmphasis)

  const tooltipRows = (i: number) =>
    series.map((s, si) => ({
      index: si,
      label: s.label,
      value: valueText(data[i]?.[s.key], fmt.full),
    }))
  const stackTotal = (i: number) =>
    stacked && multi
      ? fmt.full(series.reduce((n, s) => n + (toNumber(data[i]?.[s.key]) ?? 0), 0))
      : undefined
  const instant = viaKeyboard || shownOnce

  // Lines get a right gutter for direct end labels when they fit.
  const endLabels = isLine
    ? series.map((s) => {
        const lastIdx = findLast(data, (d) => toNumber(d[s.key]) !== null)
        return { s, lastIdx, text: multi ? s.label : "" }
      })
    : []
  const plotH = height - PAD_TOP - X_AXIS
  const yOf = (v: number) => PAD_TOP + plotH - ((v - lo) / (hi - lo || 1)) * plotH
  // End label positions for lines; drop them if any two would collide. Vertical positions do not
  // depend on the width, so this decides the right gutter before the x scale exists.
  const ends = endLabels
    .filter((e) => e.lastIdx >= 0)
    .map((e) => ({ ...e, y: yOf(toNumber(data[e.lastIdx]?.[e.s.key]) ?? 0) }))
  const sorted = [...ends].sort((a, b) => a.y - b.y)
  const collide = sorted.some((e, i) => i > 0 && e.y - (sorted[i - 1] as { y: number }).y < 14)
  const showEnds = isLine && multi && !collide && !streaming
  React.useEffect(() => onEndLabels?.(showEnds), [showEnds, onEndLabels])

  const frame = {
    width,
    height,
    summary,
    tableId,
    count,
    active,
    labels,
    setViaKeyboard,
    onFocusChange: () => setShownOnce(true),
    setActive: (i: number | null, cross?: number) => {
      setActive(i)
      setPointer(cross ?? null)
    },
  }

  /* ---------- Horizontal bars: labels on the left, values at the tips, no y axis ---------- */
  if (horizontal) {
    const labelW = Math.min(
      Math.max(...labels.map((l) => textWidth(l)), 40) + 18,
      Math.round(width * 0.38),
    )
    const tipW =
      Math.max(
        ...data.map((d) => textWidth(fmt.full(toNumber(d[series[0]?.key ?? ""] ?? 0) ?? 0))),
        24,
      ) + 10
    const plotW = Math.max(40, width - labelW - (stacked || multi ? 8 : tipW))
    const band = height / count
    const grouped = multi && !stacked
    const thick = Math.min(grouped ? 14 : 18, (band * 0.68) / (grouped ? series.length : 1))
    const scale = (v: number) => ((v - lo) / (hi - lo || 1)) * plotW
    const zero = scale(Math.max(lo, 0))
    return (
      <PlotFrame
        {...frame}
        axis="y"
        bandOf={(y) => Math.floor(y / band)}
        tooltip={
          active !== null && data[active] ? (
            <ChartTooltip
              title={labels[active] ?? ""}
              rows={tooltipRows(active)}
              total={stackTotal(active)}
              kind="fill"
              x={labelW + Math.min(plotW, rowExtent(data[active], series, stacked, scale, zero))}
              reach={band / 2}
              y={active * band + band / 2}
              width={width}
              height={height}
              instant={instant}
              stackWhenFlipped
            />
          ) : null
        }
      >
        {active !== null ? (
          <rect
            data-slot="chart-band"
            x={labelW - 6}
            y={active * band + 2}
            width={Math.max(0, width - labelW + 6)}
            height={Math.max(0, band - 4)}
            rx={6}
            fill="var(--chatcn-fill)"
          />
        ) : null}
        {data.map((d, row) => {
          const groupH = thick * (grouped ? series.length : 1)
          const y0 = row * band + (band - groupH) / 2
          const amount = emphasisOf(row)
          const lit = amount === 1
          let acc = zero
          const present = series.filter((s) => (toNumber(d[s.key]) ?? 0) > 0)
          return (
            <g
              key={labels[row] || row}
              data-emphasis={lit ? "full" : amount === DIM ? "dim" : "rest"}
            >
              <text
                x={labelW - 12}
                y={row * band + band / 2}
                dy="0.35em"
                textAnchor="end"
                style={{ fontSize: AXIS_SIZE }}
                className={cn(
                  "transition-colors duration-150",
                  lit ? "fill-chatcn-fg" : "fill-chatcn-fg-muted",
                )}
              >
                {truncate(labels[row] ?? "", labelW - 14)}
              </text>
              {series.map((s, si) => {
                const v = toNumber(d[s.key])
                if (v === null) return null
                const fill = tint(colorOf(si), amount)
                if (stacked) {
                  if (v <= 0) return null
                  const full = scale(v + lo) - scale(lo)
                  const x = labelW + acc
                  acc += full
                  const first = present[0] === s
                  const last = present[present.length - 1] === s
                  const w = Math.max(0, full - (last ? 0 : BAR_GAP))
                  // Rounded, gapped segments: only the baseline edge stays square.
                  const r = 3
                  return (
                    <path
                      key={s.key}
                      data-slot="chart-mark"
                      data-enter="grow"
                      className="transition-colors duration-150"
                      style={stagger(row, streaming)}
                      d={rectPath(x, y0, w, thick, [
                        first ? 0 : r,
                        last ? CAP : r,
                        last ? CAP : r,
                        first ? 0 : r,
                      ])}
                      fill={fill}
                    />
                  )
                }
                const y = y0 + (grouped ? si * thick : 0)
                const w = Math.abs(scale(v) - zero)
                const x = labelW + Math.min(zero, scale(v))
                return (
                  <path
                    key={s.key}
                    data-slot="chart-mark"
                    data-enter="grow"
                    className="transition-colors duration-150"
                    style={stagger(row, streaming)}
                    d={rectPath(
                      x,
                      y + (grouped ? BAR_GAP / 2 : 0),
                      w,
                      thick - (grouped ? BAR_GAP : 0),
                      capRadii(v < 0 ? "left" : "right"),
                    )}
                    fill={fill}
                  />
                )
              })}
              {!stacked && !multi && valueLabels !== "none" ? (
                <text
                  x={labelW + scale(toNumber(d[series[0]?.key ?? ""]) ?? 0) + 6}
                  y={row * band + band / 2}
                  dy="0.35em"
                  style={{ fontSize: AXIS_SIZE }}
                  className={cn(
                    "tabular-nums transition-colors duration-150",
                    lit || !anyEmphasis ? "fill-chatcn-fg" : "fill-chatcn-fg-subtle",
                  )}
                >
                  {valueText(d[series[0]?.key ?? ""], fmt.full)}
                </text>
              ) : null}
            </g>
          )
        })}
      </PlotFrame>
    )
  }

  /* ---------- Columns, lines and areas: y axis on the left, categories below ---------- */
  const gutter = Math.ceil(Math.max(...ticks.map((t) => textWidth(fmt.tick(t))), 12)) + 10
  const endW = showEnds
    ? Math.min(120, Math.max(...ends.map((e) => textWidth(e.text))) + 14)
    : isLine
      ? 10
      : 0

  const plotW = Math.max(40, width - gutter - endW)
  const band = plotW / count
  const xOf = (i: number) =>
    isLine
      ? gutter + (count === 1 ? plotW / 2 : (i / (count - 1)) * plotW)
      : gutter + band * i + band / 2

  // Thin the x labels so they never collide. Lines pin the first and last label to the plot
  // edges, so the label before the last one steps aside when the pinned one would touch it.
  const labelAnchor = (i: number) =>
    isLine && i === 0 && count > 1
      ? "start"
      : isLine && i === count - 1 && count > 1
        ? "end"
        : "middle"
  const shownLabels = (() => {
    const widest = Math.max(...labels.map((l) => textWidth(l)), 1) + 20
    const spacing = isLine ? plotW / Math.max(1, count - 1) : band
    const every = Math.max(1, Math.ceil(widest / Math.max(1, spacing)))
    const extent = (i: number) => {
      const w = textWidth(labels[i] ?? "")
      const a = labelAnchor(i)
      const x = xOf(i)
      return a === "start" ? [x, x + w] : a === "end" ? [x - w, x] : [x - w / 2, x + w / 2]
    }
    const shown = new Set<number>()
    for (let i = 0; i < labels.length; i += every) shown.add(i)
    const last = labels.length - 1
    if (isLine && last > 0 && last === count - 1 && !shown.has(last)) {
      const prev = Math.max(...shown)
      if ((extent(prev)[1] as number) + 8 > (extent(last)[0] as number)) shown.delete(prev)
      shown.add(last)
    } else if (isLine && shown.has(last) && last > 0) {
      const prev = [...shown].filter((i) => i < last).at(-1)
      if (prev !== undefined && (extent(prev)[1] as number) + 8 > (extent(last)[0] as number))
        shown.delete(prev)
    }
    return shown
  })()

  const crosshair = active !== null && isLine ? xOf(active) : null
  const zeroY = yOf(Math.max(lo, Math.min(0, hi)))

  // Column value labels: every bar when each label clears its neighbours with room to breathe;
  // when they would crowd (a phone), only the highlighted bar keeps its label.
  const colKey = series[0]?.key ?? ""
  const colRoom =
    type === "bar" && !multi && valueLabels !== "none"
      ? valueLabels === "all" ||
        data.every((d) => textWidth(valueText(d[colKey], fmt.full)) + 12 < band)
      : false
  const colLabelFor = (label: string) =>
    colRoom ||
    (type === "bar" &&
      !multi &&
      valueLabels === "auto" &&
      highlight !== undefined &&
      highlight === label &&
      data.every((d) => textWidth(valueText(d[colKey], fmt.full)) + 4 < band * 3))

  const grouped = multi && !stacked
  const barW = grouped ? Math.min(16, (band * 0.7) / series.length) : Math.min(28, band * 0.62)
  const groupW = grouped ? barW * series.length : barW

  // Where the tooltip sits: beside the mark, at the pointer or the highest value.
  const tooltipY = (i: number) => {
    if (pointer !== null && !viaKeyboard) return pointer
    const vs = series.map((s) => toNumber(data[i]?.[s.key])).filter((v): v is number => v !== null)
    const top = stacked ? vs.reduce((n, v) => n + Math.max(0, v), 0) : Math.max(...vs, lo)
    return Math.min(yOf(top), zeroY) + (isLine ? 0 : 28)
  }

  return (
    <PlotFrame
      {...frame}
      axis="x"
      bandOf={(x) => {
        if (isLine) return Math.round(((x - gutter) / plotW) * (count - 1))
        return Math.floor((x - gutter) / band)
      }}
      tooltip={
        active !== null && data[active] ? (
          <ChartTooltip
            title={labels[active] ?? ""}
            rows={tooltipRows(active)}
            total={stackTotal(active)}
            kind={isLine ? "line" : "fill"}
            x={xOf(active)}
            reach={isLine ? 6 : groupW / 2 + 4}
            y={tooltipY(active)}
            width={width}
            height={height - X_AXIS}
            instant={instant}
          />
        ) : null
      }
    >
      {isLine ? (
        <defs>
          {series.map((s, si) => (
            <linearGradient key={s.key} id={`${id}-g${si}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={colorOf(si)} stopOpacity={multi ? 0.2 : 0.28} />
              <stop offset="100%" stopColor={colorOf(si)} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
      ) : null}

      {active !== null && type === "bar" ? (
        <rect
          data-slot="chart-band"
          x={xOf(active) - Math.min(band / 2 - 1, groupW / 2 + 8)}
          y={PAD_TOP - 4}
          width={Math.max(0, Math.min(band - 2, groupW + 16))}
          height={plotH + 4}
          rx={6}
          fill="var(--chatcn-fill)"
        />
      ) : null}

      {/* Grid: faint dashed hairlines, a solid zero line, 11 px labels. No vertical grid. */}
      <g data-slot="chart-grid">
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={gutter}
              x2={gutter + plotW}
              y1={Math.round(yOf(t)) + 0.5}
              y2={Math.round(yOf(t)) + 0.5}
              stroke={t === 0 ? "var(--chatcn-border-strong)" : "var(--chatcn-border)"}
              strokeDasharray={t === 0 ? undefined : "2 4"}
              strokeWidth="1"
            />
            <text
              x={gutter - 8}
              y={yOf(t)}
              dy="0.35em"
              textAnchor="end"
              style={{ fontSize: AXIS_SIZE }}
              className="fill-chatcn-fg-subtle tabular-nums"
            >
              {fmt.tick(t)}
            </text>
          </g>
        ))}
        {labels.map((l, i) =>
          shownLabels.has(i) ? (
            <text
              key={i}
              x={xOf(i)}
              y={height - 6}
              style={{ fontSize: AXIS_SIZE }}
              textAnchor={labelAnchor(i)}
              className={cn(
                "transition-colors duration-150",
                active === i ? "fill-chatcn-fg" : "fill-chatcn-fg-subtle",
              )}
            >
              {l}
            </text>
          ) : null,
        )}
      </g>

      {crosshair !== null ? (
        <line
          data-slot="chart-crosshair"
          x1={Math.round(crosshair) + 0.5}
          x2={Math.round(crosshair) + 0.5}
          y1={PAD_TOP}
          y2={PAD_TOP + plotH}
          stroke="var(--chatcn-border-strong)"
          strokeWidth="1"
        />
      ) : null}

      {type === "bar"
        ? data.map((d, i) => {
            const cx = xOf(i)
            const amount = emphasisOf(i)
            const lit = amount === 1
            let accPos = zeroY
            let accNeg = zeroY
            const above = series.filter((s) => (toNumber(d[s.key]) ?? 0) > 0)
            const below = series.filter((s) => (toNumber(d[s.key]) ?? 0) < 0)
            return (
              <g
                key={labels[i] || i}
                data-emphasis={lit ? "full" : amount === DIM ? "dim" : "rest"}
              >
                {series.map((s, si) => {
                  const v = toNumber(d[s.key])
                  if (v === null) return null
                  const fill = tint(colorOf(si), amount)
                  if (stacked) {
                    if (v === 0) return null
                    const h = Math.abs(yOf(v + lo) - yOf(lo))
                    const r = 3
                    if (v > 0) {
                      const first = above[0] === s
                      const last = above[above.length - 1] === s
                      accPos -= h
                      const gap = last ? 0 : BAR_GAP
                      return (
                        <path
                          key={s.key}
                          data-slot="chart-mark"
                          data-enter="rise"
                          className="transition-colors duration-150"
                          style={stagger(i, streaming)}
                          // Rounded, gapped segments: only the baseline edge stays square.
                          d={rectPath(cx - barW / 2, accPos + gap, barW, h - gap, [
                            last ? CAP : r,
                            last ? CAP : r,
                            first ? 0 : r,
                            first ? 0 : r,
                          ])}
                          fill={fill}
                        />
                      )
                    }
                    const first = below[0] === s
                    const last = below[below.length - 1] === s
                    const y = accNeg
                    accNeg += h
                    return (
                      <path
                        key={s.key}
                        data-slot="chart-mark"
                        className="transition-colors duration-150"
                        d={rectPath(cx - barW / 2, y, barW, h - (last ? 0 : BAR_GAP), [
                          first ? 0 : r,
                          first ? 0 : r,
                          last ? CAP : r,
                          last ? CAP : r,
                        ])}
                        fill={fill}
                      />
                    )
                  }
                  const x = grouped ? cx - groupW / 2 + si * barW : cx - barW / 2
                  const y = Math.min(yOf(v), zeroY)
                  const h = Math.abs(yOf(v) - zeroY)
                  return (
                    <path
                      key={s.key}
                      data-slot="chart-mark"
                      data-enter="rise"
                      className="transition-colors duration-150"
                      style={stagger(i, streaming)}
                      // 2 px surface gap between touching bars in a group.
                      d={rectPath(
                        x + (grouped ? BAR_GAP / 2 : 0),
                        y,
                        barW - (grouped ? BAR_GAP : 0),
                        h,
                        capRadii(v < 0 ? "bottom" : "top"),
                      )}
                      fill={fill}
                    />
                  )
                })}
                {colLabelFor(labels[i] ?? "") ? (
                  <text
                    x={cx}
                    // Above a positive bar, under a negative one.
                    y={
                      (toNumber(d[colKey]) ?? 0) < 0
                        ? yOf(toNumber(d[colKey]) ?? 0) + 14
                        : Math.min(yOf(toNumber(d[colKey]) ?? 0), zeroY) - 6
                    }
                    textAnchor="middle"
                    style={{ fontSize: AXIS_SIZE }}
                    className={cn(
                      "tabular-nums transition-colors duration-150",
                      lit ? "fill-chatcn-fg font-medium" : "fill-chatcn-fg-subtle",
                    )}
                  >
                    {valueText(d[series[0]?.key ?? ""], fmt.full)}
                  </text>
                ) : null}
              </g>
            )
          })
        : series.map((s, si) => {
            const stroke = STROKES[si % STROKES.length] as (typeof STROKES)[number]
            const pts = data
              .map((d, i) => ({ i, v: toNumber(d[s.key]) }))
              .filter((p): p is { i: number; v: number } => p.v !== null)
            if (pts.length === 0) return null
            const xy = pts.map((p) => [xOf(p.i), yOf(p.v)] as Point)
            const line = curvePath(xy, smooth)
            const first = pts[0] as { i: number; v: number }
            const last = pts[pts.length - 1] as { i: number; v: number }
            const area = `${line}L${xOf(last.i)},${zeroY}L${xOf(first.i)},${zeroY}Z`
            const activeV = active !== null ? toNumber(data[active]?.[s.key]) : null
            return (
              <g key={s.key}>
                <g data-slot="chart-mark" data-enter="draw">
                  {type === "area" ? (
                    <path data-slot="chart-area" d={area} fill={`url(#${id}-g${si})`} />
                  ) : null}
                  <path
                    data-slot="chart-line"
                    d={line}
                    fill="none"
                    stroke={stroke.color}
                    style={{ color: stroke.color }}
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={stroke.dash}
                  />
                </g>
                {/* The newest point streams in with a fade; the end marker rides it. */}
                {active !== last.i ? (
                  <g key={last.i} data-slot="chart-mark" data-enter="fade">
                    <MarkerShape
                      marker={stroke.marker}
                      x={xOf(last.i)}
                      y={yOf(last.v)}
                      color={stroke.color}
                    />
                  </g>
                ) : null}
                {active !== null && activeV !== null ? (
                  <g data-slot="chart-active-point">
                    <circle
                      cx={xOf(active)}
                      cy={yOf(activeV)}
                      r={9}
                      fill={stroke.color}
                      opacity={0.16}
                    />
                    <MarkerShape
                      marker={stroke.marker}
                      x={xOf(active)}
                      y={yOf(activeV)}
                      color={stroke.color}
                      r={4}
                    />
                  </g>
                ) : null}
              </g>
            )
          })}

      {showEnds
        ? ends.map((e) => (
            <text
              key={e.s.key}
              x={gutter + plotW + 10}
              y={e.y}
              dy="0.35em"
              style={{ fontSize: AXIS_SIZE }}
              className="fill-chatcn-fg-muted"
            >
              {truncate(e.text, endW - 12)}
            </text>
          ))
        : null}
    </PlotFrame>
  )
}

function findLast<T>(list: T[], fn: (item: T) => boolean) {
  for (let i = list.length - 1; i >= 0; i--) if (fn(list[i] as T)) return i
  return -1
}

function valueText(value: unknown, format: (v: number) => string) {
  const n = toNumber(value)
  return n === null ? "No value" : format(n)
}

function rowExtent(
  d: ChartDatum | undefined,
  series: Required<ChartSeries>[],
  stacked: boolean,
  scale: (v: number) => number,
  zero: number,
) {
  if (!d) return 0
  if (stacked) return scale(series.reduce((n, s) => n + Math.max(0, toNumber(d[s.key]) ?? 0), 0))
  return Math.max(zero, ...series.map((s) => scale(toNumber(d[s.key]) ?? 0)))
}

/**
 * The interactive layer: one focus stop for the whole plot. Arrow keys walk the categories, the
 * pointer snaps to the nearest one, and a polite live region reads the active values.
 */
function PlotFrame({
  width,
  height,
  summary,
  tableId,
  count,
  labels,
  active,
  setActive,
  setViaKeyboard,
  onFocusChange,
  axis,
  bandOf,
  tooltip,
  children,
}: {
  width: number
  height: number
  summary: string
  tableId: string
  count: number
  labels: string[]
  active: number | null
  /** The active category, and the pointer position across the category axis. */
  setActive: (i: number | null, cross?: number) => void
  setViaKeyboard: (v: boolean) => void
  onFocusChange: () => void
  axis: "x" | "y"
  bandOf: (pos: number) => number
  tooltip: React.ReactNode
  children: React.ReactNode
}) {
  const filled = labels.length
  const clamp = (i: number) => Math.max(0, Math.min(filled - 1, i))
  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable chart region, not a set of form controls
    <div
      data-slot="chart-plot"
      data-active={active !== null ? "" : undefined}
      tabIndex={filled > 0 ? 0 : undefined}
      role="group"
      aria-roledescription="chart"
      aria-label={summary}
      aria-describedby={tableId}
      className="chatcn-focus rounded-chatcn-sm relative outline-none select-none"
      style={{ height }}
      onPointerMove={(event) => {
        if (filled === 0) return
        const rect = event.currentTarget.getBoundingClientRect()
        const x = event.clientX - rect.left
        const y = event.clientY - rect.top
        setViaKeyboard(false)
        setActive(clamp(bandOf(axis === "x" ? x : y)), axis === "x" ? y : x)
      }}
      onPointerLeave={() => {
        setActive(null)
        onFocusChange()
      }}
      onBlur={() => setActive(null)}
      onKeyDown={(event) => {
        if (filled === 0) return
        const keys: Record<string, number> = {
          ArrowRight: 1,
          ArrowDown: 1,
          ArrowLeft: -1,
          ArrowUp: -1,
        }
        if (event.key in keys) {
          event.preventDefault()
          setViaKeyboard(true)
          setActive(clamp(active === null ? 0 : active + (keys[event.key] as number)))
        } else if (event.key === "Home" || event.key === "End") {
          event.preventDefault()
          setViaKeyboard(true)
          setActive(event.key === "Home" ? 0 : filled - 1)
        } else if (event.key === "Escape") {
          setActive(null)
        }
      }}
    >
      {width > 0 ? (
        <svg
          aria-hidden="true"
          width={width}
          height={height}
          className="block overflow-visible"
          // The plot reads left to right in every writing direction; the chrome around it mirrors.
          style={{ direction: "ltr" }}
          data-count={count}
        >
          {children}
        </svg>
      ) : null}
      {tooltip}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Chart
 * -----------------------------------------------------------------------------------------------*/

function describe(
  type: ChartType,
  data: ChartDatum[],
  xKey: string,
  series: Required<ChartSeries>[],
  format: (v: number) => string,
  donut = false,
) {
  if (data.length === 0) return "Chart with no data yet."
  const kind =
    type === "bar"
      ? "Bar chart"
      : type === "line"
        ? "Line chart"
        : type === "area"
          ? "Area chart"
          : donut
            ? "Donut chart"
            : "Proportion bar"
  const first = String(data[0]?.[xKey] ?? "")
  const last = String(data.at(-1)?.[xKey] ?? "")
  const parts = series.map((s) => {
    let max: { v: number; at: string } | null = null
    for (const d of data) {
      const v = toNumber(d[s.key])
      if (v !== null && (!max || v > max.v)) max = { v, at: String(d[xKey] ?? "") }
    }
    return max ? `${s.label} peaks at ${format(max.v)} (${max.at})` : `${s.label} has no values`
  })
  return `${kind}, ${data.length} ${data.length === 1 ? "point" : "points"} from ${first} to ${last}. ${parts.join(". ")}. Use arrow keys to read values.`
}

const TYPE_ICON: Record<ChartType, React.ReactNode> = {
  bar: <ChartColumnIcon />,
  line: <ChartLineIcon />,
  area: <ChartAreaIcon />,
  proportion: <ChartBarIcon />,
}

function Chart({
  type = "bar",
  data: dataProp,
  xKey = "label",
  series: seriesProp,
  title,
  description,
  headline,
  layout = "vertical",
  stacked = false,
  curve = "smooth",
  proportionStyle = "bar",
  height = 200,
  valueFormat,
  unit,
  currency,
  format,
  locale,
  domain,
  expectedCount,
  valueLabels = "auto",
  highlight,
  summary,
  loading = false,
  streaming = false,
  error,
  empty,
  footer,
  variant = "card",
  view: viewProp,
  defaultView = "chart",
  onViewChange,
  className,
  ...props
}: ChartProps) {
  const data = React.useMemo(
    () => (dataProp ?? []).filter((d): d is ChartDatum => typeof d === "object" && d !== null),
    [dataProp],
  )
  const series = React.useMemo(() => normalizeSeries(seriesProp), [seriesProp])
  const fmt = React.useMemo(
    () => makeFormatter({ format, valueFormat, unit, currency, locale }),
    [format, valueFormat, unit, currency, locale],
  )
  const [measure, width] = useWidth<HTMLDivElement>()
  const [viewState, setViewState] = React.useState(defaultView)
  const view = viewProp ?? viewState
  const setView = (next: "chart" | "table") => {
    if (viewProp === undefined) setViewState(next)
    onViewChange?.(next)
  }
  const tableId = React.useId()
  // While a spec streams, rows can arrive before their values: wait for one real number, so the
  // skeleton holds instead of an empty plot on a made-up 0 to 1 axis.
  const hasData = data.some((d) =>
    series.some((s) => {
      const v = d[s.key]
      return typeof v === "number" && Number.isFinite(v)
    }),
  )
  const skeleton = loading || (!hasData && streaming)
  const donut = type === "proportion" && proportionStyle === "donut"
  const label = summary ?? describe(type, data, xKey, series, fmt.full, donut)
  const caption = typeof title === "string" ? title : "Chart data"
  const isLine = type === "line" || type === "area"
  const [endsFit, setEndsFit] = React.useState(false)
  // Lines label their ends directly; the legend only appears when those labels would collide.
  const legend = series.length > 1 && type !== "proportion" && !(isLine && endsFit)
  const isCard = variant === "card"
  const proportionItems = data.map((d) => ({
    label: String(d[xKey] ?? ""),
    value: toNumber(d[series[0]?.key ?? "value"]) ?? 0,
  }))

  return (
    <figure
      data-slot="chart"
      data-chart-type={type}
      data-streaming={streaming ? "" : undefined}
      aria-busy={skeleton || streaming || undefined}
      className={cn(
        "chatcn-text-14 text-chatcn-fg m-0 flex min-w-0 flex-col gap-3",
        isCard && "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm p-4",
        className,
      )}
      {...props}
    >
      <style href="chatcn-chart" precedence="default">
        {chartCss}
      </style>
      {title || description || hasData || skeleton ? (
        <figcaption className="flex min-w-0 items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            {title ? (
              <span className="text-chatcn-fg font-medium text-balance">{title}</span>
            ) : skeleton ? (
              <span aria-hidden="true" className="bg-chatcn-fill rounded-chatcn-xs my-1 h-3 w-40" />
            ) : null}
            {description ? (
              <span className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
                {description}
              </span>
            ) : null}
          </div>
          {hasData && (!error || view === "table") ? (
            <Tooltip content={view === "chart" ? "Show as table" : "Show as chart"}>
              <Button
                size="icon-sm"
                aria-label={view === "chart" ? "Show as table" : "Show as chart"}
                aria-pressed={view === "table"}
                onClick={() => setView(view === "chart" ? "table" : "chart")}
                className="-me-1.5 -mt-1 pointer-coarse:size-11"
              >
                <span
                  key={view}
                  className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
                >
                  {view === "chart" ? <TableIcon /> : TYPE_ICON[type]}
                </span>
              </Button>
            </Tooltip>
          ) : null}
        </figcaption>
      ) : null}

      {headline ? (
        // A streamed headline can arrive as {} before its value; hold the placeholder until then.
        skeleton || headline.value === undefined || headline.value === null ? (
          <span
            aria-hidden="true"
            data-slot="chart-headline"
            className="bg-chatcn-fill rounded-chatcn-xs block h-8 w-36"
          />
        ) : (
          <Headline headline={headline} fmt={fmt} currency={currency} locale={locale} />
        )
      ) : null}

      {legend && view === "chart" && hasData && !error ? (
        <ul data-slot="chart-legend" className="flex flex-wrap gap-x-4 gap-y-1" aria-hidden="true">
          {series.map((s, i) => (
            <li
              key={s.key}
              className="chatcn-text-12 text-chatcn-fg-muted flex items-center gap-1.5"
            >
              <SeriesKey index={i} kind={isLine ? "line" : "fill"} amount={isLine ? 1 : REST} />
              {s.label}
            </li>
          ))}
        </ul>
      ) : null}

      <div ref={measure} className="min-w-0">
        {error && view !== "table" ? (
          <div
            role="alert"
            className="bg-chatcn-inset rounded-chatcn-md flex flex-col items-center justify-center gap-1 px-4 text-center"
            style={{
              minHeight: type === "proportion" ? (donut ? Math.min(168, height) : 72) : height,
            }}
          >
            <p className="chatcn-text-13 text-chatcn-fg font-medium">Could not draw this chart</p>
            <p className="chatcn-text-13 text-chatcn-fg-subtle max-w-sm text-pretty">{error}</p>
            {hasData ? (
              <Button size="sm" variant="outline" className="mt-2" onClick={() => setView("table")}>
                <TableIcon />
                Show the data as a table
              </Button>
            ) : null}
          </div>
        ) : skeleton ? (
          <ChartSkeleton type={type} height={height} layout={layout} donut={donut} />
        ) : !hasData ? (
          <div
            className="bg-chatcn-inset rounded-chatcn-md chatcn-text-13 text-chatcn-fg-subtle grid place-items-center px-4 text-center"
            style={{
              minHeight: type === "proportion" ? (donut ? Math.min(168, height) : 72) : height,
            }}
          >
            {empty ?? "No data to chart."}
          </div>
        ) : view === "table" ? null : donut ? (
          <ProportionDonut
            role="img"
            aria-label={label}
            items={proportionItems}
            format={fmt.full}
            size={Math.min(168, height)}
            streaming={streaming}
            highlight={highlight}
          />
        ) : type === "proportion" ? (
          <ProportionBar
            role="img"
            aria-label={label}
            items={proportionItems}
            format={fmt.full}
            streaming={streaming}
            highlight={highlight}
          />
        ) : (
          <Plot
            type={type}
            data={data}
            xKey={xKey}
            series={series}
            layout={layout}
            stacked={stacked}
            smooth={curve === "smooth"}
            height={height}
            width={width}
            fmt={fmt}
            domain={domain}
            expectedCount={streaming ? expectedCount : undefined}
            valueLabels={valueLabels}
            highlight={highlight}
            streaming={streaming}
            summary={label}
            tableId={tableId}
            onEndLabels={setEndsFit}
          />
        )}
        {hasData ? (
          <ChartTable
            id={tableId}
            data={data}
            xKey={xKey}
            series={series}
            format={fmt.full}
            caption={caption}
            hidden={view !== "table"}
          />
        ) : null}
      </div>

      {footer ? <p className="chatcn-text-12 text-chatcn-fg-subtle">{footer}</p> : null}
    </figure>
  )
}

export type {
  ChartDatum,
  ChartHeadline,
  ChartProps,
  ChartSeries,
  ChartType,
  ChartValueFormat,
  ProportionBarProps,
  ProportionDonutProps,
  ProportionItem,
}
export { Chart, ProportionBar, ProportionDonut }
