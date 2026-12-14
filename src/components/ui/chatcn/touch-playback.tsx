"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/**
 * What the finger does. The pointer kinds are accepted too, so one script drives a cursor on a
 * desktop frame and a finger on a phone: `click` and `select` tap, `drag` and `scroll` swipe.
 */
type TouchActionKind =
  | "tap"
  | "long-press"
  | "swipe"
  | "click"
  | "select"
  | "drag"
  | "scroll"
  | "type"
  | "navigate"
  | "key"
  | "hover"
  | "wait"

interface TouchAction {
  /** Stable id. A new id plays the gesture again, even on the same spot. */
  id?: string
  kind: TouchActionKind
  /** A short verb phrase, announced to screen readers: "Tap Messages", "Swipe back". */
  label: string
  /** How long a long press holds, in ms. Default 500. */
  hold?: number
}

/**
 * - `active`: the finger plays the script.
 * - `idle`: the script stopped; the finger rests, dimmed.
 * - `hidden`: someone else drives. The finger lifts away where it is.
 */
type TouchPlaybackState = "active" | "idle" | "hidden"

interface TouchPlaybackProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** Where the finger touches, 0 to 1 from the left of the screen. */
  x: number
  /** Where the finger touches, 0 to 1 from the top of the screen. */
  y: number
  /**
   * The gesture. A tap or long press plays where the finger lands. A swipe (`swipe`, `drag`,
   * `scroll`) presses where the finger is and travels to `x`, `y` held down.
   */
  action?: TouchAction | null
  state?: TouchPlaybackState
  /** Who drives, for the announcement: "Agent: Tap Messages". Default "Agent". */
  name?: string
  /** Glide speed multiplier. 2 is twice as fast. Default 1. */
  speed?: number
  /** Announce each new action to screen readers, politely. Default true. */
  announce?: boolean
  /** ms without a gesture before the finger lifts away. Default 900. */
  idleAfter?: number
  /** Called when the finger lands on its target. */
  onArrive?: () => void
}

type Gesture = "tap" | "hold" | "swipe"

const GESTURE: Record<TouchActionKind, Gesture | null> = {
  tap: "tap",
  click: "tap",
  select: "tap",
  "long-press": "hold",
  swipe: "swipe",
  drag: "swipe",
  scroll: "swipe",
  type: null,
  navigate: null,
  key: null,
  hover: null,
  wait: null,
}

/* -------------------------------------------------------------------------------------------------
 * Motion
 * -----------------------------------------------------------------------------------------------*/

type Pt = { x: number; y: number }

/**
 * The glide curve, cubic-bezier(0.45, 0, 0.15, 1): it leaves quickly and settles long, with no
 * overshoot. Solved for x by bisection, which is exact enough at 20 steps and never diverges.
 */
function glide(t: number) {
  if (t <= 0) return 0
  if (t >= 1) return 1
  const bez = (a: number, b: number, s: number) => {
    const m = 1 - s
    return 3 * m * m * s * a + 3 * m * s * s * b + s * s * s
  }
  let lo = 0
  let hi = 1
  let s = t
  for (let i = 0; i < 20; i++) {
    s = (lo + hi) / 2
    if (bez(0.45, 0.15, s) < t) lo = s
    else hi = s
  }
  return bez(0, 1, s)
}

/** A point on the quadratic from `a` through control `c` to `b`. */
function quad(a: Pt, c: Pt, b: Pt, t: number): Pt {
  const m = 1 - t
  return {
    x: m * m * a.x + 2 * m * t * c.x + t * t * b.x,
    y: m * m * a.y + 2 * m * t * c.y + t * t * b.y,
  }
}

/** A control point bowed upward by a fifth of the distance (at most 90 px), as a hand moves. */
function bow(a: Pt, b: Pt): Pt {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
  const lift = Math.min(90, len / 5)
  // The perpendicular that points up the screen.
  let px = (a.y - b.y) / len
  let py = (b.x - a.x) / len
  if (py > 0) {
    px = -px
    py = -py
  }
  return { x: (a.x + b.x) / 2 + px * lift, y: (a.y + b.y) / 2 + py * lift }
}

/** Glide time in ms for a move `d` px long: the same timing as the kit's agent cursor. */
function glideMs(d: number, speed: number) {
  return Math.min(720, Math.max(280, 240 + d * 0.55)) / Math.max(0.1, speed)
}

const DOT = 28
const PRESS_IN = 80
const PRESS_OUT = 140
const TAP_HOLD = 100
const RING_MS = 320
const TAIL_MS = 120
/** Half width of the swipe tail at the finger, a little inside the pressed dot. */
const TAIL_HALF = 10
const LAND_MS = 160
const EASE = "cubic-bezier(0.23, 1, 0.32, 1)"

const RING_CLASS =
  "border-chatcn-fg pointer-events-none absolute -top-7 -left-7 size-14 rounded-full border-2 opacity-0 forced-colors:border-[CanvasText]"

/* -------------------------------------------------------------------------------------------------
 * TouchPlayback
 * -----------------------------------------------------------------------------------------------*/

/**
 * A scripted finger over a phone or tablet screen: a soft dot that glides between touches on the
 * same curve as the agent cursor, taps with one ring, holds, and swipes with a short fading tail.
 * It lifts away after a moment without a gesture and lands where the next one happens. Place it
 * inside the positioned box that holds the screen; it fills that box and ignores the pointer.
 */
function TouchPlayback({
  x,
  y,
  action,
  state = "active",
  name = "Agent",
  speed = 1,
  announce = true,
  idleAfter = 900,
  onArrive,
  className,
  style,
  ...props
}: TouchPlaybackProps) {
  const reduced = React.useSyncExternalStore(
    (on) => {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
      mq.addEventListener("change", on)
      return () => mq.removeEventListener("change", on)
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  )
  const gradientId = `touch-tail-${React.useId().replace(/[^a-zA-Z0-9]/g, "")}`

  const root = React.useRef<HTMLDivElement>(null)
  const finger = React.useRef<HTMLDivElement>(null)
  const dot = React.useRef<HTMLSpanElement>(null)
  const rings = React.useRef<HTMLDivElement>(null)
  const tail = React.useRef<SVGPathElement>(null)
  const grad = React.useRef<SVGLinearGradientElement>(null)

  // Everything that moves lives in refs and is written to the DOM from one loop.
  const m = React.useRef({
    w: 0,
    h: 0,
    pos: null as Pt | null,
    flight: null as null | { a: Pt; c: Pt; b: Pt; t0: number; dur: number; swipe: boolean },
    pending: null as null | { gesture: Gesture; hold: number },
    samples: [] as { x: number; y: number; t: number }[],
    pressed: false,
    asleep: false,
    raf: 0,
    timers: new Set<number>(),
    idle: 0,
    lastKey: "",
  })
  const live = React.useRef({ state, idleAfter, reduced, onArrive })
  live.current = { state, idleAfter, reduced, onArrive }

  const later = React.useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      m.current.timers.delete(id)
      fn()
    }, ms)
    m.current.timers.add(id)
  }, [])

  /** The finger's opacity from the state prop and whether it has lifted away. */
  const showFinger = React.useCallback(() => {
    const el = finger.current
    if (!el) return
    const s = live.current.state
    const o = s === "hidden" || m.current.asleep ? 0 : s === "idle" ? 0.55 : 1
    el.style.opacity = String(o)
    if (m.current.asleep) el.dataset.resting = ""
    else delete el.dataset.resting
  }, [])

  const sleepLater = React.useCallback(() => {
    const s = m.current
    window.clearTimeout(s.idle)
    s.idle = window.setTimeout(() => {
      if (s.flight || s.pressed) return
      s.asleep = true
      showFinger()
    }, live.current.idleAfter)
  }, [showFinger])

  const paintTail = React.useCallback((now: number) => {
    const s = m.current
    s.samples = s.samples.filter((p) => now - p.t < TAIL_MS)
    const path = tail.current
    if (!path) return
    const pts = s.samples
    if (pts.length < 2 || live.current.reduced) {
      path.setAttribute("d", "")
      return
    }
    const left: string[] = []
    const right: string[] = []
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i] as { x: number; y: number; t: number }
      const prev = pts[Math.max(0, i - 1)] as Pt
      const next = pts[Math.min(pts.length - 1, i + 1)] as Pt
      const dx = next.x - prev.x
      const dy = next.y - prev.y
      const len = Math.hypot(dx, dy) || 1
      // Narrow at the old end, full at the finger.
      const half = TAIL_HALF * Math.max(0, 1 - (now - p.t) / TAIL_MS)
      const nx = (-dy / len) * half
      const ny = (dx / len) * half
      left.push(`${(p.x + nx).toFixed(2)} ${(p.y + ny).toFixed(2)}`)
      right.push(`${(p.x - nx).toFixed(2)} ${(p.y - ny).toFixed(2)}`)
    }
    path.setAttribute("d", `M${left.join("L")}L${right.reverse().join("L")}Z`)
    const a = pts[0] as Pt
    const b = pts[pts.length - 1] as Pt
    grad.current?.setAttribute("x1", String(a.x))
    grad.current?.setAttribute("y1", String(a.y))
    grad.current?.setAttribute("x2", String(b.x))
    grad.current?.setAttribute("y2", String(b.y))
  }, [])

  const paint = React.useCallback(() => {
    const p = m.current.pos
    if (p && finger.current) finger.current.style.transform = `translate(${p.x}px, ${p.y}px)`
  }, [])

  const setPressed = React.useCallback((down: boolean) => {
    const s = m.current
    s.pressed = down
    const el = dot.current
    if (!el) return
    if (down) root.current?.setAttribute("data-pressed", "")
    else root.current?.removeAttribute("data-pressed")
    if (live.current.reduced) {
      el.style.transition = "none"
      el.style.transform = ""
      return
    }
    el.style.transition = `transform ${down ? PRESS_IN : PRESS_OUT}ms ${EASE}`
    el.style.transform = down ? "scale(0.85)" : ""
  }, [])

  /** One ring where the finger is. A held ring stays until `release` is called. */
  const ring = React.useCallback((held: boolean) => {
    const host = rings.current
    const at = m.current.pos
    if (!host || !at) return () => {}
    const wrap = document.createElement("span")
    wrap.style.position = "absolute"
    wrap.style.top = "0"
    wrap.style.left = "0"
    wrap.style.transform = `translate(${at.x}px, ${at.y}px)`
    const el = document.createElement("span")
    el.className = RING_CLASS
    el.dataset.slot = "touch-playback-ring"
    wrap.appendChild(el)
    host.appendChild(wrap)
    const done = () => wrap.remove()
    if (typeof el.animate !== "function") {
      window.setTimeout(done, RING_MS)
      return done
    }
    if (live.current.reduced) {
      el.animate([{ opacity: 0.3 }, { opacity: 0 }], { duration: 120, fill: "both" }).onfinish =
        done
      return done
    }
    // 28 px to 56 px: the ring starts at the edge of the dot and grows to twice it.
    const grow = el.animate(
      [
        { transform: "scale(0.5)", opacity: 0.3 },
        { transform: "scale(1)", opacity: held ? 0.3 : 0 },
      ],
      { duration: RING_MS, easing: EASE, fill: "both" },
    )
    if (!held) {
      grow.onfinish = done
      return done
    }
    return () => {
      grow.commitStyles?.()
      grow.cancel()
      el.animate([{ opacity: Number(getComputedStyle(el).opacity) || 0.3 }, { opacity: 0 }], {
        duration: PRESS_OUT,
        easing: EASE,
        fill: "both",
      }).onfinish = done
    }
  }, [])

  const press = React.useCallback(
    (gesture: "tap" | "hold", hold: number) => {
      setPressed(true)
      const release = ring(gesture === "hold")
      later(
        () => {
          setPressed(false)
          if (gesture === "hold") release()
          sleepLater()
        },
        gesture === "hold" ? hold : TAP_HOLD,
      )
    },
    [later, ring, setPressed, sleepLater],
  )

  const loop = React.useCallback(
    (now: number) => {
      const s = m.current
      const f = s.flight
      if (f) {
        const t = Math.min(1, (now - f.t0) / f.dur)
        s.pos = quad(f.a, f.c, f.b, glide(t))
        if (f.swipe) s.samples.push({ ...s.pos, t: now })
        if (t >= 1) {
          s.flight = null
          if (f.swipe) setPressed(false)
          const p = s.pending
          s.pending = null
          if (p && p.gesture !== "swipe") press(p.gesture, p.hold)
          live.current.onArrive?.()
          sleepLater()
        }
      }
      paint()
      paintTail(now)
      s.raf = s.flight || s.samples.length ? requestAnimationFrame(loop) : 0
    },
    [paint, paintTail, press, setPressed, sleepLater],
  )

  const kick = React.useCallback(() => {
    if (!m.current.raf) m.current.raf = requestAnimationFrame(loop)
  }, [loop])

  // Size: positions are fractions of the screen, so a resize puts the finger at its target.
  const target = React.useRef<Pt>({ x, y })
  target.current = { x, y }
  React.useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const s = m.current
    const measure = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (!w || (w === s.w && h === s.h)) return
      if (!s.w || !s.pos) {
        s.pos = { x: target.current.x * w, y: target.current.y * h }
      } else {
        // A resize mid gesture keeps the gesture: every point scales with the screen.
        const kx = w / s.w
        const ky = h / (s.h || h)
        const fit = (p: Pt) => ({ x: p.x * kx, y: p.y * ky })
        s.pos = fit(s.pos)
        if (s.flight)
          Object.assign(s.flight, { a: fit(s.flight.a), c: fit(s.flight.c), b: fit(s.flight.b) })
        s.samples = s.samples.map((p) => ({ ...fit(p), t: p.t }))
      }
      s.w = w
      s.h = h
      paint()
    }
    measure()
    sleepLater()
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [paint, sleepLater])

  React.useEffect(
    () => () => {
      const s = m.current
      cancelAnimationFrame(s.raf)
      s.raf = 0
      window.clearTimeout(s.idle)
      for (const id of s.timers) window.clearTimeout(id)
      s.timers.clear()
    },
    [],
  )

  React.useLayoutEffect(() => {
    void state
    showFinger()
  }, [state, showFinger])

  // Each new target or gesture. A move is interruptible: it starts from wherever the finger is.
  const key = action ? (action.id ?? `${action.kind}:${action.label}`) : ""
  const gesture = action ? GESTURE[action.kind] : null
  const hold = action?.hold ?? 500
  React.useLayoutEffect(() => {
    const s = m.current
    const fresh = key !== s.lastKey
    s.lastKey = key
    if (!s.w || !s.pos) return
    const to = { x: x * s.w, y: y * s.h }
    const from = s.pos
    const dist = Math.hypot(to.x - from.x, to.y - from.y)
    const g = fresh && state === "active" ? gesture : null
    if (dist < 0.5 && !g) return

    if (s.asleep && !g) {
      // A lifted finger moves unseen; it comes down with the next gesture.
      s.flight = null
      s.pos = to
      paint()
      live.current.onArrive?.()
      return
    }
    window.clearTimeout(s.idle)
    const wasAsleep = s.asleep
    s.asleep = false
    showFinger()
    if (s.pressed && !s.flight?.swipe) setPressed(false)

    if (reduced) {
      // Jump. A swipe shows its ring where it starts; a tap where it lands.
      if (g === "swipe") ring(false)
      s.flight = null
      s.pos = to
      paint()
      if (g === "tap" || g === "hold") ring(false)
      live.current.onArrive?.()
      sleepLater()
      return
    }

    const land = () => {
      const el = dot.current
      el?.animate?.(
        [
          { opacity: 0, scale: "1.12" },
          { opacity: 1, scale: "1" },
        ],
        { duration: LAND_MS, easing: EASE },
      )
    }

    const fly = () => {
      const a = s.pos
      if (!a) return
      const now = performance.now()
      const swipe = g === "swipe"
      if (swipe) {
        setPressed(true)
        ring(false)
        s.samples = [{ ...a, t: now }]
      }
      const d = Math.hypot(to.x - a.x, to.y - a.y)
      s.pending = g && !swipe ? { gesture: g, hold } : null
      if (d < 0.5) {
        s.flight = null
        if (swipe) setPressed(false)
        if (s.pending) press(s.pending.gesture as "tap" | "hold", hold)
        s.pending = null
        live.current.onArrive?.()
        sleepLater()
        return
      }
      s.flight = {
        a,
        // A swipe is a straight stroke; a move between touches bows like a hand.
        c: swipe ? { x: (a.x + to.x) / 2, y: (a.y + to.y) / 2 } : bow(a, to),
        b: to,
        t0: now,
        dur: glideMs(d, speed),
        swipe,
      }
      kick()
    }

    if (wasAsleep) {
      // A lifted finger does not travel: it comes down where the next touch is. A swipe comes
      // down where it starts, then moves.
      if (g !== "swipe") {
        s.flight = null
        s.pos = to
      }
      paint()
      land()
      if (g === "swipe") later(fly, LAND_MS)
      else if (g) {
        later(() => press(g, hold), LAND_MS - 40)
        live.current.onArrive?.()
      }
      return
    }
    fly()
  }, [x, y, key, gesture, hold, state, reduced, speed])

  const text = announce && state === "active" && action ? `${name}: ${action.label}` : ""

  return (
    <div
      ref={root}
      data-slot="touch-playback"
      data-state={state}
      data-action={action?.kind}
      aria-hidden={announce ? undefined : true}
      className={cn(
        // Screens are pictures and never mirror in RTL, so the finger uses physical sides.
        "pointer-events-none absolute inset-0 z-40 overflow-hidden select-none",
        className,
      )}
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none",
        ...style,
      }}
      {...props}
    >
      <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
        <defs>
          <linearGradient ref={grad} id={gradientId} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="var(--chatcn-fg)" stopOpacity="0" />
            <stop offset="1" stopColor="var(--chatcn-fg)" stopOpacity="0.2" />
          </linearGradient>
        </defs>
        <path ref={tail} data-slot="touch-playback-tail" fill={`url(#${gradientId})`} />
      </svg>

      <div ref={rings} aria-hidden="true" data-slot="touch-playback-rings" />

      <div
        ref={finger}
        aria-hidden="true"
        data-slot="touch-playback-finger"
        style={{ position: "absolute", top: 0, left: 0 }}
        className="absolute top-0 left-0 transition-opacity duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:duration-100"
      >
        <span
          ref={dot}
          data-slot="touch-playback-dot"
          className={cn(
            "absolute -top-3.5 -left-3.5 block size-7 rounded-full",
            "bg-chatcn-fg/22 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--chatcn-fg)_35%,transparent)]",
            "forced-colors:border forced-colors:border-[CanvasText]",
          )}
          style={{ width: DOT, height: DOT }}
        />
      </div>

      {announce ? (
        <span className="sr-only" aria-live="polite">
          {text}
        </span>
      ) : null}
    </div>
  )
}

export type { TouchAction, TouchActionKind, TouchPlaybackProps, TouchPlaybackState }
export { TouchPlayback }
