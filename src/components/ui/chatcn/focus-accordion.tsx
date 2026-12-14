"use client"

import * as React from "react"
import { createFrameLoop, useFrameLoop, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface FocusAccordionItem {
  id: string
  question: string
  /** A string is split into sentences; an array is used as given, one piece per line. */
  answer: string | string[]
}

interface FocusAccordionProps
  extends Omit<React.ComponentProps<"div">, "children" | "title" | "defaultValue"> {
  items: FocusAccordionItem[]
  /** The open item, or null. */
  value?: string | null
  defaultValue?: string | null
  onValueChange?: (value: string | null) => void
  title?: React.ReactNode
}

const pieces = (a: string | string[]) =>
  Array.isArray(a) ? a : (a.match(/[^.!?]+[.!?]+["”’)]*\s*|[^.!?]+$/g) ?? [a]).map((s) => s.trim())

/**
 * An accordion where the answer comes into focus. Open a question and its panel opens on a spring
 * while the answer resolves a line at a time, each piece arriving out of a blur, and the other
 * questions recede so the one you asked stays in front. The plus turns into a minus with a small
 * overshoot. Close it and the lines blur away quickly as the panel settles shut.
 */
function FocusAccordion({
  items,
  value: valueProp,
  defaultValue = null,
  onValueChange,
  title,
  className,
  ...props
}: FocusAccordionProps) {
  const reduced = useReducedMotion()
  const loopRef = useFrameLoop()
  const [inner, setInner] = React.useState<string | null>(defaultValue)
  const open = valueProp !== undefined ? valueProp : inner
  const [run, setRun] = React.useState(0)
  const openRef = React.useRef(open)
  const panelRefs = React.useRef<(HTMLElement | null)[]>([])
  const innerRefs = React.useRef<(HTMLDivElement | null)[]>([])
  const baseId = React.useId()

  // Each change restarts the line animations.
  const was = React.useRef(open)
  React.useEffect(() => {
    openRef.current = open
    if (was.current !== open) setRun((n) => n + 1)
    was.current = open
  }, [open])

  const toggle = (id: string) => {
    const next = open === id ? null : id
    if (valueProp === undefined) setInner(next)
    onValueChange?.(next)
  }

  // Height springs: each panel chases its target and never jumps.
  React.useEffect(() => {
    const st = items.map((it, i) => ({
      h: it.id === openRef.current ? (innerRefs.current[i]?.offsetHeight ?? 0) : 0,
      v: 0,
    }))
    let last = performance.now()
    const tick = (now: number): boolean => {
      const dt = Math.min(1 / 30, (now - last) / 1000)
      last = now
      st.forEach((s, i) => {
        const opening = items[i]?.id === openRef.current
        const target = opening ? (innerRefs.current[i]?.offsetHeight ?? 0) : 0
        if (reduced) {
          s.h = target
          s.v = 0
        } else {
          const [k, c] = opening ? [230, 24] : [320, 34]
          for (let n = 0; n < 4; n++) {
            const h = dt / 4
            s.v += (-k * (s.h - target) - c * s.v) * h
            s.h += s.v * h
          }
          if (Math.abs(s.h - target) < 0.05 && Math.abs(s.v) < 0.05) {
            s.h = target
            s.v = 0
          }
        }
        const el = panelRefs.current[i]
        if (el) el.style.height = `${Math.max(0, s.h).toFixed(2)}px`
      })
      return st.some((s, i) => {
        const to = items[i]?.id === openRef.current ? (innerRefs.current[i]?.offsetHeight ?? 0) : 0
        return s.v !== 0 || s.h !== to
      })
    }
    const el = panelRefs.current[0]
    const loop = el ? createFrameLoop(el, tick) : null
    loopRef.current = loop
    return () => loop?.stop()
  }, [items, reduced])

  return (
    <div
      data-slot="focus-accordion"
      data-focusing={open ? "" : undefined}
      className={cn(
        "group/acc bg-chatcn-card border-chatcn-border rounded-chatcn-xl shadow-chatcn-md w-full max-w-[420px] border pb-2",
        className,
      )}
      {...props}
    >
      <style>
        {
          "@keyframes focus-accordion-in{from{opacity:0;filter:blur(6px);transform:translateY(4px)}}@keyframes focus-accordion-out{to{opacity:0;filter:blur(3px)}}"
        }
      </style>
      {title ? (
        <div className="text-chatcn-fg chatcn-text-15 flex h-[58px] items-center gap-2 px-6 font-semibold">
          {title}
          <span className="bg-chatcn-fill text-chatcn-fg-muted chatcn-text-12 rounded-full px-2 leading-5 font-medium tabular-nums">
            {items.length}
          </span>
        </div>
      ) : null}
      {items.map((it, i) => {
        const isOpen = open === it.id
        const lines = pieces(it.answer)
        const anim = run > 0 && !reduced ? (isOpen ? "in" : "out") : ""
        return (
          <div
            key={it.id}
            className="before:bg-chatcn-border relative mx-2 before:absolute before:inset-x-4 before:top-0 before:h-px before:content-['']"
          >
            <button
              type="button"
              id={`${baseId}-q-${i}`}
              aria-expanded={isOpen}
              aria-controls={`${baseId}-a-${i}`}
              onClick={() => toggle(it.id)}
              className="hover:bg-chatcn-fill rounded-chatcn-lg focus-visible:shadow-chatcn-input-focus group/q relative flex h-[54px] w-full items-center justify-between gap-4 px-4 text-start transition-[background-color,transform] duration-150 outline-none active:scale-[0.985]"
            >
              <span
                className={cn(
                  "text-chatcn-fg chatcn-text-15 font-medium tracking-tight transition-opacity duration-[450ms] ease-[var(--chatcn-ease-out)]",
                  !isOpen &&
                    "group-data-[focusing]/acc:opacity-65 group-data-[focusing]/acc:group-hover/q:opacity-85",
                )}
              >
                {it.question}
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-6 shrink-0 place-items-center rounded-full transition-[background-color,color,box-shadow] duration-300",
                  isOpen
                    ? "bg-chatcn-fg text-chatcn-bg"
                    : "text-chatcn-fg-muted shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)]",
                )}
              >
                <svg
                  aria-hidden="true"
                  width="14"
                  height="14"
                  viewBox="0 0 14 14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                >
                  {[0, 90].map((base) => (
                    <path
                      key={base}
                      d="M2 7h10"
                      style={{
                        transformBox: "fill-box",
                        transformOrigin: "50% 50%",
                        // Both strokes end level: the bar turns half a turn, the upright a quarter.
                        transform: `rotate(${isOpen ? 180 : base}deg)`,
                        transition: "transform 620ms cubic-bezier(0.34, 1.4, 0.64, 1)",
                      }}
                    />
                  ))}
                </svg>
              </span>
            </button>
            <section
              ref={(el) => {
                panelRefs.current[i] = el
              }}
              id={`${baseId}-a-${i}`}
              aria-labelledby={`${baseId}-q-${i}`}
              inert={!isOpen}
              className="overflow-hidden"
              style={{ height: 0 }}
            >
              <div
                ref={(el) => {
                  innerRefs.current[i] = el
                }}
                key={`${it.id}-${isOpen ? run : "c"}`}
                className={cn(
                  "text-chatcn-fg-muted chatcn-text-14 px-4 pb-[18px] leading-[22px]",
                  Array.isArray(it.answer) && "flex flex-col",
                )}
              >
                {lines.map((line, k) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one answer, in order
                    key={k}
                    className={Array.isArray(it.answer) ? "block" : "inline"}
                    style={
                      anim === "in"
                        ? {
                            animation: `focus-accordion-in 800ms var(--chatcn-ease-out) ${k * 120 + 80}ms both`,
                          }
                        : anim === "out"
                          ? {
                              animation: `focus-accordion-out 240ms cubic-bezier(0.4,0,1,1) ${(lines.length - 1 - k) * 30}ms both`,
                            }
                          : undefined
                    }
                  >
                    {line}
                    {Array.isArray(it.answer) || k === lines.length - 1 ? "" : " "}
                  </span>
                ))}
              </div>
            </section>
          </div>
        )
      })}
    </div>
  )
}

export type { FocusAccordionItem, FocusAccordionProps }
export { FocusAccordion }
