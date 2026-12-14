"use client"

import * as React from "react"
import { MICRO_EASE, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface AutoTitleProps extends Omit<React.ComponentProps<"span">, "children" | "title"> {
  /** The chat's title. Changing it writes the new one in. */
  title: string
  /** Shown before a title exists. Default "New chat". */
  placeholder?: string
}

/**
 * A chat that names itself in front of you. When the generated title arrives, the placeholder
 * steps back and the new title is written in from the start, with the kit's square caret leading
 * the line like the pen that is writing it, then the caret lifts away. Renaming by hand later
 * writes the same way. One line, no layout jump: the box takes the new width as it is written.
 */
function AutoTitle({ title, placeholder = "New chat", className, ...props }: AutoTitleProps) {
  const reduced = useReducedMotion()
  const textRef = React.useRef<HTMLSpanElement>(null)
  const caretRef = React.useRef<HTMLSpanElement>(null)
  const [shown, setShown] = React.useState(title || placeholder)
  const [leaving, setLeaving] = React.useState<string | null>(null)
  const isPlaceholder = !title

  React.useLayoutEffect(() => {
    const next = title || placeholder
    if (next === shown) return
    setLeaving(shown)
    setShown(next)
  }, [title, placeholder, shown])

  React.useLayoutEffect(() => {
    const text = textRef.current
    const caret = caretRef.current
    if (!text || !caret || !leaving || reduced) {
      if (leaving && reduced) setLeaving(null)
      return
    }
    const w = text.offsetWidth
    const dur = Math.min(900, 260 + shown.length * 18)
    text.animate([{ clipPath: "inset(-4px 100% -4px 0)" }, { clipPath: "inset(-4px 0% -4px 0)" }], {
      duration: dur,
      delay: 140,
      easing: "linear",
      fill: "backwards",
    })
    caret.animate(
      [
        { transform: "translateX(0)", opacity: 1 },
        { transform: `translateX(${w}px)`, opacity: 1, offset: dur / (dur + 160) },
        { transform: `translateX(${w + 2}px)`, opacity: 0 },
      ],
      // Both run at a pen's constant speed, so the caret sits on the reveal's edge the whole way.
      { duration: dur + 160, delay: 140, easing: "linear", fill: "both" },
    )
    const id = window.setTimeout(() => setLeaving(null), 200)
    return () => window.clearTimeout(id)
  }, [leaving, shown, reduced])

  return (
    <span
      data-slot="auto-title"
      className={cn("relative inline-grid min-w-0 align-baseline", className)}
      {...props}
    >
      {leaving ? (
        <span
          aria-hidden="true"
          className="text-chatcn-fg-subtle col-start-1 row-start-1 truncate"
          ref={(el) => {
            el?.animate(
              [
                { opacity: 1, filter: "blur(0)" },
                { opacity: 0, filter: "blur(2px)" },
              ],
              {
                duration: 180,
                easing: MICRO_EASE.out,
                fill: "forwards",
              },
            )
          }}
        >
          {leaving}
        </span>
      ) : null}
      <span
        ref={textRef}
        className={cn(
          "col-start-1 row-start-1 truncate",
          isPlaceholder ? "text-chatcn-fg-subtle" : "text-chatcn-fg",
        )}
        aria-live="polite"
      >
        {shown}
      </span>
      <span
        ref={caretRef}
        aria-hidden="true"
        className="bg-chatcn-accent pointer-events-none absolute start-0 top-1/2 size-[0.55em] -translate-y-1/2 rounded-[0.12em] opacity-0"
      />
    </span>
  )
}

export type { AutoTitleProps }
export { AutoTitle }
