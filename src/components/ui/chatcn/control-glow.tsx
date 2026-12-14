"use client"

import * as React from "react"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { HandIcon, PauseIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/**
 * Who drives the screen.
 * - `off`: nobody is watching. No edge, no badge.
 * - `agent`: the agent is acting. The edge breathes and the badge offers Stop.
 * - `paused`: the agent stopped and waits for the person. The edge holds still.
 * - `user`: the person took over. The edge drains away and the badge confirms, then leaves.
 */
type ControlGlowState = "off" | "agent" | "paused" | "user"

interface ControlGlowProps extends React.ComponentProps<"div"> {
  state: ControlGlowState
  /** Who drives, in the badge: "Agent is in control". Default "Agent". */
  name?: string
  /** The edge colour. Default `var(--chatcn-primary)`. Any CSS colour or token. */
  tone?: string
  /** Corner radius of the content box. Default `inherit`, so the edge hugs the parent's corners. */
  radius?: number | string
  /** Show the badge. Default true. */
  badge?: boolean
  /** How long "You have control" stays after a takeover, in ms. Default 1600. */
  noticeDuration?: number
  onStop?: () => void
  onResume?: () => void
}

/* -------------------------------------------------------------------------------------------------
 * Hooks
 * -----------------------------------------------------------------------------------------------*/

const REDUCE = "(prefers-reduced-motion: reduce)"

function useReducedMotion() {
  return React.useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(REDUCE)
      mq.addEventListener("change", onChange)
      return () => mq.removeEventListener("change", onChange)
    },
    () => window.matchMedia(REDUCE).matches,
    () => false,
  )
}

function useOnScreen(ref: React.RefObject<Element | null>) {
  const [on, setOn] = React.useState(true)
  React.useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === "undefined") return
    const io = new IntersectionObserver(([e]) => setOn(e?.isIntersecting ?? true))
    io.observe(el)
    return () => io.disconnect()
  }, [ref])
  return on
}

/* -------------------------------------------------------------------------------------------------
 * The breath
 * -----------------------------------------------------------------------------------------------*/

const BREATH_MS = 2400
const LOW = 0.55
const HIGH = 1
const MID = (LOW + HIGH) / 2
const AMP = (HIGH - LOW) / 2

/** One breath as a sampled sine, so the curve has no corners and any opacity has a phase. */
const BREATH: Keyframe[] = Array.from({ length: 17 }, (_, i) => ({
  opacity: MID - AMP * Math.cos((i / 16) * Math.PI * 2),
}))

/** Where in the breath the edge is at `opacity`, on the rising half, in ms. */
function phaseAt(opacity: number) {
  const c = Math.min(1, Math.max(-1, (MID - opacity) / AMP))
  return (Math.acos(c) / (Math.PI * 2)) * BREATH_MS
}

/* -------------------------------------------------------------------------------------------------
 * Badge
 * -----------------------------------------------------------------------------------------------*/

type BadgeFace = "agent" | "paused" | "user"

const FACES: BadgeFace[] = ["agent", "paused", "user"]

const badgeButton = cn(
  "chatcn-text-12 relative inline-flex h-5 shrink-0 items-center rounded-full px-2 font-medium",
  // The ring is drawn in the badge's own text colour, 1 px out, so it reads on any accent and
  // stays inside the 28 px pill, concentric with its end.
  "focus-visible:outline-chatcn-primary-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-solid",
  "bg-chatcn-primary-fg/16 text-chatcn-primary-fg hover:bg-chatcn-primary-fg/26",
  "ease-chatcn-out transition-[background-color,scale] duration-150 active:scale-(--chatcn-press-scale) active:duration-100",
  // A 32 px hit area around the 20 px pill (44 px on touch).
  "after:absolute after:-inset-x-1 after:-inset-y-1.5 pointer-coarse:after:-inset-y-3",
  "forced-colors:border forced-colors:border-[ButtonText]",
)

/* -------------------------------------------------------------------------------------------------
 * ControlGlow
 * -----------------------------------------------------------------------------------------------*/

/**
 * The edge a browser draws around a page while an agent drives it: a 3 px line in the accent with
 * a soft inner falloff, following the content box's own corners, and a badge at the top with the
 * way out. When the person takes over, the edge drains from the top down and the badge confirms.
 * Wrap any screen content; the edge ignores the pointer.
 */
function ControlGlow({
  state,
  name = "Agent",
  tone = "var(--chatcn-primary)",
  radius,
  badge = true,
  noticeDuration = 1600,
  onStop,
  onResume,
  className,
  style,
  children,
  ...props
}: ControlGlowProps) {
  const reduced = useReducedMotion()
  const root = React.useRef<HTMLDivElement>(null)
  const line = React.useRef<HTMLDivElement>(null)
  const breath = React.useRef<Animation | null>(null)
  const onScreen = useOnScreen(root)

  // The edge breathes while the agent acts, and holds wherever it is otherwise, easing to 60%
  // when paused. A breath that starts again picks up from the opacity the edge already has.
  React.useLayoutEffect(() => {
    const el = line.current
    if (!el || typeof el.animate !== "function") return
    const now = Number.parseFloat(getComputedStyle(el).opacity) || HIGH
    if (state === "agent" && !reduced && onScreen) {
      if (breath.current) return
      el.style.transition = "none"
      el.style.opacity = ""
      const a = el.animate(BREATH, { duration: BREATH_MS, iterations: Infinity })
      a.currentTime = phaseAt(now)
      breath.current = a
      return
    }
    breath.current?.cancel()
    breath.current = null
    const target = state === "paused" ? 0.6 : state === "agent" ? HIGH : now
    el.style.transition = "none"
    el.style.opacity = String(now)
    if (!reduced && target !== now) {
      void el.offsetWidth
      el.style.transition = "opacity 280ms var(--chatcn-ease-out)"
    }
    el.style.opacity = String(target)
  }, [state, reduced, onScreen])

  React.useEffect(
    () => () => {
      breath.current?.cancel()
      breath.current = null
    },
    [],
  )

  // "You have control" stays for `noticeDuration`, then the badge leaves.
  const [noticeDone, setNoticeDone] = React.useState(false)
  React.useEffect(() => {
    setNoticeDone(false)
    if (state !== "user" || !Number.isFinite(noticeDuration)) return
    const id = window.setTimeout(() => setNoticeDone(true), noticeDuration)
    return () => window.clearTimeout(id)
  }, [state, noticeDuration])

  // The face the badge shows. It keeps the last one while it leaves, so it never empties first.
  const [face, setFace] = React.useState<BadgeFace>(state === "off" ? "agent" : state)
  if (state !== "off" && state !== face) setFace(state)
  const badgeShown = badge && state !== "off" && !(state === "user" && noticeDone)

  // The pill morphs between faces: every face is laid out in one cell and the pill is clipped
  // to the width of the one showing, so nothing around it moves.
  const pill = React.useRef<HTMLDivElement>(null)
  const faces = React.useRef<Partial<Record<BadgeFace, HTMLSpanElement | null>>>({})
  const [inset, setInset] = React.useState(0)
  React.useLayoutEffect(() => {
    const box = pill.current
    const el = faces.current[face]
    if (!box || !el) return
    const measure = () => setInset(Math.max(0, (box.offsetWidth - el.offsetWidth) / 2))
    measure()
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(measure)
    ro.observe(box)
    ro.observe(el)
    return () => ro.disconnect()
  }, [face])

  const label: Record<BadgeFace, string> = {
    agent: `${name} is in control`,
    paused: "Waiting for you",
    user: "You have control",
  }
  const cut = reduced ? "none" : undefined
  const edgeOn = state === "agent" || state === "paused"

  return (
    <div
      ref={root}
      data-slot="control-glow"
      data-state={state}
      className={cn("relative isolate", className)}
      style={{ position: "relative", borderRadius: radius ?? "inherit", ...style }}
      {...props}
    >
      {children}

      <div
        data-slot="control-glow-edge"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 rounded-[inherit]"
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: "inherit",
          pointerEvents: "none",
          opacity: edgeOn ? 1 : 0,
          // Draining: the edge is cut away from the top down, then goes. Taking control again
          // fills it back from the bottom while it fades in.
          clipPath: state === "user" ? "inset(100% 0 0 0)" : "inset(0 0 0 0)",
          transition:
            cut ??
            (state === "user"
              ? "clip-path 300ms var(--chatcn-ease-in-out), opacity 0ms linear 300ms"
              : edgeOn
                ? "clip-path 300ms var(--chatcn-ease-in-out), opacity 200ms var(--chatcn-ease-out)"
                : "opacity 150ms var(--chatcn-ease-out)"),
        }}
      >
        <div
          ref={line}
          data-slot="control-glow-line"
          className={cn(
            "absolute inset-0 rounded-[inherit]",
            "forced-colors:outline-[3px] forced-colors:-outline-offset-[3px] forced-colors:outline-[Highlight] forced-colors:outline-solid",
          )}
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: "inherit",
            boxShadow: `inset 0 0 0 3px ${tone}, inset 0 0 28px 2px color-mix(in oklab, ${tone} 35%, transparent)`,
          }}
        />
      </div>

      {badge ? (
        <div
          role="status"
          data-slot="control-glow-badge"
          data-face={face}
          data-shown={badgeShown ? "" : undefined}
          className={cn(
            // Below the status bar on a phone screen: the frame sets the safe top.
            "absolute inset-x-0 top-[calc(var(--chatcn-safe-top,0px)+12px)] z-30 mx-auto w-max",
            "ease-chatcn-out transition-[opacity,scale,translate] duration-180",
            badgeShown
              ? "translate-y-0 scale-100 opacity-100"
              : "pointer-events-none -translate-y-1 scale-96 opacity-0 duration-150",
            "motion-reduce:translate-y-0 motion-reduce:scale-100 motion-reduce:transition-opacity",
          )}
          style={reduced ? { transition: "none" } : undefined}
          inert={!badgeShown}
        >
          {/*
            The fill is clipped to the face showing, round ended. The faces are clipped only at the
            sides, so a button's focus ring and its taller hit area are never cut off.
          */}
          <div
            ref={pill}
            data-slot="control-glow-pill"
            className="text-chatcn-primary-fg relative grid h-7 items-center"
            style={{
              clipPath: `inset(-12px ${inset}px)`,
              transition: cut ?? "clip-path 220ms var(--chatcn-ease-out)",
            }}
          >
            <span
              aria-hidden="true"
              data-slot="control-glow-pill-fill"
              className={cn(
                "absolute inset-0 rounded-full",
                // Forced colours drop the fill, so the outline takes the face's width instead.
                "forced-colors:inset-x-(--cg-inset) forced-colors:border forced-colors:border-[CanvasText] forced-colors:[clip-path:none]!",
              )}
              style={
                {
                  "--cg-inset": `${inset}px`,
                  background: tone,
                  clipPath: `inset(0 ${inset}px round 999px)`,
                  transition: cut ?? "clip-path 220ms var(--chatcn-ease-out)",
                } as React.CSSProperties
              }
            />
            {FACES.map((f) => {
              const on = f === face
              const action =
                f === "agent" ? (
                  onStop ? (
                    <button type="button" className={badgeButton} onClick={onStop}>
                      Stop
                    </button>
                  ) : null
                ) : f === "paused" ? (
                  onResume ? (
                    <button type="button" className={badgeButton} onClick={onResume}>
                      Resume
                    </button>
                  ) : null
                ) : null
              return (
                <span
                  key={f}
                  ref={(node) => {
                    faces.current[f] = node
                  }}
                  data-slot="control-glow-face"
                  data-face={f}
                  aria-hidden={on ? undefined : true}
                  inert={!on}
                  className={cn(
                    "relative col-start-1 row-start-1 flex h-7 items-center gap-2 justify-self-center ps-2.5 whitespace-nowrap",
                    action ? "pe-1" : "pe-3",
                    // Two messages swapping: a crossfade with a 2 px blur at the midpoint.
                    "ease-chatcn-out transition-[opacity,filter] duration-180",
                    on ? "opacity-100 blur-none" : "opacity-0 blur-[2px] duration-120",
                  )}
                  style={cut ? { transition: cut } : undefined}
                >
                  {f === "agent" ? (
                    <Spinner />
                  ) : f === "paused" ? (
                    <PauseIcon aria-hidden="true" className="size-3.5 shrink-0" />
                  ) : (
                    <HandIcon aria-hidden="true" className="size-3.5 shrink-0" />
                  )}
                  <span className="chatcn-text-13 font-medium">{label[f]}</span>
                  {action}
                </span>
              )
            })}
          </div>
        </div>
      ) : null}
    </div>
  )
}

export type { ControlGlowProps, ControlGlowState }
export { ControlGlow }
