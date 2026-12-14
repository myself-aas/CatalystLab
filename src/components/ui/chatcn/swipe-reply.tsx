"use client"

import * as React from "react"
import { createSpring, MICRO_EASE, type Spring, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface SwipeReplyProps extends Omit<React.ComponentProps<"div">, "onClick"> {
  /** Called when a swipe is let go past the line, or on Enter or R while focused. */
  onReply: () => void
  /** Which way the message swipes: start (theirs, swipe right) or end (yours, swipe left). */
  side?: "start" | "end"
  /** Px to swipe before letting go replies. Default 56. */
  threshold?: number
}

const band = (d: number, limit: number) => limit * Math.tanh(d / limit)

/**
 * Swipe a message to reply to it, with a threshold you can feel. Drag the bubble sideways and it
 * gives less the further you go; behind it a reply arrow grows in, its ring filling as you pull.
 * At the line the ring fills with colour and the arrow ticks forward, a small click you can see.
 * Let go past it and the bubble springs home with a little overshoot and the reply opens; short of
 * it, it just springs home.
 */
function SwipeReply({
  onReply,
  side = "start",
  threshold = 56,
  className,
  children,
  ...props
}: SwipeReplyProps) {
  const reduced = useReducedMotion()
  const bubbleRef = React.useRef<HTMLDivElement>(null)
  const iconRef = React.useRef<HTMLSpanElement>(null)
  const ringRef = React.useRef<SVGCircleElement>(null)
  const arrowRef = React.useRef<SVGPathElement>(null)
  const spring = React.useRef<Spring | null>(null)
  const swipe = React.useRef<{ id: number; x0: number; y0: number; live: boolean } | null>(null)
  const armedRef = React.useRef(false)
  const [armed, setArmed] = React.useState(false)
  const dir = side === "start" ? 1 : -1

  React.useEffect(() => {
    spring.current = createSpring(
      0,
      (x) => {
        const b = bubbleRef.current
        const icon = iconRef.current
        if (b) b.style.transform = x ? `translateX(${x}px)` : ""
        const p = Math.min(1, Math.abs(x) / threshold)
        if (icon) {
          icon.style.opacity = String(Math.min(1, p * 1.6))
          icon.style.transform = `translateX(${(Math.abs(x) - 36) * 0.35 * dir}px) scale(${0.55 + 0.45 * p})`
        }
        if (ringRef.current) ringRef.current.style.strokeDashoffset = String(1 - p)
      },
      { stiffness: 380, damping: 22 },
    )
    return () => spring.current?.stop()
  }, [threshold, dir])

  const arm = (on: boolean) => {
    if (armedRef.current === on) return
    armedRef.current = on
    setArmed(on)
    if (on && !reduced) {
      iconRef.current?.firstElementChild?.animate([{ scale: 1 }, { scale: 1.18 }, { scale: 1 }], {
        duration: 240,
        easing: MICRO_EASE.out,
      })
      arrowRef.current?.animate(
        [{ translate: "0px 0px" }, { translate: `${-2.5 * dir}px 0px` }, { translate: "0px 0px" }],
        { duration: 240, easing: MICRO_EASE.out },
      )
    }
  }

  const end = (commit: boolean) => {
    const s = swipe.current
    swipe.current = null
    if (!s?.live) return
    const fire = commit && armedRef.current
    arm(false)
    spring.current?.set(0)
    if (fire) onReply()
  }

  return (
    <div
      data-slot="swipe-reply"
      data-armed={armed || undefined}
      className={cn("relative flex", side === "end" && "justify-end", className)}
      {...props}
    >
      <span
        ref={iconRef}
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute top-1/2 -mt-4 grid size-8 place-items-center opacity-0",
          side === "start" ? "start-1" : "end-1",
        )}
      >
        <span
          className={cn(
            "grid size-8 place-items-center rounded-full transition-[background-color,color] duration-150",
            armed ? "bg-chatcn-blue text-chatcn-card" : "bg-chatcn-fill text-chatcn-fg-muted",
          )}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="overflow-visible"
          >
            <circle
              ref={ringRef}
              cx="12"
              cy="12"
              r="15"
              pathLength={1}
              strokeDasharray="1 1"
              strokeDashoffset={1}
              strokeWidth={1.5}
              style={{ rotate: "-90deg", transformOrigin: "12px 12px" }}
              className={armed ? "stroke-chatcn-blue" : "stroke-chatcn-border-strong"}
            />
            <path
              ref={arrowRef}
              d={
                side === "start"
                  ? "M10 8.5L6 12.5l4 4M6.5 12.5H14a4 4 0 0 1 4 4v1"
                  : "M14 8.5l4 4-4 4M17.5 12.5H10a4 4 0 0 0-4 4v1"
              }
            />
          </svg>
        </span>
      </span>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the message is the swipe target; Enter and R reply from the keyboard */}
      <div
        ref={bubbleRef}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: focusable so the keyboard can reply to it
        tabIndex={0}
        aria-keyshortcuts="Enter R"
        aria-description="Swipe, or press Enter, to reply"
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "r" || e.key === "R") {
            e.preventDefault()
            onReply()
          }
        }}
        onPointerDown={(e) => {
          if (reduced || (e.pointerType === "mouse" && e.button !== 0)) return
          spring.current?.stop()
          swipe.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, live: false }
        }}
        onPointerMove={(e) => {
          const s = swipe.current
          if (!s || s.id !== e.pointerId) return
          const dx = (e.clientX - s.x0) * dir
          if (!s.live) {
            if (Math.abs(e.clientY - s.y0) > 8 && Math.abs(e.clientY - s.y0) > Math.abs(dx)) {
              swipe.current = null
              return
            }
            if (dx < 6) return
            s.live = true
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              // A scripted pointer has nothing to capture.
            }
          }
          const x = band(Math.max(0, dx), threshold * 1.7)
          arm(x >= threshold)
          spring.current?.jump(x * dir)
        }}
        onPointerUp={() => end(true)}
        onPointerCancel={() => end(false)}
        className="chatcn-focus rounded-chatcn-xl relative max-w-[85%] cursor-grab touch-pan-y select-none active:cursor-grabbing"
      >
        {children}
      </div>
    </div>
  )
}

export type { SwipeReplyProps }
export { SwipeReply }
