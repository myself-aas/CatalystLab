"use client"

import * as React from "react"
import { formatResetTime, useChatcnSettingsCountdown } from "@/hooks/use-chatcn-settings-countdown"
import { LockIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * UsageMeter
 * -----------------------------------------------------------------------------------------------*/

interface UsageMeterProps extends Omit<React.ComponentProps<"section">, "title"> {
  title?: React.ReactNode
  /** Plan name next to the title: "Pro". */
  plan?: React.ReactNode
  description?: React.ReactNode
  /** The upgrade slot, or any action on the end side of the header. */
  action?: React.ReactNode
  /** Footer line under the meters, such as "Usage updates every few minutes". */
  footer?: React.ReactNode
}

/**
 * Plan usage: one `UsageMeterItem` per limit (session, weekly, per model, credits), each with a
 * bar, tabular numbers and when it resets. A title row carries the plan and an upgrade slot.
 */
function UsageMeter({
  title = "Plan usage",
  plan,
  description,
  action,
  footer,
  className,
  children,
  ...props
}: UsageMeterProps) {
  const id = React.useId()
  return (
    <section
      aria-labelledby={id}
      data-slot="usage-meter"
      className={cn("chatcn-text-14 text-chatcn-fg flex min-w-0 flex-col gap-4", className)}
      {...props}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
          <h3 id={id} className="chatcn-text-14 text-chatcn-fg flex items-center gap-2 font-medium">
            {title}
            {plan ? (
              <span className="chatcn-text-12 text-chatcn-fg-muted rounded-chatcn-xs inline-flex h-5 items-center px-1.5 font-medium shadow-[inset_0_0_0_1px_var(--chatcn-border)]">
                {plan}
              </span>
            ) : null}
          </h3>
          {description ? (
            <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{description}</p>
          ) : null}
        </div>
        {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
      </div>
      <div className="flex flex-col gap-5">{children}</div>
      {footer ? <p className="chatcn-text-12 text-chatcn-fg-subtle text-pretty">{footer}</p> : null}
    </section>
  )
}

/* -------------------------------------------------------------------------------------------------
 * UsageMeterItem
 * -----------------------------------------------------------------------------------------------*/

type UsageLevel = "normal" | "warning" | "exhausted"

interface UsageMeterItemProps extends Omit<React.ComponentProps<"div">, "children"> {
  label: React.ReactNode
  /** Amount used, in `unit`s. For a percentage-only limit, pass a fraction with `limit={1}`. */
  used: number
  limit: number
  /** "messages", "credits", "hours". Omit to show a percentage instead of counts. */
  unit?: string
  /** When the limit resets. Shows "Resets in 3 h 12 m" ticking down, or a wall clock past a day. */
  resetsAt?: number | Date | string
  /** Override the reset line, for limits that never reset ("Monthly credits roll over"). */
  resetLabel?: React.ReactNode
  /** Fraction at which the meter warns. Default 0.8. */
  warnAt?: number
  /** Extra usage is on: past the limit the bar stays full and the overage shows as text. */
  overage?: React.ReactNode
  /** An admin set this limit. Shows a lock and this note. */
  adminNote?: React.ReactNode
  /** Called once when `resetsAt` passes, so you can refetch. */
  onReset?: () => void
  /** Format numbers. Default `toLocaleString`. */
  format?: (n: number) => string
}

function levelOf(fraction: number, warnAt: number): UsageLevel {
  if (fraction >= 1) return "exhausted"
  if (fraction >= warnAt) return "warning"
  return "normal"
}

/**
 * One limit. Under the warning line the bar wears the accent; past it, amber; at the limit, red,
 * and the percentage turns into a Limit reached tag. The words and the weight shift carry the
 * warning too, so it survives grayscale and forced colors.
 */
function UsageMeterItem({
  label,
  used,
  limit,
  unit,
  resetsAt,
  resetLabel,
  warnAt = 0.8,
  overage,
  adminNote,
  onReset,
  format = (n) => n.toLocaleString(),
  className,
  ...props
}: UsageMeterItemProps) {
  const fraction = limit > 0 ? used / limit : 0
  const shown = Math.max(0, Math.min(1, fraction))
  const level = levelOf(fraction, warnAt)
  const percent = Math.min(100, Math.round(fraction * 100))
  const countdown = useChatcnSettingsCountdown(resetsAt, { onDone: onReset })
  const labelId = React.useId()
  const over = overage !== undefined && overage !== null && overage !== false

  const amount = unit
    ? `${format(Math.min(used, over ? used : limit))} / ${format(limit)} ${unit}`
    : `${percent}% used`

  let reset: React.ReactNode = resetLabel
  if (reset === undefined && countdown.at) {
    reset =
      countdown.remainingMs !== undefined && countdown.remainingMs < 86_400_000
        ? countdown.done
          ? "Resetting now"
          : `Resets in ${countdown.short}`
        : `Resets ${formatResetTime(countdown.at, countdown.now ?? countdown.at)}`
  }

  return (
    <div
      data-slot="usage-meter-item"
      data-usage-level={level}
      className={cn("flex min-w-0 flex-col gap-2", className)}
      {...props}
    >
      <div className="flex min-w-0 items-baseline justify-between gap-3">
        <span id={labelId} className="chatcn-text-13 text-chatcn-fg min-w-0 truncate font-medium">
          {label}
        </span>
        {level === "exhausted" && !over ? (
          <span className="chatcn-text-12 bg-chatcn-red-bg text-chatcn-red rounded-chatcn-xs inline-flex h-5 shrink-0 items-center px-1.5 font-medium shadow-[inset_0_0_0_1px_var(--chatcn-red-border)]">
            Limit reached
          </span>
        ) : (
          <span
            className={cn(
              "chatcn-text-12 shrink-0 tabular-nums",
              level === "normal" ? "text-chatcn-fg-subtle" : "text-chatcn-fg",
            )}
          >
            {amount}
          </span>
        )}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: native <meter> cannot be styled consistently across browsers */}
      <div
        role="meter"
        aria-labelledby={labelId}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
        aria-valuetext={unit ? `${format(used)} of ${format(limit)} ${unit}` : `${percent}% used`}
        className="bg-chatcn-fill-active relative h-1.5 w-full overflow-hidden rounded-full"
      >
        <span
          className={cn(
            "block h-full origin-left rounded-full rtl:origin-right",
            "ease-chatcn-out transition-[transform,background-color] duration-280 motion-reduce:transition-none",
            level === "normal"
              ? "bg-chatcn-accent"
              : level === "warning"
                ? "bg-chatcn-amber"
                : "bg-chatcn-red",
            "forced-colors:bg-[CanvasText]",
          )}
          style={{ transform: `scaleX(${shown})` }}
        />
        {/* The warning line, so people can see how close they are before it changes. */}
        {level === "normal" && warnAt < 1 ? (
          <span
            aria-hidden="true"
            className="bg-chatcn-bg absolute inset-y-0 w-px"
            style={{ insetInlineStart: `${warnAt * 100}%` }}
          />
        ) : null}
      </div>
      {reset || over || adminNote ? (
        <div className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
          {reset ? (
            countdown.at && resetLabel === undefined ? (
              // The other reading on hover: the wall clock under a day, the time left past it.
              <time
                dateTime={countdown.at.toISOString()}
                title={
                  countdown.remainingMs !== undefined && countdown.remainingMs < 86_400_000
                    ? formatResetTime(countdown.at, countdown.now ?? countdown.at)
                    : `In ${countdown.short}`
                }
              >
                {reset}
              </time>
            ) : (
              <span>{reset}</span>
            )
          ) : null}
          {over ? <span className="text-chatcn-fg-muted">{overage}</span> : null}
          {adminNote ? (
            <span className="inline-flex items-center gap-1">
              <LockIcon aria-hidden="true" className="size-3" />
              {adminNote}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export type { UsageLevel, UsageMeterItemProps, UsageMeterProps }
export { UsageMeter, UsageMeterItem }
