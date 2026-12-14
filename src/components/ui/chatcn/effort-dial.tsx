"use client"

import * as React from "react"
import { buzz, clamp, SPRINGS, useReducedMotion, useSpring } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface EffortDialOption {
  value: string
  label: string
  /** Read after the label, for example "Thinks longest, for hard problems". */
  description?: string
}

interface EffortDialProps extends Omit<React.ComponentProps<"div">, "onChange" | "defaultValue"> {
  options?: EffortDialOption[]
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  /** Shown above the value. Default "Effort". */
  label?: string
  disabled?: boolean
}

const defaultOptions: EffortDialOption[] = [
  { value: "low", label: "Low", description: "Fastest answers" },
  { value: "medium", label: "Medium", description: "Balanced" },
  { value: "high", label: "High", description: "Thinks longer, for hard problems" },
  { value: "max", label: "Max", description: "Thinks longest, uses the most tokens" },
]

// The knob turns through 270 degrees: 7:30 to 4:30 on a clock face, like the hardware it borrows from.
const SWEEP = 270
const START = -SWEEP / 2
const KNOB = 34
const RING = 58
// The value arc runs between the knob and the detent ticks.
const TRACK = 23
const CIRC = 2 * Math.PI * TRACK
const SWEEP_LEN = (CIRC * SWEEP) / 360

// The arc warms as effort rises: quick and cool at the low end, slow and hot at the top.
const RAMP = [
  "stroke-chatcn-teal",
  "stroke-chatcn-blue",
  "stroke-chatcn-purple",
  "stroke-chatcn-amber",
]

/**
 * Reasoning effort as a knob. Turn it and it follows your pointer around its axis; let go and it
 * settles into the nearest detent with a critically damped spring, and the value under it rolls
 * like a drum to the new word. Ticks around the knob light up to where it points. Arrow keys,
 * Home and End step it without motion. Clicking a tick jumps there.
 */
function EffortDial({
  options = defaultOptions,
  value: valueProp,
  defaultValue,
  onValueChange,
  label = "Effort",
  disabled = false,
  className,
  ...props
}: EffortDialProps) {
  const reduced = useReducedMotion()
  const [inner, setInner] = React.useState(defaultValue ?? options[1]?.value ?? options[0]?.value)
  const value = valueProp ?? inner
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  )
  const step = options.length > 1 ? SWEEP / (options.length - 1) : 0
  const angleOf = (i: number) => START + i * step

  const knobRef = React.useRef<HTMLDivElement>(null)
  const drumRef = React.useRef<HTMLDivElement>(null)
  const arcRef = React.useRef<SVGCircleElement>(null)
  const [hot, setHot] = React.useState(index)

  const paint = React.useCallback(
    (angle: number) => {
      knobRef.current?.style.setProperty("rotate", `${angle}deg`)
      // The lit arc follows the knob every frame, between detents too.
      const lit = Math.max(0.001, ((angle - START) / SWEEP) * SWEEP_LEN)
      arcRef.current?.setAttribute("stroke-dasharray", `${lit} ${CIRC}`)
      const pos = step ? (angle - START) / step : 0
      drumRef.current?.style.setProperty("translate", `0 ${-pos * 24}px`)
      const near = Math.round(clamp(pos, 0, options.length - 1))
      setHot((h) => (h === near ? h : near))
    },
    [step, options.length],
  )
  const spring = useSpring(angleOf(index), paint, SPRINGS.snappy)
  const dragging = React.useRef(false)

  // Follow the value when it changes from outside (or from a key), unless a hand is on the knob.
  React.useEffect(() => {
    if (dragging.current) return
    if (reduced) spring.jump(angleOf(index))
    else spring.set(angleOf(index))
  }, [index, reduced, spring, step])

  React.useLayoutEffect(() => {
    paint(spring.get())
  }, [paint, spring])

  const commit = (i: number) => {
    const next = options[clamp(i, 0, options.length - 1)]
    if (!next || next.value === value) return
    if (valueProp === undefined) setInner(next.value)
    onValueChange?.(next.value)
    buzz(4)
  }

  const pointerAngle = (event: React.PointerEvent) => {
    const rect = knobRef.current?.getBoundingClientRect()
    if (!rect) return 0
    const dx = event.clientX - (rect.left + rect.width / 2)
    const dy = event.clientY - (rect.top + rect.height / 2)
    // 0 degrees points up, positive turns clockwise.
    const deg = (Math.atan2(dx, -dy) * 180) / Math.PI
    // The dead zone at the bottom holds the end you came from, so the knob never flips across it.
    if (Math.abs(deg) > -START) return spring.target() >= 0 ? -START : START
    return deg
  }

  const current = options[index]
  return (
    <div
      data-slot="effort-dial"
      data-disabled={disabled ? "" : undefined}
      className={cn(
        "inline-flex items-center gap-3 select-none data-[disabled]:opacity-50",
        className,
      )}
      {...props}
    >
      <div
        className="relative grid shrink-0 place-items-center"
        style={{ width: RING, height: RING }}
      >
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${RING} ${RING}`}
          className="absolute inset-0 overflow-visible"
          width={RING}
          height={RING}
        >
          <g transform={`rotate(${START - 90} ${RING / 2} ${RING / 2})`} fill="none">
            <circle
              cx={RING / 2}
              cy={RING / 2}
              r={TRACK}
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeDasharray={`${SWEEP_LEN} ${CIRC}`}
              className="stroke-chatcn-fill-active"
            />
            <circle
              ref={arcRef}
              cx={RING / 2}
              cy={RING / 2}
              r={TRACK}
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeDasharray={`0.001 ${CIRC}`}
              className={cn(
                "transition-[stroke] duration-300",
                RAMP[Math.round((index / Math.max(1, options.length - 1)) * (RAMP.length - 1))],
              )}
            />
          </g>
          {options.map((o, i) => {
            const a = ((angleOf(i) - 90) * Math.PI) / 180
            const c = RING / 2
            return (
              <line
                key={o.value}
                x1={c + Math.cos(a) * (TRACK + 3)}
                y1={c + Math.sin(a) * (TRACK + 3)}
                x2={c + Math.cos(a) * (TRACK + 5.5)}
                y2={c + Math.sin(a) * (TRACK + 5.5)}
                strokeWidth={1.5}
                strokeLinecap="round"
                className={cn(
                  "transition-[stroke] duration-150",
                  i === hot ? "stroke-chatcn-fg" : "stroke-chatcn-border-strong",
                )}
              />
            )
          })}
        </svg>
        {/* Invisible hit areas on each tick: click to jump. */}
        {options.map((o, i) => {
          const a = ((angleOf(i) - 90) * Math.PI) / 180
          const c = RING / 2
          const r = RING / 2 - 2
          return (
            <button
              key={o.value}
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              disabled={disabled}
              onClick={() => commit(i)}
              className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{ left: c + Math.cos(a) * r, top: c + Math.sin(a) * r }}
            />
          )
        })}
        <div
          ref={knobRef}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={options.length - 1}
          aria-valuenow={index}
          aria-valuetext={
            current
              ? `${current.label}${current.description ? `, ${current.description}` : ""}`
              : ""
          }
          aria-disabled={disabled || undefined}
          onKeyDown={(event) => {
            if (disabled) return
            const map: Record<string, number> = {
              ArrowRight: index + 1,
              ArrowUp: index + 1,
              ArrowLeft: index - 1,
              ArrowDown: index - 1,
              Home: 0,
              End: options.length - 1,
            }
            const next = map[event.key]
            if (next === undefined) return
            event.preventDefault()
            commit(next)
            // Keys move it at once: nothing a keyboard triggers animates.
            spring.jump(angleOf(clamp(next, 0, options.length - 1)))
          }}
          onPointerDown={(event) => {
            if (disabled || event.button !== 0) return
            try {
              event.currentTarget.setPointerCapture(event.pointerId)
            } catch {
              // A scripted pointer (a demo playing itself) has nothing to capture.
            }
            dragging.current = true
            spring.set(pointerAngle(event))
          }}
          onPointerMove={(event) => {
            if (!dragging.current) return
            const angle = pointerAngle(event)
            spring.set(angle)
            commit(Math.round((angle - START) / (step || 1)))
          }}
          onPointerUp={(event) => {
            if (!dragging.current) return
            dragging.current = false
            const i = Math.round((pointerAngle(event) - START) / (step || 1))
            commit(i)
            spring.set(angleOf(clamp(i, 0, options.length - 1)))
          }}
          onPointerCancel={() => {
            dragging.current = false
            spring.set(angleOf(index))
          }}
          className={cn(
            "chatcn-focus bg-chatcn-card relative cursor-grab touch-none rounded-full active:cursor-grabbing",
            "ring-chatcn-border-strong shadow-chatcn-sm ring-1",
            disabled && "cursor-default",
          )}
          style={{ width: KNOB, height: KNOB }}
        >
          {/* Grip ring with fine knurling, a recessed cap, and the pointer line across the grip. */}
          <svg aria-hidden="true" viewBox="0 0 34 34" className="absolute inset-0">
            {Array.from({ length: 28 }, (_, i) => {
              const a = (i / 28) * Math.PI * 2
              return (
                <line
                  key={i}
                  x1={17 + Math.cos(a) * 12.5}
                  y1={17 + Math.sin(a) * 12.5}
                  x2={17 + Math.cos(a) * 15}
                  y2={17 + Math.sin(a) * 15}
                  className="stroke-chatcn-border-strong"
                  strokeWidth={0.75}
                />
              )
            })}
            <circle
              cx="17"
              cy="17"
              r="10.5"
              className="fill-chatcn-bg-subtle stroke-chatcn-border"
              strokeWidth={1}
            />
            <line
              x1="17"
              y1="2.5"
              x2="17"
              y2="9"
              strokeWidth={2}
              strokeLinecap="round"
              className="stroke-chatcn-fg"
            />
          </svg>
        </div>
      </div>
      <div className="flex min-w-0 flex-col">
        <span className="text-chatcn-fg-subtle chatcn-text-12">{label}</span>
        {/* A drum of every level, rolled to the knob's angle: the word turns with the knob. */}
        <div
          aria-hidden="true"
          className="chatcn-text-14 text-chatcn-fg relative h-6 overflow-hidden [mask-image:linear-gradient(transparent,black_16%,black_84%,transparent)] font-medium"
        >
          <div ref={drumRef} className="flex flex-col">
            {options.map((o) => (
              <span key={o.value} className="block h-6 leading-6 whitespace-nowrap">
                {o.label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export type { EffortDialOption, EffortDialProps }
export { EffortDial }
