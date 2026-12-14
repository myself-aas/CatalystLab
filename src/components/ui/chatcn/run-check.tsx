"use client"

import * as React from "react"
import { useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

type RunCheckStatus = "queued" | "running" | "done" | "error"

interface RunCheckProps extends Omit<React.ComponentProps<"svg">, "children"> {
  status: RunCheckStatus
  /** Rendered size in px. Default 16. */
  size?: number
  /** Accessible names. Defaults: Queued, Running, Done, Failed. */
  labels?: Partial<Record<RunCheckStatus, string>>
}

// Geometry on the kit's 24 grid. One pen path per ending: the ring, then a lead that runs out of
// the ring, then the mark. Finishing slides a window along that path, so the ring itself turns
// into the check (or the cross) instead of being swapped for one.
const R = 9
const RING = 2 * Math.PI * R
const dist = (a: number[], b: number[]) =>
  Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0))

const CHECK = [
  [3, 12],
  [8, 12.4],
  [10.75, 15.25],
  [16.5, 8.75],
]
const checkPath = `M3 12A9 9 0 1 1 21 12A9 9 0 1 1 3 12L${CHECK.slice(1)
  .map((p) => p.join(" "))
  .join("L")}`
const checkLead = dist(CHECK[0] as number[], CHECK[1] as number[])
const checkMark =
  dist(CHECK[1] as number[], CHECK[2] as number[]) +
  dist(CHECK[2] as number[], CHECK[3] as number[])

// The cross: the ring starts at its top left, runs once round, then dives through the centre as
// the first bar. The second bar draws on its own a beat later.
const D = R * Math.SQRT1_2
const X0 = [12 - D, 12 - D]
const crossPath = `M${X0.join(" ")}A9 9 0 1 1 ${12 + D} ${12 + D}A9 9 0 1 1 ${X0.join(" ")}L8.75 8.75L15.25 15.25`
const crossLead = dist(X0, [8.75, 8.75])
const crossBar = dist([8.75, 8.75], [15.25, 15.25])

const CLOSE_MS = 240
const TRAVEL_MS = 460
const easeOut = (t: number) => 1 - (1 - t) ** 3
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * The status mark for a step, a tool call or a whole run. While it works the arc spins and
 * breathes; when it finishes the arc closes into a full ring, and the ring's own stroke runs out
 * of the circle and becomes the check, its tail drawing in behind it like one pen stroke. A
 * failure ends the same way in a cross. Same 24 grid, stroke and caps as the kit's icons, so it
 * sits in any row of text.
 */
function RunCheck({ status, size = 16, labels, className, style, ...props }: RunCheckProps) {
  const reduced = useReducedMotion()
  const spinRef = React.useRef<SVGCircleElement>(null)
  const penRef = React.useRef<SVGPathElement>(null)
  const barRef = React.useRef<SVGPathElement>(null)
  // What the pen is showing right now, kept across renders so a change can start from it.
  const shown = React.useRef<RunCheckStatus>(status)

  React.useEffect(() => {
    const spin = spinRef.current
    const pen = penRef.current
    const bar = barRef.current
    if (!spin || !pen || !bar) return
    const from = shown.current
    shown.current = status
    let frame = 0
    const settled = (s: RunCheckStatus) => {
      spin.style.opacity = s === "running" || s === "queued" ? "1" : "0"
      spin.setAttribute("stroke-dasharray", s === "queued" ? "1.6 3.1" : `${RING * 0.3} ${RING}`)
      pen.style.opacity = s === "done" || s === "error" ? "1" : "0"
      const total = s === "error" ? RING + crossLead + crossBar : RING + checkLead + checkMark
      const mark = s === "error" ? crossBar : checkMark
      pen.setAttribute("stroke-dasharray", `${mark} ${total + 4}`)
      pen.setAttribute("stroke-dashoffset", String(-(total - mark)))
      bar.style.opacity = s === "error" ? "1" : "0"
      bar.setAttribute("stroke-dashoffset", "0")
    }

    if (status === "running") {
      settled("running")
      if (reduced) return
      // Head and tail move at different speeds, so the arc breathes as it turns.
      const t0 = performance.now()
      const tick = (now: number) => {
        const t = (now - t0) / 1000
        const length = RING * (0.16 + 0.5 * (0.5 - 0.5 * Math.cos(t * Math.PI * 1.25)))
        spin.setAttribute("stroke-dasharray", `${length} ${RING}`)
        spin.setAttribute("transform", `rotate(${(t * 400) % 360} 12 12)`)
        frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
      return () => cancelAnimationFrame(frame)
    }

    const finishing = (status === "done" || status === "error") && from !== status
    if (!finishing || reduced || from === "done" || from === "error") {
      settled(status)
      if (finishing || reduced) {
        const node = status === "done" || status === "error" ? pen : spin
        node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 })
      }
      return
    }

    // 1. The arc closes into a full ring (a full ring looks the same at any rotation, which is
    //    what lets the pen path take over without a seam). 2. The pen window slides off the ring
    //    and into the mark, its tail retracting behind it.
    const error = status === "error"
    const lead = error ? crossLead : checkLead
    const mark = error ? crossBar : checkMark
    const total = RING + lead + mark
    const startLength =
      Number.parseFloat(spin.getAttribute("stroke-dasharray") ?? "0") || RING * 0.3
    const startAngle = Number.parseFloat(
      /rotate\(([-\d.]+)/.exec(spin.getAttribute("transform") ?? "")?.[1] ?? "0",
    )
    pen.style.opacity = "0"
    bar.style.opacity = "0"
    bar.setAttribute("stroke-dashoffset", String(crossBar))
    const t0 = performance.now()
    const tick = (now: number) => {
      const t = now - t0
      if (t < CLOSE_MS) {
        const k = easeOut(t / CLOSE_MS)
        spin.style.opacity = "1"
        spin.setAttribute("stroke-dasharray", `${startLength + (RING - startLength) * k} ${RING}`)
        spin.setAttribute("transform", `rotate(${startAngle + 140 * k} 12 12)`)
      } else {
        spin.style.opacity = "0"
        pen.style.opacity = "1"
        const k = easeInOut(Math.min(1, (t - CLOSE_MS) / TRAVEL_MS))
        const visible = RING + (mark - RING) * k
        const start = (total - mark) * k
        pen.setAttribute("stroke-dasharray", `${visible} ${total + 4}`)
        pen.setAttribute("stroke-dashoffset", String(-start))
        if (error) {
          const b = Math.min(1, Math.max(0, (t - CLOSE_MS - TRAVEL_MS * 0.55) / 220))
          bar.style.opacity = b > 0 ? "1" : "0"
          bar.setAttribute("stroke-dashoffset", String(crossBar * (1 - easeOut(b))))
        }
        if (t >= CLOSE_MS + TRAVEL_MS + (error ? 120 : 0)) return
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [status, reduced])

  const label = labels?.[status] ?? DEFAULT_LABELS[status]
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      data-slot="run-check"
      data-run-state={status}
      className={cn(
        "shrink-0 overflow-visible transition-colors duration-200",
        status === "done"
          ? "text-chatcn-green"
          : status === "error"
            ? "text-chatcn-red"
            : status === "queued"
              ? "text-chatcn-fg-faint"
              : "text-chatcn-blue",
        className,
      )}
      style={style}
      {...props}
    >
      <circle
        ref={spinRef}
        cx="12"
        cy="12"
        r={R}
        stroke="currentColor"
        strokeDasharray={status === "queued" ? "1.6 3.1" : `${RING * 0.3} ${RING}`}
        style={{ opacity: status === "running" || status === "queued" ? 1 : 0 }}
      />
      <path
        ref={penRef}
        d={status === "error" ? crossPath : checkPath}
        stroke="currentColor"
        style={{ opacity: status === "done" || status === "error" ? 1 : 0 }}
      />
      <path
        ref={barRef}
        d="M15.25 8.75L8.75 15.25"
        stroke="currentColor"
        strokeDasharray={`${crossBar} ${crossBar + 4}`}
        style={{ opacity: status === "error" ? 1 : 0 }}
      />
    </svg>
  )
}

const DEFAULT_LABELS: Record<RunCheckStatus, string> = {
  queued: "Queued",
  running: "Running",
  done: "Done",
  error: "Failed",
}

export type { RunCheckProps, RunCheckStatus }
export { RunCheck }
