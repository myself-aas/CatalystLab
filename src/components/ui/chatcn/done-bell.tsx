"use client"

import * as React from "react"
import { MICRO_EASE, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface DoneBellProps extends Omit<React.ComponentProps<"button">, "children"> {
  /** Finished runs you have not looked at. Going up rings the bell. */
  count: number
  /** For the accessible name: "finished runs". */
  label?: string
}

// A struck bell: a hard first swing, then each swing about 60% of the last.
const SWING = [0, 16, -12, 8, -5, 3, -1.5, 0]

/**
 * A bell that rings when your long run is done, like a bell. It swings once from its hook with a
 * real decay, the clapper a beat behind, two sound rings leave its sides, and it glows amber for
 * the length of the ring. The count lands on its shoulder; later counts pop the badge. Nothing
 * loops, nothing pulses: one ring per thing that finished.
 */
function DoneBell({ count, label = "finished runs", className, ...props }: DoneBellProps) {
  const reduced = useReducedMotion()
  const bodyRef = React.useRef<SVGGElement>(null)
  const clapRef = React.useRef<SVGCircleElement>(null)
  const wavesRef = React.useRef<SVGGElement>(null)
  const badgeRef = React.useRef<HTMLSpanElement>(null)
  const prev = React.useRef(count)
  const [ringing, setRinging] = React.useState(false)

  React.useEffect(() => {
    const was = prev.current
    prev.current = count
    if (count <= was) return
    setRinging(true)
    const t = window.setTimeout(() => setRinging(false), 1300)
    if (!reduced) {
      const n = SWING.length - 1
      bodyRef.current?.animate(
        SWING.map((deg, i) => ({ transform: `rotate(${deg}deg)`, offset: i / n })),
        { duration: 1100, easing: "cubic-bezier(0.37, 0, 0.63, 1)" },
      )
      // The clapper hangs free inside, so it trails the shell by a quarter swing.
      clapRef.current?.animate(
        SWING.map((_, i) => ({
          transform: `translateX(${-(SWING[i - 1] ?? 0) * 0.18}px)`,
          offset: i / n,
        })),
        { duration: 1100, easing: "cubic-bezier(0.37, 0, 0.63, 1)" },
      )
      for (const [i, wave] of Array.from(wavesRef.current?.children ?? []).entries()) {
        wave.animate(
          [
            { opacity: 0, transform: "scale(0.7)" },
            { opacity: 0.9, transform: "scale(1)", offset: 0.25 },
            { opacity: 0, transform: "scale(1.35)" },
          ],
          {
            duration: 700,
            delay: 90 + (i % 2) * 40 + Math.floor(i / 2) * 240,
            easing: MICRO_EASE.out,
          },
        )
      }
      badgeRef.current?.animate(
        was === 0
          ? [
              { transform: "translateY(-12px) scale(0.4)", opacity: 0 },
              { transform: "translateY(1px) scale(1.12)", opacity: 1, offset: 0.6 },
              { transform: "none", opacity: 1 },
            ]
          : [
              { transform: "scale(1)" },
              { transform: "scale(1.28)", offset: 0.35 },
              { transform: "scale(1)" },
            ],
        { duration: was === 0 ? 460 : 360, delay: 160, easing: MICRO_EASE.out, fill: "backwards" },
      )
    }
    return () => window.clearTimeout(t)
  }, [count, reduced])

  const shown = count > 99 ? "99+" : String(count)
  return (
    <button
      type="button"
      data-slot="done-bell"
      data-ringing={ringing || undefined}
      aria-label={count ? `${count} ${label}` : `No ${label}`}
      className={cn(
        "chatcn-focus hover:bg-chatcn-fill rounded-chatcn-md relative grid size-9 place-items-center transition-[background-color,color] duration-300",
        ringing ? "text-chatcn-amber" : count ? "text-chatcn-fg" : "text-chatcn-fg-muted",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          "bg-chatcn-amber-bg absolute inset-1 rounded-full transition-[opacity,scale] duration-500",
          ringing ? "scale-100 opacity-100" : "scale-75 opacity-0",
        )}
      />
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="relative overflow-visible"
      >
        <g ref={wavesRef} strokeWidth={1.4}>
          <path
            d="M3.2 7.5a9 9 0 0 1 2.3-3.4"
            style={{ transformOrigin: "12px 10px" }}
            opacity={0}
          />
          <path
            d="M20.8 7.5a9 9 0 0 0-2.3-3.4"
            style={{ transformOrigin: "12px 10px" }}
            opacity={0}
          />
          <path
            d="M1.6 9.5a11 11 0 0 1 2.4-6.2"
            style={{ transformOrigin: "12px 10px" }}
            opacity={0}
          />
          <path
            d="M22.4 9.5a11 11 0 0 0-2.4-6.2"
            style={{ transformOrigin: "12px 10px" }}
            opacity={0}
          />
        </g>
        <g ref={bodyRef} style={{ transformOrigin: "12px 3px" }}>
          <path d="M12 3v1.3" />
          <path
            d="M6.4 16.5V10.8a5.6 5.6 0 0 1 11.2 0v5.7l1.4 1.5H5z"
            className={cn(
              "transition-[fill] duration-300",
              ringing ? "fill-chatcn-amber-bg" : "fill-transparent",
            )}
          />
          <circle ref={clapRef} cx="12" cy="20" r="1.5" className="fill-current stroke-none" />
        </g>
      </svg>
      <span
        ref={badgeRef}
        aria-hidden="true"
        className={cn(
          "bg-chatcn-red text-chatcn-bg ring-chatcn-bg absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold tabular-nums ring-2 transition-opacity duration-200",
          count ? "opacity-100" : "opacity-0",
        )}
      >
        <span
          key={shown}
          className="motion-safe:animate-[chatcn-swap_220ms_var(--chatcn-ease-out)]"
        >
          {count ? shown : ""}
        </span>
      </span>
    </button>
  )
}

export type { DoneBellProps }
export { DoneBell }
