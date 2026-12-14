"use client"

import * as React from "react"
import { buttonVariants } from "@/components/ui/chatcn/button"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/chatcn/popover"
import { ChevronDownIcon, LockIcon, UnlockIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface AspectRatioOption {
  /** `"W:H"`, for example `"16:9"`. */
  value: string
  /** Defaults to the value. */
  label?: string
  /** A word for screen readers and the popover, for example "Widescreen". */
  name?: string
  disabled?: boolean
}

type AspectRatioPickerLayout = "inline" | "popover"

interface AspectRatioPickerProps
  extends Omit<React.ComponentProps<"div">, "defaultValue" | "onChange" | "dir"> {
  /**
   * `"W:H"`. A preset value selects that preset; anything else is a custom size in pixels, for
   * example `"1536:1024"`.
   */
  value?: string
  /** Default `"1:1"`. */
  defaultValue?: string
  onValueChange?: (value: string) => void
  /** Presets, as values or option objects. Defaults to 1:1, 4:5, 3:2, 4:3, 16:9, 9:16 and 21:9. */
  options?: Array<string | AspectRatioOption>
  /** Offer a custom width and height. Default true. */
  allowCustom?: boolean
  /** Bounds for custom sizes in px. Default 256 to 4096. */
  min?: number
  max?: number
  /** Custom sizes snap to a multiple of this on blur, as most models require. Default 8. */
  step?: number
  /** The size Custom starts from. Default `"1536:1024"`. */
  defaultCustom?: string
  /** `inline` is a segmented row; `popover` is a compact trigger with a grid. Default `inline`. */
  layout?: AspectRatioPickerLayout
  disabled?: boolean
  /** Names the radio group. Default "Aspect ratio". */
  label?: string
  /** Popover only. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  side?: "top" | "bottom"
  align?: "start" | "center" | "end"
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

/**
 * A row that scrolls sideways on narrow screens: marks which edges hide options, so they fade
 * instead of cutting a glyph in half, and keeps the checked option in view.
 */
function useOverflowRow(selected: string) {
  const ref = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const start = Math.abs(el.scrollLeft)
      el.toggleAttribute("data-scroll-start", start > 1)
      el.toggleAttribute("data-scroll-end", start + el.clientWidth < el.scrollWidth - 1)
    }
    update()
    el.addEventListener("scroll", update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => {
      el.removeEventListener("scroll", update)
      observer.disconnect()
    }
  }, [])
  React.useLayoutEffect(() => {
    void selected
    const el = ref.current
    const checked = el?.querySelector<HTMLElement>('[aria-checked="true"]')
    if (!el || !checked || el.scrollWidth <= el.clientWidth) return
    // Scroll the row only: scrollIntoView would also move the page.
    const box = el.getBoundingClientRect()
    const item = checked.getBoundingClientRect()
    const pad = 24
    if (item.left < box.left + pad) el.scrollLeft -= box.left + pad - item.left
    else if (item.right > box.right - pad) el.scrollLeft += item.right - (box.right - pad)
  }, [selected])
  return ref
}

/** Soft edges on a sideways scrolling row, only on the side that hides something. */
const OVERFLOW_FADE = cn(
  "[--edge-end:black] [--edge-start:black] [--fade-end:0px] [--fade-start:0px]",
  "data-[scroll-start]:[--edge-start:transparent] data-[scroll-start]:[--fade-start:1.5rem]",
  "data-[scroll-end]:[--edge-end:transparent] data-[scroll-end]:[--fade-end:1.5rem]",
  "[mask-image:linear-gradient(to_right,var(--edge-start),black_var(--fade-start),black_calc(100%-var(--fade-end)),var(--edge-end))]",
  "rtl:[mask-image:linear-gradient(to_left,var(--edge-start),black_var(--fade-start),black_calc(100%-var(--fade-end)),var(--edge-end))]",
  "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
)

const DEFAULT_OPTIONS: AspectRatioOption[] = [
  { value: "1:1", name: "Square" },
  { value: "4:5", name: "Portrait" },
  { value: "3:2", name: "Photo" },
  { value: "4:3", name: "Standard" },
  { value: "16:9", name: "Widescreen" },
  { value: "9:16", name: "Vertical" },
  { value: "21:9", name: "Cinema" },
]

const CUSTOM = "custom"

/** `"16:9"` to `{ width: 16, height: 9 }`, or undefined when it cannot be read. */
function parseAspectRatio(value: string | undefined) {
  if (!value) return undefined
  const [w, h] = value.split(":").map(Number)
  return w && h && w > 0 && h > 0 ? { width: w, height: h, ratio: w / h } : undefined
}

const normalize = (options: Array<string | AspectRatioOption>) =>
  options.map((o) => (typeof o === "string" ? { value: o } : o))

/**
 * A rectangle at the real ratio inside a square box: the ratio you see before you read it.
 * 1.5 px stroke, like the icon set.
 */
function RatioGlyph({
  ratio,
  box = 16,
  dashed,
  className,
}: {
  ratio: number
  box?: number
  dashed?: boolean
  className?: string
}) {
  const inner = box - 3
  const min = box * 0.28
  const w = ratio >= 1 ? inner : Math.max(min, inner * ratio)
  const h = ratio >= 1 ? Math.max(min, inner / ratio) : inner
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${box} ${box}`}
      width={box}
      height={box}
      data-slot="ratio-glyph"
      className={cn("shrink-0", className)}
    >
      <rect
        x={(box - w) / 2}
        y={(box - h) / 2}
        width={w}
        height={h}
        rx={box / 10}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeDasharray={dashed ? "2 2" : undefined}
        strokeLinecap="round"
      />
    </svg>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Roving radio group
 * -----------------------------------------------------------------------------------------------*/

interface Choice {
  value: string
  label: string
  name?: string
  ratio: number
  disabled: boolean
  custom?: boolean
}

/** Arrow keys move and select, skipping disabled options. Grids move by row with up and down. */
function useRovingRadios(
  choices: Choice[],
  selected: string,
  select: (value: string) => void,
  columns: number,
) {
  const refs = React.useRef<Array<HTMLButtonElement | null>>([])
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    const current = choices.findIndex((c) => c.value === selected)
    const from = Math.max(0, current)
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
    const delta: Record<string, number> = {
      ArrowRight: rtl ? -1 : 1,
      ArrowLeft: rtl ? 1 : -1,
      ArrowDown: columns,
      ArrowUp: -columns,
    }
    let target: number | undefined
    if (event.key === "Home") target = choices.findIndex((c) => !c.disabled)
    else if (event.key === "End") target = choices.findLastIndex((c) => !c.disabled)
    else if (event.key in delta) {
      const step = delta[event.key] ?? 0
      const n = choices.length
      let i = from
      for (let k = 0; k < n; k++) {
        i = (((i + step) % n) + n) % n
        if (!choices[i]?.disabled) break
      }
      target = i
    }
    if (target === undefined || target < 0) return
    event.preventDefault()
    const next = choices[target]
    if (!next || next.disabled) return
    select(next.value)
    refs.current[target]?.focus()
  }
  // The one tab stop: the selected option, or the first enabled one.
  const stop = choices.some((c) => c.value === selected && !c.disabled)
    ? selected
    : choices.find((c) => !c.disabled)?.value
  return { refs, onKeyDown, stop }
}

/* -------------------------------------------------------------------------------------------------
 * Custom size fields
 * -----------------------------------------------------------------------------------------------*/

function CustomSize({
  value,
  onChange,
  min,
  max,
  step,
  disabled,
}: {
  value: { width: number; height: number }
  onChange: (width: number, height: number) => void
  min: number
  max: number
  step: number
  disabled?: boolean
}) {
  const id = React.useId()
  const [locked, setLocked] = React.useState(false)
  const lockedRatio = React.useRef(value.width / value.height)
  const [draft, setDraft] = React.useState({
    width: String(value.width),
    height: String(value.height),
  })
  const [synced, setSynced] = React.useState(value)
  // Follow outside changes without clobbering what is being typed.
  if (synced.width !== value.width || synced.height !== value.height) {
    setSynced(value)
    setDraft({ width: String(value.width), height: String(value.height) })
  }

  const valid = (n: number) => Number.isFinite(n) && n >= min && n <= max
  const snap = (n: number) => Math.min(max, Math.max(min, Math.round(n / step) * step || min))

  const change = (axis: "width" | "height", text: string) => {
    const digits = text.replace(/[^\d]/g, "").slice(0, 5)
    const n = Number(digits)
    const next = { ...draft, [axis]: digits }
    if (locked && digits) {
      const other = axis === "width" ? n / lockedRatio.current : n * lockedRatio.current
      next[axis === "width" ? "height" : "width"] = String(Math.round(other))
    }
    setDraft(next)
    const w = Number(next.width)
    const h = Number(next.height)
    if (valid(w) && valid(h)) {
      setSynced({ width: w, height: h })
      onChange(w, h)
    }
  }

  const commit = () => {
    let w = snap(Number(draft.width) || value.width)
    let h = snap(Number(draft.height) || value.height)
    if (locked) h = snap(w / lockedRatio.current)
    if (!valid(h)) {
      h = snap(h)
      w = snap(h * lockedRatio.current)
    }
    setDraft({ width: String(w), height: String(h) })
    setSynced({ width: w, height: h })
    onChange(w, h)
  }

  const invalid = (axis: "width" | "height") => {
    const text = draft[axis]
    return text !== "" && !valid(Number(text))
  }
  const error = invalid("width") || invalid("height")

  const field = (axis: "width" | "height", label: string) => (
    <label
      className={cn(
        "bg-chatcn-card shadow-chatcn-xs rounded-chatcn-sm flex h-7 min-w-0 flex-1 items-center gap-1 ps-2 pe-1.5",
        "focus-within:shadow-chatcn-input-focus ease-chatcn-standard transition-shadow duration-150",
        invalid(axis) && "shadow-[0_0_0_1px_var(--chatcn-red)]",
        disabled && "opacity-50",
      )}
    >
      <span className="chatcn-text-12 text-chatcn-fg-subtle w-3 shrink-0">{label[0]}</span>
      <input
        type="text"
        inputMode="numeric"
        aria-label={label}
        aria-invalid={invalid(axis) || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        value={draft[axis]}
        disabled={disabled}
        onChange={(event) => change(axis, event.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) commit()
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault()
            const n = Number(draft[axis]) || value[axis]
            change(axis, String(snap(n + (event.key === "ArrowUp" ? step : -step))))
          }
        }}
        className="chatcn-text-13 text-chatcn-fg min-w-0 flex-1 bg-transparent tabular-nums outline-none"
      />
      <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0">px</span>
    </label>
  )

  return (
    <div data-slot="aspect-ratio-custom" className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        {field("width", "Width")}
        <span aria-hidden="true" className="chatcn-text-12 text-chatcn-fg-subtle">
          ×
        </span>
        {field("height", "Height")}
        <button
          type="button"
          aria-pressed={locked}
          aria-label="Lock aspect ratio"
          title={locked ? "Unlock aspect ratio" : "Lock aspect ratio"}
          disabled={disabled}
          onClick={() => {
            lockedRatio.current = value.width / value.height
            setLocked((l) => !l)
          }}
          className={cn(
            buttonVariants({ variant: "ghost", size: "icon-sm" }),
            "pointer-coarse:size-11",
            locked && "bg-chatcn-fill text-chatcn-accent hover:text-chatcn-accent",
          )}
        >
          <span
            key={locked ? "locked" : "open"}
            className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
          >
            {locked ? <LockIcon /> : <UnlockIcon />}
          </span>
        </button>
      </div>
      {error ? (
        <p id={`${id}-error`} className="chatcn-text-12 text-chatcn-red">
          Use {min} to {max} px on each side.
        </p>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * AspectRatioPicker
 * -----------------------------------------------------------------------------------------------*/

/**
 * Pick the shape of an image before it is generated. Each option draws its ratio, so 9:16 and
 * 16:9 never get confused. A segmented row, or a compact trigger that opens a grid.
 */
function AspectRatioPicker({
  value: valueProp,
  defaultValue = "1:1",
  onValueChange,
  options = DEFAULT_OPTIONS,
  allowCustom = true,
  min = 256,
  max = 4096,
  step = 8,
  defaultCustom = "1536:1024",
  layout = "inline",
  disabled = false,
  label = "Aspect ratio",
  open,
  onOpenChange,
  side = "bottom",
  align = "start",
  className,
  ...props
}: AspectRatioPickerProps) {
  const presets = normalize(options)
  const presetValues = presets.map((o) => o.value)

  const [valueState, setValueState] = React.useState(defaultValue)
  const value = valueProp ?? valueState
  const setValue = (next: string) => {
    if (valueProp === undefined) setValueState(next)
    onValueChange?.(next)
  }

  // Custom stays selected while its numbers happen to match a preset.
  const [customMode, setCustomMode] = React.useState(() => !presetValues.includes(value))
  const isCustom = allowCustom && (customMode || !presetValues.includes(value))
  const selected = isCustom ? CUSTOM : value
  const rowRef = useOverflowRow(selected)
  const lastCustom = React.useRef(isCustom ? value : defaultCustom)
  if (isCustom) lastCustom.current = value
  const customSize = parseAspectRatio(lastCustom.current) ??
    parseAspectRatio(defaultCustom) ?? { width: 1536, height: 1024 }

  const choices: Choice[] = [
    ...presets.map((o) => ({
      value: o.value,
      label: o.label ?? o.value,
      name: o.name,
      ratio: parseAspectRatio(o.value)?.ratio ?? 1,
      disabled: disabled || Boolean(o.disabled),
    })),
    ...(allowCustom
      ? [
          {
            value: CUSTOM,
            label: "Custom",
            ratio: customSize.width / customSize.height,
            disabled,
            custom: true,
          },
        ]
      : []),
  ]

  const select = (next: string) => {
    if (next === CUSTOM) {
      setCustomMode(true)
      setValue(lastCustom.current)
    } else {
      setCustomMode(false)
      setValue(next)
    }
  }

  const [openState, setOpenState] = React.useState(false)
  const isOpen = open ?? openState
  const setOpen = (next: boolean) => {
    if (open === undefined) setOpenState(next)
    onOpenChange?.(next)
  }

  const columns = layout === "popover" ? 4 : 1
  const roving = useRovingRadios(choices, selected, select, columns)

  const custom = isCustom ? (
    <CustomSize
      value={customSize}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onChange={(w, h) => setValue(`${w}:${h}`)}
    />
  ) : null

  const radios = choices.map((choice, i) => {
    const checked = selected === choice.value
    return (
      // biome-ignore lint/a11y/useSemanticElements: a styled radio with roving focus
      <button
        key={choice.value}
        ref={(node) => {
          roving.refs.current[i] = node
        }}
        type="button"
        role="radio"
        aria-checked={checked}
        aria-label={choice.name ? `${choice.label}, ${choice.name.toLowerCase()}` : choice.label}
        aria-disabled={choice.disabled || undefined}
        tabIndex={roving.stop === choice.value ? 0 : -1}
        data-checked={checked ? "" : undefined}
        data-disabled={choice.disabled ? "" : undefined}
        onClick={() => {
          if (choice.disabled) return
          select(choice.value)
          if (layout === "popover" && !choice.custom) setOpen(false)
        }}
        onKeyDown={(event) => {
          if (layout === "popover" && event.key === "Enter" && !choice.disabled) {
            event.preventDefault()
            select(choice.value)
            if (!choice.custom) setOpen(false)
          }
        }}
        className={cn(
          "chatcn-focus chatcn-text-13 font-medium tabular-nums select-none",
          "ease-chatcn-standard transition-[background-color,color,box-shadow] duration-150",
          "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40",
          layout === "inline"
            ? cn(
                "rounded-chatcn-sm flex h-7 shrink-0 items-center gap-1.5 ps-1.5 pe-2.5 pointer-coarse:h-11",
                checked
                  ? "bg-chatcn-card text-chatcn-fg shadow-chatcn-xs"
                  : "text-chatcn-fg-muted [@media(hover:hover)]:not-data-[disabled]:hover:text-chatcn-fg",
              )
            : cn(
                "rounded-chatcn-sm flex h-15 flex-col items-center justify-center gap-1.5",
                checked
                  ? "bg-chatcn-fill-hover text-chatcn-fg"
                  : "text-chatcn-fg-muted [@media(hover:hover)]:not-data-[disabled]:hover:bg-chatcn-fill [@media(hover:hover)]:not-data-[disabled]:hover:text-chatcn-fg",
              ),
        )}
      >
        <RatioGlyph
          ratio={choice.ratio}
          box={layout === "inline" ? 16 : 22}
          dashed={choice.custom}
          className={cn(checked && "text-chatcn-accent")}
        />
        <span className={cn(layout === "popover" && "chatcn-text-12")}>{choice.label}</span>
      </button>
    )
  })

  if (layout === "popover") {
    const current = choices.find((c) => c.value === selected)
    const triggerLabel = isCustom
      ? `${customSize.width} × ${customSize.height}`
      : (current?.label ?? value)
    return (
      <div
        data-slot="aspect-ratio-picker"
        data-layout="popover"
        className={cn("inline-flex", className)}
        {...props}
      >
        <Popover open={isOpen} onOpenChange={setOpen}>
          <PopoverTrigger
            disabled={disabled}
            aria-label={`${label}: ${triggerLabel}`}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              "ps-2 pe-1.5 tabular-nums pointer-coarse:h-11",
            )}
          >
            <RatioGlyph ratio={current?.ratio ?? 1} dashed={isCustom} />
            <span>{triggerLabel}</span>
            <ChevronDownIcon
              aria-hidden="true"
              className="text-chatcn-fg-subtle ease-chatcn-out transition-[rotate] duration-150 in-data-[popup-open]:rotate-180"
            />
          </PopoverTrigger>
          <PopoverContent side={side} align={align} className="w-68 p-1.5">
            <PopoverTitle className="sr-only">{label}</PopoverTitle>
            <div
              role="radiogroup"
              aria-label={label}
              onKeyDown={roving.onKeyDown}
              className="grid grid-cols-4 gap-1"
            >
              {radios}
            </div>
            {custom ? (
              <div className="border-chatcn-border mt-1.5 border-t p-1.5 pt-3">{custom}</div>
            ) : null}
          </PopoverContent>
        </Popover>
      </div>
    )
  }

  return (
    <div
      data-slot="aspect-ratio-picker"
      data-layout="inline"
      className={cn("flex max-w-full min-w-0 flex-col gap-2", className)}
      {...props}
    >
      <div
        ref={rowRef}
        role="radiogroup"
        aria-label={label}
        aria-disabled={disabled || undefined}
        onKeyDown={roving.onKeyDown}
        className={cn(
          "bg-chatcn-fill rounded-chatcn-md flex max-w-full gap-0.5 self-start overflow-x-auto overscroll-x-contain p-0.5",
          OVERFLOW_FADE,
        )}
      >
        {radios}
      </div>
      {custom ? <div className="w-full max-w-72">{custom}</div> : null}
    </div>
  )
}

export type { AspectRatioOption, AspectRatioPickerLayout, AspectRatioPickerProps }
export { AspectRatioPicker, parseAspectRatio, RatioGlyph }
