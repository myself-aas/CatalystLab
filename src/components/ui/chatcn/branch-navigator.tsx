"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { ChevronLeftIcon, ChevronRightIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

// 24 px arrows, 44 px hit areas on touch. Ends stay focusable (see `aria-disabled` below).
const arrow = cn(
  "text-chatcn-fg-subtle hover:text-chatcn-fg relative aria-disabled:pointer-events-none aria-disabled:opacity-40 [&_svg]:rtl:-scale-x-100",
  "pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 pointer-coarse:after:content-['']",
)

/** A number with a spinner stacked in the same grid cell, so swapping them never reflows. */
function NumberCell({
  value,
  digits,
  pending,
  className,
}: {
  value: number
  digits: number
  pending: boolean
  className?: string
}) {
  return (
    <span
      className="grid place-items-center [&>*]:col-start-1 [&>*]:row-start-1"
      style={{ minWidth: `max(0.625rem, ${digits}ch)` }}
    >
      <span className={cn(className, pending && "invisible")}>{value}</span>
      {pending ? <Spinner className="text-chatcn-fg-muted size-2.5" /> : null}
    </span>
  )
}

interface BranchNavigatorProps extends Omit<React.ComponentProps<"div">, "defaultValue"> {
  /** Number of versions. Renders nothing below 2. */
  count: number
  /** Controlled version, 0-based. */
  index?: number
  defaultIndex?: number
  onIndexChange?: (index: number) => void
  /** The newest version is generating. The count already includes it and a spinner holds its number. */
  pending?: boolean
  /** Noun for labels. Defaults to "version". */
  noun?: string
}

/**
 * `‹ 2 / 3 ›` between the versions of an edited message or a regenerated reply. Left and right
 * arrow keys move between versions while it has focus (mirrored in right-to-left layouts).
 */
function BranchNavigator({
  count,
  index: indexProp,
  defaultIndex,
  onIndexChange,
  pending = false,
  noun = "version",
  className,
  onKeyDown,
  ...props
}: BranchNavigatorProps) {
  const [indexState, setIndexState] = React.useState(defaultIndex ?? Math.max(0, count - 1))
  const index = Math.min(Math.max(0, indexProp ?? indexState), Math.max(0, count - 1))
  if (count < 2) return null

  const go = (next: number) => {
    const clamped = Math.min(Math.max(0, next), count - 1)
    if (clamped === index) return
    if (indexProp === undefined) setIndexState(clamped)
    onIndexChange?.(clamped)
  }
  // aria-disabled instead of disabled: a button that disables itself under the keyboard focus
  // would drop focus to the page.
  const atStart = index === 0
  const atEnd = index === count - 1
  const digits = String(count).length

  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of controls, not a form fieldset
    <div
      role="group"
      aria-label={`${noun.charAt(0).toUpperCase()}${noun.slice(1)} ${index + 1} of ${count}${pending ? ", generating" : ""}`}
      data-slot="branch-navigator"
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.defaultPrevented) return
        const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
        const back = rtl ? "ArrowRight" : "ArrowLeft"
        const forward = rtl ? "ArrowLeft" : "ArrowRight"
        if (event.key === back) go(index - 1)
        else if (event.key === forward) go(index + 1)
        else if (event.key === "Home") go(0)
        else if (event.key === "End") go(count - 1)
        else return
        event.preventDefault()
      }}
      className={cn(
        "chatcn-text-12 text-chatcn-fg-subtle inline-flex h-7 items-center select-none",
        className,
      )}
      {...props}
    >
      <Button
        size="icon-xs"
        aria-label={`Previous ${noun}`}
        aria-disabled={atStart || undefined}
        onClick={() => go(index - 1)}
        className={arrow}
      >
        <ChevronLeftIcon />
      </Button>
      {/* The spinner sits on the newest version's number: the index while you are on it, the
          total otherwise. Each number holds its spinner in the same cell, sized to the widest
          number, so paging and pending never move the arrows. */}
      <span
        aria-hidden="true"
        data-slot="branch-navigator-count"
        className="inline-flex items-center justify-center gap-[0.3em] px-1 tabular-nums"
      >
        <NumberCell
          value={index + 1}
          digits={digits}
          pending={pending && atEnd}
          className="text-chatcn-fg-muted"
        />
        <span className="text-chatcn-fg-faint">/</span>
        <NumberCell value={count} digits={digits} pending={pending && !atEnd} />
      </span>
      <Button
        size="icon-xs"
        aria-label={`Next ${noun}`}
        aria-disabled={atEnd || undefined}
        onClick={() => go(index + 1)}
        className={arrow}
      >
        <ChevronRightIcon />
      </Button>
    </div>
  )
}

export type { BranchNavigatorProps }
export { BranchNavigator }
