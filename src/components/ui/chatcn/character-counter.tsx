"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Counting
 * -----------------------------------------------------------------------------------------------*/

type CounterState = "ok" | "warn" | "over"

/**
 * Rough token count: about four characters per token for English prose and code. Good enough for
 * a budget hint; pass your tokenizer to `estimateTokens` when you need exact numbers.
 */
function estimateTokens(text: string) {
  return text.length === 0 ? 0 : Math.max(1, Math.round(text.length / 4))
}

/** Characters as people count them: emoji and accented letters count once. */
function countCharacters(text: string) {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    let n = 0
    for (const _ of new Intl.Segmenter().segment(text)) n += 1
    return n
  }
  return Array.from(text).length
}

/** `ok` under the soft limit, `warn` past it, `over` past the hard limit. */
function getCounterState(count: number, limit?: number, softLimit?: number): CounterState {
  if (limit !== undefined && count > limit) return "over"
  const soft = softLimit ?? (limit !== undefined ? Math.floor(limit * 0.9) : undefined)
  if (soft !== undefined && count >= soft) return "warn"
  return "ok"
}

/* -------------------------------------------------------------------------------------------------
 * CharacterCounter
 * -----------------------------------------------------------------------------------------------*/

interface CharacterCounterProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** The text to count. Or pass `count`. */
  value?: string
  /** A count you computed yourself. Wins over `value`. */
  count?: number
  /** Hard limit. Past it the counter turns red and says by how much. */
  limit?: number
  /** Where the warning starts. Default 90% of `limit`. */
  softLimit?: number
  /** Count characters, or estimate tokens. */
  mode?: "characters" | "tokens"
  /** Your tokenizer, for exact counts in `tokens` mode. */
  estimate?: (text: string) => number
  /** `text`: "3,812 / 4,000". `ring`: a small meter that shows the number only near the limit. */
  variant?: "text" | "ring"
  /** Hide entirely below this count, so short messages stay clean. */
  hideBelow?: number
}

const RADIUS = 6.25
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/**
 * Character or token budget for the composer. Quiet under the soft limit, amber with the count
 * left past it, red with the overage past the hard limit. Screen readers hear it only when it
 * crosses a threshold, never on every keystroke.
 */
function CharacterCounter({
  value = "",
  count: countProp,
  limit,
  softLimit,
  mode = "characters",
  estimate = estimateTokens,
  variant = "text",
  hideBelow,
  className,
  ...props
}: CharacterCounterProps) {
  const count = countProp ?? (mode === "tokens" ? estimate(value) : countCharacters(value))
  const state = getCounterState(count, limit, softLimit)
  const format = (n: number) => n.toLocaleString()
  const unit = mode === "tokens" ? "tokens" : "characters"
  const approx = mode === "tokens" && countProp === undefined ? "~" : ""

  // Announce threshold crossings only.
  const [announcement, setAnnouncement] = React.useState("")
  const prev = React.useRef(state)
  React.useEffect(() => {
    if (prev.current === state) return
    prev.current = state
    if (state === "over" && limit !== undefined)
      setAnnouncement(
        `${format(count - limit)} ${unit} over the limit. Shorten the message to send it.`,
      )
    else if (state === "warn" && limit !== undefined)
      setAnnouncement(`${format(limit - count)} ${unit} left.`)
    else setAnnouncement("")
  }, [state])

  const hidden = hideBelow !== undefined && count < hideBelow
  const tone =
    state === "over"
      ? "text-chatcn-red"
      : state === "warn"
        ? "text-chatcn-amber"
        : "text-chatcn-fg-subtle"

  let label: React.ReactNode
  if (variant === "ring") {
    label =
      limit !== undefined && state !== "ok"
        ? state === "over"
          ? `${format(count - limit)} over`
          : format(limit - count)
        : null
  } else if (limit !== undefined) {
    label =
      state === "over" ? (
        <>
          {approx}
          {format(count)} / {format(limit)}
          <span className="sr-only"> {unit}</span>
        </>
      ) : (
        <>
          {approx}
          {format(count)} / {format(limit)}
          {mode === "tokens" ? " tokens" : <span className="sr-only"> {unit}</span>}
        </>
      )
  } else {
    label = `${approx}${format(count)} ${unit}`
  }

  const fraction = limit ? Math.min(1, count / limit) : 0

  return (
    <div
      data-slot="character-counter"
      data-counter-state={state}
      className={cn(
        "chatcn-text-12 inline-flex shrink-0 items-center gap-1.5 tabular-nums select-none",
        "ease-chatcn-standard transition-[color,opacity] duration-150",
        hidden && "pointer-events-none opacity-0",
        tone,
        className,
      )}
      {...props}
    >
      {variant === "ring" && limit !== undefined ? (
        <svg
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className="size-4 shrink-0 -rotate-90"
        >
          <circle
            cx="8"
            cy="8"
            r={RADIUS}
            stroke="currentColor"
            strokeOpacity={state === "ok" ? 0.25 : 0.2}
            strokeWidth="1.5"
          />
          <circle
            cx="8"
            cy="8"
            r={RADIUS}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - fraction)}
            className={cn(
              "transition-[stroke-dashoffset,stroke] duration-150 ease-linear motion-reduce:transition-none",
              state === "over"
                ? "stroke-chatcn-red"
                : state === "warn"
                  ? "stroke-chatcn-amber"
                  : "stroke-chatcn-fg",
            )}
          />
        </svg>
      ) : null}
      {label !== null ? (
        <span
          className={cn(
            // The ring's count arrives with the warning: a 150 ms settle beside the ring.
            variant === "ring" &&
              "ease-chatcn-out transition-[opacity,filter] duration-150 starting:opacity-0 starting:blur-[2px] motion-reduce:starting:blur-none",
          )}
        >
          {label}
        </span>
      ) : null}
      {variant === "ring" && label === null && limit !== undefined ? (
        <span className="sr-only">
          {format(count)} of {format(limit)} {unit}
        </span>
      ) : null}
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  )
}

export type { CharacterCounterProps, CounterState }
export { CharacterCounter, countCharacters, estimateTokens, getCounterState }
