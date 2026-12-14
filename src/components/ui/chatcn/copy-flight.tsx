"use client"

import * as React from "react"
import { buttonVariants } from "@/components/ui/chatcn/button"
import { clamp, MICRO_EASE, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface CopyFlightProps
  extends Omit<React.ComponentProps<"button">, "value" | "onCopy" | "children"> {
  /** What lands on the clipboard. A function is read at click time. */
  value: string | (() => string)
  /**
   * The element being copied (a code block, a message). It is selected line by line and the
   * selection lifts off into the button, so the copy is something you see happen. Without it the
   * button only confirms.
   */
  from?: React.RefObject<HTMLElement | null>
  /** Visible label. `false` for an icon only button (it still has an accessible name). */
  label?: string | false
  copiedLabel?: string
  size?: "sm" | "md"
  variant?: "ghost" | "outline" | "subtle"
  /** How long the check holds before the sheets come back. Default 1600 ms. */
  holdMs?: number
  /** Say how many lines were copied after the label: "Copied 4 lines". Default true. */
  showLines?: boolean
  onCopy?: (value: string) => void
}

const LIFT_MS = 420

/**
 * A copy button that shows the copy happen: select, lift, land. Press it and the block is
 * selected the way you would by hand, a blue selection filling it line by line from the top.
 * Then the selection comes away as a sheet carrying the shape of its lines, rises a little and
 * arcs into the button, landing as the icon's second sheet. The two sheets slide into one and give
 * way to a check, and the label says what happened: "Copied 4 lines". After a beat the check folds
 * back into the sheets.
 */
function CopyFlight({
  value,
  from,
  label = "Copy",
  copiedLabel = "Copied",
  size = "sm",
  variant = "ghost",
  holdMs = 1600,
  showLines = true,
  onCopy,
  onClick,
  className,
  ...props
}: CopyFlightProps) {
  const reduced = useReducedMotion()
  const iconRef = React.useRef<SVGSVGElement>(null)
  const [copied, setCopied] = React.useState<{ n: number; ms: number; lines: number } | null>(null)
  const [done, setDone] = React.useState(false)

  React.useEffect(() => {
    if (!copied) return
    const land = window.setTimeout(
      () => {
        setDone(true)
        // The button takes the sheet in: a short squeeze, as if it swallowed it.
        if (copied.ms) {
          iconRef.current?.animate([{ scale: "1" }, { scale: "0.8" }, { scale: "1" }], {
            duration: 320,
            easing: MICRO_EASE.out,
          })
        }
      },
      Math.max(0, copied.ms - 80),
    )
    const reset = window.setTimeout(() => setDone(false), holdMs + copied.ms)
    return () => {
      window.clearTimeout(land)
      window.clearTimeout(reset)
    }
  }, [copied, holdMs])

  const iconOnly = label === false
  const lines = copied?.lines ?? 0
  const swap = "ease-chatcn-out motion-reduce:transition-none"
  return (
    <button
      type="button"
      data-slot="copy-flight"
      data-copied={done ? "" : undefined}
      aria-label={iconOnly ? (done ? copiedLabel : "Copy") : undefined}
      onClick={(event) => {
        onClick?.(event)
        if (event.defaultPrevented) return
        const text = typeof value === "function" ? value() : value
        // Only a person's click touches the clipboard. A scripted one (a demo playing itself, a
        // test) still plays the motion, but writing without a gesture makes browsers ask for
        // clipboard permission, which nobody expects from a copy button.
        const write = event.nativeEvent.isTrusted ? writeClipboard(text) : Promise.resolve()
        write
          .then(() => {
            const source = from?.current
            const ms =
              source && iconRef.current && !reduced ? liftSelection(source, iconRef.current) : 0
            setCopied((c) => ({ n: (c?.n ?? 0) + 1, ms, lines: text.split("\n").length }))
            onCopy?.(text)
          })
          // Clipboard access can be denied (insecure context, permissions): stay unchanged.
          .catch(() => {})
      }}
      className={cn(
        buttonVariants({
          variant,
          size: iconOnly ? (size === "sm" ? "icon-sm" : "icon-md") : size,
        }),
        "relative gap-1.5",
        className,
      )}
      {...props}
    >
      <svg
        ref={iconRef}
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="shrink-0 overflow-visible"
      >
        {/* The copy icon's two sheets: they slide into one and give way to the check. */}
        <g
          className={cn(swap, "transition-[opacity,scale] duration-200")}
          style={{
            transformOrigin: "12px 12px",
            opacity: done ? 0 : 1,
            scale: done ? "0.7" : "1",
            transitionDelay: done ? "90ms" : "120ms",
          }}
        >
          <path
            d="M6 15L5.5 15A2.5 2.5 0 0 1 3 12.5L3 5.5A2.5 2.5 0 0 1 5.5 3L12.5 3A2.5 2.5 0 0 1 15 5.5L15 6"
            className={cn(swap, "transition-[translate] duration-200")}
            style={{ translate: done ? "3px 3px" : "0 0" }}
          />
          <path
            d="M11.5 9L18.5 9A2.5 2.5 0 0 1 21 11.5L21 18.5A2.5 2.5 0 0 1 18.5 21L11.5 21A2.5 2.5 0 0 1 9 18.5L9 11.5A2.5 2.5 0 0 1 11.5 9Z"
            className={cn(swap, "transition-[translate] duration-200")}
            style={{ translate: done ? "-3px -3px" : "0 0" }}
          />
        </g>
        {/* The kit's own check, drawn at full size so it reads at 14 px. */}
        <path
          d="M4.5 12.75L7.73 15.98A2.5 2.5 0 0 0 11.27 15.98L19.75 7.5"
          pathLength={1}
          strokeDasharray="1 1"
          className={cn(swap, "text-chatcn-green transition-[stroke-dashoffset,opacity]")}
          style={{
            strokeDashoffset: done ? 0 : 1,
            opacity: done ? 1 : 0,
            transitionDuration: done ? "280ms" : "140ms",
            transitionDelay: done ? "170ms" : "0ms",
          }}
        />
      </svg>
      {iconOnly ? null : (
        <span className="relative inline-grid">
          <span
            className={cn(
              "ease-chatcn-out col-start-1 row-start-1 transition-[opacity,filter,translate] duration-200 motion-reduce:transition-opacity",
              done ? "-translate-y-1 opacity-0 blur-[2px]" : "opacity-100",
            )}
          >
            {label}
          </span>
          <span
            aria-hidden={!done}
            className={cn(
              "ease-chatcn-out col-start-1 row-start-1 whitespace-nowrap transition-[opacity,filter,translate] duration-200 motion-reduce:transition-opacity",
              done ? "opacity-100" : "translate-y-1 opacity-0 blur-[2px]",
            )}
          >
            {copiedLabel}
            {showLines && lines > 1 ? (
              <span className="text-chatcn-fg-subtle ms-1 font-normal tabular-nums">
                {lines} lines
              </span>
            ) : null}
          </span>
        </span>
      )}
      <span className="sr-only" aria-live="polite">
        {done ? `${copiedLabel}${lines > 1 ? `, ${lines} lines` : ""}` : ""}
      </span>
    </button>
  )
}

/**
 * Selects `source` line by line, then lifts the selection off as a sheet into `target`. Returns
 * how long it all takes, so the button can land its check on time.
 */
function liftSelection(source: HTMLElement, target: Element): number {
  const r = source.getBoundingClientRect()
  const t = target.getBoundingClientRect()
  const style = getComputedStyle(source)
  const padT = Number.parseFloat(style.paddingTop) || 0
  const padB = Number.parseFloat(style.paddingBottom) || 0
  const padX = Number.parseFloat(style.paddingInlineStart) || 0
  const lh = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5 || 20
  const lines = clamp(Math.round((r.height - padT - padB) / lh), 1, 40)

  const sheet = document.createElement("div")
  sheet.setAttribute("aria-hidden", "true")
  sheet.className =
    "rounded-chatcn-md ring-chatcn-blue-border pointer-events-none fixed z-[2147483000] overflow-hidden ring-1"
  Object.assign(sheet.style, {
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
    background: "color-mix(in oklab, var(--chatcn-blue) 16%, transparent)",
    transformOrigin: "0 0",
  })
  // The shape of the lines, shown once the sheet comes away from the text it covered.
  const marks = document.createElement("div")
  Object.assign(marks.style, { position: "absolute", inset: "0", opacity: "0" })
  for (let i = 0; i < Math.min(lines, 18); i++) {
    const bar = document.createElement("span")
    Object.assign(bar.style, {
      position: "absolute",
      left: `${padX}px`,
      top: `${padT + i * lh + lh * 0.38}px`,
      height: `${Math.max(2, lh * 0.24)}px`,
      width: `${38 + ((i * 37) % 52)}%`,
      borderRadius: "999px",
      background: "color-mix(in oklab, var(--chatcn-blue) 55%, transparent)",
    })
    marks.appendChild(bar)
  }
  sheet.appendChild(marks)
  document.body.appendChild(sheet)

  // Select: line by line, as if holding Shift and pressing down.
  const selectMs = clamp(lines * 34, 140, 320)
  sheet.animate([{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0% 0)" }], {
    duration: selectMs,
    easing: `steps(${lines}, end)`,
    fill: "both",
  })
  // Lift: the selection comes away, carrying its lines, and arcs into the button.
  const hold = 90
  const sx = t.width / r.width
  const sy = t.height / r.height
  const ex = t.left - r.left
  const ey = t.top - r.top
  const arc = Math.min(70, 26 + Math.abs(ex) * 0.12)
  const frames: Keyframe[] = []
  const N = 16
  for (let i = 0; i <= N; i++) {
    const k = i / N
    const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2
    const rise = Math.sin(Math.PI * Math.min(1, k * 1.6)) * -6 * (1 - e)
    frames.push({
      transform: `translate(${ex * e}px, ${ey * e - Math.sin(Math.PI * e) * arc + rise}px) scale(${1 + (sx - 1) * e}, ${1 + (sy - 1) * e})`,
      opacity: k > 0.85 ? 1 - (k - 0.85) / 0.15 : 1,
      boxShadow: k > 0.05 && k < 0.9 ? "var(--chatcn-shadow-lg)" : "none",
    })
  }
  // The marks wait until the sheet has left the text, so they never sit on top of it.
  marks.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 120,
    delay: selectMs + hold + LIFT_MS * 0.22,
    fill: "forwards",
  })
  sheet
    .animate(frames, {
      duration: LIFT_MS,
      delay: selectMs + hold,
      easing: "linear",
      fill: "forwards",
    })
    .finished.catch(() => undefined)
    .finally(() => sheet.remove())
  return selectMs + hold + LIFT_MS
}

/** The async clipboard, then the old execCommand path for contexts that lack it. */
function writeClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).catch(() => legacyCopy(text))
  }
  return legacyCopy(text)
}

function legacyCopy(text: string): Promise<void> {
  const area = document.createElement("textarea")
  area.value = text
  area.setAttribute("readonly", "")
  area.style.position = "fixed"
  area.style.opacity = "0"
  document.body.appendChild(area)
  area.select()
  const ok = document.execCommand("copy")
  area.remove()
  return ok ? Promise.resolve() : Promise.reject(new Error("Copy was blocked"))
}

export type { CopyFlightProps }
export { CopyFlight }
