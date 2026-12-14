"use client"

import * as React from "react"
import { StreamingCaret } from "@/components/ui/chatcn/streaming-caret"
import { ArrowRightIcon, CornerDownLeftIcon, PlusIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface FollowUpItem {
  id?: string
  /** The question. Sent as is when chosen. */
  text: string
}

type FollowUpInput = string | FollowUpItem

interface FollowUpsProps extends Omit<React.ComponentProps<"div">, "onSelect"> {
  /** Questions in order. Strings or `{ id, text }`. */
  items: FollowUpInput[]
  /** Called with the chosen question. Send it straight away: that is what the row promises. */
  onSelect?: (text: string, item: FollowUpItem) => void
  /** `list` is full-width rows under an answer; `chips` is a compact wrap of pills. */
  variant?: "list" | "chips"
  /** Glyph at the end of each row. `plus` (default) reads as "add to the thread". */
  icon?: "plus" | "arrow" | "none"
  /** Heading above the list. Also names the list for screen readers. Default "Related". */
  label?: React.ReactNode
  /** Hide the visible heading but keep it as the accessible name. */
  hideLabel?: boolean
  /** Questions are still arriving: the last one may be partial and gets the caret. */
  streaming?: boolean
  /**
   * While streaming, how many questions to expect. Rows not yet written hold their place as
   * static bars, so the list never grows under the reader's pointer.
   */
  expected?: number
  /** Disable every row, for example while another reply is generating. */
  disabled?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const normalize = (item: FollowUpInput, i: number): FollowUpItem =>
  typeof item === "string" ? { id: `${i}`, text: item } : { id: item.id ?? `${i}`, ...item }

const PLACEHOLDER_WIDTHS = [62, 48, 70, 54, 66]

/** Roving focus over the row buttons: one tab stop, arrows move, Home and End jump. */
function onListKeyDown(event: React.KeyboardEvent<HTMLElement>, horizontal: boolean) {
  const keys = horizontal
    ? ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"]
    : ["ArrowDown", "ArrowUp", "Home", "End"]
  if (!keys.includes(event.key)) return
  const buttons = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(
      '[data-slot="follow-up"]:not([disabled])',
    ),
  )
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
  if (index === -1 || buttons.length === 0) return
  const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
  let next = index
  if (event.key === "Home") next = 0
  else if (event.key === "End") next = buttons.length - 1
  else {
    const forward = event.key === "ArrowDown" || event.key === (rtl ? "ArrowLeft" : "ArrowRight")
    next = (index + (forward ? 1 : -1) + buttons.length) % buttons.length
  }
  event.preventDefault()
  for (const [i, b] of buttons.entries()) b.tabIndex = i === next ? 0 : -1
  buttons[next]?.focus()
}

/* -------------------------------------------------------------------------------------------------
 * FollowUps
 * -----------------------------------------------------------------------------------------------*/

/**
 * Related questions after an answer. Rows are separated by hairlines and change only color on
 * hover, the way a reading surface should. Choosing one sends it. While questions stream in, they
 * append in place with no fade or rise; rows still to come hold their height as static bars.
 * One tab stop: arrow keys move between questions, Enter sends.
 */
function FollowUps({
  items: input,
  onSelect,
  variant = "list",
  icon = "plus",
  label = "Related",
  hideLabel = false,
  streaming = false,
  expected,
  disabled = false,
  className,
  ...props
}: FollowUpsProps) {
  const labelId = React.useId()
  const items = input.map(normalize)
  const [active, setActive] = React.useState(0)
  const chips = variant === "chips"
  const pending = streaming ? Math.max(0, (expected ?? 0) - items.length) : 0
  const focusIndex = Math.min(active, Math.max(0, items.length - 1))

  if (items.length === 0 && pending === 0 && !streaming) return null

  const Glyph = icon === "arrow" ? ArrowRightIcon : icon === "plus" ? PlusIcon : null

  return (
    <div
      data-slot="follow-ups"
      data-variant={variant}
      data-streaming={streaming ? "" : undefined}
      aria-busy={streaming || undefined}
      className={cn("flex w-full min-w-0 flex-col", chips ? "gap-2" : "gap-1", className)}
      {...props}
    >
      {label ? (
        <h3
          id={labelId}
          className={cn("chatcn-text-13 text-chatcn-fg-muted font-medium", hideLabel && "sr-only")}
        >
          {label}
        </h3>
      ) : null}
      <ul
        aria-labelledby={label ? labelId : undefined}
        aria-label={label ? undefined : "Related questions"}
        onKeyDown={(event) => onListKeyDown(event, chips)}
        className={cn(chips ? "flex flex-wrap gap-2" : "flex flex-col")}
      >
        {items.map((item, i) => {
          const partial = streaming && i === items.length - 1
          return (
            <li
              key={item.id}
              className={cn(
                !chips && "border-chatcn-border border-b last:border-b-0",
                // A list under an answer starts with a rule, so the first row reads as a row.
                !chips && "first:border-t",
                chips && "max-w-full min-w-0",
              )}
            >
              <button
                type="button"
                data-slot="follow-up"
                data-partial={partial ? "" : undefined}
                tabIndex={i === focusIndex ? 0 : -1}
                disabled={disabled || partial}
                onFocus={() => setActive(i)}
                onClick={() => onSelect?.(item.text, item)}
                className={cn(
                  "group/follow-up chatcn-focus relative flex w-full min-w-0 items-center text-start select-none",
                  "ease-chatcn-standard transition-colors duration-150",
                  "disabled:cursor-default",
                  chips
                    ? cn(
                        "bg-chatcn-fill text-chatcn-fg chatcn-text-13 h-8 gap-1.5 rounded-full ps-3 pe-3",
                        "hover:bg-chatcn-fill-hover transition-[background-color,color,scale] active:scale-(--chatcn-press-scale) active:duration-100",
                        "pointer-coarse:h-11 pointer-coarse:ps-4 pointer-coarse:pe-4",
                        "disabled:hover:bg-chatcn-fill disabled:opacity-50",
                        Glyph && "ps-2.5",
                      )
                    : cn(
                        "chatcn-text-15 text-chatcn-fg-muted min-h-11 gap-3 py-2.5",
                        "hover:text-chatcn-fg focus-visible:text-chatcn-fg rounded-chatcn-xs",
                        "data-[partial]:text-chatcn-fg-muted disabled:hover:text-chatcn-fg-muted",
                        disabled && "opacity-50",
                      ),
                )}
              >
                {chips && Glyph ? (
                  <Glyph
                    aria-hidden="true"
                    className="text-chatcn-fg-subtle group-hover/follow-up:text-chatcn-fg size-3.5 shrink-0 transition-colors duration-150 rtl:-scale-x-100"
                  />
                ) : null}
                <span className={cn("min-w-0 flex-1 text-pretty", chips && "truncate")}>
                  {item.text}
                  {partial ? <StreamingCaret activity={item.text} className="ms-0.5" /> : null}
                </span>
                {!chips && Glyph && !partial ? (
                  <Glyph
                    aria-hidden="true"
                    className={cn(
                      "text-chatcn-fg-subtle group-hover/follow-up:text-chatcn-fg size-4 shrink-0 transition-colors duration-150 group-focus-visible/follow-up:hidden",
                      icon === "arrow" && "rtl:-scale-x-100",
                    )}
                  />
                ) : null}
                {/* Enter hint for keyboard users, shown only on the focused row. */}
                {!chips ? (
                  <CornerDownLeftIcon
                    aria-hidden="true"
                    className="text-chatcn-fg-subtle hidden size-4 shrink-0 group-focus-visible/follow-up:block rtl:-scale-x-100"
                  />
                ) : null}
              </button>
            </li>
          )
        })}
        {Array.from({ length: pending }, (_, i) => (
          <li
            key={`pending-${i}`}
            aria-hidden="true"
            data-slot="follow-up-placeholder"
            className={cn(
              chips
                ? "bg-chatcn-fill h-8 rounded-full"
                : "border-chatcn-border flex min-h-11 items-center border-b py-2.5 first:border-t last:border-b-0",
            )}
            style={chips ? { width: `${7 + ((i * 3) % 4)}rem` } : undefined}
          >
            {chips ? null : (
              <span
                className="bg-chatcn-fill block h-2.5 rounded-full"
                style={{ width: `${PLACEHOLDER_WIDTHS[(items.length + i) % 5]}%` }}
              />
            )}
          </li>
        ))}
      </ul>
      {/* Screen readers hear the list once, when it is complete. */}
      <span aria-live="polite" className="sr-only">
        {!streaming && items.length > 0
          ? `${items.length} related ${items.length === 1 ? "question" : "questions"}`
          : ""}
      </span>
    </div>
  )
}

export type { FollowUpInput, FollowUpItem, FollowUpsProps }
export { FollowUps }
