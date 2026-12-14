"use client"

import * as React from "react"
import { useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

type ThumbsValue = "up" | "down" | null

interface ThumbsPourProps extends Omit<React.ComponentProps<"div">, "onChange" | "defaultValue"> {
  value?: ThumbsValue
  defaultValue?: ThumbsValue
  onValueChange?: (value: ThumbsValue) => void
  /** Reasons offered after a thumbs down. Pass `[]` to skip asking. */
  reasons?: string[]
  onReason?: (reason: string) => void
  /** Shown once a reason is picked. Default "Thanks, noted". */
  thanks?: string
}

const UP = [
  "M9.5 19.5L9.5 10.44A1 1 0 0 1 9.57 10.07L11.42 5.36A1.75 1.75 0 0 1 14.08 4.58L14.22 4.68A1.5 1.5 0 0 1 14.81 6.19L14.24 9.05A1 1 0 0 0 15.22 10.25L17.34 10.25A2 2 0 0 1 19.31 12.62L18.05 19.37A2 2 0 0 1 16.09 21L11 21A1.5 1.5 0 0 1 9.5 19.5Z",
  "M4.25 10.25L5 10.25A1.5 1.5 0 0 1 6.5 11.75L6.5 19.5A1.5 1.5 0 0 1 5 21L4.25 21A1.5 1.5 0 0 1 2.75 19.5L2.75 11.75A1.5 1.5 0 0 1 4.25 10.25Z",
]
const DOWN = [
  "M9.5 4.5L9.5 13.56A1 1 0 0 0 9.57 13.93L11.42 18.64A1.75 1.75 0 0 0 14.08 19.42L14.22 19.32A1.5 1.5 0 0 0 14.81 17.81L14.24 14.95A1 1 0 0 1 15.22 13.75L17.34 13.75A2 2 0 0 0 19.31 11.38L18.05 4.63A2 2 0 0 0 16.09 3L11 3A1.5 1.5 0 0 0 9.5 4.5Z",
  "M4.25 13.75L5 13.75A1.5 1.5 0 0 0 6.5 12.25L6.5 4.5A1.5 1.5 0 0 0 5 3L4.25 3A1.5 1.5 0 0 0 2.75 4.5L2.75 12.25A1.5 1.5 0 0 0 4.25 13.75Z",
]

const defaultReasons = ["Not accurate", "Too long", "Ignored my code", "Something else"]

/**
 * Thumbs that fill like a glass. Pick one and ink pours into the outline from the bottom with a
 * meniscus that sloshes and settles flat as it reaches the top, while the thumb gives a small
 * nod. Change your mind and it drains. A thumbs down then unfurls a few reasons beside it; picking
 * one folds them into a short thanks.
 */
function ThumbsPour({
  value: valueProp,
  defaultValue = null,
  onValueChange,
  reasons = defaultReasons,
  onReason,
  thanks = "Thanks, noted",
  className,
  ...props
}: ThumbsPourProps) {
  const [inner, setInner] = React.useState<ThumbsValue>(defaultValue)
  const value = valueProp === undefined ? inner : valueProp
  const [stage, setStage] = React.useState<"idle" | "asking" | "thanked">("idle")

  const pick = (next: ThumbsValue) => {
    const v = value === next ? null : next
    if (valueProp === undefined) setInner(v)
    onValueChange?.(v)
    setStage(v === "down" && reasons.length ? "asking" : "idle")
  }

  React.useEffect(() => {
    if (stage !== "thanked") return
    const id = window.setTimeout(() => setStage("idle"), 2200)
    return () => window.clearTimeout(id)
  }, [stage])

  return (
    <div
      data-slot="thumbs-pour"
      className={cn("inline-flex min-h-8 flex-wrap items-center gap-1", className)}
      {...props}
    >
      <Thumb kind="up" filled={value === "up"} onClick={() => pick("up")} />
      <Thumb kind="down" filled={value === "down"} onClick={() => pick("down")} />
      <div
        {...(stage === "asking" ? { role: "group", "aria-label": "What went wrong?" } : {})}
        className="flex min-w-0 flex-wrap items-center gap-1 ps-1"
      >
        {stage === "asking"
          ? reasons.map((reason, i) => (
              <button
                key={reason}
                type="button"
                onClick={() => {
                  onReason?.(reason)
                  setStage("thanked")
                }}
                className={cn(
                  "chatcn-focus bg-chatcn-fill text-chatcn-fg-muted hover:bg-chatcn-fill-active hover:text-chatcn-fg chatcn-text-12",
                  "rounded-chatcn-md h-7 px-2.5 transition-colors duration-150",
                )}
                ref={(el) => unfurl(el, 40 + i * 45)}
              >
                {reason}
              </button>
            ))
          : null}
        {stage === "thanked" ? (
          <span
            role="status"
            className="text-chatcn-fg-subtle chatcn-text-12"
            ref={(el) => unfurl(el, 0)}
          >
            {thanks}
          </span>
        ) : null}
      </div>
    </div>
  )
}

/** Slides a reason in from the thumb, once per mount. Reduced motion keeps a plain fade. */
function unfurl(el: HTMLElement | null, delay: number) {
  if (!el || el.dataset.in) return
  el.dataset.in = "1"
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  el.animate(
    still
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [
          { opacity: 0, transform: "translateX(-6px) scale(0.96)", filter: "blur(2px)" },
          { opacity: 1, transform: "none", filter: "blur(0)" },
        ],
    { duration: 260, delay, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "backwards" },
  )
}

function Thumb({
  kind,
  filled,
  onClick,
}: {
  kind: "up" | "down"
  filled: boolean
  onClick: () => void
}) {
  const reduced = useReducedMotion()
  const liquid = React.useRef<SVGPathElement>(null)
  const glyph = React.useRef<SVGSVGElement>(null)
  const level = React.useRef(filled ? 1 : 0)
  const clip = `thumbs-pour-${React.useId().replace(/:/g, "")}`
  const paths = kind === "up" ? UP : DOWN

  const draw = React.useCallback((fill: number, wave: number, phase: number) => {
    // The surface sits from y 22 (empty) to y 2 (full); a sine across it is the meniscus.
    const y = 22.5 - fill * 21
    let d = `M-1 24L-1 ${y.toFixed(2)}`
    for (let x = -1; x <= 25; x += 1.25) {
      const s = Math.sin(x * 0.55 + phase) * wave + Math.sin(x * 0.9 - phase * 1.3) * wave * 0.4
      d += `L${x.toFixed(2)} ${(y + s).toFixed(2)}`
    }
    d += "L25 24Z"
    liquid.current?.setAttribute("d", d)
  }, [])

  React.useLayoutEffect(() => {
    draw(level.current, 0, 0)
  }, [draw])

  const first = React.useRef(true)
  React.useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const from = level.current
    const to = filled ? 1 : 0
    if (reduced) {
      level.current = to
      draw(to, 0, 0)
      return
    }
    if (filled) {
      // The nod: tips back a little as it fills, then rights itself.
      glyph.current?.animate(
        [
          { rotate: "0deg" },
          { rotate: kind === "up" ? "-12deg" : "10deg", offset: 0.35 },
          { rotate: "0deg" },
        ],
        { duration: 520, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
      )
    }
    const duration = filled ? 760 : 420
    const t0 = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / duration)
      const ease = filled ? 1 - (1 - t) ** 3 : t * t
      const fill = from + (to - from) * ease
      level.current = fill
      // The slosh is strongest mid pour and dies out as it settles.
      const wave = Math.sin(Math.PI * Math.min(1, t * 1.15)) * (filled ? 1.5 : 0.9) * (1 - t * 0.6)
      draw(fill, wave, t * 9)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [filled, reduced, draw, kind])

  return (
    <button
      type="button"
      aria-pressed={filled}
      aria-label={kind === "up" ? "Good response" : "Bad response"}
      onClick={onClick}
      className={cn(
        "chatcn-focus rounded-chatcn-sm grid size-8 shrink-0 place-items-center transition-[color,background-color,scale] duration-150",
        "hover:bg-chatcn-fill active:scale-(--chatcn-press-scale-icon) active:duration-100",
        "relative after:absolute after:-inset-1.5 after:content-[''] pointer-fine:after:hidden",
        // The pour takes the verdict's colour: green for good, red for bad.
        filled
          ? kind === "up"
            ? "text-chatcn-green"
            : "text-chatcn-red"
          : "text-chatcn-fg-subtle hover:text-chatcn-fg",
      )}
    >
      <svg
        ref={glyph}
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-4 overflow-visible"
        style={{ transformOrigin: "35% 70%" }}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <defs>
          <clipPath id={clip}>
            {paths.map((d) => (
              <path key={d} d={d} />
            ))}
          </clipPath>
        </defs>
        <path ref={liquid} clipPath={`url(#${clip})`} fill="currentColor" stroke="none" />
        {paths.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    </button>
  )
}

export type { ThumbsPourProps, ThumbsValue }
export { ThumbsPour }
