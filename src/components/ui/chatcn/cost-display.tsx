"use client"

import type * as React from "react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/chatcn/popover"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface CostLine {
  /** Stable key: `input`, `cached`, `output`, `reasoning`, `tools`. */
  key: string
  label: string
  /** Token count, when the line is token priced. */
  tokens?: number
  /** Count of something else: 3 searches, 12 tool calls. */
  count?: number
  /** Cost of this line in `currency`. */
  cost: number
}

interface CostDisplayProps extends Omit<React.ComponentProps<"button">, "children"> {
  /** Total cost in `currency`. Defaults to the sum of `breakdown`. */
  cost?: number
  breakdown?: CostLine[]
  /** ISO 4217 code. Default `USD`. */
  currency?: string
  locale?: string
  /** `message`: a quiet inline figure for message meta. `run`: a summary block for a whole agent run. */
  variant?: "message" | "run"
  /** Model id for the popover heading, set in mono. */
  model?: React.ReactNode
  /** Price note under the breakdown: "$3 / M input, $15 / M output". */
  pricing?: React.ReactNode
  /** The run is still going: the total reads "so far" and keeps updating in place. */
  live?: boolean
  /** Extra facts for the run summary: steps, duration, tokens. */
  stats?: { label: string; value: React.ReactNode }[]
}

/* -------------------------------------------------------------------------------------------------
 * Formatting
 * -----------------------------------------------------------------------------------------------*/

const THIN = " "

/** Token count with thin-space grouping: 48 210. */
function formatTokenCount(n: number) {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, THIN)
}

/**
 * Money at the precision that matters: `$1.84`, `$0.042`, `$0.0031`, and `<$0.0001` for dust.
 * Small amounts keep two significant figures so per-message costs stay comparable.
 */
function formatCost(value: number, currency = "USD", locale?: string) {
  const make = (digits: number) =>
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
  if (value === 0) return make(2).format(0)
  if (Math.abs(value) < 0.0001) return `<${make(4).format(0.0001)}`
  if (Math.abs(value) >= 1) return make(2).format(value)
  const digits = Math.min(4, Math.max(2, 1 - Math.floor(Math.log10(Math.abs(value)))))
  return make(digits).format(value)
}

/* -------------------------------------------------------------------------------------------------
 * Breakdown
 * -----------------------------------------------------------------------------------------------*/

/** The chart palette in order, matching the context meter. Each row also carries its label. */
const SHADES = [
  "bg-chatcn-chart-1",
  "bg-chatcn-chart-2",
  "bg-chatcn-chart-3",
  "bg-chatcn-chart-4",
  "bg-chatcn-chart-5",
  "bg-chatcn-chart-6",
]

function CostBreakdown({
  lines,
  total,
  currency,
  locale,
  model,
  pricing,
}: {
  lines: CostLine[]
  total: number
  currency: string
  locale?: string
  model?: React.ReactNode
  pricing?: React.ReactNode
}) {
  return (
    <div data-slot="cost-breakdown" className="flex flex-col gap-3 p-3.5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="chatcn-text-13 text-chatcn-fg font-medium">Cost breakdown</p>
        {model ? (
          <span className="chatcn-text-12 text-chatcn-fg-subtle truncate font-mono">{model}</span>
        ) : null}
      </div>
      {total > 0 ? (
        <span
          aria-hidden="true"
          className="bg-chatcn-fill-active flex h-1.5 w-full gap-px overflow-hidden rounded-full"
        >
          {lines.map((line, i) => (
            <span
              key={line.key}
              className={cn("h-full shrink-0", SHADES[i % SHADES.length])}
              style={{ width: `${(line.cost / total) * 100}%` }}
            />
          ))}
        </span>
      ) : null}
      <table className="chatcn-text-12 w-full tabular-nums">
        <thead className="sr-only">
          <tr>
            <th>Item</th>
            <th>Usage</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, i) => (
            <tr key={line.key} className="h-6">
              <td className="text-chatcn-fg-muted">
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn("size-1.5 shrink-0 rounded-full", SHADES[i % SHADES.length])}
                  />
                  {line.label}
                </span>
              </td>
              <td className="text-chatcn-fg-subtle text-end">
                {line.tokens !== undefined
                  ? formatTokenCount(line.tokens)
                  : line.count !== undefined
                    ? `${line.count}×`
                    : ""}
              </td>
              <td className="text-chatcn-fg w-20 text-end">
                {formatCost(line.cost, currency, locale)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-chatcn-border h-8 border-t">
            <th scope="row" className="text-chatcn-fg text-start font-medium">
              Total
            </th>
            <td />
            <td className="text-chatcn-fg text-end font-medium">
              {formatCost(total, currency, locale)}
            </td>
          </tr>
        </tfoot>
      </table>
      {pricing ? (
        <p className="chatcn-text-12 text-chatcn-fg-subtle text-pretty">{pricing}</p>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * CostDisplay
 * -----------------------------------------------------------------------------------------------*/

/**
 * What a message or a run cost, in tabular figures, with the breakdown one click away: input,
 * cached input, output, reasoning and tool calls, each with tokens and cost. Updates in place
 * while a run is live; numbers never count up.
 */
function CostDisplay({
  cost,
  breakdown = [],
  currency = "USD",
  locale,
  variant = "message",
  model,
  pricing,
  live = false,
  stats = [],
  className,
  ...props
}: CostDisplayProps) {
  const total = cost ?? breakdown.reduce((sum, line) => sum + line.cost, 0)
  const text = formatCost(total, currency, locale)
  const hasBreakdown = breakdown.length > 0

  const panel = hasBreakdown ? (
    <PopoverContent
      aria-label="Cost breakdown"
      side={variant === "run" ? "bottom" : "top"}
      align="start"
      className="w-72 p-0"
    >
      <CostBreakdown
        lines={breakdown}
        total={total}
        currency={currency}
        locale={locale}
        model={model}
        pricing={pricing}
      />
    </PopoverContent>
  ) : null

  if (variant === "run") {
    return (
      <div
        data-slot="cost-display"
        data-variant="run"
        data-live={live ? "" : undefined}
        // Two shared rows: every caption sits on one baseline and every figure on another, and each
        // column holds a minimum width so live values never push their neighbours.
        className={cn(
          "grid min-w-0 grid-flow-col grid-rows-[auto_auto] items-baseline justify-start gap-x-6 gap-y-0.5 sm:gap-x-8",
          className,
        )}
      >
        <Popover>
          <PopoverTrigger
            disabled={!hasBreakdown}
            // Starts with the visible caption and amount, so voice control can say what it sees.
            aria-label={`${live ? "Cost so far" : "Run cost"} ${text}. Show breakdown`}
            className={cn(
              "chatcn-focus rounded-chatcn-md group/cost row-span-2 -mx-2 -my-1 grid grid-rows-subgrid items-baseline justify-items-start px-2 py-1 text-start",
              "hover:bg-chatcn-fill-hover data-[popup-open]:bg-chatcn-fill transition-colors duration-150",
              "disabled:pointer-events-none",
            )}
            {...props}
          >
            <span className="chatcn-text-12 text-chatcn-fg-subtle">
              {live ? "Cost so far" : "Run cost"}
            </span>
            <span className="chatcn-text-24 text-chatcn-fg font-medium tracking-[-0.01em] tabular-nums">
              {text}
            </span>
          </PopoverTrigger>
          {panel}
        </Popover>
        {stats.map((stat) => (
          <div
            key={stat.label}
            data-slot="cost-display-stat"
            className="row-span-2 grid min-w-16 grid-rows-subgrid items-baseline"
          >
            <span className="chatcn-text-12 text-chatcn-fg-subtle">{stat.label}</span>
            <span className="chatcn-text-14 text-chatcn-fg whitespace-nowrap tabular-nums">
              {stat.value}
            </span>
          </div>
        ))}
      </div>
    )
  }

  if (!hasBreakdown) {
    return (
      <span
        data-slot="cost-display"
        data-variant="message"
        className={cn("chatcn-text-12 text-chatcn-fg-subtle tabular-nums", className)}
      >
        {text}
      </span>
    )
  }

  return (
    <Popover>
      <PopoverTrigger
        data-slot="cost-display"
        data-variant="message"
        aria-label={`${text}, message cost. Show breakdown`}
        className={cn(
          "chatcn-focus rounded-chatcn-xs chatcn-text-12 text-chatcn-fg-subtle relative -mx-1 inline-flex h-5 items-center px-1 tabular-nums",
          "hover:bg-chatcn-fill-hover hover:text-chatcn-fg data-[popup-open]:bg-chatcn-fill data-[popup-open]:text-chatcn-fg transition-colors duration-150",
          "pointer-coarse:after:absolute pointer-coarse:after:-inset-3 pointer-coarse:after:content-['']",
          className,
        )}
        {...props}
      >
        {text}
      </PopoverTrigger>
      {panel}
    </Popover>
  )
}

export type { CostDisplayProps, CostLine }
export { CostDisplay, formatCost, formatTokenCount }
