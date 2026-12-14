"use client"

import * as React from "react"
import { MICRO_EASE, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface PinDropProps extends Omit<React.ComponentProps<"button">, "children" | "onChange"> {
  pinned: boolean
  onPinnedChange: (pinned: boolean) => void
  /** What is being pinned, for the accessible name: "Fix session expiry". */
  label: string
}

/**
 * A pin that goes in like a pin. Pin a chat and the pin falls in point first, tilted, lands with
 * a small squash as it goes into the board and fills in; unpin and it is plucked out, lifting and
 * turning away. While unpinned it waits as a faint outline that only shows on hover or focus.
 */
function PinDrop({ pinned, onPinnedChange, label, className, ...props }: PinDropProps) {
  const reduced = useReducedMotion()
  const pinRef = React.useRef<SVGSVGElement>(null)
  const seen = React.useRef(pinned)

  React.useEffect(() => {
    const was = seen.current
    seen.current = pinned
    if (was === pinned || reduced) return
    pinRef.current?.animate(
      pinned
        ? [
            { transform: "translate(5px, -12px) rotate(35deg)", opacity: 0 },
            {
              transform: "translate(0, 0) rotate(0deg) scale(1.08, 0.86)",
              opacity: 1,
              offset: 0.62,
            },
            { transform: "none", opacity: 1 },
          ]
        : [
            { transform: "none", opacity: 1 },
            { transform: "translate(4px, -10px) rotate(28deg)", opacity: 0 },
          ],
      { duration: pinned ? 380 : 260, easing: pinned ? MICRO_EASE.out : MICRO_EASE.inOut },
    )
  }, [pinned, reduced])

  return (
    <button
      type="button"
      aria-pressed={pinned}
      aria-label={pinned ? `Unpin ${label}` : `Pin ${label}`}
      data-slot="pin-drop"
      onClick={() => onPinnedChange(!pinned)}
      className={cn(
        "chatcn-focus rounded-chatcn-sm grid size-7 place-items-center transition-[color,opacity] duration-150",
        pinned
          ? "text-chatcn-fg"
          : "text-chatcn-fg-subtle hover:text-chatcn-fg opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
        className,
      )}
      {...props}
    >
      <svg
        ref={pinRef}
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-4 overflow-visible"
        style={{ transformOrigin: "50% 100%" }}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path
          d="M9 3.5h6l-1 6 3.5 3v2H6.5v-2l3.5-3z"
          className={cn(
            "transition-[fill] duration-200",
            pinned ? "fill-current" : "fill-transparent",
          )}
        />
        <path d="M12 14.5V21" />
      </svg>
    </button>
  )
}

export type { PinDropProps }
export { PinDrop }
