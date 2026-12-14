"use client"

import * as React from "react"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { CodeXmlIcon, FolderKanbanIcon, LockIcon, MessagesSquareIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Modes
 * -----------------------------------------------------------------------------------------------*/

interface AppMode {
  id: string
  label: string
  icon?: React.ReactNode
  /** Tooltip line: what this mode is for. */
  description?: string
  disabled?: boolean
  /** Locked by plan or permission. Shows a lock and this text in the tooltip. */
  lockedReason?: string
}

/** Chat, Work and Code: the product modes desktop assistants ship with. */
const defaultAppModes: AppMode[] = [
  {
    id: "chat",
    label: "Chat",
    icon: <MessagesSquareIcon />,
    description: "Ask, write and think out loud",
  },
  {
    id: "work",
    label: "Work",
    icon: <FolderKanbanIcon />,
    description: "Hand off tasks that run on their own",
  },
  {
    id: "code",
    label: "Code",
    icon: <CodeXmlIcon />,
    description: "Work in a repository with an agent",
  },
]

/* -------------------------------------------------------------------------------------------------
 * Motion
 *
 * The active pill is a second copy of the segments, in the active style, clipped to the selected
 * segment with `clip-path: inset(...)`. Changing mode animates the clip: one shape slides over and
 * the label under it turns ink as it passes, with no layout work. 240 ms on ease-chatcn-in-out, the
 * curve for on-screen movement. Keyboard changes and reduced motion jump.
 * -----------------------------------------------------------------------------------------------*/

/** Physical insets of the selected segment inside the active layer, in px. */
interface Clip {
  left: number
  right: number
}

type Size = "sm" | "md"

const segmentSize: Record<Size, string> = {
  sm: "h-6 gap-1.5 px-2 chatcn-text-12 [&_svg]:size-3.5",
  md: "h-7 gap-1.5 px-2.5 chatcn-text-13 [&_svg]:size-4",
}

interface AppModeSwitcherProps
  extends Omit<React.ComponentProps<"div">, "defaultValue" | "onChange" | "dir"> {
  modes?: AppMode[]
  value?: string
  defaultValue?: string
  onValueChange?: (id: string) => void
  /** Called when a locked mode is picked, to show an upgrade prompt. */
  onLockedSelect?: (id: string) => void
  /** Freeze the switcher, for example while a run is active. */
  disabled?: boolean
  /** Shown in a tooltip while disabled: say how to unlock it. */
  disabledReason?: string
  size?: Size
  /** Stretch to the container, segments share the width. For sidebars. */
  fullWidth?: boolean
  /** Icons only, labels move into tooltips. */
  iconOnly?: boolean
  /** Accessible name of the radio group. Default "Mode". */
  label?: string
}

/**
 * A segmented control for switching product modes: Chat, Work, Code. A radio group: arrows move
 * and select, Tab leaves. Locked modes stay visible with a lock and say why.
 */
function AppModeSwitcher({
  modes = defaultAppModes,
  value: valueProp,
  defaultValue,
  onValueChange,
  onLockedSelect,
  disabled = false,
  disabledReason,
  size = "md",
  fullWidth = false,
  iconOnly = false,
  label = "Mode",
  className,
  ...props
}: AppModeSwitcherProps) {
  const [valueState, setValueState] = React.useState(defaultValue ?? modes[0]?.id ?? "")
  const value = valueProp ?? valueState
  const rootRef = React.useRef<HTMLDivElement>(null)
  const layerRef = React.useRef<HTMLDivElement>(null)
  const buttons = React.useRef(new Map<string, HTMLButtonElement>())
  const [clip, setClip] = React.useState<Clip | null>(null)
  const [animate, setAnimate] = React.useState(false)
  const [announcement, setAnnouncement] = React.useState("")

  const isAvailable = (mode: AppMode) => !mode.disabled && !mode.lockedReason

  const select = (mode: AppMode, source: "keyboard" | "pointer") => {
    if (disabled || mode.disabled) return
    if (mode.lockedReason) {
      onLockedSelect?.(mode.id)
      return
    }
    if (mode.id === value) return
    setAnimate(source === "pointer")
    if (valueProp === undefined) setValueState(mode.id)
    onValueChange?.(mode.id)
    setAnnouncement(`${mode.label} mode`)
  }

  // Measure the selected segment against the active layer.
  const measure = React.useCallback(() => {
    const layer = layerRef.current
    const button = buttons.current.get(value)
    if (!layer || !button) {
      setClip(null)
      return
    }
    const track = layer.getBoundingClientRect()
    const rect = button.getBoundingClientRect()
    // Both layers lay out in the same direction, so physical insets hold in RTL too.
    setClip({
      left: Math.max(0, rect.left - track.left),
      right: Math.max(0, track.right - rect.right),
    })
  }, [value])

  React.useLayoutEffect(() => {
    measure()
  }, [measure])

  React.useEffect(() => {
    const root = rootRef.current
    if (!root || typeof ResizeObserver === "undefined") return
    // Resizes (fonts loading, a container query) re-measure without animating.
    const observer = new ResizeObserver(() => {
      setAnimate(false)
      measure()
    })
    observer.observe(root)
    return () => observer.disconnect()
  }, [measure])

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
    const forward = ["ArrowDown", rtl ? "ArrowLeft" : "ArrowRight"]
    const backward = ["ArrowUp", rtl ? "ArrowRight" : "ArrowLeft"]
    const usable = modes.filter((m) => !m.disabled)
    const index = usable.findIndex((m) => m.id === value)
    let next: AppMode | undefined
    if (forward.includes(event.key)) next = usable[(index + 1) % usable.length]
    else if (backward.includes(event.key))
      next = usable[(index - 1 + usable.length) % usable.length]
    else if (event.key === "Home") next = usable[0]
    else if (event.key === "End") next = usable[usable.length - 1]
    if (!next) return
    event.preventDefault()
    buttons.current.get(next.id)?.focus()
    // Arrow keys select, as in every radio group; a locked mode takes focus but not the value.
    if (isAvailable(next)) select(next, "keyboard")
  }

  const clipPath = clip
    ? `inset(0 ${clip.right}px 0 ${clip.left}px round var(--radius-chatcn-sm))`
    : "inset(0 100% 0 0)"

  const segment = (mode: AppMode, layer: "base" | "active") => {
    const checked = mode.id === value
    const content = (
      <>
        {mode.icon}
        {iconOnly ? <span className="sr-only">{mode.label}</span> : <span>{mode.label}</span>}
        {mode.lockedReason && !iconOnly ? (
          <LockIcon aria-hidden="true" className="text-chatcn-fg-subtle size-3! opacity-80" />
        ) : null}
      </>
    )
    const classes = cn(
      "rounded-chatcn-sm relative inline-flex min-w-0 items-center justify-center font-medium whitespace-nowrap select-none",
      "[&_svg]:shrink-0",
      segmentSize[size],
      iconOnly && (size === "sm" ? "w-6 px-0" : "w-7 px-0"),
      fullWidth && "flex-1",
    )
    if (layer === "active") {
      return (
        <span key={mode.id} className={cn(classes, "text-chatcn-fg")}>
          {content}
        </span>
      )
    }
    const button = (
      // biome-ignore lint/a11y/useSemanticElements: a radio input cannot hold an icon and a label like this; role radio on a button is the APG pattern
      <button
        key={mode.id}
        ref={(node) => {
          if (node) buttons.current.set(mode.id, node)
          else buttons.current.delete(mode.id)
        }}
        type="button"
        role="radio"
        aria-checked={checked}
        aria-disabled={disabled || mode.disabled || mode.lockedReason ? true : undefined}
        data-app-mode={mode.id}
        data-locked={mode.lockedReason ? "" : undefined}
        tabIndex={checked ? 0 : -1}
        onClick={(event) => select(mode, event.detail === 0 ? "keyboard" : "pointer")}
        className={cn(
          classes,
          "chatcn-focus text-chatcn-fg-muted outline-none",
          "ease-chatcn-standard hover:text-chatcn-fg transition-[color] duration-150",
          checked && "text-transparent hover:text-transparent",
          (mode.disabled || disabled) && "hover:text-chatcn-fg-muted cursor-not-allowed opacity-50",
          "pointer-coarse:h-11",
        )}
      >
        {content}
      </button>
    )
    const tip = mode.lockedReason ?? (iconOnly ? mode.label : mode.description)
    return tip && !disabled ? (
      <Tooltip
        key={mode.id}
        content={iconOnly && mode.lockedReason ? `${mode.label}: ${tip}` : tip}
      >
        {button}
      </Tooltip>
    ) : (
      button
    )
  }

  const group = (
    <div
      ref={rootRef}
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      data-slot="app-mode-switcher"
      data-size={size}
      onKeyDown={disabled ? undefined : onKeyDown}
      className={cn(
        // 8 px track with 2 px padding holds 6 px segments: concentric.
        "bg-chatcn-fill rounded-chatcn-md relative isolate inline-flex items-center p-0.5",
        fullWidth && "flex w-full",
        disabled && "pointer-events-none",
        className,
      )}
      {...props}
    >
      {modes.map((mode) => segment(mode, "base"))}
      {/* The active layer: a card-colored copy, clipped to the selected segment. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0.5 [filter:drop-shadow(0_0_0.5px_var(--chatcn-alpha-500))_drop-shadow(0_1px_1px_var(--chatcn-alpha-200))]"
      >
        <div
          ref={layerRef}
          data-slot="app-mode-indicator"
          className={cn(
            "bg-chatcn-card flex size-full items-center",
            animate &&
              "ease-chatcn-in-out transition-[clip-path] duration-240 motion-reduce:transition-none",
            !clip && "opacity-0",
            disabled && "opacity-60",
          )}
          style={{ clipPath, WebkitClipPath: clipPath }}
        >
          {modes.map((mode) => segment(mode, "active"))}
        </div>
      </div>
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  )

  return disabled && disabledReason ? (
    <Tooltip content={disabledReason}>
      <span className={cn("inline-flex", fullWidth && "flex w-full")}>{group}</span>
    </Tooltip>
  ) : (
    group
  )
}

export type { AppMode, AppModeSwitcherProps }
export { AppModeSwitcher, defaultAppModes }
