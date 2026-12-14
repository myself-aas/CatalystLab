"use client"

import * as React from "react"

/* -------------------------------------------------------------------------------------------------
 * Formatting
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "

/** A live countdown clock: `1:42:07` past an hour, `4:09` under it. Pair with `tabular-nums`. */
function formatCountdown(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, "0")
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${ss}`
  return `${m}:${ss}`
}

/**
 * A calm, rounded duration for reset labels: `3 h 12 m`, `12 m`, `under 1 m`, `2 d 4 h`.
 * Rounds up, so a limit never claims to reset sooner than it does.
 */
function formatDurationShort(ms: number) {
  const minutes = Math.ceil(Math.max(0, ms) / 60_000)
  if (minutes < 1) return `under 1${NBSP}m`
  if (minutes < 60) return `${minutes}${NBSP}m`
  const hours = Math.floor(minutes / 60)
  const restM = minutes % 60
  if (hours < 24) return restM ? `${hours}${NBSP}h ${restM}${NBSP}m` : `${hours}${NBSP}h`
  const days = Math.floor(hours / 24)
  const restH = hours % 24
  return restH ? `${days}${NBSP}d ${restH}${NBSP}h` : `${days}${NBSP}d`
}

/** Wall clock for a reset time: `3:00 PM` today, `Mon 9:00 AM` within a week, else a date. */
function formatResetTime(at: Date, now = new Date(), locale?: string) {
  const time = at.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })
  const sameDay = at.toDateString() === now.toDateString()
  if (sameDay) return time
  const days = (at.getTime() - now.getTime()) / 86_400_000
  if (days < 6) return `${at.toLocaleDateString(locale, { weekday: "short" })} ${time}`
  return at.toLocaleDateString(locale, { month: "short", day: "numeric" })
}

function toTime(target: number | Date | string | undefined) {
  if (target === undefined) return undefined
  const t = target instanceof Date ? target.getTime() : new Date(target).getTime()
  return Number.isFinite(t) ? t : undefined
}

/* -------------------------------------------------------------------------------------------------
 * useChatcnSettingsCountdown
 * -----------------------------------------------------------------------------------------------*/

interface CountdownOptions {
  /** Called once when the countdown reaches zero. */
  onDone?: () => void
  /**
   * Tick interval in ms. Default `auto`: every second under an hour, every 15 seconds above it,
   * because a label that reads "3 h 12 m" has nothing new to say each second.
   */
  interval?: number | "auto"
  /** Pause ticking, for example while the element is off screen. */
  paused?: boolean
}

interface Countdown {
  /** Milliseconds left, never below zero. Undefined without a target, and before mount. */
  remainingMs: number | undefined
  done: boolean
  /** `1:42:07`, for live clocks. */
  clock: string
  /** `3 h 12 m`, for reset labels. */
  short: string
  /** The target as a Date, for `formatResetTime` or a `<time>` element. */
  at: Date | undefined
  /** The clock the countdown last read; undefined before mount. Pass it to formatResetTime. */
  now: Date | undefined
}

/**
 * Time left until `target`, ticking on a timer that only runs while something is counting.
 * Used by the usage meter and the rate limit banner. `onDone` fires once at zero.
 */
function useChatcnSettingsCountdown(
  target: number | Date | string | undefined,
  { onDone, interval = "auto", paused = false }: CountdownOptions = {},
): Countdown {
  const end = toTime(target)
  // Starts empty and reads the clock after mount: a render must not read it (Next.js prerender).
  // Until then a countdown with a target shows nothing rather than a wrong time.
  const [now, setNow] = React.useState<number | null>(null)
  React.useEffect(() => setNow(Date.now()), [])
  const onDoneRef = React.useRef(onDone)
  onDoneRef.current = onDone
  const firedFor = React.useRef<number | undefined>(undefined)

  const remainingMs = end === undefined || now === null ? undefined : Math.max(0, end - now)
  const waiting = end !== undefined && now === null
  const done = remainingMs === 0

  React.useEffect(() => {
    if (end === undefined || paused) return
    let id = 0
    const tick = () => {
      const t = Date.now()
      setNow(t)
      const left = end - t
      if (left <= 0) return
      const step = interval === "auto" ? (left > 3_600_000 ? 15_000 : 1000) : interval
      // Align second ticks to the wall clock so the display never skips a digit.
      const delay = step === 1000 ? left % 1000 || 1000 : step
      id = window.setTimeout(tick, delay)
    }
    tick()
    return () => window.clearTimeout(id)
  }, [end, interval, paused])

  React.useEffect(() => {
    if (!done || end === undefined || firedFor.current === end) return
    firedFor.current = end
    onDoneRef.current?.()
  }, [done, end])

  return {
    remainingMs,
    done,
    clock: waiting ? "" : formatCountdown(remainingMs ?? 0),
    short: waiting ? "" : formatDurationShort(remainingMs ?? 0),
    at: end === undefined ? undefined : new Date(end),
    now: now === null ? undefined : new Date(now),
  }
}

export type { Countdown, CountdownOptions }
export { formatCountdown, formatDurationShort, formatResetTime, useChatcnSettingsCountdown }
