"use client"

import * as React from "react"
import { useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

type RetrySpinStatus = "error" | "retrying" | "ok"

interface RetrySpinProps extends Omit<React.ComponentProps<"div">, "children"> {
  status: RetrySpinStatus
  /** What went wrong, and how to fix it if the person can. */
  message: string
  onRetry: () => void
  /** Attempts so far; from the second one the message says so. */
  attempt?: number
  /** Shown while retrying. Default "Retrying". */
  retryingLabel?: string
  retryLabel?: string
}

/**
 * An error you retry with a flick. Press Retry and the arrow is given a spin: it leaps forward and
 * keeps turning while the request is out, never slower than a steady idle; when the request
 * settles, friction takes over and it coasts to rest on its upright position. The message line
 * edits in place, from the error to Retrying to whatever comes next, and counts attempts.
 */
function RetrySpin({
  status,
  message,
  onRetry,
  attempt = 1,
  retryingLabel = "Retrying",
  retryLabel = "Retry",
  className,
  ...props
}: RetrySpinProps) {
  const reduced = useReducedMotion()
  const iconRef = React.useRef<SVGSVGElement>(null)
  const angle = React.useRef(0)
  const speed = React.useRef(0)
  const frame = React.useRef(0)
  const statusRef = React.useRef(status)
  statusRef.current = status

  const loop = React.useCallback(() => {
    if (frame.current) return
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const spinning = statusRef.current === "retrying"
      if (spinning) {
        // Friction, but never below a steady idle turn while the request is out.
        speed.current = Math.max(380, speed.current * (1 - 2.2 * dt))
        angle.current += speed.current * dt
      } else {
        // Coast to the next upright position on a damped spring.
        const rest = Math.ceil(angle.current / 360) * 360
        const force = (rest - angle.current) * 90 - speed.current * 19
        speed.current += force * dt
        angle.current += speed.current * dt
        if (Math.abs(rest - angle.current) < 0.3 && Math.abs(speed.current) < 4) {
          angle.current = rest
          speed.current = 0
          iconRef.current?.style.setProperty("rotate", `${rest}deg`)
          frame.current = 0
          return
        }
      }
      iconRef.current?.style.setProperty("rotate", `${angle.current}deg`)
      frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
  }, [])

  React.useEffect(() => () => cancelAnimationFrame(frame.current), [])
  React.useEffect(() => {
    if (status === "retrying") {
      // However the retry started (the button, a key, the app retrying on its own), the arrow
      // takes the flick.
      if (!reduced && speed.current < 600) {
        speed.current += 1500
        loop()
      }
      return
    }
    if (frame.current === 0 && speed.current !== 0) loop()
  }, [status, loop, reduced])

  const text =
    status === "retrying"
      ? retryingLabel
      : status === "error" && attempt > 1
        ? `${message} Attempt ${attempt}.`
        : message

  return (
    <div
      role="alert"
      data-slot="retry-spin"
      data-retry-state={status}
      className={cn(
        "chatcn-text-14 flex min-h-9 items-center gap-3 transition-opacity duration-300",
        status === "ok" && "pointer-events-none opacity-0",
        className,
      )}
      {...props}
    >
      <span
        key={text}
        className={cn(
          "flex min-w-0 flex-1 items-start gap-2 text-pretty motion-safe:animate-[chatcn-swap_200ms_var(--chatcn-ease-out)]",
          status === "error" ? "text-chatcn-red" : "text-chatcn-fg-muted",
        )}
      >
        {status === "error" ? (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="mt-[0.2em] size-4 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
          >
            <circle cx="12" cy="12" r="8.5" />
            <path d="M12 7.75v5M12 16.25v.01" />
          </svg>
        ) : null}
        <span className="min-w-0">{text}</span>
      </span>
      <button
        type="button"
        disabled={status === "retrying"}
        onClick={onRetry}
        className={cn(
          "chatcn-focus border-chatcn-border text-chatcn-fg hover:bg-chatcn-fill rounded-chatcn-md chatcn-text-13 inline-flex h-8 shrink-0 items-center gap-1.5 border px-2.5 font-medium",
          "transition-[background-color,scale] duration-150 active:scale-[0.97] disabled:cursor-progress",
        )}
      >
        <svg
          ref={iconRef}
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M20 12a8 8 0 1 1-2.34-5.66" />
          <path d="M20 4.5V8.5H16" />
        </svg>
        {retryLabel}
      </button>
    </div>
  )
}

export type { RetrySpinProps, RetrySpinStatus }
export { RetrySpin }
