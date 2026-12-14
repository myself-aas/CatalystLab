"use client"

import { Toggle } from "@base-ui/react/toggle"
import * as React from "react"
import { ReasoningIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface EffortOption {
  value: string
  label: string
  /** Read by screen readers after the label, for example "Fastest, for simple questions". */
  description?: string
}

const defaultOptions: EffortOption[] = [
  { value: "low", label: "Low", description: "Fastest answers" },
  { value: "medium", label: "Medium", description: "Balanced" },
  { value: "high", label: "High", description: "Thinks longest, for hard problems" },
]

/**
 * spring-snappy (critically damped, 300 ms) sampled into `linear()`, so the indicator moves like
 * the Motion spring without shipping a physics engine. No overshoot.
 */
const springSnappy =
  "ease-[linear(0,0.06,0.186,0.329,0.466,0.584,0.682,0.76,0.821,0.868,0.903,0.929,0.949,0.963,0.973,0.981,1)] duration-300"

/* -------------------------------------------------------------------------------------------------
 * ReasoningEffort
 * -----------------------------------------------------------------------------------------------*/

interface ReasoningEffortProps
  extends Omit<React.ComponentProps<"div">, "onChange" | "defaultValue"> {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  /** Default Low, Medium, High. Two to five options read best. */
  options?: EffortOption[]
  size?: "sm" | "md"
  disabled?: boolean
  /** Accessible name of the group. Default "Reasoning effort". */
  label?: string
  /** Show the reasoning glyph before the segments. */
  icon?: boolean
}

/**
 * Segmented control for how hard the model thinks. The indicator slides on a critically damped
 * spring when clicked and snaps when moved with the arrow keys, because keyboard-driven UI never
 * animates. It is a radio group: one tab stop, arrows move and select.
 */
function ReasoningEffort({
  value: valueProp,
  defaultValue,
  onValueChange,
  options = defaultOptions,
  size = "md",
  disabled = false,
  label = "Reasoning effort",
  icon = false,
  className,
  ...props
}: ReasoningEffortProps) {
  const [valueState, setValueState] = React.useState(defaultValue ?? options[1]?.value)
  const value = valueProp ?? valueState
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  )
  const [instant, setInstant] = React.useState(false)
  const refs = React.useRef<(HTMLButtonElement | null)[]>([])

  const select = (next: number, via: "pointer" | "keyboard") => {
    const option = options[next]
    if (!option || disabled) return
    setInstant(via === "keyboard")
    if (valueProp === undefined) setValueState(option.value)
    onValueChange?.(option.value)
    if (via === "keyboard") refs.current[next]?.focus()
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
    const forward = rtl ? "ArrowLeft" : "ArrowRight"
    const back = rtl ? "ArrowRight" : "ArrowLeft"
    let next: number | undefined
    if (event.key === forward || event.key === "ArrowDown") next = (index + 1) % options.length
    else if (event.key === back || event.key === "ArrowUp")
      next = (index - 1 + options.length) % options.length
    else if (event.key === "Home") next = 0
    else if (event.key === "End") next = options.length - 1
    if (next === undefined) return
    event.preventDefault()
    select(next, "keyboard")
  }

  const sm = size === "sm"

  return (
    <div
      data-slot="reasoning-effort"
      className={cn("inline-flex items-center gap-1.5", className)}
      {...props}
    >
      {icon ? (
        <ReasoningIcon aria-hidden="true" className="text-chatcn-fg-subtle size-4 shrink-0" />
      ) : null}
      <div
        role="radiogroup"
        aria-label={label}
        aria-disabled={disabled || undefined}
        // Equal columns, sized by the longest label, so the indicator can move by its own width.
        style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}
        className={cn(
          "bg-chatcn-inset relative inline-grid p-0.5",
          "shadow-[inset_0_0_0_1px_var(--chatcn-alpha-200)]",
          sm ? "rounded-chatcn-sm h-7" : "rounded-chatcn-md h-8",
          disabled && "opacity-50",
        )}
      >
        <span
          aria-hidden="true"
          data-slot="reasoning-effort-indicator"
          data-instant={instant ? "" : undefined}
          style={
            {
              width: `calc((100% - 4px) / ${options.length})`,
              "--i": index,
            } as React.CSSProperties
          }
          className={cn(
            "bg-chatcn-surface shadow-chatcn-xs absolute inset-y-0.5 start-0.5",
            sm ? "rounded-chatcn-xs" : "rounded-chatcn-sm",
            "translate-x-[calc(var(--i)*100%)] rtl:translate-x-[calc(var(--i)*-100%)]",
            "transition-[translate]",
            springSnappy,
            "data-[instant]:transition-none motion-reduce:transition-none",
          )}
        />
        {options.map((option, i) => {
          const checked = i === index
          return (
            // biome-ignore lint/a11y/useSemanticElements: styled segments with roving focus
            <button
              key={option.value}
              ref={(node) => {
                refs.current[i] = node
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-description={option.description}
              tabIndex={checked ? 0 : -1}
              disabled={disabled}
              data-slot="reasoning-effort-option"
              onClick={() => select(i, "pointer")}
              onKeyDown={onKeyDown}
              className={cn(
                "chatcn-focus relative z-10 flex items-center justify-center font-medium whitespace-nowrap select-none",
                "ease-chatcn-standard transition-colors duration-150",
                sm
                  ? "chatcn-text-12 rounded-chatcn-xs px-2.5"
                  : "chatcn-text-13 rounded-chatcn-sm px-3",
                checked ? "text-chatcn-fg" : "text-chatcn-fg-subtle hover:text-chatcn-fg-muted",
                "pointer-coarse:min-h-11",
              )}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ThinkToggle
 * -----------------------------------------------------------------------------------------------*/

interface ThinkToggleProps extends React.ComponentProps<typeof Toggle> {
  /** Visible label. Default "Think". */
  label?: string
}

/**
 * The compact form: one toggle that asks for extended thinking. Pressed reads as a filled pill
 * with a hairline, so the state never depends on color alone.
 */
function ThinkToggle({ label = "Think", className, children, ...props }: ThinkToggleProps) {
  return (
    <Toggle
      data-slot="think-toggle"
      className={cn(
        "chatcn-focus inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full ps-2.5 pe-3 font-medium whitespace-nowrap select-none",
        "chatcn-text-13 text-chatcn-fg-muted hover:bg-chatcn-fill-hover hover:text-chatcn-fg",
        "ease-chatcn-standard transition-[background-color,color,box-shadow,scale] duration-150 active:scale-(--chatcn-press-scale) active:duration-100",
        "data-[pressed]:bg-chatcn-fill data-[pressed]:text-chatcn-fg data-[pressed]:shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)]",
        "data-[pressed]:hover:bg-chatcn-fill-hover",
        "disabled:pointer-events-none disabled:opacity-50 pointer-coarse:h-11",
        "[&_svg]:size-4 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <ReasoningIcon aria-hidden="true" />
          {label}
        </>
      )}
    </Toggle>
  )
}

export type { EffortOption, ReasoningEffortProps, ThinkToggleProps }
export { ReasoningEffort, ThinkToggle }
