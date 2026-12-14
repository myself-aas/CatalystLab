"use client"

import * as React from "react"
import { MICRO_EASE, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface AttachBloomItem {
  id: string
  label: string
  icon?: React.ReactNode
  /** A short hint on the right, such as a shortcut or a limit. */
  hint?: string
  onSelect?: () => void
  disabled?: boolean
}

interface AttachBloomProps extends Omit<React.ComponentProps<"div">, "children"> {
  items: AttachBloomItem[]
  /** Accessible name of the trigger. Default "Add files and more". */
  label?: string
  /** Which side the menu opens toward. Default `top`, for a composer at the bottom. */
  side?: "top" | "bottom"
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

const ROW = 40

/**
 * The composer's plus, opening like a flower. The plus turns a quarter into a cross, and the
 * menu blooms out of the button itself: its surface grows as a circle centred on the plus until it
 * covers the menu, and the options rise into it one after another. Closing runs the bloom back
 * into the button, faster. Arrow keys move, Enter picks, Escape and Tab close and give focus back.
 */
function AttachBloom({
  items,
  label = "Add files and more",
  side = "top",
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className,
  ...props
}: AttachBloomProps) {
  const reduced = useReducedMotion()
  const [inner, setInner] = React.useState(defaultOpen)
  const open = openProp ?? inner
  const [shown, setShown] = React.useState(open)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const panelRef = React.useRef<HTMLDivElement>(null)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const itemRefs = React.useRef<(HTMLButtonElement | null)[]>([])
  const id = React.useId()

  const setOpen = React.useCallback(
    (next: boolean) => {
      if (openProp === undefined) setInner(next)
      onOpenChange?.(next)
    },
    [openProp, onOpenChange],
  )

  // Mount on open, play the bloom; on close play it back, then unmount.
  React.useEffect(() => {
    if (open) setShown(true)
  }, [open])

  React.useLayoutEffect(() => {
    const panel = panelRef.current
    const trigger = triggerRef.current
    if (!panel || !trigger || !shown) return
    const p = panel.getBoundingClientRect()
    const t = trigger.getBoundingClientRect()
    const cx = t.left + t.width / 2 - p.left
    const cy = t.top + t.height / 2 - p.top
    const far = Math.hypot(Math.max(cx, p.width - cx), Math.max(cy, p.height - cy))
    const closed = `circle(${t.width / 2}px at ${cx}px ${cy}px)`
    const opened = `circle(${far + 2}px at ${cx}px ${cy}px)`
    if (open) {
      if (reduced) {
        panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 })
      } else {
        // The start goes inline too, so the panel never paints once fully open before the bloom.
        panel.style.clipPath = closed
        panel
          .animate([{ clipPath: closed }, { clipPath: opened }], {
            duration: 300,
            easing: MICRO_EASE.out,
          })
          .finished.then(() => {
            panel.style.clipPath = ""
          })
          .catch(() => {})
        itemRefs.current.forEach((el, i) => {
          el?.animate(
            [
              {
                opacity: 0,
                transform: `translateY(${side === "top" ? 8 : -8}px)`,
                filter: "blur(2px)",
              },
              { opacity: 1, transform: "none", filter: "blur(0)" },
            ],
            {
              duration: 260,
              delay: 40 + (side === "top" ? items.length - 1 - i : i) * 35,
              easing: MICRO_EASE.out,
              fill: "backwards",
            },
          )
        })
      }
      return
    }
    const anim = panel.animate(
      reduced ? [{ opacity: 1 }, { opacity: 0 }] : [{ clipPath: opened }, { clipPath: closed }],
      { duration: reduced ? 100 : 200, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" },
    )
    anim.finished.then(() => setShown(false)).catch(() => {})
    return () => anim.cancel()
  }, [open, shown, reduced, side, items.length])

  // Focus moves into the menu only when the person opened it here (opening from code, a tour or
  // a demo never steals focus). Pressing outside closes it.
  const userOpened = React.useRef(false)
  React.useEffect(() => {
    if (!open) return
    if (userOpened.current) {
      userOpened.current = false
      const first = itemRefs.current.findIndex((el) => el && !el.disabled)
      requestAnimationFrame(() => itemRefs.current[side === "top" ? lastEnabled() : first]?.focus())
    }
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("pointerdown", onDown)
    return () => document.removeEventListener("pointerdown", onDown)
  }, [open])

  function lastEnabled() {
    for (let i = itemRefs.current.length - 1; i >= 0; i--) {
      if (itemRefs.current[i] && !itemRefs.current[i]?.disabled) return i
    }
    return 0
  }

  const move = (from: number, dir: number) => {
    const n = items.length
    for (let k = 1; k <= n; k++) {
      const i = (from + dir * k + n) % n
      const el = itemRefs.current[i]
      if (el && !el.disabled) {
        el.focus()
        return
      }
    }
  }

  return (
    <div
      ref={rootRef}
      data-slot="attach-bloom"
      data-open={open ? "" : undefined}
      className={cn("relative inline-flex", className)}
      {...props}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={shown ? id : undefined}
        onClick={() => {
          userOpened.current = !open
          setOpen(!open)
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault()
            userOpened.current = true
            setOpen(true)
          }
        }}
        className={cn(
          "chatcn-focus border-chatcn-border text-chatcn-fg-muted relative z-10 grid size-8 place-items-center rounded-full border",
          "ease-chatcn-out hover:bg-chatcn-fill hover:text-chatcn-fg transition-[background-color,color,border-color] duration-150",
          open && "text-chatcn-fg border-transparent",
          "after:absolute after:-inset-1.5 after:content-[''] pointer-fine:after:hidden",
        )}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className={cn(
            "ease-chatcn-out size-4 transition-[rotate] duration-300 motion-reduce:transition-none",
            open ? "rotate-45" : "rotate-0",
          )}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
        >
          <path d="M12 5V19M5 12H19" />
        </svg>
      </button>
      {shown ? (
        <div
          ref={panelRef}
          id={id}
          role="menu"
          aria-label={label}
          onKeyDown={(e) => {
            const i = itemRefs.current.indexOf(document.activeElement as HTMLButtonElement)
            if (e.key === "ArrowDown") {
              e.preventDefault()
              move(i, 1)
            } else if (e.key === "ArrowUp") {
              e.preventDefault()
              move(i, -1)
            } else if (e.key === "Home") {
              e.preventDefault()
              move(-1, 1)
            } else if (e.key === "End") {
              e.preventDefault()
              move(items.length, -1)
            } else if (e.key === "Escape") {
              e.preventDefault()
              setOpen(false)
              triggerRef.current?.focus()
            } else if (e.key === "Tab") {
              setOpen(false)
            }
          }}
          className={cn(
            "bg-chatcn-card border-chatcn-border shadow-chatcn-lg rounded-chatcn-xl absolute start-0 z-0 flex w-60 flex-col border p-1",
            side === "top" ? "bottom-0 pb-10" : "top-0 pt-10",
          )}
          style={{ marginInlineStart: -5, marginBlock: -5 }}
        >
          {items.map((item, i) => (
            <button
              key={item.id}
              ref={(el) => {
                itemRefs.current[i] = el
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={item.disabled}
              onClick={() => {
                item.onSelect?.()
                setOpen(false)
                triggerRef.current?.focus()
              }}
              className={cn(
                "rounded-chatcn-md chatcn-text-14 text-chatcn-fg flex items-center gap-2.5 px-2.5 text-start",
                "hover:bg-chatcn-fill focus-visible:bg-chatcn-fill transition-colors duration-150 outline-none disabled:opacity-45 forced-colors:focus-visible:outline-2",
              )}
              style={{ minHeight: ROW }}
            >
              {item.icon ? (
                <span className="text-chatcn-fg-muted grid size-4 shrink-0 place-items-center [&_svg]:size-4">
                  {item.icon}
                </span>
              ) : null}
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.hint ? (
                <span className="text-chatcn-fg-subtle chatcn-text-12 shrink-0 tabular-nums">
                  {item.hint}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export type { AttachBloomItem, AttachBloomProps }
export { AttachBloom }
