"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuLabel,
  MenuTrigger,
} from "@/components/ui/chatcn/menu"
import {
  ArtifactIcon,
  CompassIcon,
  ImageIcon,
  SlidersHorizontalIcon,
  WebSearchIcon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Modes
 * -----------------------------------------------------------------------------------------------*/

interface ComposerMode {
  id: string
  label: string
  icon?: React.ReactNode
  /** One line in the menu under the label. */
  description?: string
  /** Placeholder for the composer while this mode is on. */
  placeholder?: string
  disabled?: boolean
}

/** The usual four. Pass your own list to `modes` to change or extend it. */
const composerModes: ComposerMode[] = [
  {
    id: "web-search",
    label: "Web search",
    icon: <WebSearchIcon />,
    description: "Search the web and cite sources",
    placeholder: "Search the web…",
  },
  {
    id: "deep-research",
    label: "Deep research",
    icon: <CompassIcon />,
    description: "Read dozens of sources, then write a report",
    placeholder: "Describe what to research…",
  },
  {
    id: "canvas",
    label: "Canvas",
    icon: <ArtifactIcon />,
    description: "Draft code or a document side by side",
    placeholder: "Describe what to write…",
  },
  {
    id: "image",
    label: "Image",
    icon: <ImageIcon />,
    description: "Create or edit an image",
    placeholder: "Describe or edit an image…",
  },
]

/** The placeholder of the first active mode that has one. */
function modePlaceholder(modes: ComposerMode[], value: string[], fallback: string) {
  for (const id of value) {
    const mode = modes.find((m) => m.id === id)
    if (mode?.placeholder) return mode.placeholder
  }
  return fallback
}

/* -------------------------------------------------------------------------------------------------
 * ModeSwitcher
 * -----------------------------------------------------------------------------------------------*/

interface ModeSwitcherProps {
  modes?: ComposerMode[]
  value?: string[]
  defaultValue?: string[]
  onValueChange?: (value: string[]) => void
  /** One mode at a time: turning one on turns the others off. */
  exclusive?: boolean
  /** Trigger label. Hidden visually when the composer is narrow. Default "Tools". */
  label?: string
  disabled?: boolean
  side?: "top" | "bottom"
  className?: string
}

/**
 * The tools menu. Each mode is a checkbox item with an icon and one line of description; active
 * modes show up as `ModeChips` in the composer, where they can be turned off again.
 */
function ModeSwitcher({
  modes = composerModes,
  value: valueProp,
  defaultValue = [],
  onValueChange,
  exclusive = false,
  label = "Tools",
  disabled,
  side = "bottom",
  className,
}: ModeSwitcherProps) {
  const [valueState, setValueState] = React.useState(defaultValue)
  const value = valueProp ?? valueState

  const toggle = (id: string, on: boolean) => {
    const next = on
      ? exclusive
        ? [id]
        : [...value.filter((v) => v !== id), id]
      : value.filter((v) => v !== id)
    if (valueProp === undefined) setValueState(next)
    onValueChange?.(next)
  }

  return (
    <Menu>
      <MenuTrigger
        disabled={disabled}
        render={
          <Button
            variant="ghost"
            size="md"
            data-slot="mode-switcher-trigger"
            className={cn(
              "data-[popup-open]:bg-chatcn-fill-hover data-[popup-open]:text-chatcn-fg px-2.5 pointer-coarse:h-11",
              className,
            )}
          />
        }
      >
        <SlidersHorizontalIcon aria-hidden="true" />
        <span className="@max-sm/prompt-input:sr-only">{label}</span>
      </MenuTrigger>
      <MenuContent side={side} className="w-80">
        <MenuGroup>
          <MenuLabel>{label}</MenuLabel>
          {modes.map((mode) => (
            <MenuCheckboxItem
              key={mode.id}
              checked={value.includes(mode.id)}
              onCheckedChange={(checked) => toggle(mode.id, checked)}
              disabled={mode.disabled}
              closeOnClick
              className="items-start gap-2.5 py-2"
            >
              {mode.icon ? (
                <span
                  aria-hidden="true"
                  className="text-chatcn-fg-subtle group-data-[highlighted]/menu-item:text-chatcn-fg grid h-5 shrink-0 place-items-center"
                >
                  {mode.icon}
                </span>
              ) : null}
              <span className="flex min-w-0 flex-col">
                <span>{mode.label}</span>
                {mode.description ? (
                  <span className="chatcn-text-12 text-chatcn-fg-subtle text-pretty">
                    {mode.description}
                  </span>
                ) : null}
              </span>
            </MenuCheckboxItem>
          ))}
        </MenuGroup>
      </MenuContent>
    </Menu>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ModeChips
 * -----------------------------------------------------------------------------------------------*/

const EXIT_MS = 140

function ModeChip({ mode, onRemove }: { mode: ComposerMode; onRemove: () => void }) {
  const [leaving, setLeaving] = React.useState(false)
  const timer = React.useRef<number>(undefined)
  React.useEffect(() => () => window.clearTimeout(timer.current), [])

  const glyph =
    "col-start-1 row-start-1 grid place-items-center transition-[opacity,scale,filter] duration-150 ease-chatcn-out motion-reduce:scale-none! motion-reduce:blur-none!"

  return (
    <button
      type="button"
      aria-label={`Turn off ${mode.label.toLowerCase()}`}
      data-slot="mode-chip"
      onClick={(event) => {
        if (leaving) return
        const button = event.currentTarget
        const hadFocus = document.activeElement === button
        setLeaving(true)
        timer.current = window.setTimeout(() => {
          // Keep keyboard users in the composer when the chip goes away.
          if (hadFocus) {
            button
              .closest("[data-slot=prompt-input]")
              ?.querySelector<HTMLElement>("[data-slot=prompt-input-textarea]")
              ?.focus({ preventScroll: true })
          }
          onRemove()
        }, EXIT_MS)
      }}
      className={cn(
        "chatcn-focus group/mode-chip inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full ps-2 pe-3 select-none",
        "chatcn-text-13 text-chatcn-fg bg-chatcn-fill font-medium shadow-[inset_0_0_0_1px_var(--chatcn-alpha-300)]",
        "ease-chatcn-out hover:bg-chatcn-fill-hover transition-[background-color,opacity,scale] duration-140",
        "motion-safe:animate-[chatcn-tooltip-in_150ms_var(--chatcn-ease-out)]",
        "pointer-coarse:h-11",
        // In a narrow composer the chip folds to its icon so it never runs under the actions.
        "@max-md/prompt-input:ps-2 @max-md/prompt-input:pe-2",
        leaving && "pointer-events-none scale-96 opacity-0 motion-reduce:scale-100",
      )}
    >
      {/* The icon turns into a cross on hover or focus: the whole chip is the remove button. */}
      <span aria-hidden="true" className="grid size-4 shrink-0 [&_svg]:size-4">
        <span
          className={cn(
            glyph,
            "pointer-fine:group-hover/mode-chip:scale-75 pointer-fine:group-hover/mode-chip:opacity-0 pointer-fine:group-hover/mode-chip:blur-[2px]",
            "pointer-fine:group-focus-visible/mode-chip:scale-75 pointer-fine:group-focus-visible/mode-chip:opacity-0",
            "pointer-coarse:opacity-0",
          )}
        >
          {mode.icon}
        </span>
        <span
          className={cn(
            glyph,
            "scale-75 opacity-0 blur-[2px]",
            "pointer-fine:group-hover/mode-chip:blur-0 pointer-fine:group-hover/mode-chip:scale-100 pointer-fine:group-hover/mode-chip:opacity-100",
            "pointer-fine:group-focus-visible/mode-chip:blur-0 pointer-fine:group-focus-visible/mode-chip:scale-100 pointer-fine:group-focus-visible/mode-chip:opacity-100",
            "pointer-coarse:blur-0 pointer-coarse:scale-100 pointer-coarse:opacity-100",
          )}
        >
          <XIcon />
        </span>
      </span>
      <span className="@max-md/prompt-input:sr-only">{mode.label}</span>
    </button>
  )
}

interface ModeChipsProps extends Omit<React.ComponentProps<"div">, "onChange" | "defaultValue"> {
  modes?: ComposerMode[]
  value: string[]
  onValueChange: (value: string[]) => void
}

/** Active modes as chips. Clicking a chip turns its mode off, with a 140 ms scale-out. */
function ModeChips({
  modes = composerModes,
  value,
  onValueChange,
  className,
  ...props
}: ModeChipsProps) {
  // Removals land after the exit; read the latest value then, not the one from the click.
  const latest = React.useRef(value)
  latest.current = value
  const active = value
    .map((id) => modes.find((m) => m.id === id))
    .filter((m): m is ComposerMode => m !== undefined)
  if (active.length === 0) return null
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would add form semantics to a toolbar
    <div
      role="group"
      aria-label="Active tools"
      data-slot="mode-chips"
      className={cn("flex min-w-0 items-center gap-1", className)}
      {...props}
    >
      {active.map((mode) => (
        <ModeChip
          key={mode.id}
          mode={mode}
          onRemove={() => onValueChange(latest.current.filter((v) => v !== mode.id))}
        />
      ))}
    </div>
  )
}

export type { ComposerMode, ModeChipsProps, ModeSwitcherProps }
export { composerModes, ModeChips, ModeSwitcher, modePlaceholder }
