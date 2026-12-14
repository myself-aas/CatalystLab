"use client"

import * as React from "react"
import { clamp, createSpring, MICRO_EASE, type Spring, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

type ChipKind = "file" | "link" | "image" | "note"

interface ReorderChip {
  id: string
  label: string
  kind?: ChipKind
}

interface ChipReorderProps extends Omit<React.ComponentProps<"ul">, "children" | "onChange"> {
  chips: ReorderChip[]
  /** The new order, by id, once a chip is dropped. */
  onReorder: (ids: string[]) => void
  /** Accessible name for the list. Default "Context". */
  label?: string
}

// The kind is told by the glyph's colour alone, the way an editor colours file icons: no tiles.
const TONE: Record<ChipKind, string> = {
  file: "text-chatcn-blue",
  link: "text-chatcn-teal",
  image: "text-chatcn-purple",
  note: "text-chatcn-amber",
}

function Glyph({ kind }: { kind: ChipKind }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.4,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" {...common}>
      {kind === "file" ? <path d="M4.5 2h4.5l2.5 2.5V14h-7zM9 2v2.5h2.5" /> : null}
      {kind === "link" ? (
        <path d="M7 9.2a2.6 2.6 0 0 0 3.7 0l1.8-1.8a2.6 2.6 0 0 0-3.7-3.7l-.6.6M9 6.8a2.6 2.6 0 0 0-3.7 0L3.5 8.6a2.6 2.6 0 0 0 3.7 3.7l.6-.6" />
      ) : null}
      {kind === "image" ? (
        <path d="M2.5 3.5h11v9h-11zM2.5 10.5l3-3 3 3 2-2 3 3M10.5 6.2h.01" />
      ) : null}
      {kind === "note" ? <path d="M3.5 2.5h9v11h-9zM6 6h4M6 8.5h4M6 11h2" /> : null}
    </svg>
  )
}

const move = <T,>(list: T[], from: number, to: number) => {
  const next = [...list]
  const [item] = next.splice(from, 1)
  if (item !== undefined) next.splice(to, 0, item)
  return next
}

type Drag = {
  id: string
  pointer: number
  grabX: number
  grabY: number
  startX: number
  startY: number
  lastX: number
  lastT: number
  live: boolean
}

/**
 * Context chips you can put in order, with the feel of moving real things. Pick one up and it
 * lifts off the row, tilting with the speed you move it, while the chips around it slide out of
 * the way on springs to open the slot it would land in. Let go and it settles into the gap with a
 * small overshoot. Escape puts everything back. The keyboard gets the same: Space to pick up,
 * arrows to move, Space to drop.
 */
function ChipReorder({
  chips,
  onReorder,
  label = "Context",
  className,
  ...props
}: ChipReorderProps) {
  const reduced = useReducedMotion()
  const [order, setOrder] = React.useState(() => chips.map((c) => c.id))
  const [held, setHeld] = React.useState<string | null>(null)
  const [announce, setAnnounce] = React.useState("")
  const listRef = React.useRef<HTMLUListElement>(null)
  const nodes = React.useRef(new Map<string, HTMLLIElement>())
  const before = React.useRef<Map<string, DOMRect> | null>(null)
  const drag = React.useRef<Drag | null>(null)
  const origin = React.useRef<string[] | null>(null)
  const springs = React.useRef<{ x: Spring; y: Spring; r: Spring; id: string } | null>(null)
  const byId = React.useMemo(() => new Map(chips.map((c) => [c.id, c])), [chips])

  // Follow the chips prop when nothing is being moved.
  const key = chips.map((c) => c.id).join("\u0000")
  React.useEffect(() => {
    if (!drag.current && !held) setOrder(key ? key.split("\u0000") : [])
  }, [key, held])

  const snapshot = () => {
    const map = new Map<string, DOMRect>()
    for (const [id, el] of nodes.current) map.set(id, el.getBoundingClientRect())
    before.current = map
  }

  const reorder = (next: string[]) => {
    snapshot()
    setOrder(next)
  }

  // FLIP every chip that moved, from where it was painted (mid flight included) to its new slot.
  React.useLayoutEffect(() => {
    const prev = before.current
    before.current = null
    if (!prev || reduced) return
    const dragging = drag.current?.live ? drag.current.id : null
    for (const [id, el] of nodes.current) {
      if (id === dragging) continue
      const was = prev.get(id)
      if (!was) continue
      for (const a of el.getAnimations()) if (a.id === "reflow") a.cancel()
      const now = el.getBoundingClientRect()
      const dx = was.left - now.left
      const dy = was.top - now.top
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue
      const a = el.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0px 0px" }], {
        duration: 300,
        easing: MICRO_EASE.out,
      })
      a.id = "reflow"
    }
    if (dragging) follow()
  })

  /** Keep the held chip under the pointer, whatever slot it is in. */
  const follow = () => {
    const d = drag.current
    const el = d ? nodes.current.get(d.id) : null
    const list = listRef.current
    if (!d || !el || !list || !springs.current) return
    const box = list.getBoundingClientRect()
    springs.current.x.jump(d.startX - box.left - d.grabX - el.offsetLeft)
    springs.current.y.jump(d.startY - box.top - d.grabY - el.offsetTop)
  }

  const lift = (id: string) => {
    const el = nodes.current.get(id)
    if (!el) return null
    springs.current?.x.stop()
    springs.current?.y.stop()
    springs.current?.r.stop()
    let x = 0
    let y = 0
    let r = 0
    const paint = () => {
      el.style.transform = `translate(${x}px, ${y}px) rotate(${r}deg)`
    }
    const settle = { stiffness: 420, damping: 24 }
    const s = {
      id,
      x: createSpring(
        0,
        (v) => {
          x = v
          paint()
        },
        settle,
      ),
      y: createSpring(
        0,
        (v) => {
          y = v
          paint()
        },
        settle,
      ),
      r: createSpring(
        0,
        (v) => {
          r = v
          paint()
        },
        { stiffness: 260, damping: 18 },
      ),
    }
    springs.current = s
    return s
  }

  const onPointerDown = (id: string) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || reduced || held) return
    const r = e.currentTarget.getBoundingClientRect()
    drag.current = {
      id,
      pointer: e.pointerId,
      grabX: e.clientX - r.left,
      grabY: e.clientY - r.top,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastT: e.timeStamp,
      live: false,
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    if (!d.live) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 4) return
      d.live = true
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // A synthetic pointer (a scripted demo) has nothing to capture.
      }
      origin.current = order
      lift(d.id)
      setHeld(d.id)
    }
    d.startX = e.clientX
    d.startY = e.clientY
    const vx = (e.clientX - d.lastX) / Math.max(8, e.timeStamp - d.lastT)
    d.lastX = e.clientX
    d.lastT = e.timeStamp
    springs.current?.r.set(clamp(vx * 5, -7, 7))
    follow()
    // The slot under the pointer, by the other chips' resting boxes.
    const list = listRef.current
    if (!list) return
    const box = list.getBoundingClientRect()
    const px = e.clientX - box.left
    const py = e.clientY - box.top
    const from = order.indexOf(d.id)
    for (let i = 0; i < order.length; i++) {
      const id = order[i] as string
      if (id === d.id) continue
      const el = nodes.current.get(id)
      if (!el) continue
      const inside =
        px >= el.offsetLeft - 3 &&
        px <= el.offsetLeft + el.offsetWidth + 3 &&
        py >= el.offsetTop - 3 &&
        py <= el.offsetTop + el.offsetHeight + 3
      if (inside && i !== from) {
        reorder(move(order, from, i))
        break
      }
    }
  }

  const drop = (commit: boolean) => {
    const d = drag.current
    drag.current = null
    setHeld(null)
    const s = springs.current
    if (s && d) {
      s.r.set(0)
      s.x.set(0)
      s.y.set(0)
    }
    if (!commit && origin.current) reorder(origin.current)
    const final = commit ? order : origin.current
    origin.current = null
    if (commit && final && final.join() !== chips.map((c) => c.id).join()) onReorder(final)
  }

  const onPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    if (!d.live) {
      drag.current = null
      return
    }
    drop(e.type === "pointerup")
  }

  const onKeyDown = (id: string) => (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const i = order.indexOf(id)
    const name = byId.get(id)?.label ?? id
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault()
      if (held === id) {
        setHeld(null)
        origin.current = null
        setAnnounce(`${name} dropped at position ${i + 1} of ${order.length}`)
        if (order.join() !== chips.map((c) => c.id).join()) onReorder(order)
      } else {
        origin.current = order
        setHeld(id)
        setAnnounce(`${name} picked up. Arrow keys to move, Space to drop, Escape to cancel.`)
      }
    } else if (
      held === id &&
      (e.key === "ArrowLeft" ||
        e.key === "ArrowRight" ||
        e.key === "ArrowUp" ||
        e.key === "ArrowDown")
    ) {
      e.preventDefault()
      const to = clamp(
        i + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1),
        0,
        order.length - 1,
      )
      if (to === i) return
      reorder(move(order, i, to))
      setAnnounce(`${name}, position ${to + 1} of ${order.length}`)
      requestAnimationFrame(() => nodes.current.get(id)?.querySelector("button")?.focus())
    } else if (held === id && e.key === "Escape") {
      e.preventDefault()
      setHeld(null)
      if (origin.current) reorder(origin.current)
      origin.current = null
      setAnnounce(`${name} put back`)
    }
  }

  return (
    <>
      <ul
        ref={listRef}
        data-slot="chip-reorder"
        aria-label={label}
        className={cn("relative flex flex-wrap gap-1.5", className)}
        {...props}
      >
        {order.map((id, i) => {
          const chip = byId.get(id)
          if (!chip) return null
          const kind = chip.kind ?? "file"
          const up = held === id
          return (
            <li
              key={id}
              ref={(el) => {
                if (el) nodes.current.set(id, el)
                else nodes.current.delete(id)
              }}
              className={cn("relative", up && "z-10")}
            >
              <button
                type="button"
                aria-roledescription="sortable chip"
                aria-label={`${chip.label}, position ${i + 1} of ${order.length}`}
                aria-pressed={up}
                onPointerDown={onPointerDown(id)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onKeyDown={onKeyDown(id)}
                className={cn(
                  "chatcn-focus border-chatcn-border bg-chatcn-card text-chatcn-fg chatcn-text-12 rounded-chatcn-md relative flex h-8 cursor-grab touch-none items-center gap-1 border ps-1.5 pe-2.5 font-medium whitespace-nowrap select-none [transition:box-shadow_200ms,border-color_200ms,scale_200ms_var(--chatcn-ease-out)]",
                  up
                    ? "shadow-chatcn-lg border-chatcn-border-strong scale-[1.04] cursor-grabbing"
                    : "hover:border-chatcn-border-hover",
                )}
              >
                <span
                  className={cn(
                    "grid size-5 shrink-0 place-items-center [&_svg]:size-3.5",
                    TONE[kind],
                  )}
                >
                  <Glyph kind={kind} />
                </span>
                {chip.label}
              </button>
            </li>
          )
        })}
      </ul>
      <span className="sr-only" role="status" aria-live="assertive">
        {announce}
      </span>
    </>
  )
}

export type { ChipKind, ChipReorderProps, ReorderChip }
export { ChipReorder }
