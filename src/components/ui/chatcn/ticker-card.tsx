"use client"

import { Toggle } from "@base-ui/react/toggle"
import { ToggleGroup } from "@base-ui/react/toggle-group"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  ArrowDownRightIcon,
  ArrowUpRightIcon,
  ChartLineIcon,
  CircleAlertIcon,
  ClockIcon,
  RotateCcwIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface TickerPoint {
  /** Label for the scrubber: "10:30", "Oct 21". */
  t: string
  v: number
}

type TickerSeries = (number | TickerPoint)[]

interface TickerMarket {
  state: "open" | "closed" | "pre" | "post"
  /** "Closed at 16:00 EDT", "Opens 09:30". */
  label?: string
}

interface TickerCardProps extends Omit<React.ComponentProps<"div">, "children"> {
  symbol?: string
  name?: string
  /** "NASDAQ", "Coinbase". */
  exchange?: string
  /** Last price in `currency`. */
  price?: number
  currency?: string
  locale?: string
  /** Decimal places for prices. Defaults to 2, or more for prices under 1. */
  decimals?: number
  /** Yesterday's close. The 1D change and baseline use it. */
  previousClose?: number
  /** Price history per range, oldest first. Static: the card fetches nothing. */
  series?: Partial<Record<string, TickerSeries>>
  ranges?: string[]
  range?: string
  defaultRange?: string
  onRangeChange?: (range: string) => void
  market?: TickerMarket
  /** `true` or a note such as "Delayed 15 min". Shows in amber. */
  stale?: boolean | string
  /** "Updated 16:00 EDT". */
  updated?: string
  layout?: "full" | "compact"
  loading?: boolean
  error?: React.ReactNode
  onRetry?: () => void
  /** Translate or reword any text the card shows or announces. */
  labels?: Partial<TickerCardLabels>
}

/** Every word the card shows or announces. Pass any of them through `labels` to translate. */
interface TickerCardLabels {
  /** Spoken names for range keys such as "1D" or "YTD". */
  ranges: Record<string, string>
  range: string
  marketOpen: string
  preMarket: string
  afterHours: string
  marketClosed: string
  stale: string
  noHistory: string
  loading: (symbol?: string) => string
  unavailable: (symbol?: string) => string
  retry: string
  change: (direction: "up" | "down" | "flat", amount: string, percent: string) => string
  chart: (symbol: string | undefined, period: string, low: string, high: string) => string
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const DEFAULT_LABELS: TickerCardLabels = {
  ranges: {
    "1D": "Today",
    "5D": "Past 5 days",
    "1M": "Past month",
    "3M": "Past 3 months",
    "6M": "Past 6 months",
    YTD: "Year to date",
    "1Y": "Past year",
    "5Y": "Past 5 years",
    "24H": "Past 24 hours",
  },
  range: "Range",
  marketOpen: "Market open",
  preMarket: "Pre-market",
  afterHours: "After hours",
  marketClosed: "Market closed",
  stale: "Price may be out of date",
  noHistory: "No price history for this range",
  loading: (symbol) => `Loading quote${symbol ? ` for ${symbol}` : ""}`,
  unavailable: (symbol) => `Quote unavailable${symbol ? ` for ${symbol}` : ""}`,
  retry: "Try again",
  change: (direction, amount, percent) =>
    `${direction === "up" ? "up" : direction === "down" ? "down" : "unchanged"} ${amount}, ${percent}`,
  chart: (symbol, period, low, high) => `${symbol ?? "Price"}, ${period}: low ${low}, high ${high}`,
}

const toPoints = (s: TickerSeries | undefined): TickerPoint[] =>
  (s ?? [])
    .map((p, i) => (typeof p === "number" ? { t: String(i + 1), v: p } : p))
    .filter((p) => p && Number.isFinite(p.v))

/* -------------------------------------------------------------------------------------------------
 * Chart
 * -----------------------------------------------------------------------------------------------*/

const W = 600
const H = 120

/**
 * The price line in `--chatcn-chart-1` with a faint wash under it and, for one day, a dotted
 * previous close to measure against. Scrub with the pointer or the arrow keys: the header shows
 * the price at that point.
 */
function PriceChart({
  points,
  baseline,
  compact,
  scrub,
  onScrub,
  format,
  label,
}: {
  points: TickerPoint[]
  baseline?: number
  compact?: boolean
  scrub: number | null
  onScrub?: (index: number | null) => void
  format: (v: number) => string
  label: string
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const values = points.map((p) => p.v)
  const lo = Math.min(...values, baseline ?? Number.POSITIVE_INFINITY)
  const hi = Math.max(...values, baseline ?? Number.NEGATIVE_INFINITY)
  const span = hi - lo || 1
  const pad = compact ? 3 : 8
  const x = (i: number) => (points.length > 1 ? (i / (points.length - 1)) * W : W / 2)
  const y = (v: number) => pad + (1 - (v - lo) / span) * (H - pad * 2)
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(2)},${y(p.v).toFixed(2)}`).join("")
  const area = `${d}L${W},${H}L0,${H}Z`
  const gradientId = React.useId()
  const active = scrub !== null ? points[scrub] : undefined

  const pick = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect || points.length < 2) return
    const f = (clientX - rect.left) / rect.width
    onScrub?.(Math.round(Math.max(0, Math.min(1, f)) * (points.length - 1)))
  }

  const interactive = !!onScrub && points.length > 1

  const visual = (
    <>
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="absolute inset-0 size-full overflow-visible"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop
              offset="0%"
              stopColor="var(--chatcn-chart-1)"
              stopOpacity={compact ? 0.14 : 0.16}
            />
            <stop offset="100%" stopColor="var(--chatcn-chart-1)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {points.length > 1 ? <path d={area} fill={`url(#${gradientId})`} /> : null}
        {baseline !== undefined && !compact ? (
          <line
            x1="0"
            x2={W}
            y1={y(baseline)}
            y2={y(baseline)}
            stroke="var(--chatcn-fg-faint)"
            strokeWidth="1"
            strokeDasharray="2 4"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        <path
          d={d}
          fill="none"
          stroke="var(--chatcn-chart-1)"
          strokeWidth={compact ? 1.5 : 1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {active && scrub !== null ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2"
          style={{ left: `${(x(scrub) / W) * 100}%` }}
        >
          <span className="bg-chatcn-border-strong absolute inset-y-0 w-px" />
          <span
            className="bg-chatcn-chart-1 ring-chatcn-card absolute size-2 -translate-x-[3.5px] -translate-y-1/2 rounded-[2px] ring-2"
            style={{ top: `${(y(active.v) / H) * 100}%` }}
          />
        </span>
      ) : null}
    </>
  )
  const frame = cn("relative w-full select-none", compact ? "h-8" : "h-28")

  if (!interactive) {
    return (
      // Time runs left to right in every locale, so the chart never mirrors.
      <div ref={ref} dir="ltr" role="img" aria-label={label} className={frame}>
        {visual}
      </div>
    )
  }

  const shown = active ?? points[points.length - 1]
  return (
    <div
      ref={ref}
      dir="ltr"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={points.length - 1}
      aria-valuenow={scrub ?? points.length - 1}
      aria-valuetext={shown ? `${shown.t}, ${format(shown.v)}` : undefined}
      onPointerMove={(e) => pick(e.clientX)}
      onPointerDown={(e) => pick(e.clientX)}
      onPointerLeave={() => onScrub?.(null)}
      onBlur={() => onScrub?.(null)}
      onKeyDown={(e) => {
        const last = points.length - 1
        const at = scrub ?? last
        let next: number | null | undefined
        if (e.key === "ArrowLeft") next = Math.max(0, at - 1)
        else if (e.key === "ArrowRight") next = Math.min(last, at + 1)
        else if (e.key === "Home") next = 0
        else if (e.key === "End") next = last
        else if (e.key === "Escape") next = null
        if (next !== undefined) {
          e.preventDefault()
          onScrub?.(next)
        }
      }}
      className={cn(frame, "chatcn-focus rounded-chatcn-sm cursor-crosshair touch-pan-y")}
    >
      {visual}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * TickerCard
 * -----------------------------------------------------------------------------------------------*/

const surface =
  "chatcn-text-14 text-chatcn-fg rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm flex min-w-0 flex-col"

/**
 * A stock or crypto quote: price, change in green or red with an arrow, a price line you can
 * scrub, ranges, market status and an amber note when the data is stale. Props only: the card
 * never fetches, so pass the series for each range.
 */
function TickerCard({
  symbol,
  name,
  exchange,
  price,
  currency = "USD",
  locale = "en-US",
  decimals,
  previousClose,
  series,
  ranges = ["1D", "5D", "1M", "1Y"],
  range: rangeProp,
  defaultRange,
  onRangeChange,
  market,
  stale,
  updated,
  layout = "full",
  loading = false,
  error,
  onRetry,
  labels: labelsProp,
  className,
  ...props
}: TickerCardProps) {
  const labels = { ...DEFAULT_LABELS, ...labelsProp }
  const rangeWord = (r: string) => labels.ranges[r] ?? DEFAULT_LABELS.ranges[r] ?? r
  const [rangeState, setRangeState] = React.useState(defaultRange ?? ranges[0] ?? "1D")
  const range = rangeProp ?? rangeState
  const [scrub, setScrub] = React.useState<number | null>(null)
  const compact = layout === "compact"
  const points = toPoints(series?.[range])

  const places =
    decimals ??
    (price !== undefined && Math.abs(price) < 1
      ? 4
      : price !== undefined && price >= 10_000
        ? 0
        : 2)
  const money = React.useMemo(() => {
    try {
      return new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
        minimumFractionDigits: places,
        maximumFractionDigits: places,
      })
    } catch {
      return new Intl.NumberFormat(locale, {
        minimumFractionDigits: places,
        maximumFractionDigits: places,
      })
    }
  }, [locale, currency, places])
  const pct = React.useMemo(
    () =>
      new Intl.NumberFormat(locale, {
        style: "percent",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
        signDisplay: "exceptZero",
      }),
    [locale],
  )

  if (error) {
    return (
      <div
        data-slot="ticker-card"
        data-ticker-state="error"
        role="alert"
        className={cn(surface, "gap-2 p-4", className)}
        {...props}
      >
        <div className="flex items-center gap-2">
          <CircleAlertIcon aria-hidden="true" className="text-chatcn-red size-4 shrink-0" />
          <span className="font-medium">{labels.unavailable(symbol)}</span>
        </div>
        <p className="chatcn-text-13 text-chatcn-fg-subtle ps-6 text-pretty">{error}</p>
        {onRetry ? (
          <Button size="sm" variant="outline" className="ms-6 self-start" onClick={onRetry}>
            <RotateCcwIcon />
            {labels.retry}
          </Button>
        ) : null}
      </div>
    )
  }

  if (loading || price === undefined) {
    return (
      <div
        data-slot="ticker-card"
        data-ticker-state="loading"
        aria-busy="true"
        className={cn(surface, compact && "flex-row items-center gap-4 p-3", className)}
        {...props}
      >
        <span className="sr-only">{labels.loading(symbol)}</span>
        {compact ? (
          <>
            <span aria-hidden="true" className="flex flex-1 flex-col gap-2">
              <span className="bg-chatcn-fill rounded-chatcn-xs h-3.5 w-14" />
              <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-24" />
            </span>
            <span aria-hidden="true" className="bg-chatcn-fill rounded-chatcn-xs h-6 w-20" />
            <span aria-hidden="true" className="flex flex-col items-end gap-2">
              <span className="bg-chatcn-fill rounded-chatcn-xs h-3.5 w-16" />
              <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-12" />
            </span>
          </>
        ) : (
          <div aria-hidden="true" className="flex flex-col gap-3 p-4">
            <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-32" />
            <span className="bg-chatcn-fill rounded-chatcn-xs h-8 w-36" />
            <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-24" />
            <span className="bg-chatcn-fill rounded-chatcn-sm mt-2 h-28 w-full" />
            <span className="bg-chatcn-fill rounded-chatcn-md h-7 w-48" />
          </div>
        )}
      </div>
    )
  }

  const oneDay = range === "1D" || range === "24H"
  const base = oneDay && previousClose !== undefined ? previousClose : points[0]?.v
  const active = scrub !== null ? points[scrub] : undefined
  const shown = active?.v ?? price
  const change = base !== undefined ? shown - base : undefined
  const ratio = change !== undefined && base ? change / base : undefined
  const dir = change === undefined || Math.abs(change) < 1e-9 ? "flat" : change > 0 ? "up" : "down"
  const tone =
    dir === "up"
      ? "text-chatcn-green"
      : dir === "down"
        ? "text-chatcn-red"
        : "text-chatcn-fg-subtle"
  const Arrow = dir === "down" ? ArrowDownRightIcon : ArrowUpRightIcon
  const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "-" : ""}${money.format(Math.abs(v))}`
  const spokenChange =
    change !== undefined && ratio !== undefined
      ? labels.change(
          dir,
          money.format(Math.abs(change)),
          pct.format(Math.abs(ratio)).replace("+", ""),
        )
      : ""
  const period = active ? active.t : rangeWord(range)

  const changeLine =
    change !== undefined && ratio !== undefined ? (
      <span className={cn("inline-flex items-center gap-1 tabular-nums", tone)}>
        {dir === "flat" ? null : <Arrow aria-hidden="true" className="size-3.5 shrink-0" />}
        <span className="sr-only">{spokenChange}</span>
        <span aria-hidden="true">
          {signed(change)} ({pct.format(ratio)})
        </span>
      </span>
    ) : null

  const marketLine = market ? (
    <span
      className={cn(
        "inline-flex items-center gap-1.5",
        market.state === "open" ? "text-chatcn-green" : "text-chatcn-fg-subtle",
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-[2px] bg-current" />
      {market.label ??
        (market.state === "open"
          ? labels.marketOpen
          : market.state === "pre"
            ? labels.preMarket
            : market.state === "post"
              ? labels.afterHours
              : labels.marketClosed)}
    </span>
  ) : null

  const staleNote = stale ? (
    <span className="text-chatcn-amber inline-flex items-center gap-1">
      <ClockIcon aria-hidden="true" className="size-3.5 shrink-0" />
      {typeof stale === "string" ? stale : labels.stale}
    </span>
  ) : null

  const chartLabel = points.length
    ? labels.chart(
        symbol,
        rangeWord(range),
        money.format(Math.min(...points.map((p) => p.v))),
        money.format(Math.max(...points.map((p) => p.v))),
      )
    : ""

  if (compact) {
    return (
      <div
        data-slot="ticker-card"
        data-ticker-state={dir}
        data-layout="compact"
        className={cn(surface, "flex-row items-center gap-4 p-3 ps-4", className)}
        {...props}
      >
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-medium tracking-tight">{symbol}</span>
          <span className="chatcn-text-12 text-chatcn-fg-subtle truncate">{name}</span>
        </div>
        {points.length > 1 ? (
          <div className="w-20 shrink-0 sm:w-24">
            <PriceChart
              points={points}
              compact
              scrub={null}
              format={money.format}
              label={chartLabel}
            />
          </div>
        ) : null}
        <div className="flex shrink-0 flex-col items-end text-end">
          <span className="font-medium tabular-nums">{money.format(price)}</span>
          {change !== undefined && ratio !== undefined ? (
            <span
              className={cn("chatcn-text-12 inline-flex items-center gap-0.5 tabular-nums", tone)}
            >
              {dir === "flat" ? null : <Arrow aria-hidden="true" className="size-3 shrink-0" />}
              <span className="sr-only">{spokenChange}</span>
              <span aria-hidden="true">{pct.format(ratio)}</span>
            </span>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div
      data-slot="ticker-card"
      data-ticker-state={dir}
      data-layout="full"
      className={cn(surface, className)}
      {...props}
    >
      <div className="flex flex-col gap-1 px-4 pt-4">
        <div className="chatcn-text-13 flex min-w-0 items-baseline gap-2">
          <span className="text-chatcn-fg font-medium tracking-tight">{symbol}</span>
          {name ? <span className="text-chatcn-fg-subtle min-w-0 truncate">{name}</span> : null}
          {exchange ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle ms-auto shrink-0">
              {exchange}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="chatcn-text-32 text-chatcn-fg leading-tight font-medium tracking-tight tabular-nums">
            {money.format(shown)}
          </span>
          <span className="chatcn-text-14 flex items-baseline gap-2">
            {changeLine}
            <span className="chatcn-text-13 text-chatcn-fg-subtle tabular-nums">{period}</span>
          </span>
        </div>
      </div>

      <div className="px-4 pt-3">
        {points.length > 1 ? (
          <PriceChart
            points={points}
            baseline={oneDay ? previousClose : undefined}
            scrub={scrub}
            onScrub={setScrub}
            format={money.format}
            label={chartLabel}
          />
        ) : (
          <div className="rounded-chatcn-sm bg-chatcn-bg-subtle chatcn-text-13 text-chatcn-fg-subtle flex h-28 flex-col items-center justify-center gap-1.5 text-center">
            <ChartLineIcon aria-hidden="true" className="size-4" />
            {labels.noHistory}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-3 pb-4">
        {ranges.length > 1 ? (
          <ToggleGroup
            value={[range]}
            onValueChange={(next) => {
              const picked = next[0]
              if (!picked) return
              setScrub(null)
              setRangeState(picked)
              onRangeChange?.(picked)
            }}
            aria-label={labels.range}
            className="bg-chatcn-fill rounded-chatcn-md flex h-7 items-center gap-0.5 p-0.5 pointer-coarse:h-11"
          >
            {ranges.map((r) => (
              <Toggle
                key={r}
                value={r}
                aria-label={rangeWord(r) === r ? r : `${r}, ${rangeWord(r)}`}
                className={cn(
                  "chatcn-focus rounded-chatcn-sm chatcn-text-12 inline-flex h-full min-w-9 items-center justify-center px-2 font-medium tabular-nums",
                  "text-chatcn-fg-subtle ease-chatcn-standard transition-[color,background-color,box-shadow] duration-150",
                  "hover:text-chatcn-fg data-[pressed]:bg-chatcn-card data-[pressed]:text-chatcn-fg data-[pressed]:shadow-chatcn-xs",
                )}
              >
                {r}
              </Toggle>
            ))}
          </ToggleGroup>
        ) : (
          <span />
        )}
        <span className="chatcn-text-12 text-chatcn-fg-subtle flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
          {marketLine}
          {staleNote ? (
            <>
              {marketLine ? <span aria-hidden="true">·</span> : null}
              {staleNote}
            </>
          ) : updated ? (
            <>
              {marketLine ? <span aria-hidden="true">·</span> : null}
              <span className="tabular-nums">{updated}</span>
            </>
          ) : null}
        </span>
      </div>
    </div>
  )
}

export type { TickerCardLabels, TickerCardProps, TickerMarket, TickerPoint, TickerSeries }
export { TickerCard }
