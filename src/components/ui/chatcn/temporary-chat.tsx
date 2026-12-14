"use client"

import { Toggle } from "@base-ui/react/toggle"
import type * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { CircleDashedIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * TemporaryChatToggle
 * -----------------------------------------------------------------------------------------------*/

interface TemporaryChatToggleProps extends React.ComponentProps<typeof Toggle> {
  /** `icon` for a header, `label` for a toolbar with room for the word. Default `icon`. */
  variant?: "icon" | "label"
  /** Visible label in the `label` variant and the tooltip text. Default "Temporary". */
  label?: string
  /** Keyboard shortcut shown in the tooltip, for example `⌘⇧I`. Bind it yourself. */
  shortcut?: React.ReactNode
}

/**
 * The header switch for a chat that stays out of history and memory. Pressed, it gets a dashed
 * ring: the same dashed edge the banner and thread use, so the mode reads at a glance without a
 * color.
 */
function TemporaryChatToggle({
  variant = "icon",
  label = "Temporary",
  shortcut,
  className,
  children,
  ...props
}: TemporaryChatToggleProps) {
  const toggle = (
    <Toggle
      aria-label={variant === "icon" ? "Temporary chat" : undefined}
      data-slot="temporary-chat-toggle"
      data-variant={variant}
      className={cn(
        "chatcn-focus inline-flex shrink-0 items-center justify-center gap-1.5 font-medium whitespace-nowrap select-none",
        "text-chatcn-fg-muted hover:bg-chatcn-fill-hover hover:text-chatcn-fg",
        "ease-chatcn-standard transition-[background-color,color,box-shadow,scale] duration-150 active:scale-(--chatcn-press-scale) active:duration-100",
        "data-[pressed]:text-chatcn-fg data-[pressed]:bg-chatcn-fill data-[pressed]:outline-chatcn-border-strong data-[pressed]:outline-1 data-[pressed]:-outline-offset-1 data-[pressed]:outline-dashed",
        "disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
        variant === "icon"
          ? "rounded-chatcn-md size-8 pointer-coarse:size-11"
          : "rounded-chatcn-md chatcn-text-13 h-8 ps-2.5 pe-3 pointer-coarse:h-11",
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <CircleDashedIcon aria-hidden="true" />
          {variant === "label" ? label : null}
        </>
      )}
    </Toggle>
  )
  if (variant === "label") return toggle
  return (
    <Tooltip content="Temporary chat" shortcut={shortcut}>
      {toggle}
    </Tooltip>
  )
}

/* -------------------------------------------------------------------------------------------------
 * TemporaryChatBanner
 * -----------------------------------------------------------------------------------------------*/

interface TemporaryChatBannerProps extends Omit<React.ComponentProps<"div">, "title"> {
  title?: React.ReactNode
  /** What happens to this chat. Say how long it is kept and why. */
  description?: React.ReactNode
  /** Leave temporary mode. Shows a Turn off button. */
  onTurnOff?: () => void
  /** `card` for the empty state, `bar` for a strip above the thread. Default `card`. */
  variant?: "card" | "bar"
}

/**
 * Says plainly what a temporary chat is: not in history, no memory, not used for training, kept
 * briefly for safety. A dashed hairline marks the mode; no tint, no icon tile.
 */
function TemporaryChatBanner({
  title = "Temporary chat",
  description: descriptionProp,
  onTurnOff,
  variant = "card",
  className,
  ...props
}: TemporaryChatBannerProps) {
  const bar = variant === "bar"
  const description =
    descriptionProp ??
    (bar
      ? "Not saved to history or memory. Deleted after 30 days."
      : "This chat won't appear in your history, use or update memory, or be used to train models. A copy is kept for up to 30 days for safety, then deleted.")
  return (
    <div
      role="status"
      data-slot="temporary-chat-banner"
      data-variant={variant}
      className={cn(
        "outline-chatcn-border-strong outline-1 -outline-offset-1 outline-dashed",
        "ease-chatcn-out transition-[opacity,translate] duration-200 starting:-translate-y-1 starting:opacity-0",
        "motion-reduce:starting:translate-y-0",
        bar
          ? "rounded-chatcn-lg flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 py-2 ps-3 pe-2"
          : "rounded-chatcn-xl flex flex-col items-center gap-2 px-6 py-6 text-center",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          "text-chatcn-fg-muted grid shrink-0 place-items-center",
          bar ? "size-4 [&_svg]:size-4" : "size-5 [&_svg]:size-5",
        )}
      >
        <CircleDashedIcon />
      </span>
      <div
        className={cn("flex min-w-0 flex-col gap-1", bar && "flex-1 flex-row items-baseline gap-2")}
      >
        <p
          className={cn(
            "text-chatcn-fg shrink-0 font-medium",
            bar ? "chatcn-text-13" : "chatcn-text-15",
          )}
        >
          {title}
        </p>
        <p
          className={cn(
            "text-chatcn-fg-muted text-pretty",
            bar ? "chatcn-text-13 min-w-0 truncate" : "chatcn-text-13 max-w-[46ch]",
          )}
        >
          {description}
        </p>
      </div>
      {onTurnOff ? (
        <Button size="sm" onClick={onTurnOff} className={cn(!bar && "mt-1")}>
          Turn off
        </Button>
      ) : null}
    </div>
  )
}

export type { TemporaryChatBannerProps, TemporaryChatToggleProps }
export { TemporaryChatBanner, TemporaryChatToggle }
