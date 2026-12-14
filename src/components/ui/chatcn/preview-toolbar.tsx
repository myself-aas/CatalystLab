"use client"

import * as React from "react"
import { Kbd } from "@/components/ui/chatcn/kbd"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { MessageSquareIcon, MousePointer2Icon, PenLineIcon, TypeIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type PreviewTool = "select" | "edit" | "draw" | "comment"

interface PreviewToolbarProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** Active tool, or null to interact with the preview normally. Controlled. */
  tool?: PreviewTool | null
  defaultTool?: PreviewTool | null
  onToolChange?: (tool: PreviewTool | null) => void
  /** Which tools to show, in order. Default all four. */
  tools?: PreviewTool[]
  /** Single-key shortcuts (S, T, D, C, Esc) anywhere on the page outside text fields. Default true. */
  shortcuts?: boolean
  /** Where it floats inside its positioned parent. `none` leaves placement to you. Default `bottom`. */
  position?: "bottom" | "top" | "none"
  /** Hint shown next to the tools while one is active. Pass null to hide it. */
  hint?: React.ReactNode
  /** Extra actions after a divider, for example undo or hide. */
  children?: React.ReactNode
}

interface PreviewSelectionRect {
  x: number
  y: number
  width: number
  height: number
}

interface PreviewSelectionProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** Box in px, relative to the positioned parent that holds the preview. */
  rect: PreviewSelectionRect
  /** Chip text, for example the tag or component name. Size is appended. */
  label?: React.ReactNode
  /** `hover` is a light outline that follows the pointer, `selected` adds handles and the chip. */
  variant?: "hover" | "selected"
  /** Hide the width by height readout. */
  hideSize?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const TOOLS: Record<
  PreviewTool,
  { label: string; key: string; icon: React.ReactNode; hint: string }
> = {
  select: {
    label: "Select element",
    key: "S",
    icon: <MousePointer2Icon />,
    hint: "Click an element to select it",
  },
  edit: { label: "Edit text", key: "T", icon: <TypeIcon />, hint: "Click any text to edit it" },
  draw: { label: "Draw", key: "D", icon: <PenLineIcon />, hint: "Drag to sketch on the preview" },
  comment: {
    label: "Comment",
    key: "C",
    icon: <MessageSquareIcon />,
    hint: "Click to leave a comment",
  },
}

function isEditable(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  )
}

const ALL: PreviewTool[] = ["select", "edit", "draw", "comment"]

/* -------------------------------------------------------------------------------------------------
 * PreviewToolbar
 * -----------------------------------------------------------------------------------------------*/

function PreviewToolbar({
  tool: toolProp,
  defaultTool = null,
  onToolChange,
  tools = ALL,
  shortcuts = true,
  position = "bottom",
  hint,
  children,
  className,
  ...props
}: PreviewToolbarProps) {
  const [toolState, setToolState] = React.useState<PreviewTool | null>(defaultTool)
  const tool = toolProp !== undefined ? toolProp : toolState
  // Keyboard changes jump; pointer changes slide the indicator.
  const [instant, setInstant] = React.useState(false)

  const live = React.useRef({ tool, onToolChange, controlled: toolProp !== undefined })
  live.current = { tool, onToolChange, controlled: toolProp !== undefined }

  const setTool = React.useCallback((next: PreviewTool | null, viaKeyboard: boolean) => {
    setInstant(viaKeyboard)
    if (!live.current.controlled) setToolState(next)
    live.current.onToolChange?.(next)
  }, [])

  React.useEffect(() => {
    if (!shortcuts) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.isComposing
      )
        return
      if (isEditable(event.target)) return
      if (event.key === "Escape") {
        if (live.current.tool) setTool(null, true)
        return
      }
      const match = tools.find((t) => TOOLS[t].key.toLowerCase() === event.key.toLowerCase())
      if (!match) return
      event.preventDefault()
      setTool(live.current.tool === match ? null : match, true)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [shortcuts, tools, setTool])

  // Indicator geometry is read from the active button, so it works at any size and in RTL.
  const buttons = React.useRef(new Map<PreviewTool, HTMLButtonElement>())
  const [box, setBox] = React.useState<{ x: number; w: number } | null>(null)
  React.useLayoutEffect(() => {
    const el = tool ? buttons.current.get(tool) : undefined
    setBox(el ? { x: el.offsetLeft, w: el.offsetWidth } : null)
  }, [tool])

  // Roving focus across the tool buttons, per the toolbar pattern.
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"]
    if (!keys.includes(event.key)) return
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>("[data-toolbar-item]"),
    )
    const index = items.indexOf(document.activeElement as HTMLElement)
    if (index < 0) return
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
    const step = (event.key === "ArrowRight") !== rtl ? 1 : -1
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (index + step + items.length) % items.length
    event.preventDefault()
    items[next]?.focus()
  }

  const shownHint = hint === undefined ? (tool ? TOOLS[tool].hint : null) : hint

  return (
    <div
      role="toolbar"
      aria-label="Preview tools"
      aria-orientation="horizontal"
      data-slot="preview-toolbar"
      data-tool={tool ?? undefined}
      onKeyDown={onKeyDown}
      className={cn(
        "bg-chatcn-surface shadow-chatcn-lg rounded-chatcn-lg flex items-center gap-1 p-1",
        position !== "none" && "absolute start-1/2 z-10 -translate-x-1/2 rtl:translate-x-1/2",
        position === "bottom" && "bottom-4",
        position === "top" && "top-4",
        className,
      )}
      {...props}
    >
      <div className="relative flex items-center gap-0.5">
        <span
          aria-hidden="true"
          className={cn(
            // Physical left on purpose: offsetLeft is physical in both directions.
            "bg-chatcn-fg rounded-chatcn-md absolute inset-y-0 left-0",
            "ease-chatcn-in-out transition-[translate,width,opacity] duration-200 motion-reduce:transition-[opacity]",
            (instant || !box) && "transition-none",
            box ? "opacity-100" : "opacity-0",
          )}
          style={box ? { width: box.w, translate: `${box.x}px 0` } : { width: 0 }}
        />
        {tools.map((t, i) => {
          const config = TOOLS[t]
          const active = tool === t
          return (
            <Tooltip key={t} content={config.label} shortcut={config.key}>
              <button
                ref={(el) => {
                  if (el) buttons.current.set(t, el)
                  else buttons.current.delete(t)
                }}
                type="button"
                data-toolbar-item=""
                aria-pressed={active}
                aria-label={config.label}
                aria-keyshortcuts={config.key}
                tabIndex={active || (!tool && i === 0) ? 0 : -1}
                onClick={(event) => setTool(active ? null : t, event.detail === 0)}
                className={cn(
                  "chatcn-focus rounded-chatcn-md relative grid size-8 place-items-center pointer-coarse:size-11 [&_svg]:size-4",
                  "ease-chatcn-standard transition-[color,background-color,scale] duration-150",
                  "active:scale-(--chatcn-press-scale-icon) active:duration-100",
                  active
                    ? "text-chatcn-bg"
                    : "text-chatcn-fg-muted hover:bg-chatcn-fill-hover hover:text-chatcn-fg",
                  (instant || !box) && active && "transition-none",
                )}
              >
                {config.icon}
              </button>
            </Tooltip>
          )
        })}
      </div>

      {shownHint ? (
        <span
          data-slot="preview-toolbar-hint"
          className="chatcn-text-12 text-chatcn-fg-muted hidden items-center gap-1.5 ps-1.5 pe-2 whitespace-nowrap sm:flex"
        >
          {shownHint}
          <Kbd>Esc</Kbd>
        </span>
      ) : null}

      {children ? (
        <>
          <span aria-hidden="true" className="bg-chatcn-border mx-0.5 h-5 w-px" />
          <div className="flex items-center gap-0.5">{children}</div>
        </>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * PreviewSelection
 * -----------------------------------------------------------------------------------------------*/

/** An outline over an element in the preview, with a chip naming it. */
function PreviewSelection({
  rect,
  label,
  variant = "selected",
  hideSize = false,
  className,
  style,
  ...props
}: PreviewSelectionProps) {
  const selected = variant === "selected"
  // The chip sits above the box, or inside it when the box touches the top edge.
  const chipInside = rect.y < 26
  return (
    <div
      data-slot="preview-selection"
      data-variant={variant}
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute start-0 top-0",
        selected
          ? "shadow-[0_0_0_1.5px_var(--chatcn-accent)] motion-safe:animate-[chatcn-tooltip-in_120ms_var(--chatcn-ease-out)]"
          : "opacity-60 shadow-[0_0_0_1px_var(--chatcn-accent)]",
        "rounded-[2px]",
        className,
      )}
      style={{
        ...style,
        width: rect.width,
        height: rect.height,
        transform: `translate(${rect.x}px, ${rect.y}px)`,
      }}
      {...props}
    >
      {selected ? (
        <>
          {(
            ["-start-1 -top-1", "-end-1 -top-1", "-start-1 -bottom-1", "-end-1 -bottom-1"] as const
          ).map((pos) => (
            <span
              key={pos}
              className={cn(
                "bg-chatcn-bg absolute size-2 rounded-[2px] shadow-[0_0_0_1.5px_var(--chatcn-accent)]",
                pos,
              )}
            />
          ))}
          {label !== undefined || !hideSize ? (
            <span
              className={cn(
                "bg-chatcn-accent text-chatcn-accent-fg rounded-chatcn-xs chatcn-text-12 absolute start-[-1.5px] flex h-5 items-center gap-1.5 px-1.5 font-mono whitespace-nowrap",
                chipInside ? "start-1.5 top-1.5" : "-top-6",
              )}
            >
              {label !== undefined ? <span className="font-medium">{label}</span> : null}
              {hideSize ? null : (
                <span className="font-normal tabular-nums">
                  {Math.round(rect.width)}
                  {"×"}
                  {Math.round(rect.height)}
                </span>
              )}
            </span>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

export type { PreviewSelectionProps, PreviewSelectionRect, PreviewTool, PreviewToolbarProps }
export { PreviewSelection, PreviewToolbar }
