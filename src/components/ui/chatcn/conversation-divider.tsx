"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ConversationDividerVariant = "date" | "unread" | "event" | "resume"

interface ConversationDividerProps extends Omit<React.ComponentProps<"div">, "children"> {
  /**
   * - `date`: a day boundary. Pass `date` for Today, Yesterday or Mon 12 Oct, and `sticky` to
   *   keep it pinned while its day scrolls by.
   * - `unread`: where new messages start. Pass `count` for "3 new messages".
   * - `event`: something changed in the thread, such as the model or the context.
   * - `resume`: where the user left off, drawn with a dashed rule.
   */
  variant?: ConversationDividerVariant
  /** The label. Overrides the text derived from `date`, `count` or the variant. */
  children?: React.ReactNode
  /** Day for the `date` variant. Formatted relative to `now`. */
  date?: Date | number | string
  /** Reference time for Today and Yesterday. Defaults to the current time. */
  now?: Date | number
  /** Locale for dates. Defaults to the browser locale. */
  locale?: string
  /** New messages for the `unread` variant. */
  count?: number
  /** A 14 px icon before the label. */
  icon?: React.ReactNode
  /** An action after the label, such as `ConversationDividerAction`. */
  action?: React.ReactNode
  /** Quiet trailing detail, such as a time. Set in tabular figures. */
  meta?: React.ReactNode
  /** `center` (default) puts the label between two rules; `start` leads with it. */
  align?: "center" | "start"
  /**
   * Pin to the top of the scrolling thread. While pinned the rules fade out and the label sits on
   * a small surface so it stays readable over messages. Best for `date`.
   */
  sticky?: boolean
  /** Distance from the top while pinned, in px. Default 8. */
  stickyOffset?: number
}

/* -------------------------------------------------------------------------------------------------
 * Date label
 * -----------------------------------------------------------------------------------------------*/

const DAY = 86_400_000

function startOfDay(value: Date) {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
}

/**
 * "Today", "Yesterday", "Mon 12 Oct", or "Mon 12 Oct 2025" for another year. Commas from the
 * locale are dropped so the label stays as calm as the rule it sits on.
 */
function formatDividerDate(
  value: Date | number | string,
  { now = Date.now(), locale }: { now?: Date | number; locale?: string } = {},
) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  const today = new Date(now)
  const days = Math.round((startOfDay(today) - startOfDay(date)) / DAY)
  if (days === 0) return "Today"
  if (days === 1) return "Yesterday"
  const parts = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(date.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
  }).formatToParts(date)
  return parts
    .map((p) =>
      p.type === "literal" ? p.value.replace(/[,،]/g, "").replace(/\s+/g, " ") : p.value,
    )
    .join("")
    .replace(/\s+/g, " ")
    .trim()
}

function defaultLabel(variant: ConversationDividerVariant, count?: number) {
  if (variant === "unread")
    return count === undefined
      ? "New messages"
      : `${count.toLocaleString()} new ${count === 1 ? "message" : "messages"}`
  if (variant === "resume") return "You left off here"
  return null
}

/* -------------------------------------------------------------------------------------------------
 * Sticky state
 * -----------------------------------------------------------------------------------------------*/

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p)
    if (overflowY === "auto" || overflowY === "scroll") return p
  }
  return null
}

/**
 * True while the divider is pinned. Watches the divider itself against a root edge 1 px below its
 * sticky offset: pinned, its top sits above that edge, so it is no longer fully inside.
 */
function useStuck(enabled: boolean, offset: number) {
  const node = React.useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = React.useState(false)
  React.useEffect(() => {
    const el = node.current
    if (!enabled || !el || typeof IntersectionObserver === "undefined") return
    const root = scrollParent(el)
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return
        const top = entry.rootBounds?.top ?? 0
        setStuck(entry.intersectionRatio < 1 && entry.boundingClientRect.top < top)
      },
      { root, rootMargin: `-${offset + 1}px 0px 0px 0px`, threshold: [1] },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [enabled, offset])
  return { node, stuck: enabled && stuck }
}

/* -------------------------------------------------------------------------------------------------
 * ConversationDivider
 * -----------------------------------------------------------------------------------------------*/

/**
 * A hairline inside the thread with a short label: a day boundary, where unread messages start,
 * a change of model or context, or where the user left off. It is part of the transcript, so it
 * stays quiet: 12 px text, one gray step, no box. Unread uses the blue info tone with its label
 * as the non-color backup.
 */
function ConversationDivider({
  variant = "event",
  children,
  date,
  now,
  locale,
  count,
  icon,
  action,
  meta,
  align = "center",
  sticky = false,
  stickyOffset = 8,
  className,
  style,
  ...props
}: ConversationDividerProps) {
  const { node, stuck } = useStuck(sticky, stickyOffset)
  const label =
    children ??
    (variant === "date" && date !== undefined
      ? formatDividerDate(date, { now, locale })
      : defaultLabel(variant, count))

  const unread = variant === "unread"
  const resume = variant === "resume"
  const rule = cn(
    "h-px min-w-6 flex-1 transition-opacity duration-150",
    resume
      ? "bg-[repeating-linear-gradient(to_right,var(--chatcn-border-strong)_0_4px,transparent_4px_8px)] rtl:bg-[repeating-linear-gradient(to_left,var(--chatcn-border-strong)_0_4px,transparent_4px_8px)]"
      : unread
        ? "bg-chatcn-blue-border"
        : "bg-chatcn-border",
    stuck && "opacity-0",
  )

  const body = (
    <div
      data-slot="conversation-divider-label"
      className={cn(
        "flex min-w-0 shrink items-center gap-x-1.5 [&_svg]:size-3.5 [&_svg]:shrink-0",
        align === "center" ? "max-w-[85%] justify-center text-center" : "max-w-full",
        // While pinned the label floats over messages: give it a small surface.
        // The padding is always there and cancelled by a negative margin, so pinning only fades
        // a surface in under the text: nothing moves.
        sticky &&
          "ease-chatcn-out -mx-2.5 h-6 rounded-full px-2.5 transition-[background-color,box-shadow] duration-150",
        sticky && (stuck ? "bg-chatcn-card shadow-chatcn-sm" : "bg-transparent shadow-none"),
      )}
    >
      {icon ? (
        <span aria-hidden="true" className="grid place-items-center">
          {icon}
        </span>
      ) : unread ? (
        <span aria-hidden="true" className="bg-chatcn-blue size-1.5 shrink-0 rounded-full" />
      ) : null}
      {label && variant === "date" ? (
        // A heading, so screen reader users can move between days.
        <h3 className="text-chatcn-fg-muted min-w-0 truncate font-medium">{label}</h3>
      ) : label ? (
        <span className={cn("min-w-0 truncate", unread && "text-chatcn-blue font-medium")}>
          {label}
        </span>
      ) : null}
      {meta ? (
        <>
          <span aria-hidden="true">·</span>
          <span className="shrink-0 whitespace-nowrap tabular-nums">{meta}</span>
        </>
      ) : null}
      {action ? <span className="ms-1 flex shrink-0 items-center">{action}</span> : null}
    </div>
  )

  return (
    <div
      ref={node}
      data-slot="conversation-divider"
      data-variant={variant}
      data-align={align}
      data-stuck={stuck ? "" : undefined}
      style={sticky ? { top: stickyOffset, ...style } : style}
      className={cn(
        "chatcn-text-12 text-chatcn-fg-subtle flex w-full min-w-0 items-center gap-3",
        sticky && "pointer-events-none sticky z-10 *:pointer-events-auto",
        className,
      )}
      {...props}
    >
      {align === "center" ? <span aria-hidden="true" className={rule} /> : null}
      {body}
      <span aria-hidden="true" className={rule} />
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ConversationDividerAction
 * -----------------------------------------------------------------------------------------------*/

/** A text-sized action inside a divider, such as "Undo", "View summary" or "Jump to latest". */
function ConversationDividerAction({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-slot="conversation-divider-action"
      className={cn(
        "chatcn-focus rounded-chatcn-xs text-chatcn-fg-muted hover:text-chatcn-fg relative font-medium whitespace-nowrap",
        "decoration-chatcn-border-strong underline decoration-1 underline-offset-[0.22em] transition-colors duration-150",
        "pointer-coarse:after:absolute pointer-coarse:after:-inset-3 pointer-coarse:after:content-['']",
        className,
      )}
      {...props}
    />
  )
}

export type { ConversationDividerProps, ConversationDividerVariant }
export { ConversationDivider, ConversationDividerAction, formatDividerDate }
