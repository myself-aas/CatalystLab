"use client"

import * as React from "react"
import { createSpring, MICRO_EASE, type Spring, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface PullRefreshProps extends Omit<React.ComponentProps<"div">, "onRefresh"> {
  /** Runs when a pull is let go past the line. The indicator spins until it settles. */
  onRefresh: () => Promise<unknown>
  /** How far to pull, in px, before letting go refreshes. Default 72. */
  threshold?: number
}

type Phase = "idle" | "pulling" | "armed" | "refreshing" | "done"

/** Rubber band: the further you pull, the less it gives. */
const band = (d: number, limit: number) => limit * Math.tanh(d / limit)

/**
 * Pull to refresh that you can feel arming. Drag the list down from the top and it gives less the
 * further you go; a ring draws around the arrow as you pull, and at the line it closes, the arrow
 * turns over and the ring takes colour, so you know letting go will do it. Let go: the ring spins
 * while it loads, closes into a green check, and the list springs back up.
 */
function PullRefresh({
  onRefresh,
  threshold = 72,
  className,
  children,
  ...props
}: PullRefreshProps) {
  const reduced = useReducedMotion()
  const boxRef = React.useRef<HTMLDivElement>(null)
  const bodyRef = React.useRef<HTMLDivElement>(null)
  const ringRef = React.useRef<SVGCircleElement>(null)
  const tipRef = React.useRef<HTMLSpanElement>(null)
  const [phase, setPhase] = React.useState<Phase>("idle")
  const phaseRef = React.useRef<Phase>("idle")
  const pull = React.useRef<{ y0: number; id: number | "touch" } | null>(null)
  const spring = React.useRef<Spring | null>(null)
  const limit = threshold * 1.9

  const go = React.useCallback((p: Phase) => {
    phaseRef.current = p
    // The pull draws the ring inline; past the pull, the phase's own ring takes over.
    if ((p === "refreshing" || p === "done" || p === "idle") && ringRef.current)
      ringRef.current.style.strokeDashoffset = ""
    setPhase(p)
  }, [])

  const paint = React.useCallback(
    (y: number) => {
      const body = bodyRef.current
      const tip = tipRef.current
      if (body) body.style.transform = y ? `translateY(${y}px)` : ""
      if (tip) {
        tip.style.opacity = String(Math.min(1, y / 24))
        // Centred in the gap the pull opens: ring and label together are about 52 px tall.
        tip.style.transform = `translateY(${Math.max(0, (y - 52) / 2)}px) scale(${0.7 + 0.3 * Math.min(1, y / threshold)})`
      }
      const p = phaseRef.current
      if ((p === "pulling" || p === "armed") && ringRef.current) {
        ringRef.current.style.strokeDashoffset = String(1 - Math.min(1, y / threshold) * 0.92)
      }
    },
    [threshold],
  )

  React.useEffect(() => {
    spring.current = createSpring(0, paint, { stiffness: 300, damping: 26 })
    return () => spring.current?.stop()
  }, [paint])

  const start = (y: number, id: number | "touch") => {
    const p = phaseRef.current
    if (p === "refreshing" || p === "done") return false
    if ((boxRef.current?.scrollTop ?? 0) > 0) return false
    pull.current = { y0: y, id }
    spring.current?.stop()
    return true
  }

  const moveTo = (y: number) => {
    const s = pull.current
    if (!s) return false
    const d = y - s.y0
    if (d <= 0) {
      if (phaseRef.current !== "idle") go("idle")
      spring.current?.jump(0)
      return false
    }
    const shown = band(d, limit)
    const armed = shown >= threshold
    if (armed && phaseRef.current !== "armed") {
      go("armed")
      ringRef.current?.parentElement?.animate(
        [{ transform: "scale(1)" }, { transform: "scale(1.16)" }, { transform: "scale(1)" }],
        { duration: 260, easing: MICRO_EASE.out },
      )
    } else if (!armed && phaseRef.current !== "pulling") go("pulling")
    spring.current?.jump(shown)
    return true
  }

  // The pull itself follows the finger even under reduced motion; only the releases jump.
  const settle = (y: number) => (reduced ? spring.current?.jump(y) : spring.current?.set(y))

  const release = async () => {
    if (!pull.current) return
    pull.current = null
    if (phaseRef.current !== "armed") {
      go("idle")
      settle(0)
      return
    }
    go("refreshing")
    settle(threshold)
    try {
      await onRefresh()
    } catch {
      // The list stays as it was; the indicator still settles.
    }
    go("done")
    await new Promise((r) => window.setTimeout(r, 520))
    go("idle")
    settle(0)
  }

  // Touch: native listeners, so the pull can take over from scrolling only while it is a pull.
  React.useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const ts = (e: TouchEvent) => {
      const t = e.touches[0]
      if (t && e.touches.length === 1) start(t.clientY, "touch")
    }
    const tm = (e: TouchEvent) => {
      const t = e.touches[0]
      if (t && pull.current?.id === "touch" && moveTo(t.clientY)) e.preventDefault()
    }
    const te = () => {
      if (pull.current?.id === "touch") void release()
    }
    box.addEventListener("touchstart", ts, { passive: true })
    box.addEventListener("touchmove", tm, { passive: false })
    box.addEventListener("touchend", te)
    box.addEventListener("touchcancel", te)
    return () => {
      box.removeEventListener("touchstart", ts)
      box.removeEventListener("touchmove", tm)
      box.removeEventListener("touchend", te)
      box.removeEventListener("touchcancel", te)
    }
  })

  const label =
    phase === "armed"
      ? "Release to refresh"
      : phase === "refreshing"
        ? "Refreshing"
        : phase === "done"
          ? "Up to date"
          : ""
  return (
    <div
      data-slot="pull-refresh"
      data-phase={phase}
      className={cn("relative overflow-hidden", className)}
      {...props}
    >
      <span
        ref={tipRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-0 flex flex-col items-center gap-1 opacity-0"
      >
        <span
          className={cn(
            "bg-chatcn-card shadow-chatcn-sm grid size-8 place-items-center rounded-full border transition-[border-color,color] duration-200",
            phase === "armed" || phase === "refreshing"
              ? "border-chatcn-blue-border text-chatcn-blue"
              : phase === "done"
                ? "border-chatcn-green-border text-chatcn-green"
                : "border-chatcn-border text-chatcn-fg-muted",
          )}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="22"
            height="22"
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
              r="9"
              pathLength={1}
              strokeDasharray={phase === "refreshing" ? "0.28 1" : "1 1"}
              strokeDashoffset={phase === "refreshing" || phase === "done" ? 0 : 1}
              style={{ transformOrigin: "12px 12px", rotate: "-90deg" }}
              className={cn(
                phase === "refreshing" && "motion-safe:animate-spin",
                "transition-[stroke-dasharray] duration-300",
              )}
            />
            {phase === "done" ? (
              <DrawnCheck reduced={reduced} />
            ) : phase === "refreshing" ? null : (
              <path
                d="M12 7.5v8.5M8.5 12.5L12 16l3.5-3.5"
                className={cn(
                  "transition-transform duration-300 ease-[var(--chatcn-ease-out)]",
                  phase === "armed" && "rotate-180",
                )}
                style={{ transformOrigin: "12px 12px" }}
              />
            )}
          </svg>
        </span>
        <span className="text-chatcn-fg-subtle chatcn-text-12">{label}</span>
      </span>
      <div
        ref={boxRef}
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" && e.button === 0) start(e.clientY, e.pointerId)
        }}
        onPointerMove={(e) => {
          if (pull.current?.id === e.pointerId && moveTo(e.clientY)) {
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              // A scripted pointer has nothing to capture.
            }
          }
        }}
        onPointerUp={(e) => {
          if (pull.current?.id === e.pointerId) void release()
        }}
        onPointerCancel={(e) => {
          if (pull.current?.id === e.pointerId) void release()
        }}
        className="relative z-10 h-full overflow-y-auto overscroll-contain select-none"
      >
        <div ref={bodyRef} className="bg-chatcn-card min-h-full will-change-transform">
          {children}
        </div>
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {phase === "refreshing" ? "Refreshing" : phase === "done" ? "Up to date" : ""}
      </span>
    </div>
  )
}

function DrawnCheck({ reduced }: { reduced: boolean }) {
  const ref = React.useRef<SVGPathElement>(null)
  React.useLayoutEffect(() => {
    if (!reduced)
      ref.current?.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
        duration: 300,
        easing: MICRO_EASE.out,
      })
  }, [reduced])
  return (
    <path
      ref={ref}
      d="M8.2 12.3l2.6 2.6 5-5.2"
      pathLength={1}
      strokeDasharray="1 1"
      strokeDashoffset={0}
    />
  )
}

export type { PullRefreshProps }
export { PullRefresh }
