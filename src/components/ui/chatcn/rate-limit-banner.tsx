"use client"

import type * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { formatResetTime, useChatcnSettingsCountdown } from "@/hooks/use-chatcn-settings-countdown"
import { CheckIcon, ClockIcon, HourglassIcon, XIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/** `approaching`: a few left, keep going. `reached`: sending is paused until the reset. */
type RateLimitState = "approaching" | "reached"

interface RateLimitBannerProps extends Omit<React.ComponentProps<"div">, "title"> {
  state: RateLimitState
  /** What is left, for `approaching`: 5. */
  remaining?: number
  /** What the limit counts. Default "messages". */
  unit?: string
  /** When the limit resets. Drives the live countdown. */
  resetsAt?: number | Date | string
  /** The model that hit the limit, for the copy: "Claude Opus 5.5". */
  model?: string
  /** A model that still has room. Shows "Use {fallbackModel}". */
  fallbackModel?: string
  onSwitchModel?: () => void
  /** The upgrade slot, or another action. */
  action?: React.ReactNode
  /** Hide an `approaching` banner. Shows a close button. */
  onDismiss?: () => void
  /** Called once when the countdown ends, so you can lift the pause. */
  onReset?: () => void
  /** `docked` tucks under the composer's top edge; `inline` stands alone. Default `docked`. */
  variant?: "docked" | "inline"
  /** Override the main line. */
  title?: React.ReactNode
}

/**
 * Rate limit notice that docks above the composer. Approaching says how many are left and when
 * they reset, relative to now. Reached says when sending comes back, with a live countdown in tabular figures, and
 * offers a model that still has room. Screen readers hear the state, never each second.
 */
function RateLimitBanner({
  state,
  remaining,
  unit = "messages",
  resetsAt,
  model,
  fallbackModel,
  onSwitchModel,
  action,
  onDismiss,
  onReset,
  variant = "docked",
  title,
  className,
  ...props
}: RateLimitBannerProps) {
  const countdown = useChatcnSettingsCountdown(resetsAt, {
    onDone: onReset,
    interval: state === "reached" ? 1000 : "auto",
  })
  const resetTime = countdown.at
    ? formatResetTime(countdown.at, countdown.now ?? countdown.at)
    : undefined
  const reset = state === "reached" && countdown.done

  const one = unit.replace(/s$/, "")
  // Approaching reads relative to now ("resets in 2 h 24 m"), with the wall clock on hover.
  const resetsIn =
    countdown.at && !countdown.done ? (
      <>
        {", resets in "}
        <time
          dateTime={countdown.at.toISOString()}
          title={resetTime}
          className="tabular-nums"
          data-slot="rate-limit-resets-in"
        >
          {countdown.short}
        </time>
      </>
    ) : null
  const main =
    title ??
    (reset ? (
      "Your limit has reset"
    ) : state === "approaching" ? (
      <>
        {remaining !== undefined
          ? `${remaining} ${remaining === 1 ? one : unit} left`
          : "You're close to your limit"}
        {resetsIn}
      </>
    ) : (
      `You've reached your ${model ? `${model} ` : ""}limit`
    ))

  const sub = reset
    ? "You can send messages again."
    : state === "reached"
      ? resetTime
        ? `Sending resumes at ${resetTime}.`
        : "Sending resumes when the limit resets."
      : fallbackModel
        ? `Switch to ${fallbackModel} when you run out.`
        : undefined

  return (
    <div
      role="status"
      data-slot="rate-limit-banner"
      data-rate-limit-state={reset ? "reset" : state}
      data-variant={variant}
      className={cn(
        "chatcn-text-13 bg-chatcn-bg-subtle flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 py-2 ps-3.5 pe-2",
        "shadow-chatcn-border forced-colors:outline-1 forced-colors:outline-solid",
        "ease-chatcn-out transition-[opacity,translate] duration-200 starting:translate-y-1 starting:opacity-0",
        "motion-reduce:starting:translate-y-0",
        variant === "docked"
          ? "rounded-t-chatcn-xl mx-3 -mb-px pb-[calc(0.5rem+1px)]"
          : "rounded-chatcn-lg",
        className,
      )}
      {...props}
    >
      <span
        key={reset ? "reset" : state}
        aria-hidden="true"
        className={cn(
          "grid size-4 shrink-0 place-items-center [&_svg]:size-4",
          "motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]",
          reset
            ? "text-chatcn-green"
            : state === "reached"
              ? "text-chatcn-red"
              : "text-chatcn-amber",
        )}
      >
        {reset ? <CheckIcon /> : state === "reached" ? <HourglassIcon /> : <ClockIcon />}
      </span>

      {/* The copy keeps a readable width; on a narrow row the actions wrap under it instead. */}
      <p className="flex min-w-[min(12rem,100%)] flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-chatcn-fg font-medium">{main}</span>
        {sub ? <span className="text-chatcn-fg-muted">{sub}</span> : null}
      </p>

      {state === "reached" && !reset && countdown.remainingMs !== undefined ? (
        <span
          aria-hidden="true"
          data-slot="rate-limit-countdown"
          className="chatcn-text-13 text-chatcn-fg shrink-0 font-medium tabular-nums"
        >
          {countdown.clock}
        </span>
      ) : null}

      {(fallbackModel && onSwitchModel && !reset) ||
      action ||
      (onDismiss && state === "approaching") ? (
        <div className="flex shrink-0 items-center gap-1.5">
          {fallbackModel && onSwitchModel && !reset ? (
            <Button
              size="sm"
              variant={state === "reached" ? "solid" : "outline"}
              onClick={onSwitchModel}
              className="pointer-coarse:h-11"
            >
              Use {fallbackModel}
            </Button>
          ) : null}
          {reset ? null : action}
          {onDismiss && state === "approaching" ? (
            <Button
              size="icon-sm"
              aria-label="Dismiss"
              onClick={onDismiss}
              className="pointer-coarse:size-11"
            >
              <XIcon />
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export type { RateLimitBannerProps, RateLimitState }
export { RateLimitBanner }
