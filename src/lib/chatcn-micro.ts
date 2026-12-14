"use client"

/*
 * The motion core of the chatcn microinteractions. No dependencies: a spring you can retarget
 * mid flight (it keeps its velocity, so a reversed press never snaps), a reduced motion hook, small
 * math helpers, and the kit's curves as plain strings for
 * inline styles. Every micro component builds on these so the whole family moves the same way.
 */

import * as React from "react"

/** The kit's curves, for `style` and the Web Animations API. */
export const MICRO_EASE = {
  /** Enters and state changes: fast start, long settle. */
  out: "cubic-bezier(0.23, 1, 0.32, 1)",
  /** Things that move across the screen. */
  inOut: "cubic-bezier(0.77, 0, 0.175, 1)",
  /** Exits: leaves at once, no lingering tail. */
  exit: "cubic-bezier(0.4, 0, 1, 1)",
} as const

export interface SpringConfig {
  /** Pull toward the target. 170 to 600 for UI. */
  stiffness?: number
  /** Friction. Critically damped is `2 * sqrt(stiffness * mass)`. */
  damping?: number
  mass?: number
  /** Stops once both distance and speed fall under this. */
  precision?: number
}

/** Critically damped presets: they arrive as fast as possible and never overshoot. */
export const SPRINGS = {
  /** Small things that answer a press: checks, thumbs, digits. */
  snappy: { stiffness: 520, damping: 2 * Math.sqrt(520) },
  /** Shapes that change size: pills, toasts, chips. */
  shape: { stiffness: 340, damping: 2 * Math.sqrt(340) },
  /** Slow, heavy moves: a stack fanning out, a panel folding. */
  heavy: { stiffness: 190, damping: 2 * Math.sqrt(190) },
  /** One small overshoot, only for things a gesture threw. */
  thrown: { stiffness: 380, damping: 26 },
} satisfies Record<string, SpringConfig>

export interface Spring {
  /** Moves toward `target` from wherever it is now, keeping the current velocity. */
  set: (target: number) => void
  /** Jumps to a value with no motion (reduced motion, first paint). */
  jump: (value: number) => void
  /** Adds speed, for flicks and nudges. */
  kick: (velocity: number) => void
  get: () => number
  target: () => number
  stop: () => void
  /**
   * Swaps the physics mid flight, keeping position and velocity: thrown back with an overshoot,
   * then settled against a wall with none.
   */
  configure: (config: SpringConfig) => void
}

/**
 * A one dimensional spring on requestAnimationFrame. `onUpdate` runs every frame with the value;
 * write it straight to a style so React never re-renders during the motion. Fixed 4 ms sub steps
 * keep it stable on 30 Hz and 144 Hz screens alike.
 */
export function createSpring(
  initial: number,
  onUpdate: (value: number, velocity: number) => void,
  config: SpringConfig = SPRINGS.shape,
  onRest?: (value: number) => void,
): Spring {
  let stiffness = 340
  let mass = 1
  let damping = 2 * Math.sqrt(340)
  let precision = 0.001
  const apply = (c: SpringConfig) => {
    stiffness = c.stiffness ?? 340
    mass = c.mass ?? 1
    damping = c.damping ?? 2 * Math.sqrt(stiffness * mass)
    precision = c.precision ?? 0.001
  }
  apply(config)
  let value = initial
  let velocity = 0
  let goal = initial
  let frame = 0
  let last = 0

  const tick = (now: number) => {
    const elapsed = Math.min(64, now - (last || now))
    last = now
    let left = elapsed / 1000
    while (left > 0) {
      const dt = Math.min(0.004, left)
      const force = -stiffness * (value - goal) - damping * velocity
      velocity += (force / mass) * dt
      value += velocity * dt
      left -= dt
    }
    const settled = Math.abs(value - goal) < precision && Math.abs(velocity) < precision * 10
    if (settled) {
      value = goal
      velocity = 0
      frame = 0
      last = 0
      onUpdate(value, 0)
      onRest?.(value)
      return
    }
    onUpdate(value, velocity)
    frame = requestAnimationFrame(tick)
  }

  const run = () => {
    if (frame || typeof window === "undefined") return
    last = 0
    frame = requestAnimationFrame(tick)
  }

  return {
    set(target) {
      goal = target
      run()
    },
    jump(next) {
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      value = next
      goal = next
      velocity = 0
      onUpdate(value, 0)
    },
    kick(v) {
      velocity += v
      run()
    },
    get: () => value,
    target: () => goal,
    stop() {
      if (frame) cancelAnimationFrame(frame)
      frame = 0
    },
    configure: apply,
  }
}

/**
 * A spring owned by a component. The update callback is read from a ref, so it can close over
 * fresh props without restarting the motion; the spring stops on unmount.
 */
export function useSpring(
  initial: number,
  onUpdate: (value: number, velocity: number) => void,
  config?: SpringConfig,
): Spring {
  const update = React.useRef(onUpdate)
  update.current = onUpdate
  const ref = React.useRef<Spring | null>(null)
  if (!ref.current) {
    ref.current = createSpring(initial, (v, vel) => update.current(v, vel), config)
  }
  React.useEffect(() => () => ref.current?.stop(), [])
  return ref.current
}

export interface FrameLoop {
  /** Runs frames again, for a new target, a press or a prop. */
  wake: () => void
  stop: () => void
}

/** What a person (or a demo) does to a component that may set it moving. */
const WAKERS = [
  "pointerover",
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "pointerout",
  "click",
  "keydown",
  "input",
  "focusin",
  "focusout",
  "dragover",
  "drop",
] as const

/**
 * A frame loop that sleeps. `tick` runs every frame and returns whether anything is still moving.
 * Once it says no, the loop drops to one frame a second (so a theme or layout change still lands),
 * and it stops while the component is off screen. `wake()` and any event inside the component
 * bring it back at once.
 */
export function createFrameLoop(el: Element, tick: (now: number) => boolean): FrameLoop {
  const root = el.closest("[data-slot]") ?? el
  let frame = 0
  let timer = 0
  let awakeUntil = 0
  let visible = true
  let stopped = false
  const run = (now: number) => {
    frame = 0
    if (stopped) return
    const moving = tick(now)
    if (stopped || !visible) return
    if (moving || now < awakeUntil) frame = requestAnimationFrame(run)
    else
      timer = window.setTimeout(() => {
        timer = 0
        if (!frame && visible && !stopped) frame = requestAnimationFrame(run)
      }, 1000)
  }
  const wake = () => {
    if (stopped) return
    // Long enough for a new target to turn into speed before the first "still moving?" counts.
    awakeUntil = performance.now() + 200
    if (frame || !visible) return
    window.clearTimeout(timer)
    timer = 0
    frame = requestAnimationFrame(run)
  }
  const seen =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver(
          (entries) => {
            const on = entries[entries.length - 1]?.isIntersecting ?? true
            if (on === visible) return
            visible = on
            if (on) wake()
            else {
              cancelAnimationFrame(frame)
              window.clearTimeout(timer)
              frame = 0
              timer = 0
            }
          },
          { rootMargin: "64px" },
        )
  seen?.observe(root)
  for (const type of WAKERS) root.addEventListener(type, wake, { passive: true })
  wake()
  return {
    wake,
    stop() {
      stopped = true
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      seen?.disconnect()
      for (const type of WAKERS) root.removeEventListener(type, wake)
    },
  }
}

/** A component's frame loop, woken on every render: a new prop may need new frames. */
export function useFrameLoop() {
  const ref = React.useRef<FrameLoop | null>(null)
  React.useEffect(() => {
    ref.current?.wake()
  })
  return ref
}

/**
 * How much a fixed width drawing must shrink to fit the box in `ref`: 1 when there is room. For
 * pieces drawn to the pixel (a pager's reels, a tab bar) that must still fit a phone.
 */
export function useFitScale(ref: React.RefObject<HTMLElement | null>, width: number) {
  const [scale, setScale] = React.useState(1)
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === "undefined") return
    const fit = () => setScale(el.clientWidth ? Math.min(1, el.clientWidth / width) : 1)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref, width])
  return scale
}

/** A short buzz for a press a person made. Silent for scripted ones, which browsers refuse. */
export function buzz(ms: number) {
  if (typeof navigator === "undefined" || !navigator.vibrate) return
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return
  navigator.vibrate(ms)
}

const REDUCED = "(prefers-reduced-motion: reduce)"

function subscribeReduced(cb: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {}
  const mq = window.matchMedia(REDUCED)
  mq.addEventListener("change", cb)
  return () => mq.removeEventListener("change", cb)
}

const readReduced = () =>
  typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(REDUCED).matches

/** True when the person asked for less motion. Movement goes; short fades stay. */
export function useReducedMotion(): boolean {
  return React.useSyncExternalStore(subscribeReduced, readReduced, () => false)
}

/** Non breaking space: numbers never wrap away from their unit. */
export const NBSP = " "

/** Lerp, clamp and a 0..1 range map: the three helpers every scrubbed motion needs. */
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
export const progress = (v: number, from: number, to: number) =>
  to === from ? 1 : clamp((v - from) / (to - from))

/** The box of the first rendered line of text inside an element. */
export function firstLineRect(el: Element): DOMRect {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      n.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
  })
  const node = walker.nextNode()
  if (!node) return el.getBoundingClientRect()
  const range = document.createRange()
  range.selectNodeContents(node)
  return range.getClientRects()[0] ?? el.getBoundingClientRect()
}

export interface SlipFlight {
  /** What the slip says: usually the line being carried. */
  text: string
  /** Where it lifts off: the line's box. */
  from: DOMRect
  /** An element whose type the slip copies, so it reads as the same words. */
  font?: Element
  /** Where it lands: it shrinks into this element's centre. */
  to: Element
  duration?: number
  /** Extra classes for the slip (colours, radius). */
  className?: string
}

/**
 * Lifts a slip of text off the page and arcs it into another element: a short pick up, then a
 * curve that rises and drops in while it shrinks, sampled into one keyframe list so it runs on
 * the compositor. The slip lives on `document.body` for the flight and removes itself. Returns
 * when it lands.
 */
export function flySlip({
  text,
  from,
  font,
  to,
  duration = 540,
  className,
}: SlipFlight): Promise<void> {
  const slip = document.createElement("div")
  slip.setAttribute("aria-hidden", "true")
  slip.className = `pointer-events-none fixed z-[2147483000] truncate whitespace-pre px-1.5 ${
    className ?? "text-chatcn-fg bg-chatcn-card shadow-chatcn-md rounded-chatcn-sm"
  }`
  // The scale the source text is drawn at (1 unless an ancestor is scaled): the slip starts at
  // the size it was on screen, not at its unscaled font size.
  let k0 = 1
  if (font) {
    const style = getComputedStyle(font)
    slip.style.font = style.font
    slip.style.letterSpacing = style.letterSpacing
    if (font instanceof HTMLElement && font.offsetWidth)
      k0 = font.getBoundingClientRect().width / font.offsetWidth || 1
  }
  slip.style.maxWidth = "min(26rem, 80vw)"
  slip.textContent = text
  document.body.appendChild(slip)
  const w = slip.offsetWidth
  const h = slip.offsetHeight
  const target = to.getBoundingClientRect()
  // Scaling is about the slip's center, so its box starts where the scaled slip lines up.
  const sx = from.left - 6 - (w - w * k0) / 2
  const sy = from.top + from.height / 2 - h / 2
  slip.style.left = `${sx}px`
  slip.style.top = `${sy}px`
  const ex = target.left + target.width / 2 - w / 2
  const ey = target.top + target.height / 2 - h / 2
  const lift = Math.min(90, 24 + Math.abs(ex - sx) * 0.18)
  const cx = (sx + ex) / 2
  const cy = Math.min(sy, ey) - lift
  const PICK = 0.2
  const frames: Keyframe[] = [
    { transform: `translate(0px, 0px) scale(${k0})`, opacity: 0, offset: 0 },
    { transform: `translate(0px, -4px) scale(${1.03 * k0})`, opacity: 1, offset: PICK },
  ]
  const N = 14
  for (let i = 1; i <= N; i++) {
    const t = i / N
    const k = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
    const x = (1 - k) ** 2 * sx + 2 * (1 - k) * k * cx + k * k * ex - sx
    const y = (1 - k) ** 2 * (sy - 4) + 2 * (1 - k) * k * cy + k * k * ey - sy
    frames.push({
      transform: `translate(${x}px, ${y}px) scale(${(1.03 - 0.95 * k ** 1.5) * k0})`,
      opacity: k < 0.8 ? 1 : 1 - (k - 0.8) / 0.2,
      offset: PICK + (1 - PICK) * t,
    })
  }
  return slip
    .animate(frames, { duration, easing: "linear", fill: "forwards" })
    .finished.then(
      () => undefined,
      () => undefined,
    )
    .finally(() => slip.remove())
}

const CLEAR = /^(transparent|rgba\(0, 0, 0, 0\))$/

/** The first painted background up the tree, so the miniature carries the block's own surface. */
function surfaceOf(el: Element): { background: string; radius: string } {
  let node: Element | null = el
  let radius = ""
  while (node && node !== document.documentElement) {
    const style = getComputedStyle(node)
    if (!radius && style.borderTopLeftRadius !== "0px") radius = style.borderTopLeftRadius
    if (!CLEAR.test(style.backgroundColor)) {
      return { background: style.backgroundColor, radius: radius || "8px" }
    }
    node = node.parentElement
  }
  return { background: getComputedStyle(document.body).backgroundColor, radius: radius || "8px" }
}

/**
 * Lifts a live miniature of `source` off the page and shrinks it along an arc into `target`. A
 * selection tint sweeps across it first. The copy is inert, has no ids, and lives on the body for
 * the flight only.
 */
export function flyMiniature(
  source: HTMLElement,
  target: Element,
  { duration = 560 }: { duration?: number } = {},
): Promise<void> {
  const full = source.getBoundingClientRect()
  const t = target.getBoundingClientRect()
  // Only what is on screen lifts off: a long block scrolled half out of view flies as its visible
  // part, and one entirely off screen does not fly at all.
  const top = Math.max(full.top, 0)
  const bottom = Math.min(full.bottom, window.innerHeight)
  if (!full.width || bottom - top < 8) return Promise.resolve()
  const r = new DOMRect(full.left, top, full.width, bottom - top)
  const { background, radius } = surfaceOf(source)
  const shell = document.createElement("div")
  shell.setAttribute("aria-hidden", "true")
  shell.inert = true
  shell.className = "shadow-chatcn-lg pointer-events-none fixed z-[2147483000] overflow-hidden"
  Object.assign(shell.style, {
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
    borderRadius: radius,
    background,
    transformOrigin: "50% 50%",
  })
  const copy = source.cloneNode(true) as HTMLElement
  for (const el of [copy, ...copy.querySelectorAll("[id]")]) el.removeAttribute("id")
  // Laid out at the source's own size and scaled to how it is drawn, so a source inside a scaled
  // ancestor flies as it looks instead of rewrapping at its screen width.
  const k0 = source.offsetWidth ? full.width / source.offsetWidth : 1
  Object.assign(copy.style, {
    margin: "0",
    width: `${source.offsetWidth || full.width}px`,
    height: `${source.offsetHeight || full.height}px`,
    transformOrigin: "0 0",
    transform: `scale(${k0})`,
    translate: `0 ${full.top - top}px`,
  })
  const tint = document.createElement("div")
  tint.style.position = "absolute"
  tint.style.inset = "0"
  // A selection: the lightest wash of the accent and a crisp accent edge. In the ink theme a
  // heavier fill reads as a gray smear, so the edge carries it.
  tint.style.background = "color-mix(in oklch, var(--chatcn-accent) 6%, transparent)"
  tint.style.boxShadow =
    "inset 0 0 0 1.5px color-mix(in oklch, var(--chatcn-accent) 55%, transparent)"
  tint.style.borderRadius = "inherit"
  shell.append(copy, tint)
  document.body.appendChild(shell)
  copy.scrollLeft = source.scrollLeft

  tint.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], {
    duration: 150,
    easing: MICRO_EASE.out,
    fill: "forwards",
  })
  // Shrinks to land a little larger than the icon, keeping its proportions.
  const end = Math.max(0.02, Math.min((t.width * 1.6) / r.width, (t.height * 1.6) / r.height))
  const dx = t.left + t.width / 2 - (r.left + r.width / 2)
  const dy = t.top + t.height / 2 - (r.top + r.height / 2)
  const lift = Math.min(70, 18 + Math.abs(dx) * 0.08)
  const PICK = 0.24
  const frames: Keyframe[] = [
    { transform: "translate(0px, 0px) scale(1)", boxShadow: "none", offset: 0 },
    { transform: "translate(0px, -3px) scale(0.975)", offset: PICK },
  ]
  const N = 16
  for (let i = 1; i <= N; i++) {
    const p = i / N
    const k = p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2
    const x = dx * k
    const y = -3 * (1 - k) + dy * k - lift * 4 * k * (1 - k)
    const s = 0.975 + (end - 0.975) * k ** 0.85
    frames.push({
      transform: `translate(${x}px, ${y}px) scale(${s})`,
      opacity: k < 0.82 ? 1 : 1 - (k - 0.82) / 0.18,
      offset: PICK + (1 - PICK) * p,
    })
  }
  return shell
    .animate(frames, { duration, easing: "linear", fill: "forwards" })
    .finished.then(
      () => undefined,
      () => undefined,
    )
    .finally(() => shell.remove())
}
