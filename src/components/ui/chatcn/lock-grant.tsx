"use client"

import * as React from "react"
import { MICRO_EASE, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface LockGrantProps extends Omit<React.ComponentProps<"button">, "children" | "onChange"> {
  /** What is being allowed: "Read your calendar". */
  label: string
  /** Who or what gets it, or for how long: "Scheduling agent, this session". */
  detail?: string
  granted: boolean
  onGrantedChange: (granted: boolean) => void
}

/**
 * A permission that unlocks, physically. The row's lock is closed while the agent cannot do the
 * thing; grant it and the shackle lifts out of the body and swings open on its hinge, the row
 * takes the green of things allowed and the switch slides over. Revoke and the shackle drops back
 * in and clicks shut. One row, one decision, and you can see which way it went from across the room.
 */
/** The open shackle: swung on its left leg, the right leg lifted clear of the body. */
const OPEN = "rotate(-30deg)"

function LockGrant({
  label,
  detail,
  granted,
  onGrantedChange,
  className,
  ...props
}: LockGrantProps) {
  const reduced = useReducedMotion()
  const shackleRef = React.useRef<SVGPathElement>(null)
  const bodyRef = React.useRef<SVGRectElement>(null)
  const seen = React.useRef(granted)

  React.useEffect(() => {
    const was = seen.current
    seen.current = granted
    if (was === granted || reduced) return
    const shackle = shackleRef.current
    if (!shackle) return
    // Opening: a small lift, then the shackle swings on its left leg so the right one comes
    // clear of the body. Closing runs it back and seats it. No fill: the style holds the pose.
    shackle.animate(
      granted
        ? [
            { transform: "none" },
            { transform: "translateY(-1.2px)", offset: 0.3 },
            { transform: OPEN },
          ]
        : [
            { transform: OPEN },
            { transform: "translateY(-1.2px)", offset: 0.6 },
            { transform: "none" },
          ],
      { duration: granted ? 420 : 320, easing: MICRO_EASE.out },
    )
    if (!granted) {
      // The click shut: the body gives a hair as the shackle seats.
      bodyRef.current?.animate(
        [{ transform: "none" }, { transform: "translateY(0.6px)" }, { transform: "none" }],
        {
          duration: 160,
          delay: 230,
        },
      )
    }
  }, [granted, reduced])

  return (
    <button
      type="button"
      role="switch"
      aria-checked={granted}
      data-slot="lock-grant"
      onClick={() => onGrantedChange(!granted)}
      className={cn(
        "chatcn-focus rounded-chatcn-lg group/lock flex w-full items-center gap-3 border px-3 py-2.5 text-start",
        "ease-chatcn-out transition-[background-color,border-color] duration-300",
        granted
          ? "border-chatcn-green-border bg-chatcn-green-bg"
          : "border-chatcn-border bg-chatcn-card hover:bg-chatcn-bg-subtle",
        className,
      )}
      {...props}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className={cn(
          "size-5 shrink-0 overflow-visible transition-colors duration-300",
          granted ? "text-chatcn-green" : "text-chatcn-fg-muted",
        )}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path
          ref={shackleRef}
          d="M8 11V8a4 4 0 0 1 8 0v3"
          style={{
            transformBox: "view-box",
            transformOrigin: "8px 11px",
            transform: granted ? OPEN : "none",
          }}
        />
        <rect ref={bodyRef} x="5" y="11" width="14" height="10" rx="2.5" />
        <path d="M12 15.2v1.8" />
      </svg>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-chatcn-fg chatcn-text-14 truncate font-medium">{label}</span>
        {detail ? (
          <span
            key={String(granted)}
            className="text-chatcn-fg-subtle chatcn-text-12 truncate motion-safe:animate-[chatcn-swap_200ms_var(--chatcn-ease-out)]"
          >
            {granted ? `Allowed. ${detail}` : `Not allowed. ${detail}`}
          </span>
        ) : null}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "relative h-5 w-8 shrink-0 rounded-full transition-colors duration-300",
          granted ? "bg-chatcn-green" : "bg-chatcn-fill-active",
        )}
      >
        <span
          className={cn(
            "bg-chatcn-card shadow-chatcn-xs ease-chatcn-out absolute start-0.5 top-0.5 size-4 rounded-full transition-[translate] duration-300 motion-reduce:transition-none",
            granted ? "translate-x-3 rtl:-translate-x-3" : "translate-x-0",
          )}
        />
      </span>
    </button>
  )
}

export type { LockGrantProps }
export { LockGrant }
