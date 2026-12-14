"use client"

import * as React from "react"
import { useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface CooldownRingProps extends Omit<React.ComponentProps<"button">, "children" | "onClick"> {
  /** When the wait ends, as a timestamp in ms (Date.now() based). */
  until: number
  /** The wait's full length in ms, so the ring knows what full is. */
  total: number
  /** Called when the person presses it after the wait. */
  onRetry: () => void
  /** Label once ready. Default "Send again". */
  readyLabel?: string
}

const R = 11
const C = 2 * Math.PI * R

/**
 * A rate limit you can watch run out. While the wait lasts the button is a ring that drains
 * around the seconds left; at zero the ring closes, the seconds give way to the retry arrow, and
 * the button opens to say Send again. Nothing to poll: it keeps its own clock against a timestamp,
 * so a tab left in the background is right when you come back.
 */
function CooldownRing({
  until,
  total,
  onRetry,
  readyLabel = "Send again",
  className,
  ...props
}: CooldownRingProps) {
  const reduced = useReducedMotion()
  const arcRef = React.useRef<SVGCircleElement>(null)
  const [left, setLeft] = React.useState(() => Math.max(0, until - Date.now()))
  const ready = left <= 0

  React.useEffect(() => {
    let frame = 0
    let shown = -1
    const tick = () => {
      const remaining = Math.max(0, until - Date.now())
      arcRef.current?.setAttribute(
        "stroke-dashoffset",
        String(C * (1 - remaining / Math.max(1, total))),
      )
      const secs = Math.ceil(remaining / 1000)
      if (secs !== shown) {
        shown = secs
        setLeft(remaining)
      }
      if (remaining > 0) frame = requestAnimationFrame(tick)
      else setLeft(0)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [until, total])

  const secs = Math.ceil(left / 1000)
  const clock =
    secs >= 60 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` : String(secs)
  return (
    <button
      type="button"
      data-slot="cooldown-ring"
      data-ready={ready ? "" : undefined}
      aria-disabled={!ready || undefined}
      aria-label={ready ? readyLabel : `You can send again in ${secs} seconds`}
      onClick={() => ready && onRetry()}
      className={cn(
        "chatcn-focus chatcn-text-13 relative inline-flex h-9 items-center rounded-full ps-1 font-medium",
        "ease-chatcn-out transition-[background-color,color,padding] duration-300",
        ready
          ? "bg-chatcn-primary text-chatcn-primary-fg hover:bg-chatcn-primary-hover pe-3.5 active:scale-[0.97]"
          : "text-chatcn-fg-muted cursor-default pe-1",
        className,
      )}
      {...props}
    >
      <span className="relative grid size-7 shrink-0 place-items-center">
        <svg
          aria-hidden="true"
          viewBox="0 0 28 28"
          className="absolute inset-0 -rotate-90"
          fill="none"
        >
          <circle
            cx="14"
            cy="14"
            r={R}
            strokeWidth={2}
            className={ready ? "stroke-transparent" : "stroke-chatcn-fill-active"}
          />
          <circle
            ref={arcRef}
            cx="14"
            cy="14"
            r={R}
            strokeWidth={2}
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={0}
            className={cn(
              "transition-[stroke,opacity] duration-300",
              ready ? "stroke-transparent" : "stroke-chatcn-fg",
            )}
          />
        </svg>
        <span
          className={cn(
            "chatcn-text-12 tabular-nums transition-[opacity,scale] duration-200",
            ready ? "scale-75 opacity-0" : "opacity-100",
          )}
          aria-hidden="true"
        >
          {clock}
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className={cn(
            "ease-chatcn-out absolute size-4 transition-[opacity,rotate] duration-500 motion-reduce:transition-opacity",
            ready ? "rotate-0 opacity-100" : "-rotate-180 opacity-0",
          )}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M20 12a8 8 0 1 1-2.34-5.66" />
          <path d="M20 4.5V8.5H16" />
        </svg>
      </span>
      <span
        className={cn(
          "ease-chatcn-out grid transition-[grid-template-columns,opacity] duration-300",
          ready ? "grid-cols-[1fr] opacity-100" : "grid-cols-[0fr] opacity-0",
          reduced && "transition-none",
        )}
      >
        <span className="overflow-hidden">
          <span className="block ps-1.5 whitespace-nowrap">{readyLabel}</span>
        </span>
      </span>
    </button>
  )
}

export type { CooldownRingProps }
export { CooldownRing }
