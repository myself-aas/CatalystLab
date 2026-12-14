"use client"

import * as React from "react"
import { clamp } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface NumberScrubProps extends Omit<React.ComponentProps<"div">, "children" | "onChange"> {
  label: string
  value: number
  onValueChange: (value: number) => void
  min: number
  max: number
  step?: number
  /** Values the scrub sticks to for a moment as you pass them, such as 0, 0.7 and 1. */
  detents?: number[]
  /** How the value reads. Default: as many decimals as `step` has. */
  format?: (value: number) => string
  /** Pixels of drag across the whole range. Default 240. */
  travel?: number
}

/**
 * A parameter you scrub like a designer's field. Press on the value and drag sideways: it follows
 * the hand, sticks briefly at the values that matter (the defaults a model ships with), and a
 * hairline under the field shows where it sits in the range. Hold Shift for fine moves. Double
 * click to type a number. Arrow keys step it; Shift steps ten times further.
 */
function NumberScrub({
  label,
  value,
  onValueChange,
  min,
  max,
  step = 0.01,
  detents = [],
  format,
  travel = 240,
  className,
  ...props
}: NumberScrubProps) {
  const decimals = Math.max(0, (String(step).split(".")[1] ?? "").length)
  const show = format ?? ((v: number) => v.toFixed(decimals))
  const [editing, setEditing] = React.useState(false)
  const [dragging, setDragging] = React.useState(false)
  const [stuck, setStuck] = React.useState<number | null>(null)
  const drag = React.useRef<{ x: number; from: number; raw: number } | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const id = React.useId()
  const share = (value - min) / (max - min || 1)

  const commit = (raw: number) => {
    const snapped = Math.round(raw / step) * step
    const v = Number(clamp(snapped, min, max).toFixed(decimals))
    if (v !== value) onValueChange(v)
  }

  React.useEffect(() => {
    if (editing) inputRef.current?.select()
  }, [editing])

  return (
    <div
      data-slot="number-scrub"
      data-dragging={dragging ? "" : undefined}
      className={cn("group/scrub flex flex-col gap-1.5", className)}
      {...props}
    >
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-chatcn-fg-muted chatcn-text-13">
          {label}
        </label>
        {editing ? (
          <input
            ref={inputRef}
            id={id}
            defaultValue={show(value)}
            inputMode="decimal"
            onBlur={(e) => {
              const n = Number.parseFloat(e.currentTarget.value)
              if (Number.isFinite(n)) commit(n)
              setEditing(false)
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur()
              if (e.key === "Escape") setEditing(false)
            }}
            className="text-chatcn-fg chatcn-text-14 border-chatcn-border-strong rounded-chatcn-xs w-20 border bg-transparent px-1 text-end font-medium tabular-nums outline-none"
          />
        ) : (
          <div
            id={id}
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-valuemin={min}
            aria-valuemax={max}
            aria-valuenow={value}
            aria-valuetext={show(value)}
            onDoubleClick={() => setEditing(true)}
            onKeyDown={(e) => {
              const big = e.shiftKey ? 10 : 1
              if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                e.preventDefault()
                commit(value + step * big)
              } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                e.preventDefault()
                commit(value - step * big)
              } else if (e.key === "Home") commit(min)
              else if (e.key === "End") commit(max)
              else if (e.key === "Enter") setEditing(true)
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = { x: e.clientX, from: value, raw: value }
              setDragging(true)
            }}
            onPointerMove={(e) => {
              const d = drag.current
              if (!d) return
              const dir = getComputedStyle(e.currentTarget).direction === "rtl" ? -1 : 1
              const fine = e.shiftKey ? 0.1 : 1
              const raw = d.from + ((e.clientX - d.x) * dir * (max - min) * fine) / travel
              d.raw = raw
              // Magnetic stops: inside a small window the value holds at the detent.
              const zone = (max - min) * 0.02
              const near = detents.find((t) => Math.abs(raw - t) < zone)
              setStuck(near ?? null)
              commit(near ?? raw)
            }}
            onPointerUp={() => {
              drag.current = null
              setDragging(false)
              setStuck(null)
            }}
            onPointerCancel={() => {
              drag.current = null
              setDragging(false)
              setStuck(null)
            }}
            className={cn(
              "chatcn-focus text-chatcn-fg chatcn-text-14 rounded-chatcn-xs cursor-ew-resize touch-none px-1 font-medium tabular-nums select-none",
              "hover:bg-chatcn-fill transition-colors duration-150",
              dragging && "bg-chatcn-fill",
            )}
          >
            {show(value)}
          </div>
        )}
      </div>
      <div className="bg-chatcn-fill relative h-0.5 rounded-full" aria-hidden="true">
        {detents.map((t) => (
          <span
            key={t}
            className={cn(
              "absolute top-1/2 h-2 w-px -translate-y-1/2 transition-colors duration-150",
              stuck === t ? "bg-chatcn-fg" : "bg-chatcn-border-strong",
            )}
            style={{ insetInlineStart: `${((t - min) / (max - min || 1)) * 100}%` }}
          />
        ))}
        <span
          className={cn(
            "bg-chatcn-fg-muted absolute inset-y-0 start-0 rounded-full",
            dragging ? "transition-none" : "ease-chatcn-out transition-[width] duration-150",
          )}
          style={{ width: `${share * 100}%` }}
        />
        <span
          className={cn(
            "bg-chatcn-fg absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full rtl:translate-x-1/2",
            "transition-[scale] duration-150",
            dragging ? "scale-125" : "scale-100 opacity-0 group-hover/scrub:opacity-100",
          )}
          style={{ insetInlineStart: `${share * 100}%` }}
        />
      </div>
    </div>
  )
}

export type { NumberScrubProps }
export { NumberScrub }
