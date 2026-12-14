"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CheckIcon, CircleXIcon, HandIcon, InfoIcon, XIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type AgentNotificationKind = "needs-input" | "done" | "failed" | "info"

interface AgentNotificationAction {
  label: string
  onClick: () => void
}

interface AgentNotificationData {
  id: string
  kind: AgentNotificationKind
  title: React.ReactNode
  description?: React.ReactNode
  /** Which run it is about, set small in mono under the description. */
  run?: React.ReactNode
  action?: AgentNotificationAction
  secondaryAction?: AgentNotificationAction
  /**
   * Auto-dismiss after this many ms. `needs-input` stays until handled by default (Infinity):
   * a request for approval that vanishes on its own is a request nobody answered.
   */
  duration?: number
  onDismiss?: () => void
}

type NotifyInput = Omit<AgentNotificationData, "id"> & { id?: string }

/* -------------------------------------------------------------------------------------------------
 * Store: one module-level queue, read with useSyncExternalStore.
 * -----------------------------------------------------------------------------------------------*/

interface Entry extends AgentNotificationData {
  createdAt: number
  removing?: boolean
  /** Swipe direction when dismissed by a swipe, so it leaves the way it was thrown. */
  swipedOut?: -1 | 1
}

const DEFAULT_DURATION: Record<AgentNotificationKind, number> = {
  "needs-input": Number.POSITIVE_INFINITY,
  done: 6000,
  failed: 8000,
  info: 4000,
}
/** Exit length. Removal from the DOM waits for it. */
const EXIT_MS = 200

let entries: Entry[] = []
const listeners = new Set<() => void>()
const emit = () => {
  for (const l of listeners) l()
}
let seq = 0

/** Show a notification. Returns its id. Passing an existing id updates it in place. */
function notifyAgent(input: NotifyInput) {
  const id = input.id ?? `agent-notification-${++seq}`
  const existing = entries.find((e) => e.id === id && !e.removing)
  if (existing) {
    entries = entries.map((e) => (e.id === id ? { ...e, ...input, id } : e))
  } else {
    entries = [...entries, { ...input, id, createdAt: Date.now() }]
  }
  emit()
  return id
}

/** Dismiss one notification, or all of them with no id. */
function dismissAgentNotification(id?: string, swipedOut?: -1 | 1) {
  const targets = entries.filter((e) => (id === undefined || e.id === id) && !e.removing)
  if (targets.length === 0) return
  entries = entries.map((e) => (targets.includes(e) ? { ...e, removing: true, swipedOut } : e))
  emit()
  for (const t of targets) t.onDismiss?.()
  window.setTimeout(() => {
    entries = entries.filter((e) => !targets.some((t) => t.id === e.id))
    emit()
  }, EXIT_MS)
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const snapshot = () => entries
const serverSnapshot: Entry[] = []

/* -------------------------------------------------------------------------------------------------
 * AgentNotification (the card)
 * -----------------------------------------------------------------------------------------------*/

function KindGlyph({ kind }: { kind: AgentNotificationKind }) {
  const glyph =
    kind === "needs-input" ? (
      <HandIcon />
    ) : kind === "done" ? (
      <CheckIcon />
    ) : kind === "failed" ? (
      <CircleXIcon />
    ) : (
      <InfoIcon />
    )
  return (
    <span
      aria-hidden="true"
      className={cn(
        "mt-0.5 grid size-4 shrink-0 place-items-center [&_svg]:size-4",
        kind === "failed"
          ? "text-chatcn-red"
          : kind === "needs-input"
            ? "text-chatcn-amber"
            : kind === "done"
              ? "text-chatcn-green"
              : "text-chatcn-blue",
      )}
    >
      {glyph}
    </span>
  )
}

interface AgentNotificationProps
  extends Omit<React.ComponentProps<"div">, "title">,
    Omit<AgentNotificationData, "id" | "duration" | "onDismiss"> {
  /** Shows the close button. */
  onClose?: () => void
}

/**
 * The notification card on its own, for static layouts and docs. `AgentNotifications` renders
 * the same card inside its stack.
 */
function AgentNotification({
  kind,
  title,
  description,
  run,
  action,
  secondaryAction,
  onClose,
  className,
  ...props
}: AgentNotificationProps) {
  return (
    <div
      data-slot="agent-notification"
      data-kind={kind}
      className={cn(
        "group/notification bg-chatcn-surface text-chatcn-fg shadow-chatcn-lg rounded-chatcn-lg relative flex w-full gap-3 p-4 pe-10",
        "forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      <KindGlyph kind={kind} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="chatcn-text-14 truncate font-medium">{title}</div>
        {description ? (
          // A failure keeps a third line, so the reason and what to do both fit.
          <p
            className={cn(
              "chatcn-text-13 text-chatcn-fg-muted text-pretty",
              kind === "failed" ? "line-clamp-3" : "line-clamp-2",
            )}
          >
            {description}
          </p>
        ) : null}
        {run ? (
          <div className="chatcn-text-12 text-chatcn-fg-subtle truncate font-mono">{run}</div>
        ) : null}
        {action || secondaryAction ? (
          <div className="mt-2 flex items-center gap-1.5">
            {action ? (
              <Button size="xs" variant="solid" onClick={action.onClick}>
                {action.label}
              </Button>
            ) : null}
            {secondaryAction ? (
              <Button size="xs" onClick={secondaryAction.onClick}>
                {secondaryAction.label}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {onClose ? (
        <Button
          size="icon-xs"
          aria-label="Dismiss"
          onClick={onClose}
          className={cn(
            "absolute end-3 top-3.5 transition-[opacity,background-color,color] pointer-coarse:size-9",
            "pointer-fine:opacity-0 pointer-fine:group-hover/notification:opacity-100 pointer-fine:focus-visible:opacity-100",
            "pointer-fine:group-focus-within/notification:opacity-100",
          )}
        >
          <XIcon />
        </Button>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Toast: one stacked, timed, swipeable card.
 * -----------------------------------------------------------------------------------------------*/

type Position =
  | "bottom-right"
  | "bottom-left"
  | "bottom-center"
  | "top-right"
  | "top-left"
  | "top-center"

const SWIPE_DISTANCE = 45
const SWIPE_VELOCITY = 0.11

function Toast({
  entry,
  index,
  front,
  frontHeight,
  offsetExpanded,
  expanded,
  visible,
  gap,
  top,
  paused,
  onHeight,
}: {
  entry: Entry
  index: number
  front: boolean
  frontHeight: number
  offsetExpanded: number
  expanded: boolean
  visible: number
  gap: number
  top: boolean
  paused: boolean
  onHeight: (id: string, h: number) => void
}) {
  const inner = React.useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = React.useState(false)
  const [drag, setDrag] = React.useState<number | null>(null)
  const start = React.useRef<{ x: number; y: number; t: number; captured: boolean } | null>(null)

  // Two frames so the off-screen start position commits before the transition runs.
  React.useEffect(() => {
    let b = 0
    const a = requestAnimationFrame(() => {
      b = requestAnimationFrame(() => setMounted(true))
    })
    return () => {
      cancelAnimationFrame(a)
      cancelAnimationFrame(b)
    }
  }, [])

  React.useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    // scrollHeight is the natural height even while the card is clipped behind the front one.
    const report = () => onHeight(entry.id, el.scrollHeight)
    report()
    const ro = new ResizeObserver(report)
    ro.observe(el)
    return () => ro.disconnect()
  }, [entry.id, onHeight])

  // Timer: counts down only while nothing pauses it, and keeps the time that was left.
  const duration = entry.duration ?? DEFAULT_DURATION[entry.kind]
  const remaining = React.useRef(duration)
  React.useEffect(() => {
    remaining.current = duration
  }, [duration])
  React.useEffect(() => {
    if (paused || entry.removing || !Number.isFinite(remaining.current)) return
    const began = Date.now()
    const id = window.setTimeout(() => dismissAgentNotification(entry.id), remaining.current)
    return () => {
      window.clearTimeout(id)
      remaining.current -= Date.now() - began
    }
  }, [paused, entry.removing, entry.id])

  const sign = top ? 1 : -1
  const hidden = index >= visible
  let y: string
  let scale = 1
  let opacity = 1
  if (!mounted) {
    y = top ? "-100%" : "100%"
    opacity = 0
  } else if (entry.removing) {
    y = expanded ? `${sign * offsetExpanded}px` : `${sign * gap * index}px`
    scale = expanded ? 1 : 1 - 0.05 * index
    opacity = 0
  } else if (expanded) {
    y = `${sign * offsetExpanded}px`
  } else {
    y = `${sign * gap * index}px`
    scale = 1 - 0.05 * index
    if (hidden) opacity = 0
  }
  const x = drag ?? (entry.removing && entry.swipedOut ? entry.swipedOut * 110 : 0)
  const transform = `translate3d(${drag !== null ? `${x}px` : `${x}%`}, ${y}, 0) scale(${scale})`

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return
    start.current = { x: event.clientX, y: event.clientY, t: performance.now(), captured: false }
  }
  const onPointerMove = (event: React.PointerEvent<HTMLLIElement>) => {
    const s = start.current
    if (!s) return
    const dx = event.clientX - s.x
    const dy = event.clientY - s.y
    if (!s.captured) {
      // 10 px of hysteresis, horizontal only, so vertical page scroll still works.
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        start.current = null
        return
      }
      if (Math.abs(dx) < 10) return
      s.captured = true
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    setDrag(dx)
  }
  const onPointerUp = (event: React.PointerEvent) => {
    const s = start.current
    start.current = null
    if (!s?.captured) return
    const dx = event.clientX - s.x
    const velocity = Math.abs(dx) / Math.max(1, performance.now() - s.t)
    if (Math.abs(dx) > SWIPE_DISTANCE || velocity > SWIPE_VELOCITY) {
      setDrag(null)
      dismissAgentNotification(entry.id, dx < 0 ? -1 : 1)
    } else {
      setDrag(null)
    }
  }

  const collapsedBehind = !expanded && !front
  return (
    <li
      aria-hidden={hidden || undefined}
      data-slot="agent-notification-toast"
      data-front={front ? "" : undefined}
      data-expanded={expanded ? "" : undefined}
      data-removing={entry.removing ? "" : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        start.current = null
        setDrag(null)
      }}
      className={cn(
        "absolute inset-x-0 touch-pan-y list-none outline-none",
        top ? "top-0 origin-top" : "bottom-0 origin-bottom",
        "ease-chatcn-standard transition-[transform,opacity] duration-400",
        entry.removing && "duration-200",
        drag !== null && "transition-none",
        "motion-reduce:transition-opacity",
        hidden && "pointer-events-none",
      )}
      style={{
        transform,
        opacity: drag !== null ? Math.max(0.4, 1 - Math.abs(drag) / 240) : opacity,
        zIndex: 100 - index,
      }}
    >
      <AgentNotification
        ref={inner}
        kind={entry.kind}
        title={entry.title}
        description={entry.description}
        run={entry.run}
        action={
          entry.action
            ? {
                label: entry.action.label,
                onClick: () => {
                  entry.action?.onClick()
                  dismissAgentNotification(entry.id)
                },
              }
            : undefined
        }
        secondaryAction={
          entry.secondaryAction
            ? {
                label: entry.secondaryAction.label,
                onClick: () => {
                  entry.secondaryAction?.onClick()
                  dismissAgentNotification(entry.id)
                },
              }
            : undefined
        }
        onClose={() => dismissAgentNotification(entry.id)}
        role={entry.kind === "needs-input" ? "alert" : "status"}
        // Cards behind the front one take its height, so their edges peek out evenly. The
        // clip sits on the card itself, so its hairline shadow stays visible.
        style={{
          height: collapsedBehind && frontHeight ? frontHeight : undefined,
          overflow: collapsedBehind ? "hidden" : undefined,
        }}
        className={cn(
          "[&>*]:ease-chatcn-standard [&>*]:transition-opacity [&>*]:duration-400",
          collapsedBehind && "[&>*]:opacity-0",
        )}
      />
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * AgentNotifications (the viewport)
 * -----------------------------------------------------------------------------------------------*/

interface AgentNotificationsProps {
  position?: Position
  /** Cards visible in the collapsed stack. Default 3. */
  visible?: number
  /** Px between stacked card edges when collapsed. Default 14. */
  gap?: number
  /** Always show the full list instead of a stack. */
  expand?: boolean
  /** Distance from the viewport edges in px. Default 24. */
  offset?: number
  /** Keys that focus the stack. Default Alt+T. */
  hotkey?: { altKey?: boolean; metaKey?: boolean; ctrlKey?: boolean; code: string }
  className?: string
}

const EXPANDED_GAP = 8

/**
 * Viewport for agent notifications. Mount once. Call `notifyAgent()` from anywhere.
 *
 * Motion follows Sonner: cards enter with translateY and opacity over 400 ms `ease`, stack with a
 * 14 px offset and 5 percent less scale per card, fan out on hover or focus, pause their timers
 * while hovered, focused or while the tab is hidden, and swipe away on touch.
 */
function AgentNotifications({
  position = "bottom-right",
  visible = 3,
  gap = 14,
  expand = false,
  offset = 24,
  hotkey = { altKey: true, code: "KeyT" },
  className,
}: AgentNotificationsProps) {
  const all = React.useSyncExternalStore(subscribe, snapshot, () => serverSnapshot)
  const [heights, setHeights] = React.useState<Record<string, number>>({})
  const [hovered, setHovered] = React.useState(false)
  const [focused, setFocused] = React.useState(false)
  const [tabHidden, setTabHidden] = React.useState(false)
  const listRef = React.useRef<HTMLOListElement>(null)

  React.useEffect(() => {
    const on = () => setTabHidden(document.visibilityState === "hidden")
    document.addEventListener("visibilitychange", on)
    return () => document.removeEventListener("visibilitychange", on)
  }, [])

  React.useEffect(() => {
    const on = (event: KeyboardEvent) => {
      if (
        event.code === hotkey.code &&
        !!event.altKey === !!hotkey.altKey &&
        !!event.metaKey === !!hotkey.metaKey &&
        !!event.ctrlKey === !!hotkey.ctrlKey
      ) {
        event.preventDefault()
        listRef.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true })
      }
    }
    document.addEventListener("keydown", on)
    return () => document.removeEventListener("keydown", on)
  }, [hotkey.code, hotkey.altKey, hotkey.metaKey, hotkey.ctrlKey])

  const onHeight = React.useCallback((id: string, h: number) => {
    setHeights((prev) => (prev[id] === h ? prev : { ...prev, [id]: h }))
  }, [])

  // Newest first. Removing cards keep their slot until they finish leaving.
  const ordered = [...all].reverse()
  const live = ordered.filter((e) => !e.removing)
  const expanded = expand || hovered || focused
  const frontId = live[0]?.id
  const frontHeight = frontId ? (heights[frontId] ?? 0) : 0

  let acc = 0
  const offsets: Record<string, number> = {}
  for (const e of ordered) {
    offsets[e.id] = acc
    if (!e.removing) acc += (heights[e.id] ?? 0) + EXPANDED_GAP
  }
  const stackHeight = expanded
    ? Math.max(0, acc - EXPANDED_GAP)
    : frontHeight + gap * Math.max(0, Math.min(visible, live.length) - 1)

  // Collapse again when the stack empties, so the next card arrives as a stack.
  React.useEffect(() => {
    if (all.length === 0) {
      setHovered(false)
      setFocused(false)
    }
  }, [all.length])

  const top = position.startsWith("top")
  const [, horizontal] = position.split("-") as [string, "right" | "left" | "center"]

  return (
    <section
      aria-label={`Notifications (${hotkey.altKey ? "Alt+" : ""}${hotkey.code.replace("Key", "")})`}
      data-slot="agent-notifications"
      className="contents"
    >
      {all.length > 0 ? (
        <ol
          ref={listRef}
          data-position={position}
          onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
          onPointerLeave={(e) => e.pointerType === "mouse" && setHovered(false)}
          onFocus={() => setFocused(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setFocused(false)
          }}
          className={cn(
            "fixed z-[100] m-0 w-[min(356px,calc(100vw-2rem))] p-0",
            horizontal === "right" && "end-(--chatcn-toast-offset)",
            horizontal === "left" && "start-(--chatcn-toast-offset)",
            horizontal === "center" && "start-1/2 -translate-x-1/2 rtl:translate-x-1/2",
            top ? "top-(--chatcn-toast-offset)" : "bottom-(--chatcn-toast-offset)",
            "max-sm:inset-x-4 max-sm:w-auto max-sm:translate-x-0",
            className,
          )}
          style={
            { height: stackHeight, "--chatcn-toast-offset": `${offset}px` } as React.CSSProperties
          }
        >
          {ordered.map((entry) => {
            const index = entry.removing
              ? Math.max(
                  0,
                  ordered.slice(0, ordered.indexOf(entry)).filter((e) => !e.removing).length,
                )
              : live.indexOf(entry)
            return (
              <Toast
                key={entry.id}
                entry={entry}
                index={index}
                front={entry.id === frontId}
                frontHeight={frontHeight}
                offsetExpanded={offsets[entry.id] ?? 0}
                expanded={expanded}
                visible={visible}
                gap={gap}
                top={top}
                paused={hovered || focused || tabHidden}
                onHeight={onHeight}
              />
            )
          })}
        </ol>
      ) : null}
    </section>
  )
}

export type {
  AgentNotificationAction,
  AgentNotificationData,
  AgentNotificationKind,
  AgentNotificationProps,
  AgentNotificationsProps,
}
export { AgentNotification, AgentNotifications, dismissAgentNotification, notifyAgent }
