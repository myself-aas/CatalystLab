"use client"

import * as React from "react"
import { flushSync } from "react-dom"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/** The true size children lay out at, in CSS px. */
interface FrameViewportSize {
  width: number
  height: number
}

/** Insets from the screen edges, in viewport px, read by children as `--chatcn-safe-*`. */
interface FrameSafeArea {
  top?: number
  right?: number
  bottom?: number
  left?: number
}

type FrameBezel = "none" | "hairline" | "thin"

interface FrameLiteProps {
  /** The true size children lay out at. */
  viewport?: FrameViewportSize
  /** Rendered width. A number is px and may scale above 1; anything else caps at the viewport. Default `"100%"`. */
  width?: number | string
  /** `hairline` (default): a 1 px border ring. `thin`: a 10 px dark bezel. `none`: the bare screen. */
  bezel?: FrameBezel
  /** Screen corner radius in viewport px. */
  radius?: number
  /** Class names for the screen, the box that holds the children at the viewport size. */
  screenClassName?: string
  safe?: FrameSafeArea
}

/** The thin bezel, in viewport px. */
const BEZEL_THIN = 10

function bezelSize(bezel: FrameBezel) {
  return bezel === "thin" ? BEZEL_THIN : 0
}

const useIsoLayoutEffect = typeof window === "undefined" ? React.useEffect : React.useLayoutEffect

/* -------------------------------------------------------------------------------------------------
 * useFitScale
 * -----------------------------------------------------------------------------------------------*/

/**
 * The factor that fits something drawn `viewportWidth` px wide into the box `ref` points at:
 * box width / `viewportWidth`. Measured before the first paint and kept in step by a
 * ResizeObserver whose update is flushed in the same frame, so a resize never shows one frame at
 * the old scale. Layout sizes are used, so transforms on ancestors never feed back. Returns 0
 * until the box has been measured.
 */
function useFitScale(ref: React.RefObject<HTMLElement | null>, viewportWidth: number) {
  const [scale, setScale] = React.useState(0)
  useIsoLayoutEffect(() => {
    const el = ref.current
    if (!el || viewportWidth <= 0) return
    const apply = (w: number, sync: boolean) => {
      if (!w) return
      const next = Math.round((w / viewportWidth) * 10000) / 10000
      const update = () => setScale((prev) => (prev === next ? prev : next))
      if (sync) flushSync(update)
      else update()
    }
    // The observer's first report arrives after layout and before paint, with the fractional
    // width; offsetWidth (whole px) is only the fallback where there is no observer.
    if (typeof ResizeObserver === "undefined") {
      apply(el.offsetWidth, false)
      return
    }
    const ro = new ResizeObserver(([entry]) =>
      apply(entry?.borderBoxSize?.[0]?.inlineSize ?? el.offsetWidth, true),
    )
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref, viewportWidth])
  return scale
}

/* -------------------------------------------------------------------------------------------------
 * FrameViewport
 * -----------------------------------------------------------------------------------------------*/

interface FrameViewportProps {
  viewport: FrameViewportSize
  /** From `useFitScale`. 0 hides the children until the first measure. */
  scale: number
  safe?: FrameSafeArea
  /** Corner radius in viewport px. The clip is drawn unscaled, so corners stay crisp. */
  radius?: number
  className?: string
  style?: React.CSSProperties
  children?: React.ReactNode
}

/**
 * Children laid out in a box of exactly `viewport.width` by `viewport.height`, scaled from the
 * top left into an outer box `viewport.height * scale` tall, so the page flows around the real
 * rendered size. The outer box keeps its height from the aspect ratio before the first measure:
 * nothing below it moves when the scale arrives.
 */
function FrameViewport({
  viewport,
  scale,
  safe,
  radius = 0,
  className,
  style,
  children,
}: FrameViewportProps) {
  const { width, height } = viewport
  return React.createElement(
    "div",
    {
      "data-slot": "frame-viewport",
      style: {
        position: "relative",
        width: "100%",
        aspectRatio: `${width} / ${height}`,
        overflow: "hidden",
        borderRadius: radius * scale,
        isolation: "isolate",
      },
    },
    React.createElement(
      "div",
      {
        "data-slot": "frame-screen",
        className,
        style: {
          ...style,
          position: "absolute",
          left: 0,
          top: 0,
          width,
          height,
          transform: `scale(${scale})`,
          transformOrigin: "0 0",
          visibility: scale > 0 ? undefined : "hidden",
          // Only the given sides are set, so a frame nested in another reads the outer insets.
          ...(safe
            ? {
                "--chatcn-safe-top": `${safe.top ?? 0}px`,
                "--chatcn-safe-right": `${safe.right ?? 0}px`,
                "--chatcn-safe-bottom": `${safe.bottom ?? 0}px`,
                "--chatcn-safe-left": `${safe.left ?? 0}px`,
              }
            : null),
        } as React.CSSProperties,
      },
      children,
    ),
  )
}

/* -------------------------------------------------------------------------------------------------
 * FrameLite
 * -----------------------------------------------------------------------------------------------*/

interface FrameLiteRootProps extends FrameLiteProps, Omit<React.ComponentProps<"div">, "children"> {
  /** `data-slot` of the root. Default `frame-lite`. */
  slot?: string
  /** Rendered over the screen at the viewport size, outside `screenClassName`: status bars, badges. */
  overlay?: React.ReactNode
  children?: React.ReactNode
}

const DEFAULT_VIEWPORT: FrameViewportSize = { width: 1280, height: 800 }

/**
 * The free frame shell: a measured root, an optional bezel and the scaled screen. Hairlines and
 * the bezel ring are drawn on the unscaled root, so they stay one whole device pixel at any
 * scale. `--chatcn-frame-k` on the root holds the scale for children that need it.
 */
function FrameLite({
  viewport = DEFAULT_VIEWPORT,
  width = "100%",
  bezel = "hairline",
  radius = 0,
  screenClassName,
  safe,
  slot = "frame-lite",
  overlay,
  className,
  style,
  children,
  ref,
  ...props
}: FrameLiteRootProps) {
  const inner = React.useRef<HTMLDivElement | null>(null)
  const b = bezelSize(bezel)
  const total = { width: viewport.width + b * 2, height: viewport.height + b * 2 }
  const scale = useFitScale(inner, total.width)
  const setRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      inner.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) (ref as React.RefObject<HTMLDivElement | null>).current = node
    },
    [ref],
  )
  const bezelStyle: React.CSSProperties =
    bezel === "thin"
      ? {
          padding: b * scale,
          borderRadius: (radius + b) * scale,
          // The 12% white ring and the dark bezel are hardware details, the same in both themes.
          // design-lint-ignore-next-line hardware edge ring from the frames spec, theme independent
          boxShadow: "inset 0 0 0 1px oklch(1 0 0 / 0.12)",
        }
      : bezel === "hairline"
        ? { borderRadius: radius * scale, boxShadow: "0 0 0 1px var(--chatcn-border)" }
        : { borderRadius: radius * scale }

  return React.createElement(
    "div",
    {
      ref: setRef,
      "data-slot": slot,
      "data-bezel": bezel,
      className: [
        "relative min-w-0 shrink-0",
        // Shadows and fills drop out in forced colors: an outline keeps the frame's edge.
        bezel === "none"
          ? ""
          : "forced-colors:outline forced-colors:outline-1 forced-colors:outline-[CanvasText]",
        bezel === "thin"
          ? // design-lint-ignore-next-line the dark bezel is hardware: near black in both themes
            "bg-[color-mix(in_oklab,var(--chatcn-fg)_92%,transparent)] dark:bg-[oklch(0_0_0/0.92)]"
          : "",
        className ?? "",
      ]
        .join(" ")
        .trim(),
      style: {
        width,
        maxWidth: typeof width === "number" ? "100%" : `min(100%, ${total.width}px)`,
        aspectRatio: `${total.width} / ${total.height}`,
        // The bezel padding sits inside the measured width, whatever the page's box sizing.
        boxSizing: "border-box",
        ...bezelStyle,
        "--chatcn-frame-k": scale,
        ...style,
      } as React.CSSProperties,
      ...props,
    },
    React.createElement(
      FrameViewport,
      { viewport, scale, safe, radius, className: screenClassName },
      children,
      overlay,
    ),
  )
}

/* -------------------------------------------------------------------------------------------------
 * useFrameScript
 * -----------------------------------------------------------------------------------------------*/

interface FrameScriptStep<S> {
  /** ms after the previous step (or the start). */
  wait: number
  set: Partial<S>
}

interface FrameScriptOptions {
  loop?: boolean
  paused?: boolean
  /** ms between the last step and the restart. Default 1200. */
  loopGap?: number
}

/** True while `node` is on screen. Without IntersectionObserver it always is. */
function useOnScreen(node: Element | null) {
  const [on, setOn] = React.useState(true)
  React.useEffect(() => {
    if (!node || typeof IntersectionObserver === "undefined") return
    const io = new IntersectionObserver(([entry]) => setOn(entry?.isIntersecting ?? true))
    io.observe(node)
    return () => io.disconnect()
  }, [node])
  return on
}

function usePageVisible() {
  return React.useSyncExternalStore(
    (onChange) => {
      document.addEventListener("visibilitychange", onChange)
      return () => document.removeEventListener("visibilitychange", onChange)
    },
    () => document.visibilityState !== "hidden",
    () => true,
  )
}

/**
 * A timed story for a demo. Each step's `set` merges into the state `wait` ms after the previous
 * step. With `loop`, the state goes back to `initial` `loopGap` ms after the last step and the
 * story plays again. It holds its place (the time already waited is kept) while `paused`, while
 * the element given to `ref` is off screen and while the tab is hidden. Under reduced motion it
 * still runs: components cut their transitions, the story still plays.
 */
function useFrameScript<S extends object>(
  steps: readonly FrameScriptStep<S>[],
  initial: S,
  options: FrameScriptOptions = {},
) {
  const { loop = false, paused = false, loopGap = 1200 } = options
  const [pos, setPos] = React.useState({ step: 0, run: 0 })
  const [node, setNode] = React.useState<Element | null>(null)
  const onScreen = useOnScreen(node)
  const visible = usePageVisible()
  const active = !paused && onScreen && visible
  const left = React.useRef<number | null>(null)
  const stepsRef = React.useRef(steps)
  stepsRef.current = steps

  React.useEffect(() => {
    if (!active) return
    const list = stepsRef.current
    const total =
      pos.step < list.length ? (list[pos.step]?.wait ?? 0) : loop && list.length ? loopGap : null
    if (total === null) return
    const ms = Math.max(0, left.current ?? total)
    const started = Date.now()
    let fired = false
    const id = window.setTimeout(() => {
      fired = true
      left.current = null
      setPos((p) =>
        p.step < list.length ? { ...p, step: p.step + 1 } : { step: 0, run: p.run + 1 },
      )
    }, ms)
    return () => {
      window.clearTimeout(id)
      if (!fired) left.current = Math.max(0, ms - (Date.now() - started))
    }
  }, [active, pos, loop, loopGap])

  const state = React.useMemo(() => {
    let next = initial
    for (const s of steps.slice(0, pos.step)) next = { ...next, ...s.set }
    return next
    // Steps and initial are usually module constants; the step index is what moves.
  }, [pos.step, pos.run])

  const restart = React.useCallback(() => {
    left.current = null
    setPos((p) => ({ step: 0, run: p.run + 1 }))
  }, [])

  return { state, step: pos.step, run: pos.run, restart, ref: setNode, active }
}

export type {
  FrameBezel,
  FrameLiteProps,
  FrameLiteRootProps,
  FrameSafeArea,
  FrameScriptOptions,
  FrameScriptStep,
  FrameViewportProps,
  FrameViewportSize,
}
export { FrameLite, FrameViewport, useFitScale, useFrameScript }
