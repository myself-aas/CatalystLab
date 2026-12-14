"use client"

import * as React from "react"
import { MICRO_EASE, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface MessageDeleteProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** Turning it on plays the delete. */
  deleted: boolean
  /** Shows Undo while the note is up. */
  onUndo?: () => void
  /** After the note has gone and the gap has closed: remove the message for good here. */
  onGone?: () => void
  /** How long Undo stays, in ms. Default 4000. */
  undoMs?: number
  children: React.ReactNode
}

const NOTE = 30

/**
 * Deleting a message without a hole in the thread. The message washes red and blurs away as its
 * row closes down to a slim "Message deleted" note, the messages below rising to meet it; a thin
 * line under Undo drains for as long as you can take it back. Undo opens the row again and the
 * message comes back into focus. When the line runs out, the note folds shut and the gap closes.
 */
function MessageDelete({
  deleted,
  onUndo,
  onGone,
  undoMs = 4000,
  className,
  children,
  ...props
}: MessageDeleteProps) {
  const reduced = useReducedMotion()
  const rowRef = React.useRef<HTMLDivElement>(null)
  const bodyRef = React.useRef<HTMLDivElement>(null)
  const washRef = React.useRef<HTMLSpanElement>(null)
  const drainRef = React.useRef<HTMLSpanElement>(null)
  const [phase, setPhase] = React.useState<"shown" | "note" | "gone">(deleted ? "note" : "shown")
  const was = React.useRef(deleted)
  const gone = React.useRef(onGone)
  gone.current = onGone

  React.useLayoutEffect(() => {
    const before = was.current
    was.current = deleted
    if (before === deleted) return
    const row = rowRef.current
    const body = bodyRef.current
    if (!row || !body) return
    for (const a of row.getAnimations()) a.cancel()
    for (const a of body.getAnimations()) a.cancel()
    const full = body.scrollHeight
    if (deleted) {
      setPhase("note")
      if (reduced) return
      row.animate(
        [{ height: `${full}px` }, { height: `${full}px`, offset: 0.35 }, { height: `${NOTE}px` }],
        { duration: 560, easing: MICRO_EASE.inOut },
      )
      body.animate(
        [
          { opacity: 1, filter: "blur(0px)", transform: "none" },
          { opacity: 0.9, filter: "blur(0px)", transform: "none", offset: 0.2 },
          { opacity: 0, filter: "blur(5px)", transform: "scale(0.97) translateY(-4px)" },
        ],
        { duration: 420, easing: MICRO_EASE.out, fill: "forwards" },
      )
      washRef.current?.animate([{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }], {
        duration: 460,
        easing: MICRO_EASE.out,
      })
    } else {
      setPhase("shown")
      if (reduced) return
      row.animate([{ height: `${NOTE}px` }, { height: `${full}px` }], {
        duration: 380,
        easing: MICRO_EASE.out,
      })
      body.animate(
        [
          { opacity: 0, filter: "blur(5px)", transform: "scale(0.97)" },
          { opacity: 1, filter: "blur(0px)", transform: "none" },
        ],
        { duration: 360, delay: 60, easing: MICRO_EASE.out, fill: "backwards" },
      )
    }
  }, [deleted, reduced])

  // The note's time runs out: fold it shut, then hand the message back to be removed.
  React.useEffect(() => {
    if (phase !== "note") return
    if (!reduced)
      drainRef.current?.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0.001)" }], {
        duration: undoMs,
        easing: "linear",
        fill: "forwards",
      })
    const t = window.setTimeout(() => {
      const row = rowRef.current
      const finish = () => {
        setPhase("gone")
        gone.current?.()
      }
      if (!row || reduced) return finish()
      const a = row.animate(
        [
          { height: `${NOTE}px`, opacity: 1 },
          { height: "0px", opacity: 0 },
        ],
        { duration: 300, easing: MICRO_EASE.inOut, fill: "forwards" },
      )
      a.onfinish = finish
    }, undoMs)
    return () => window.clearTimeout(t)
  }, [phase, undoMs, reduced])

  if (phase === "gone") return null
  const note = phase === "note"
  return (
    <div
      ref={rowRef}
      data-slot="message-delete"
      data-deleted={deleted || undefined}
      className={cn("relative overflow-hidden", className)}
      style={note ? { height: NOTE } : undefined}
      {...props}
    >
      <div
        ref={bodyRef}
        aria-hidden={note || undefined}
        inert={note}
        // Hidden under the note; the blur out animates over this when motion is on.
        className={cn(note && "pointer-events-none opacity-0")}
      >
        {children}
      </div>
      <span
        ref={washRef}
        aria-hidden="true"
        className="bg-chatcn-red-bg pointer-events-none absolute inset-0 opacity-0"
      />
      {note ? (
        <div
          role="status"
          className="absolute inset-x-0 top-0 flex h-[30px] items-center gap-2 motion-safe:animate-[chatcn-swap_260ms_var(--chatcn-ease-out)_180ms_both]"
        >
          <svg
            viewBox="0 0 16 16"
            width="13"
            height="13"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.4}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="text-chatcn-red shrink-0"
          >
            <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" />
          </svg>
          <span className="text-chatcn-fg-subtle chatcn-text-12 italic">Message deleted</span>
          {onUndo ? (
            <button
              type="button"
              onClick={onUndo}
              className="chatcn-focus text-chatcn-fg hover:bg-chatcn-fill rounded-chatcn-sm chatcn-text-12 relative h-6 overflow-hidden px-1.5 font-medium transition-colors duration-150"
            >
              Undo
              <span
                ref={drainRef}
                aria-hidden="true"
                className="bg-chatcn-red absolute inset-x-1.5 bottom-0.5 h-px origin-left"
              />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export type { MessageDeleteProps }
export { MessageDelete }
