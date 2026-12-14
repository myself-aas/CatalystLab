"use client"

import * as React from "react"
import { SPRINGS, useReducedMotion, useSpring } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

type ToolToggleGlyph = "search" | "image" | "code"

interface ToolToggleProps
  extends Omit<React.ComponentProps<"button">, "onChange" | "children" | "defaultValue"> {
  /** The tool's name, shown while it is on and read by screen readers always. */
  label: string
  /** A built in glyph that acts out the tool when it turns on. */
  glyph?: ToolToggleGlyph
  /** Your own icon instead of a glyph. It turns a quarter as the tool switches on. */
  icon?: React.ReactNode
  pressed?: boolean
  defaultPressed?: boolean
  onPressedChange?: (pressed: boolean) => void
}

/**
 * A composer tool switch (web search, image generation, code) that answers with the tool's own
 * gesture. Off, it is a quiet icon button. On, it opens into the tool's own colour with its name
 * (search blue, image purple, code teal), and the glyph acts once: the globe turns on its axis, the image's sun rises over the hills, the
 * code brackets spread to make room. Turning it off folds the name away the same way.
 */
function ToolToggle({
  label,
  glyph = "search",
  icon,
  pressed: pressedProp,
  defaultPressed = false,
  onPressedChange,
  onClick,
  className,
  disabled,
  ...props
}: ToolToggleProps) {
  const [inner, setInner] = React.useState(defaultPressed)
  const pressed = pressedProp ?? inner
  const tint = TINT[icon ? "custom" : glyph]
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      disabled={disabled}
      data-slot="tool-toggle"
      data-pressed={pressed ? "" : undefined}
      onClick={(event) => {
        onClick?.(event)
        if (event.defaultPrevented) return
        if (pressedProp === undefined) setInner(!pressed)
        onPressedChange?.(!pressed)
      }}
      className={cn(
        "chatcn-focus chatcn-text-13 group/tool rounded-chatcn-md relative inline-flex h-8 items-center font-medium select-none",
        "ease-chatcn-out transition-[background-color,border-color,color,scale] duration-200 active:scale-[0.96] active:duration-100",
        "after:absolute after:-inset-1.5 after:content-[''] pointer-fine:after:hidden",
        pressed ? tint : "text-chatcn-fg-muted hover:bg-chatcn-fill hover:text-chatcn-fg",
        "disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <span className="grid size-[1.875rem] shrink-0 place-items-center">
        {icon ? (
          <span
            aria-hidden="true"
            className={cn(
              "ease-chatcn-out grid size-4 place-items-center transition-[rotate] duration-300 motion-reduce:transition-none [&_svg]:size-4",
              pressed ? "rotate-90" : "rotate-0",
            )}
          >
            {icon}
          </span>
        ) : glyph === "image" ? (
          <ImageGlyph on={pressed} />
        ) : glyph === "code" ? (
          <CodeGlyph on={pressed} />
        ) : (
          <GlobeGlyph on={pressed} />
        )}
      </span>
      {/* The name opens on a grid track, so the chip grows from its real width. */}
      <span
        aria-hidden="true"
        className={cn(
          "ease-chatcn-out grid transition-[grid-template-columns,opacity] duration-200 motion-reduce:transition-none",
          pressed ? "grid-cols-[1fr] opacity-100" : "grid-cols-[0fr] opacity-0",
        )}
      >
        <span className="overflow-hidden">
          <span className="block pe-3 whitespace-nowrap">{label}</span>
        </span>
      </span>
    </button>
  )
}

// Each tool wears its own colour when on, so a glance at the composer says which are live.
const TINT: Record<ToolToggleGlyph | "custom", string> = {
  search: "bg-chatcn-blue-bg text-chatcn-blue",
  image: "bg-chatcn-purple-bg text-chatcn-purple",
  code: "bg-chatcn-teal-bg text-[color-mix(in_oklab,var(--chatcn-teal)_94%,var(--chatcn-fg))]",
  custom: "bg-chatcn-fill-active text-chatcn-fg",
}

/** A globe whose meridians are ellipses; changing their widths in step reads as a turn. */
function GlobeGlyph({ on }: { on: boolean }) {
  const reduced = useReducedMotion()
  const a = React.useRef<SVGEllipseElement>(null)
  const b = React.useRef<SVGEllipseElement>(null)
  const turn = useSpring(
    0,
    (deg) => {
      const r = (deg * Math.PI) / 180
      // Two meridians a quarter turn apart; the one facing away is drawn fainter.
      a.current?.setAttribute("rx", String(Math.abs(Math.cos(r)) * 9))
      b.current?.setAttribute("rx", String(Math.abs(Math.sin(r)) * 9))
    },
    SPRINGS.heavy,
  )
  const first = React.useRef(true)
  React.useEffect(() => {
    if (first.current) {
      first.current = false
      turn.jump(on ? 360 : 0)
      return
    }
    if (reduced) return
    // On spins forward a full turn; off rolls back half a turn, quieter.
    turn.set(turn.target() + (on ? 360 : -180))
  }, [on, reduced, turn])
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
    >
      <circle cx="12" cy="12" r="9" />
      <ellipse ref={a} cx="12" cy="12" rx="9" ry="9" />
      <ellipse ref={b} cx="12" cy="12" rx="0" ry="9" opacity={0.45} />
      <path d="M3.5 9H20.5M3.5 15H20.5" />
    </svg>
  )
}

/** A framed picture: when it turns on, the sun rises from behind the hills and settles. */
function ImageGlyph({ on }: { on: boolean }) {
  const sky = `tool-toggle-sky-${React.useId().replace(/:/g, "")}`
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <clipPath id={sky}>
          <path d="M3 3H21V14.5L16 10L9.5 16L3 12Z" />
        </clipPath>
      </defs>
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <g clipPath={`url(#${sky})`}>
        <circle
          cx="9"
          cy="8.5"
          r="2"
          className="ease-chatcn-out transition-[translate] duration-[400ms] motion-reduce:transition-none"
          style={{ translate: on ? "0 0" : "0 7px" }}
        />
      </g>
      <path d="M3.5 16.5L9.5 11L14 15M13 14L16 11L20.5 15" />
    </svg>
  )
}

/** Angle brackets that spread apart on, and a slash that drops in between them. */
function CodeGlyph({ on }: { on: boolean }) {
  const move =
    "ease-chatcn-out transition-[translate,opacity,scale] duration-300 motion-reduce:transition-none"
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 7L3 12L8 17" className={move} style={{ translate: on ? "-0.5px 0" : "2px 0" }} />
      <path
        d="M16 7L21 12L16 17"
        className={move}
        style={{ translate: on ? "0.5px 0" : "-2px 0" }}
      />
      <path
        d="M13.5 6L10.5 18"
        className={move}
        style={{
          opacity: on ? 1 : 0,
          translate: on ? "0 0" : "0 -3px",
          transformOrigin: "12px 12px",
        }}
      />
    </svg>
  )
}

export type { ToolToggleGlyph, ToolToggleProps }
export { ToolToggle }
