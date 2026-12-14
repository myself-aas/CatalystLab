"use client"

import * as React from "react"
import { RunCheck } from "@/components/ui/chatcn/run-check"
import { MICRO_EASE, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

type ReconnectStatus = "online" | "offline" | "connecting" | "restored"

interface ReconnectStripProps extends Omit<React.ComponentProps<"div">, "children"> {
  status: ReconnectStatus
  /** Seconds until the next automatic try, while offline. */
  retryIn?: number
  onRetryNow?: () => void
  /** How long "Back online" stays before the pill leaves. Default 1800 ms. */
  restoredMs?: number
  /** Called once the restored pill has left, so you can set status back to online. */
  onSettled?: () => void
}

/**
 * The connection, said once and then gone. Losing it slides a slim amber strip down from the top
 * edge of the thread with the seconds to the next try and a way to try now; while it reconnects
 * the strip turns blue and the signal arcs light one after another from the centre out; when it
 * is back it turns green with a check and slides away by itself. It never covers the composer
 * and never stacks.
 */
function ReconnectStrip({
  status,
  retryIn,
  onRetryNow,
  restoredMs = 1800,
  onSettled,
  className,
  ...props
}: ReconnectStripProps) {
  const reduced = useReducedMotion()
  const [mounted, setMounted] = React.useState(status !== "online")
  const ref = React.useRef<HTMLDivElement>(null)
  const settled = React.useRef(onSettled)
  settled.current = onSettled

  React.useEffect(() => {
    if (status !== "online") setMounted(true)
  }, [status])

  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el || !mounted || status === "online") return
    if (status === "offline" && !el.dataset.in) {
      el.dataset.in = "1"
      el.animate(
        reduced
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { transform: "translateY(-100%)", opacity: 0.6 },
              { transform: "none", opacity: 1 },
            ],
        { duration: reduced ? 150 : 420, easing: MICRO_EASE.out },
      )
    }
  }, [status, mounted, reduced])

  React.useEffect(() => {
    if (status !== "restored") return
    const id = window.setTimeout(() => {
      const el = ref.current
      if (!el) return
      el.animate(
        reduced
          ? [{ opacity: 1 }, { opacity: 0 }]
          : [
              { transform: "none", opacity: 1 },
              { transform: "translateY(-100%)", opacity: 0.6 },
            ],
        { duration: reduced ? 150 : 320, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" },
      )
        .finished.then(() => {
          if (el) delete el.dataset.in
          setMounted(false)
          settled.current?.()
        })
        .catch(() => {})
    }, restoredMs)
    return () => window.clearTimeout(id)
  }, [status, restoredMs, reduced])

  if (!mounted) return null
  const restored = status === "restored"
  return (
    <div
      ref={ref}
      role="status"
      aria-live="polite"
      data-slot="reconnect-strip"
      data-connection={status}
      className={cn(
        "chatcn-text-13 flex h-9 w-full items-center gap-2 border-b px-3",
        "ease-chatcn-out transition-[background-color,border-color,color] duration-300",
        restored
          ? "border-chatcn-green-border text-chatcn-green"
          : status === "connecting"
            ? "border-chatcn-blue-border text-chatcn-blue"
            : "border-chatcn-amber-border text-chatcn-amber",
        // A quiet surface: the state's color is in the glyph and the edge, not a wash.
        "bg-chatcn-bg-subtle",
        className,
      )}
      {...props}
    >
      {restored ? (
        <RunCheck status="done" size={16} />
      ) : (
        <Signal connecting={status === "connecting"} />
      )}
      <span
        key={status}
        className="text-chatcn-fg font-medium whitespace-nowrap motion-safe:animate-[chatcn-swap_200ms_var(--chatcn-ease-out)]"
      >
        {restored ? "Back online" : status === "connecting" ? "Reconnecting" : "Offline"}
      </span>
      {status === "offline" && retryIn !== undefined ? (
        <span className="text-chatcn-fg-muted whitespace-nowrap tabular-nums">
          trying in {retryIn}&nbsp;s
        </span>
      ) : null}
      {status === "offline" && onRetryNow ? (
        <button
          type="button"
          onClick={onRetryNow}
          className="chatcn-focus text-chatcn-fg decoration-chatcn-fg/30 hover:decoration-chatcn-fg rounded-chatcn-sm chatcn-text-13 ms-auto h-6 px-1 font-medium underline underline-offset-[3px] transition-[text-decoration-color] duration-150"
        >
          Try now
        </button>
      ) : null}
    </div>
  )
}

/** Three arcs and a dot. Connecting lights them from the centre out, over and over. */
function Signal({ connecting }: { connecting: boolean }) {
  const arcs = [
    "M9.2 15.3a4 4 0 0 1 5.6 0",
    "M6.4 12.5a8 8 0 0 1 11.2 0",
    "M3.6 9.7a12 12 0 0 1 16.8 0",
  ]
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
    >
      <circle cx="12" cy="18.6" r="1.1" className="fill-current stroke-none" />
      {arcs.map((d, i) => (
        <path
          key={d}
          d={d}
          className={cn(
            connecting
              ? "motion-safe:animate-[chatcn-signal_1.2s_ease-in-out_infinite] motion-reduce:opacity-60"
              : "opacity-25",
          )}
          style={connecting ? { animationDelay: `${i * 0.18}s` } : undefined}
        />
      ))}
      {connecting ? null : <path d="M4 4L20 20" />}
      <style>{"@keyframes chatcn-signal{0%,100%{opacity:.2}40%{opacity:1}}"}</style>
    </svg>
  )
}

export type { ReconnectStatus, ReconnectStripProps }
export { ReconnectStrip }
