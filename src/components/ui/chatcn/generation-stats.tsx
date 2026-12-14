"use client"

import * as React from "react"
import { buttonVariants } from "@/components/ui/chatcn/button"
import { formatCost, formatTokenCount } from "@/components/ui/chatcn/cost-display"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/chatcn/popover"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { CircleXIcon, InfoIcon, TriangleAlertIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/** AI SDK finish reasons, plus any string a provider sends. */
type GenerationFinishReason =
  | "stop"
  | "length"
  | "tool-calls"
  | "content-filter"
  | "error"
  | "other"
  | "unknown"
  | (string & {})

type GenerationStatField = "model" | "ttft" | "speed" | "tokens" | "duration" | "cost" | "finish"

interface GenerationStatsData {
  /** Model id, set in mono. */
  model?: string
  /** Time to first token in ms. */
  ttftMs?: number
  /** Output tokens per second. */
  tokensPerSecond?: number
  inputTokens?: number
  /** Input tokens served from the prompt cache. Shown under input in the breakdown. */
  cachedInputTokens?: number
  outputTokens?: number
  /** Reasoning tokens. Shown under output in the breakdown. */
  reasoningTokens?: number
  /** Total generation time in ms. */
  durationMs?: number
  /** Cost in `currency`. */
  cost?: number
  finishReason?: GenerationFinishReason
}

interface GenerationStatsProps
  extends GenerationStatsData,
    Omit<React.ComponentProps<"div">, "children"> {
  /**
   * `inline`: one quiet line of figures for under a response. `popover`: an info button that opens
   * the full breakdown on hover or click. `panel`: the breakdown in place, for a dev panel.
   */
  variant?: "inline" | "popover" | "panel"
  /**
   * The response is still streaming. TTFT, speed and output tokens reserve their slots from the
   * start and every figure holds a fixed width while it updates, so the line never shifts. The
   * finish reason reads Streaming.
   */
  live?: boolean
  /** Inline fields, in order. Defaults to model, TTFT, speed, tokens, cost and finish reason. */
  fields?: GenerationStatField[]
  /** ISO 4217 code. Default `USD`. */
  currency?: string
  locale?: string
  /** Label of the popover trigger. Default "Generation stats". */
  label?: string
  /** Popover only: start open. */
  defaultOpen?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Formatting
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "

function formatMs(ms: number) {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}${NBSP}ms`
  const s = ms / 1000
  if (s < 10) return `${s.toFixed(2)}${NBSP}s`
  if (s < 60) return `${s.toFixed(1)}${NBSP}s`
  const t = Math.round(s)
  return `${Math.floor(t / 60)}${NBSP}m ${t % 60}${NBSP}s`
}

function formatSpeed(tps: number) {
  return `${tps < 10 ? tps.toFixed(1) : Math.round(tps)}${NBSP}tok/s`
}

const FINISH: Record<string, { label: string; tone?: "amber" | "red"; hint?: string }> = {
  stop: { label: "Complete" },
  "tool-calls": { label: "Tool call" },
  length: {
    label: "Max tokens",
    tone: "amber",
    hint: "The answer was cut off. Raise the output token limit to let it finish.",
  },
  "content-filter": {
    label: "Filtered",
    tone: "amber",
    hint: "The provider's content filter stopped the response. Rephrase the prompt and retry.",
  },
  error: {
    label: "Error",
    tone: "red",
    hint: "The provider returned an error mid-stream. Retry the response.",
  },
  other: { label: "Other" },
  unknown: { label: "Unknown" },
}

function finishInfo(reason: string) {
  return FINISH[reason] ?? { label: reason.charAt(0).toUpperCase() + reason.slice(1) }
}

const DEFAULT_FIELDS: GenerationStatField[] = ["model", "ttft", "speed", "tokens", "cost", "finish"]

/* -------------------------------------------------------------------------------------------------
 * Inline line
 * -----------------------------------------------------------------------------------------------*/

/**
 * A number that holds its width while live. Tabular digits are 1ch wide, so a min width in ch
 * reserves room for the longest value the field will reach and nothing beside it moves. Units sit
 * outside the slot so the count is exact. Before a value arrives the slot holds a quiet bar at the
 * digits' x-height and width: the line already has its final shape, and the number lands in place.
 */
function Figure({ live, width, text }: { live: boolean; width: number; text?: string }) {
  if (text === undefined) {
    return (
      <span
        data-slot="generation-stats-pending"
        className="inline-flex h-[1lh] items-center justify-end"
        style={{ width: `${width}ch` }}
      >
        <span aria-hidden="true" className="bg-chatcn-fill-active h-1.5 w-full rounded-full" />
        <span className="sr-only">Waiting</span>
      </span>
    )
  }
  const cut = text.lastIndexOf(NBSP)
  const value = cut >= 0 ? text.slice(0, cut) : text
  const unit = cut >= 0 ? text.slice(cut + 1) : undefined
  return (
    <span className="inline-flex items-baseline gap-1">
      <span
        className={cn("text-chatcn-fg-muted inline-block tabular-nums", live && "text-end")}
        style={live ? { display: "inline-block", minWidth: `${width}ch` } : undefined}
      >
        {value}
      </span>
      {unit ? <span>{unit}</span> : null}
    </span>
  )
}

function Item({
  label,
  field,
  children,
}: {
  label: string
  field: string
  children: React.ReactNode
}) {
  return (
    <div
      data-slot="generation-stats-item"
      data-field={field}
      className={cn(
        "flex min-w-0 items-center gap-1 whitespace-nowrap",
        // Every item leads with its separator; the list is pulled back by one separator and
        // clipped, so whichever item starts a line, its dot falls outside.
        "before:bg-chatcn-border-strong before:me-2 before:size-[3px] before:shrink-0 before:rounded-full before:content-['']",
      )}
    >
      <dt className="sr-only">{label}</dt>
      <dd dir="ltr" className="flex min-w-0 items-center gap-1">
        {children}
      </dd>
    </div>
  )
}

function InlineStats({
  data,
  fields,
  live,
  currency,
  locale,
  className,
  ...props
}: {
  data: GenerationStatsData
  fields: GenerationStatField[]
  live: boolean
  currency: string
  locale?: string
} & Omit<React.ComponentProps<"div">, "children">) {
  const items: React.ReactNode[] = []
  const unit = (text: string, u: string) => `${text}${NBSP}${u}`
  for (const field of fields) {
    switch (field) {
      case "model":
        if (data.model)
          items.push(
            <Item key={field} field={field} label="Model">
              <span className="text-chatcn-fg-muted min-w-0 truncate font-mono">{data.model}</span>
            </Item>,
          )
        break
      case "ttft":
        if (data.ttftMs !== undefined || live)
          items.push(
            <Item key={field} field={field} label="Time to first token">
              <span aria-hidden="true">TTFT</span>
              <Figure
                live={live}
                width={4}
                text={data.ttftMs !== undefined ? formatMs(data.ttftMs) : undefined}
              />
            </Item>,
          )
        break
      case "speed":
        if (data.tokensPerSecond !== undefined || live)
          items.push(
            <Item key={field} field={field} label="Speed">
              <Figure
                live={live}
                width={3}
                text={
                  data.tokensPerSecond !== undefined ? formatSpeed(data.tokensPerSecond) : undefined
                }
              />
              {data.tokensPerSecond === undefined ? <span>tok/s</span> : null}
            </Item>,
          )
        break
      case "tokens":
        if (data.inputTokens !== undefined || data.outputTokens !== undefined || live)
          items.push(
            <Item key={field} field={field} label="Tokens">
              <span className="inline-flex items-center gap-1.5">
                {data.inputTokens !== undefined ? (
                  <Figure
                    live={live}
                    width={5}
                    text={
                      data.inputTokens !== undefined
                        ? unit(formatTokenCount(data.inputTokens), "in")
                        : undefined
                    }
                  />
                ) : null}
                {data.outputTokens !== undefined || live ? (
                  <Figure
                    live={live}
                    width={5}
                    text={
                      data.outputTokens !== undefined
                        ? unit(formatTokenCount(data.outputTokens), "out")
                        : undefined
                    }
                  />
                ) : null}
                {live && data.outputTokens === undefined ? (
                  <span className="-ms-0.5">out</span>
                ) : null}
              </span>
            </Item>,
          )
        break
      case "duration":
        if (data.durationMs !== undefined)
          items.push(
            <Item key={field} field={field} label="Total time">
              <Figure
                live={live}
                width={4}
                text={data.durationMs !== undefined ? formatMs(data.durationMs) : undefined}
              />
            </Item>,
          )
        break
      case "cost":
        if (data.cost !== undefined)
          items.push(
            <Item key={field} field={field} label="Cost">
              <Figure
                live={live}
                width={6}
                text={data.cost !== undefined ? formatCost(data.cost, currency, locale) : undefined}
              />
            </Item>,
          )
        break
      case "finish":
        if (live) {
          items.push(
            <Item key={field} field={field} label="Status">
              <Spinner className="text-chatcn-blue size-3" />
              <span>Streaming</span>
            </Item>,
          )
        } else if (data.finishReason) {
          const info = finishInfo(data.finishReason)
          items.push(
            <Item key={field} field={field} label="Finish reason">
              {info.tone === "red" ? (
                <CircleXIcon aria-hidden="true" className="text-chatcn-red size-3 shrink-0" />
              ) : info.tone === "amber" ? (
                <TriangleAlertIcon
                  aria-hidden="true"
                  className="text-chatcn-amber size-3 shrink-0"
                />
              ) : null}
              <span
                className={cn(
                  info.tone === "red" && "text-chatcn-red",
                  info.tone === "amber" && "text-chatcn-fg",
                )}
              >
                {info.label}
              </span>
            </Item>,
          )
        }
        break
    }
  }

  return (
    <div
      data-slot="generation-stats"
      data-variant="inline"
      data-live={live ? "" : undefined}
      aria-busy={live || undefined}
      className={cn("chatcn-text-12 text-chatcn-fg-subtle min-w-0 overflow-hidden", className)}
      {...props}
    >
      <dl className="-ms-[11px] flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {items.length > 0 ? (
          items
        ) : (
          <div className="ms-[11px]">
            <dt className="sr-only">Generation stats</dt>
            <dd className="text-chatcn-fg-subtle">No stats reported</dd>
          </div>
        )}
      </dl>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Breakdown: the full list, in the popover or in a dev panel.
 * -----------------------------------------------------------------------------------------------*/

function Row({
  label,
  value,
  sub,
}: {
  label: string
  value?: React.ReactNode
  sub?: React.ReactNode
}) {
  return (
    <div
      data-slot="generation-stats-row"
      className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 py-1"
    >
      <dt className="text-chatcn-fg-muted">{label}</dt>
      <dd
        className={cn(
          "min-w-0 text-end tabular-nums",
          value === undefined ? "text-chatcn-fg-subtle" : "text-chatcn-fg",
        )}
      >
        <span className="block truncate">{value ?? "Not reported"}</span>
        {sub ? <span className="text-chatcn-fg-subtle block">{sub}</span> : null}
      </dd>
    </div>
  )
}

function GenerationStatsBreakdown({
  data,
  live = false,
  currency = "USD",
  locale,
  className,
  ...props
}: {
  data: GenerationStatsData
  live?: boolean
  currency?: string
  locale?: string
} & Omit<React.ComponentProps<"div">, "children">) {
  const finish = data.finishReason ? finishInfo(data.finishReason) : undefined
  const tokens = (n?: number) => (n !== undefined ? formatTokenCount(n) : undefined)

  return (
    <div
      data-slot="generation-stats-breakdown"
      className={cn("chatcn-text-12 flex min-w-0 flex-col", className)}
      {...props}
    >
      <dl className="flex flex-col">
        <Row
          label="Model"
          value={data.model ? <span className="font-mono">{data.model}</span> : undefined}
        />
        <Row
          label="Time to first token"
          value={data.ttftMs !== undefined ? formatMs(data.ttftMs) : undefined}
        />
        <Row
          label="Total time"
          value={data.durationMs !== undefined ? formatMs(data.durationMs) : undefined}
        />
        <Row
          label="Speed"
          value={data.tokensPerSecond !== undefined ? formatSpeed(data.tokensPerSecond) : undefined}
        />
      </dl>
      <span aria-hidden="true" className="bg-chatcn-border my-1.5 h-px" />
      <dl className="flex flex-col">
        <Row
          label="Input tokens"
          value={tokens(data.inputTokens)}
          sub={
            data.cachedInputTokens !== undefined && data.cachedInputTokens > 0
              ? `${formatTokenCount(data.cachedInputTokens)} cached`
              : undefined
          }
        />
        <Row
          label="Output tokens"
          value={tokens(data.outputTokens)}
          sub={
            data.reasoningTokens !== undefined && data.reasoningTokens > 0
              ? `${formatTokenCount(data.reasoningTokens)} reasoning`
              : undefined
          }
        />
        <Row
          label="Cost"
          value={data.cost !== undefined ? formatCost(data.cost, currency, locale) : undefined}
        />
      </dl>
      <span aria-hidden="true" className="bg-chatcn-border my-1.5 h-px" />
      <dl className="flex flex-col">
        <Row
          label="Finish reason"
          value={
            live ? (
              <span className="inline-flex items-center gap-1.5">
                <Spinner className="text-chatcn-blue size-3" />
                Streaming
              </span>
            ) : finish ? (
              <span className="inline-flex items-center gap-1.5">
                {finish.tone === "red" ? (
                  <CircleXIcon aria-hidden="true" className="text-chatcn-red size-3.5" />
                ) : finish.tone === "amber" ? (
                  <TriangleAlertIcon aria-hidden="true" className="text-chatcn-amber size-3.5" />
                ) : null}
                <span className={cn(finish.tone === "red" && "text-chatcn-red")}>
                  {finish.label}
                </span>
                <span className="text-chatcn-fg-subtle font-mono">{data.finishReason}</span>
              </span>
            ) : undefined
          }
        />
      </dl>
      {!live && finish?.hint ? (
        <p className="text-chatcn-fg-muted mt-1.5 text-pretty">{finish.hint}</p>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Popover with hover intent
 * -----------------------------------------------------------------------------------------------*/

/**
 * Opens on click, and on hover for a mouse after 300 ms. Hover state is ours, not the primitive's,
 * so the Radix variant behaves the same. Clicking while hover-opened pins it open.
 */
function StatsPopover({
  data,
  live,
  currency,
  locale,
  label,
  defaultOpen = false,
  className,
  ...props
}: {
  data: GenerationStatsData
  live: boolean
  currency: string
  locale?: string
  label: string
  defaultOpen?: boolean
} & Omit<React.ComponentProps<"div">, "children">) {
  const [open, setOpen] = React.useState(defaultOpen)
  const timer = React.useRef<number | undefined>(undefined)
  const byHover = React.useRef(false)
  const pressing = React.useRef(false)

  React.useEffect(() => () => window.clearTimeout(timer.current), [])

  const schedule = (next: boolean, ms: number) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      if (next) byHover.current = true
      else if (!byHover.current) return
      setOpen(next)
    }, ms)
  }
  const onEnter = (event: React.PointerEvent) => {
    if (event.pointerType !== "mouse") return
    if (open) window.clearTimeout(timer.current)
    else schedule(true, 300)
  }
  const onLeave = (event: React.PointerEvent) => {
    if (event.pointerType !== "mouse") return
    if (open) schedule(false, 150)
    else window.clearTimeout(timer.current)
  }

  return (
    <div
      data-slot="generation-stats"
      data-variant="popover"
      className={cn("inline-flex", className)}
      {...props}
    >
      <Popover
        open={open}
        onOpenChange={(next) => {
          window.clearTimeout(timer.current)
          // A click on a hover-opened popover pins it instead of closing it.
          if (!next && pressing.current && byHover.current) {
            byHover.current = false
            return
          }
          byHover.current = false
          setOpen(next)
        }}
      >
        <PopoverTrigger
          aria-label={label}
          onPointerEnter={onEnter}
          onPointerLeave={onLeave}
          onPointerDown={() => {
            pressing.current = true
            window.setTimeout(() => {
              pressing.current = false
            }, 0)
          }}
          className={cn(
            buttonVariants({ size: "icon-xs" }),
            "text-chatcn-fg-subtle data-[popup-open]:bg-chatcn-fill data-[popup-open]:text-chatcn-fg pointer-coarse:size-11",
          )}
        >
          <InfoIcon />
        </PopoverTrigger>
        <PopoverContent
          aria-label="Generation details"
          side="top"
          align="start"
          className="w-64 px-3.5 pt-3 pb-2.5"
          onPointerEnter={onEnter}
          onPointerLeave={onLeave}
        >
          <p className="chatcn-text-13 text-chatcn-fg mb-1.5 font-medium">{label}</p>
          <GenerationStatsBreakdown data={data} live={live} currency={currency} locale={locale} />
        </PopoverContent>
      </Popover>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * GenerationStats
 * -----------------------------------------------------------------------------------------------*/

/**
 * How a response was generated: model, time to first token, speed, tokens, cost and finish
 * reason. A quiet inline line under a message, an info popover, or a breakdown for dev panels.
 * Live figures update in place at fixed widths and never animate.
 */
function GenerationStats({
  model,
  ttftMs,
  tokensPerSecond,
  inputTokens,
  cachedInputTokens,
  outputTokens,
  reasoningTokens,
  durationMs,
  cost,
  finishReason,
  variant = "inline",
  live = false,
  fields = DEFAULT_FIELDS,
  currency = "USD",
  locale,
  label = "Generation stats",
  defaultOpen,
  className,
  ...props
}: GenerationStatsProps) {
  const data: GenerationStatsData = {
    model,
    ttftMs,
    tokensPerSecond,
    inputTokens,
    cachedInputTokens,
    outputTokens,
    reasoningTokens,
    durationMs,
    cost,
    finishReason,
  }

  if (variant === "popover") {
    return (
      <StatsPopover
        data={data}
        live={live}
        currency={currency}
        locale={locale}
        label={label}
        defaultOpen={defaultOpen}
        className={className}
        {...props}
      />
    )
  }

  if (variant === "panel") {
    return (
      <GenerationStatsBreakdown
        data-variant="panel"
        data={data}
        live={live}
        currency={currency}
        locale={locale}
        aria-busy={live || undefined}
        className={className}
        {...props}
      />
    )
  }

  return (
    <InlineStats
      data={data}
      fields={fields}
      live={live}
      currency={currency}
      locale={locale}
      className={className}
      {...props}
    />
  )
}

export type {
  GenerationFinishReason,
  GenerationStatField,
  GenerationStatsData,
  GenerationStatsProps,
}
export { formatMs as formatGenerationTime, GenerationStats, GenerationStatsBreakdown }
