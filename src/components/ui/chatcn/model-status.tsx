"use client"

import type * as React from "react"
import { Button, buttonVariants } from "@/components/ui/chatcn/button"
import {
  CircleCheckIcon,
  CircleXIcon,
  ClockIcon,
  ExternalLinkIcon,
  TriangleAlertIcon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ModelHealth = "operational" | "degraded" | "outage" | "maintenance"

const HEADLINE: Record<ModelHealth, (model: string) => string> = {
  operational: (m) => `${m} is back to normal`,
  degraded: (m) => `${m} is slower than usual`,
  outage: (m) => `${m} is unavailable`,
  maintenance: (m) => `${m} has scheduled maintenance`,
}

const LABEL: Record<ModelHealth, string> = {
  operational: "Operational",
  degraded: "Degraded",
  outage: "Outage",
  maintenance: "Maintenance",
}

/* -------------------------------------------------------------------------------------------------
 * ModelStatusDot
 * -----------------------------------------------------------------------------------------------*/

interface ModelStatusDotProps extends React.ComponentProps<"span"> {
  status: ModelHealth
  /** Show the word next to the dot. Default true: color is never the only signal. */
  showLabel?: boolean
}

/**
 * A 6 px status dot with its word, for a model picker row or a status line. Static: a pulsing
 * dot is decoration, and an outage is not a celebration.
 */
function ModelStatusDot({ status, showLabel = true, className, ...props }: ModelStatusDotProps) {
  return (
    <span
      data-slot="model-status-dot"
      data-model-health={status}
      className={cn(
        "chatcn-text-12 text-chatcn-fg-subtle inline-flex items-center gap-1.5",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          status === "operational" && "bg-chatcn-green",
          status === "degraded" && "bg-chatcn-amber",
          status === "outage" && "bg-chatcn-red",
          status === "maintenance" && "shadow-[inset_0_0_0_1.5px_var(--chatcn-blue)]",
          "forced-colors:bg-[CanvasText]",
        )}
      />
      {showLabel ? <span>{LABEL[status]}</span> : <span className="sr-only">{LABEL[status]}</span>}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ModelStatus
 * -----------------------------------------------------------------------------------------------*/

interface ModelStatusProps extends Omit<React.ComponentProps<"div">, "title"> {
  status: ModelHealth
  /** Model or service name: "Claude Opus 5.5". */
  model: string
  /** What people will notice and what to do, in one or two sentences. */
  message?: React.ReactNode
  /** When it started, or the maintenance window: "Since 14:05", "Oct 22, 02:00 to 03:00 UTC". */
  time?: React.ReactNode
  /** The status page. Opens in a new tab. */
  statusUrl?: string
  /** A model that is working. Shows "Use {fallbackModel}". */
  fallbackModel?: string
  onSwitchModel?: () => void
  onDismiss?: () => void
  /** Override the headline. */
  title?: React.ReactNode
}

/**
 * Degraded, outage or maintenance notice for a model or provider, with when it started, a link
 * to the status page and an optional switch to a model that works. `operational` is the
 * resolved state: show it briefly after an incident ends.
 */
function ModelStatus({
  status,
  model,
  message,
  time,
  statusUrl,
  fallbackModel,
  onSwitchModel,
  onDismiss,
  title,
  className,
  ...props
}: ModelStatusProps) {
  const icon =
    status === "outage" ? (
      <CircleXIcon className="text-chatcn-red" />
    ) : status === "degraded" ? (
      <TriangleAlertIcon className="text-chatcn-amber" />
    ) : status === "maintenance" ? (
      <ClockIcon className="text-chatcn-fg-muted" />
    ) : (
      <CircleCheckIcon className="text-chatcn-green" />
    )

  return (
    <div
      role={status === "outage" ? "alert" : "status"}
      data-slot="model-status"
      data-model-health={status}
      className={cn(
        "chatcn-text-13 bg-chatcn-bg-subtle shadow-chatcn-border rounded-chatcn-lg flex flex-wrap items-start gap-x-3 gap-y-2 py-2.5 ps-3.5 pe-2",
        "forced-colors:outline-1 forced-colors:outline-solid",
        "ease-chatcn-out transition-[opacity,translate] duration-200 starting:-translate-y-1 starting:opacity-0",
        "motion-reduce:starting:translate-y-0",
        className,
      )}
      {...props}
    >
      <span
        key={status}
        aria-hidden="true"
        className="mt-0.5 grid size-4 shrink-0 place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)] [&_svg]:size-4"
      >
        {icon}
      </span>
      <div className="flex min-w-[min(100%,14rem)] flex-1 flex-col gap-0.5">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-chatcn-fg font-medium">{title ?? HEADLINE[status](model)}</span>
          {time ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">{time}</span>
          ) : null}
        </p>
        {message ? <p className="text-chatcn-fg-muted text-pretty">{message}</p> : null}
      </div>
      <div className="flex shrink-0 items-center gap-1.5 self-center">
        {statusUrl ? (
          <a
            href={statusUrl}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ size: "sm" }), "pointer-coarse:h-11")}
          >
            View status
            <ExternalLinkIcon aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : null}
        {fallbackModel && onSwitchModel && status !== "operational" ? (
          <Button
            size="sm"
            variant="outline"
            onClick={onSwitchModel}
            className="pointer-coarse:h-11"
          >
            Use {fallbackModel}
          </Button>
        ) : null}
        {onDismiss ? (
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
    </div>
  )
}

export type { ModelHealth, ModelStatusDotProps, ModelStatusProps }
export { ModelStatus, ModelStatusDot }
