"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { useChatcnRunReplay } from "@/hooks/use-chatcn-run-replay"
import {
  ArrowDownIcon,
  CircleXIcon,
  CommandIcon,
  ComputerUseIcon,
  GlobeIcon,
  HandIcon,
  HourglassIcon,
  KeyboardIcon,
  LockIcon,
  MousePointer2Icon,
  MoveIcon,
  PauseIcon,
  PlayIcon,
  SkipBackIcon,
  SkipForwardIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ComputerActionKind = "click" | "type" | "scroll" | "navigate" | "key" | "wait" | "drag"

interface ComputerAction {
  kind: ComputerActionKind
  /** What the agent does, as a short verb phrase: "Click Sign in", "Type dev@harborgoods.co". */
  label: string
  /** Point on the screen, 0 to 1 from the top left. The cursor glides there. */
  x?: number
  y?: number
}

interface ComputerFrame {
  id: string
  /** Address shown in the bar. */
  url?: string
  /** What the screen shows: an `<img>`, a canvas, or HTML. Size it to fill its box. */
  screen: React.ReactNode
  /** Smaller stand-in for the thumbnail strip. Defaults to `screen`. */
  thumbnail?: React.ReactNode
  /** The action taken on this frame. Drives the cursor, the label and the click ring. */
  action?: ComputerAction
  /** Ms since the session started. Places the frame on the timeline. */
  at?: number
}

/**
 * - `connecting`: no picture yet.
 * - `live`: the agent drives and frames arrive.
 * - `paused`: the agent waits for you, usually at a sign-in or a hard block.
 * - `user`: you drive. Frames stop; the agent's cursor hides.
 * - `ended`: the run finished. The timeline replays it.
 * - `error`: the connection dropped.
 */
type ComputerViewStatus = "connecting" | "live" | "paused" | "user" | "ended" | "error"

interface ComputerViewProps extends Omit<React.ComponentProps<"section">, "title"> {
  frames: ComputerFrame[]
  status: ComputerViewStatus
  /** Accessible name. Default "Agent browser". */
  label?: string
  /** Why the agent paused, shown over the screen in `paused`. */
  pausedReason?: React.ReactNode
  /** Error details and how to fix it, shown in `error`. */
  errorText?: React.ReactNode
  onTakeOver?: () => void
  onHandBack?: () => void
  onReconnect?: () => void
  /** Controlled playhead. */
  index?: number
  defaultIndex?: number
  onIndexChange?: (index: number) => void
  /** How long replay holds each frame, in ms. Default 1400. */
  frameDurationMs?: number
  /** Show the replay controls, timeline and thumbnails. Default true. */
  showScrubber?: boolean
  /** Show the thumbnail strip under the timeline. Default true. */
  showThumbnails?: boolean
  /** Screen aspect ratio. Default 16 / 10. */
  aspectRatio?: number
  /** Replace the screen with your own element, such as a live `<iframe>`. */
  children?: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

function actionIcon(kind: ComputerActionKind) {
  switch (kind) {
    case "click":
      return <MousePointer2Icon />
    case "type":
      return <KeyboardIcon />
    case "scroll":
      return <ArrowDownIcon />
    case "navigate":
      return <GlobeIcon />
    case "key":
      return <CommandIcon />
    case "wait":
      return <HourglassIcon />
    case "drag":
      return <MoveIcon />
  }
}

function clock(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

/** The last known pointer position at or before `index`, so the cursor rests between actions. */
function pointAt(frames: ComputerFrame[], index: number) {
  for (let i = index; i >= 0; i--) {
    const a = frames[i]?.action
    if (a && a.x !== undefined && a.y !== undefined) return { x: a.x, y: a.y }
  }
  return undefined
}

function reducedMotion() {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
}

/**
 * Host in ink, path in gray, the way browsers draw it. The host never gives way to the path: the
 * path truncates first, so the bar always says which site the agent is on.
 */
function Address({ url }: { url: string }) {
  const bare = url.replace(/^[a-z]+:\/\//i, "")
  const cut = bare.search(/[/?#]/)
  const host = cut === -1 ? bare : bare.slice(0, cut)
  const rest = cut === -1 ? "" : bare.slice(cut)
  return (
    <span className="flex min-w-0" dir="ltr" title={url}>
      <span className="text-chatcn-fg max-w-full shrink-0 truncate">{host}</span>
      {rest ? <span className="min-w-0 truncate">{rest}</span> : null}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Screen layers
 * -----------------------------------------------------------------------------------------------*/

/** Box that scales its content: screens sized in `cqw` units shrink cleanly into thumbnails. */
function ScreenBox({
  children,
  className,
  style,
}: {
  children: React.ReactNode
  className?: string
  style?: React.CSSProperties
}) {
  return (
    <div
      className={cn(
        "bg-chatcn-bg [container-type:size] absolute inset-0 overflow-hidden",
        className,
      )}
      style={style}
    >
      {children}
    </div>
  )
}

/** Cursor, action label and click ring. Moves with transform only, 450 ms in-out. */
function Pointer({
  frame,
  point,
  visible,
}: {
  frame: ComputerFrame | undefined
  point: { x: number; y: number } | undefined
  visible: boolean
}) {
  const ring = React.useRef<HTMLSpanElement>(null)
  const action = frame?.action
  const clickHere =
    action && (action.kind === "click" || action.kind === "drag") && action.x !== undefined

  React.useEffect(() => {
    const el = ring.current
    if (!clickHere || !el || typeof el.animate !== "function" || reducedMotion()) return
    // Plays once the cursor has mostly arrived, so the ring marks the moment of the click.
    const animation = el.animate(
      [
        { transform: "translate(-50%, -50%) scale(0.4)", opacity: 0.55 },
        { transform: "translate(-50%, -50%) scale(1.6)", opacity: 0 },
      ],
      { duration: 520, delay: 380, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "both" },
    )
    return () => animation.cancel()
  }, [clickHere, frame?.id])

  if (!point) return null
  const flipX = point.x > 0.7
  const flipY = point.y > 0.86

  return (
    <div
      aria-hidden="true"
      data-slot="computer-view-pointer"
      className={cn(
        // Screens are pictures, not mirrored in RTL, so the pointer uses physical coordinates.
        "pointer-events-none absolute top-0 left-0 z-10",
        "ease-chatcn-in-out transition-[transform,opacity] duration-450 motion-reduce:transition-opacity",
        visible ? "opacity-100" : "opacity-0",
      )}
      style={{ transform: `translate(calc(${point.x} * 100cqw), calc(${point.y} * 100cqh))` }}
    >
      <span
        key={`ring-${frame?.id}`}
        ref={ring}
        className="border-chatcn-fg absolute top-0 left-0 size-10 rounded-full border-2 opacity-0"
      />
      <MousePointer2Icon
        strokeWidth={1.5}
        className="fill-chatcn-fg text-chatcn-bg absolute -top-[3px] -left-[3px] size-5 drop-shadow-[0_1px_1px_var(--chatcn-alpha-500)]"
      />
      {action && visible ? (
        <span
          key={frame?.id}
          data-slot="computer-view-action"
          className={cn(
            "bg-chatcn-fg text-chatcn-bg chatcn-text-12 rounded-chatcn-sm shadow-chatcn-md absolute flex h-6 items-center gap-1.5 px-2 font-medium whitespace-nowrap [&_svg]:size-3",
            "ease-chatcn-out transition-opacity delay-300 duration-150 motion-reduce:delay-0 starting:opacity-0",
            flipX ? "right-3" : "left-4",
            flipY ? "bottom-3" : "top-5",
          )}
        >
          {actionIcon(action.kind)}
          <span className="max-w-56 truncate">{action.label}</span>
        </span>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Timeline
 * -----------------------------------------------------------------------------------------------*/

function Timeline({
  frames,
  index,
  playing,
  onSeek,
  onToggle,
}: {
  frames: ComputerFrame[]
  index: number
  playing: boolean
  onSeek: (index: number) => void
  onToggle: () => void
}) {
  const track = React.useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = React.useState(false)
  const [hover, setHover] = React.useState<number>()
  const count = frames.length
  const total = frames[count - 1]?.at
  const timed = total !== undefined && total > 0 && frames.every((f) => f.at !== undefined)
  const pos = (i: number) =>
    count < 2 ? 0 : timed ? (frames[i]?.at ?? 0) / (total as number) : i / (count - 1)

  const nearest = (clientX: number) => {
    const rect = track.current?.getBoundingClientRect()
    if (!rect || count === 0) return 0
    const rtl = getComputedStyle(track.current as HTMLElement).direction === "rtl"
    let p = (clientX - rect.left) / rect.width
    if (rtl) p = 1 - p
    let best = 0
    let dist = Number.POSITIVE_INFINITY
    for (let i = 0; i < count; i++) {
      const d = Math.abs(pos(i) - p)
      if (d < dist) {
        dist = d
        best = i
      }
    }
    return best
  }

  const current = frames[index]
  const p = pos(index)

  return (
    <div
      ref={track}
      role="slider"
      tabIndex={0}
      aria-label="Replay position"
      aria-valuemin={1}
      aria-valuemax={Math.max(1, count)}
      aria-valuenow={index + 1}
      aria-valuetext={`Step ${index + 1} of ${count}${current?.action ? `: ${current.action.label}` : ""}`}
      data-slot="computer-view-timeline"
      onKeyDown={(event) => {
        const map: Record<string, number> = {
          ArrowRight: index + 1,
          ArrowUp: index + 1,
          ArrowLeft: index - 1,
          ArrowDown: index - 1,
          Home: 0,
          End: count - 1,
          PageUp: index + 5,
          PageDown: index - 5,
        }
        if (event.key === " " || event.key === "k") {
          event.preventDefault()
          onToggle()
          return
        }
        let target = map[event.key]
        if (target === undefined) return
        const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
        if (rtl && (event.key === "ArrowRight" || event.key === "ArrowLeft"))
          target = event.key === "ArrowRight" ? index - 1 : index + 1
        event.preventDefault()
        onSeek(Math.max(0, Math.min(count - 1, target)))
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        setDragging(true)
        onSeek(nearest(event.clientX))
      }}
      onPointerMove={(event) => {
        if (event.pointerType === "mouse") setHover(nearest(event.clientX))
        if (dragging) onSeek(nearest(event.clientX))
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onPointerLeave={() => setHover(undefined)}
      className={cn(
        "group/timeline rounded-chatcn-sm relative h-8 cursor-pointer touch-none outline-none select-none",
        "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:outline-offset-2",
        "pointer-coarse:h-11",
      )}
    >
      {/* Track and fill */}
      <div className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 overflow-hidden rounded-full">
        <div className="bg-chatcn-alpha-400 absolute inset-0" />
        <div
          className={cn(
            "bg-chatcn-accent absolute inset-0 origin-left rtl:origin-right",
            !dragging && !playing && "ease-chatcn-out transition-transform duration-200",
            playing && "ease-chatcn-out transition-transform duration-300",
            "motion-reduce:transition-none",
          )}
          style={{ transform: `scaleX(${p})` }}
        />
      </div>

      {/* One tick per frame. Past ticks are ink, future ticks are faint. */}
      {frames.map((frame, i) => (
        <span
          key={frame.id}
          aria-hidden="true"
          className={cn(
            "absolute top-1/2 h-2 w-px -translate-x-1/2 -translate-y-1/2 rtl:translate-x-1/2",
            i <= index ? "bg-chatcn-fg" : "bg-chatcn-fg-faint",
            i === hover && i !== index && "bg-chatcn-fg h-3",
          )}
          style={{ insetInlineStart: `${pos(i) * 100}%` }}
        />
      ))}

      {/* Playhead: a 2 px bar riding a full-width layer, so it moves by transform alone. */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 [--chatcn-dir:1] rtl:[--chatcn-dir:-1]",
          !dragging && "ease-chatcn-out transition-transform duration-200",
          playing && "duration-300",
          "motion-reduce:transition-none",
        )}
        style={{ transform: `translateX(calc(${p} * 100% * var(--chatcn-dir, 1)))` }}
      >
        <span className="bg-chatcn-fg ring-chatcn-card absolute start-0 top-1/2 h-4 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 rtl:translate-x-1/2" />
      </div>

      {/* Hover label: which step is under the pointer. */}
      {hover !== undefined && !dragging && frames[hover] ? (
        <span
          aria-hidden="true"
          className="bg-chatcn-fg text-chatcn-bg chatcn-text-12 rounded-chatcn-sm shadow-chatcn-md pointer-events-none absolute bottom-full z-10 mb-1 flex h-6 -translate-x-1/2 items-center gap-1.5 px-2 font-medium whitespace-nowrap rtl:translate-x-1/2"
          style={{ insetInlineStart: `${pos(hover) * 100}%` }}
        >
          <span className="tabular-nums opacity-60">{hover + 1}</span>
          {frames[hover]?.action?.label ?? frames[hover]?.url ?? "Frame"}
        </span>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Thumbnails
 * -----------------------------------------------------------------------------------------------*/

const Thumb = React.memo(function Thumb({
  frame,
  index,
  selected,
  onSelect,
}: {
  frame: ComputerFrame
  index: number
  selected: boolean
  onSelect: (index: number) => void
}) {
  return (
    <button
      type="button"
      data-slot="computer-view-thumb"
      data-selected={selected ? "" : undefined}
      aria-current={selected ? "step" : undefined}
      onClick={() => onSelect(index)}
      className="group/thumb chatcn-focus rounded-chatcn-md flex w-28 shrink-0 flex-col gap-1.5 p-0.5 text-start"
    >
      <span
        className={cn(
          "rounded-chatcn-sm relative block aspect-[16/10] w-full overflow-hidden",
          "shadow-chatcn-border ease-chatcn-standard transition-shadow duration-150",
          selected
            ? "shadow-[0_0_0_2px_var(--chatcn-fg)]"
            : "group-hover/thumb:shadow-[0_0_0_1px_var(--chatcn-border-strong)]",
        )}
      >
        <ScreenBox className="pointer-events-none">{frame.thumbnail ?? frame.screen}</ScreenBox>
      </span>
      <span className="chatcn-text-12 flex min-w-0 items-baseline gap-1.5 px-0.5">
        {/* The visible text is the name, so speech input users can say what they see. */}
        <span className="text-chatcn-fg-subtle shrink-0 tabular-nums">
          <span className="sr-only">Step </span>
          {index + 1}
        </span>
        <span className={cn("truncate", selected ? "text-chatcn-fg" : "text-chatcn-fg-muted")}>
          {frame.action?.label ?? frame.url ?? "Frame"}
        </span>
      </span>
    </button>
  )
})

/* -------------------------------------------------------------------------------------------------
 * ComputerView
 * -----------------------------------------------------------------------------------------------*/

/**
 * The agent's screen: a live view with a cursor that glides to each action point, a label for
 * what it is doing ("Click Sign in"), a click ring, take over and hand back, and after the run a
 * replay scrubber with a timeline and step thumbnails. Works with any list of frames: real
 * screenshots, an `<iframe>` through `children`, or scripted HTML screens.
 */
function ComputerView({
  frames,
  status,
  label = "Agent browser",
  pausedReason,
  errorText,
  onTakeOver,
  onHandBack,
  onReconnect,
  index: indexProp,
  defaultIndex,
  onIndexChange,
  frameDurationMs = 1400,
  showScrubber = true,
  showThumbnails = true,
  aspectRatio = 16 / 10,
  children,
  className,
  ...props
}: ComputerViewProps) {
  const live =
    status === "live" || status === "paused" || status === "user" || status === "connecting"
  const replay = useChatcnRunReplay({
    count: frames.length,
    live,
    durationMs: frameDurationMs,
    index: indexProp,
    defaultIndex,
    onIndexChange,
  })
  const { index } = replay
  const frame = frames[index]
  const point = pointAt(frames, index)

  // Crossfade: the previous frame stays underneath while the new one fades in over it. Derived
  // during render, so the frame underneath is always the one that was just on screen.
  const [shown, setShown] = React.useState<{ cur?: string; prev?: string }>({ cur: frame?.id })
  if (frame?.id !== shown.cur) setShown({ cur: frame?.id, prev: shown.cur })
  const prev = frames.find((f) => f.id === shown.prev)

  // Keep the selected thumbnail in view without scrolling the page.
  const strip = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    const el = strip.current
    const thumb = el?.querySelector<HTMLElement>("[data-slot=computer-view-thumb][data-selected]")
    if (!el || !thumb) return
    const left = thumb.offsetLeft - el.offsetLeft
    const right = left + thumb.offsetWidth
    if (left < el.scrollLeft || right > el.scrollLeft + el.clientWidth) {
      el.scrollTo({
        left: left - el.clientWidth / 2 + thumb.offsetWidth / 2,
        behavior: reducedMotion() ? "auto" : "smooth",
      })
    }
  }, [index])

  const scrubberShown = showScrubber && frames.length > 0
  const select = React.useCallback((i: number) => replay.seek(i), [replay.seek])
  const total = frames[frames.length - 1]?.at
  const viewingPast = live && !replay.following && frames.length > 0
  const cursorVisible = status !== "user" && status !== "connecting" && status !== "error"
  const statusText =
    status === "connecting"
      ? "Connecting"
      : status === "live"
        ? viewingPast
          ? "Viewing earlier step"
          : "Live"
        : status === "paused"
          ? "Waiting for you"
          : status === "user"
            ? "You are in control"
            : status === "ended"
              ? "Replay"
              : "Disconnected"

  return (
    <section
      aria-label={label}
      data-slot="computer-view"
      data-status={status}
      className={cn(
        "rounded-chatcn-xl bg-chatcn-card shadow-chatcn-md flex min-w-0 flex-col overflow-hidden",
        "chatcn-text-14 text-chatcn-fg forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      {/* Address bar */}
      <div className="flex h-11 min-w-0 items-center gap-2 px-2">
        <div className="bg-chatcn-fill rounded-chatcn-md flex h-7 min-w-0 flex-1 items-center gap-2 px-2.5">
          <LockIcon aria-hidden="true" className="text-chatcn-fg-subtle size-3.5 shrink-0" />
          <span className="chatcn-text-12 text-chatcn-fg-muted grid min-w-0 flex-1 font-mono">
            <span
              key={frame?.url ?? "blank"}
              className="col-start-1 row-start-1 flex min-w-0 transition-opacity duration-150 starting:opacity-0"
            >
              {frame?.url ? (
                <Address url={frame.url} />
              ) : (
                <span className="truncate">
                  {status === "connecting" ? "Starting the browser…" : "about:blank"}
                </span>
              )}
            </span>
          </span>
        </div>
        <span
          className="chatcn-text-12 text-chatcn-fg-muted flex shrink-0 items-center gap-1.5 px-1.5 font-medium"
          aria-live="polite"
        >
          {status === "live" && !viewingPast ? (
            <span aria-hidden="true" className="bg-chatcn-fg size-1.5 rounded-full" />
          ) : status === "connecting" ? (
            <Spinner />
          ) : null}
          <span className="max-sm:sr-only">{statusText}</span>
        </span>
        {viewingPast ? (
          <Button size="xs" variant="subtle" onClick={replay.goLive}>
            Back to live
          </Button>
        ) : null}
        {(status === "live" || status === "paused") && onTakeOver ? (
          <Button
            size="sm"
            variant={status === "paused" ? "solid" : "outline"}
            onClick={onTakeOver}
            className="pointer-coarse:h-11"
          >
            <HandIcon />
            Take over
          </Button>
        ) : status === "user" && onHandBack ? (
          <Button size="sm" variant="solid" onClick={onHandBack} className="pointer-coarse:h-11">
            <ComputerUseIcon />
            Hand back
          </Button>
        ) : null}
      </div>

      {/* Screen */}
      <div
        data-slot="computer-view-screen"
        className="bg-chatcn-inset [container-type:size] relative w-full overflow-hidden"
        style={{ aspectRatio }}
      >
        {children ? (
          <div className="absolute inset-0">{children}</div>
        ) : (
          <>
            {prev && prev.id !== frame?.id ? (
              <ScreenBox key={`prev-${prev.id}`}>{prev.screen}</ScreenBox>
            ) : null}
            {frame ? (
              <ScreenBox
                key={frame.id}
                className="ease-chatcn-out transition-opacity duration-200 starting:opacity-0"
              >
                {frame.screen}
              </ScreenBox>
            ) : null}
          </>
        )}

        <Pointer frame={frame} point={point} visible={cursorVisible} />

        {/* User in control: an inset ink ring, and the agent's cursor is gone. */}
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 z-20 shadow-[inset_0_0_0_2px_var(--chatcn-fg)]",
            "transition-opacity duration-200",
            // Last row of the frame: follow its bottom corners so the ring is not clipped.
            !scrubberShown && "rounded-b-chatcn-xl",
            status === "user" ? "opacity-100" : "opacity-0",
          )}
        />
        {status === "user" ? (
          <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center">
            <span className="bg-chatcn-fg text-chatcn-bg chatcn-text-12 shadow-chatcn-md flex h-7 items-center gap-1.5 rounded-full px-3 font-medium transition-opacity duration-200 starting:opacity-0">
              <MousePointer2Icon aria-hidden="true" className="size-3.5" />
              You are in control. Screenshots are paused.
            </span>
          </div>
        ) : null}

        {status === "paused" ? (
          <div className="absolute inset-0 z-20 flex items-end justify-center p-4 transition-opacity duration-200 starting:opacity-0">
            <div className="bg-chatcn-bg/55 absolute inset-0" aria-hidden="true" />
            <div className="bg-chatcn-surface shadow-chatcn-lg rounded-chatcn-lg relative flex max-w-sm items-start gap-3 p-4">
              <PauseIcon aria-hidden="true" className="text-chatcn-fg mt-0.5 size-4 shrink-0" />
              <div className="flex min-w-0 flex-col gap-3">
                <div className="flex flex-col gap-0.5">
                  <p className="chatcn-text-14 font-medium">The agent needs you</p>
                  <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">
                    {pausedReason ??
                      "Take over to finish this step. The agent waits until you hand back."}
                  </p>
                </div>
                {onTakeOver ? (
                  <div>
                    <Button size="sm" variant="solid" onClick={onTakeOver}>
                      <HandIcon />
                      Take over
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {status === "connecting" && frames.length === 0 ? (
          <div className="text-chatcn-fg-subtle chatcn-text-13 absolute inset-0 flex flex-col items-center justify-center gap-2.5">
            <Spinner className="size-4" />
            Connecting to the browser…
          </div>
        ) : null}

        {status === "error" ? (
          <div className="bg-chatcn-inset/90 absolute inset-0 z-20 flex flex-col items-center justify-center gap-1 p-6 text-center">
            <CircleXIcon aria-hidden="true" className="text-chatcn-red mb-2 size-5" />
            <p className="chatcn-text-14 font-medium">Lost the connection to the browser</p>
            <p className="chatcn-text-13 text-chatcn-fg-muted max-w-80 text-pretty">
              {errorText ?? "Check that the sandbox is still running, then reconnect."}
            </p>
            {onReconnect ? (
              <Button size="sm" variant="outline" onClick={onReconnect} className="mt-3">
                Reconnect
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Scrubber */}
      {scrubberShown ? (
        <div className="border-chatcn-border/70 flex flex-col gap-1 border-t px-2 pt-1.5 pb-2.5">
          <div className="flex min-w-0 items-center gap-0.5">
            <Button
              size="icon-sm"
              aria-label={replay.playing ? "Pause replay" : "Play replay"}
              disabled={frames.length < 2 || status === "user"}
              onClick={replay.toggle}
              className="relative pointer-coarse:size-11"
            >
              <PauseIcon
                className={cn(
                  "ease-chatcn-out absolute transition-[opacity,scale,filter] duration-150",
                  replay.playing ? "scale-100 opacity-100" : "scale-75 opacity-0 blur-[2px]",
                )}
              />
              <PlayIcon
                className={cn(
                  "ease-chatcn-out absolute transition-[opacity,scale,filter] duration-150",
                  replay.playing ? "scale-75 opacity-0 blur-[2px]" : "scale-100 opacity-100",
                )}
              />
            </Button>
            <Button
              size="icon-sm"
              aria-label="Previous step"
              disabled={replay.atStart}
              onClick={replay.prev}
              className="pointer-coarse:size-11"
            >
              <SkipBackIcon className="rtl:-scale-x-100" />
            </Button>
            <Button
              size="icon-sm"
              aria-label="Next step"
              disabled={replay.atEnd}
              onClick={replay.next}
              className="pointer-coarse:size-11"
            >
              <SkipForwardIcon className="rtl:-scale-x-100" />
            </Button>
            <p className="chatcn-text-13 ms-1.5 flex min-w-0 flex-1 items-baseline gap-2">
              <span className="text-chatcn-fg shrink-0 font-medium tabular-nums">
                Step {index + 1}
                <span className="text-chatcn-fg-subtle font-normal"> of {frames.length}</span>
              </span>
              {frame?.action ? (
                <span className="text-chatcn-fg-muted truncate">{frame.action.label}</span>
              ) : null}
            </p>
            {total !== undefined && frame?.at !== undefined ? (
              <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 pe-1.5 tabular-nums">
                {clock(frame.at)} / {clock(total)}
              </span>
            ) : null}
          </div>
          <div className="px-2">
            <Timeline
              frames={frames}
              index={index}
              playing={replay.playing}
              onSeek={replay.seek}
              onToggle={replay.toggle}
            />
          </div>
          {showThumbnails ? (
            <div
              ref={strip}
              data-slot="computer-view-thumbs"
              className="chatcn-scroll -mx-0.5 flex gap-1.5 overflow-x-auto px-1.5 pt-1 pb-0.5"
            >
              {frames.map((f, i) => (
                <Thumb key={f.id} frame={f} index={i} selected={i === index} onSelect={select} />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

export type {
  ComputerAction,
  ComputerActionKind,
  ComputerFrame,
  ComputerViewProps,
  ComputerViewStatus,
}
export { ComputerView }
