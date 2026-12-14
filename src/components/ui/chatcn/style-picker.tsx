"use client"

import * as React from "react"
import { BanIcon, CheckIcon, ImageOffIcon, PaletteIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface StylePreset {
  id: string
  label: string
  /** One line under the label, for example "Soft grain, lifted blacks". */
  description?: string
  /** Thumbnail image. Square crops look best. */
  thumbnail?: string
  /** Or render anything as the thumbnail: a swatch, a gradient of your brand, a canvas. */
  render?: React.ReactNode
  disabled?: boolean
}

interface StylePickerProps
  extends Omit<React.ComponentProps<"div">, "defaultValue" | "onChange" | "children"> {
  styles: StylePreset[]
  /** Selected ids. Empty means none. */
  value?: string[]
  defaultValue?: string[]
  onValueChange?: (value: string[]) => void
  /** Allow several styles at once. Default false. */
  multiple?: boolean
  /** With `multiple`, the most that can be selected. */
  max?: number
  /** Add a None tile first. Pass a string to rename it. Default false. */
  noneOption?: boolean | string
  /** Fixed column count. Defaults to as many 96 px columns as fit. */
  columns?: number
  /** Skeleton tiles in the final layout. */
  loading?: boolean
  /** Number of skeleton tiles. Default 8. */
  loadingCount?: number
  /** Shown when `styles` is empty and not loading. */
  empty?: React.ReactNode
  disabled?: boolean
  /** Names the group. Default "Style". */
  label?: string
}

const NONE = "__none__"

/* -------------------------------------------------------------------------------------------------
 * Thumbnail
 * -----------------------------------------------------------------------------------------------*/

function Thumbnail({ preset }: { preset: StylePreset }) {
  const src = preset.thumbnail
  const [state, setState] = React.useState<{ src?: string; ok: boolean | null }>({ src, ok: null })
  if (state.src !== src) setState({ src, ok: null })
  const ref = React.useCallback(
    (img: HTMLImageElement | null) => {
      if (img?.complete && img.naturalWidth > 0) {
        setState((s) => (s.src === src && s.ok !== true ? { src, ok: true } : s))
      }
    },
    [src],
  )
  if (preset.render) return <>{preset.render}</>
  if (!src || state.ok === false) {
    return (
      <span className="text-chatcn-fg-faint absolute inset-0 grid place-items-center">
        {src ? <ImageOffIcon className="size-4" /> : <PaletteIcon className="size-4" />}
      </span>
    )
  }
  return (
    <img
      ref={ref}
      src={src}
      alt=""
      draggable={false}
      decoding="async"
      loading="lazy"
      onLoad={() => setState((s) => (s.ok === true ? s : { src, ok: true }))}
      onError={() => setState({ src, ok: false })}
      className={cn(
        "absolute inset-0 size-full object-cover select-none",
        "ease-chatcn-out-soft transition-opacity duration-200",
        state.ok ? "opacity-100" : "opacity-0",
      )}
    />
  )
}

/* -------------------------------------------------------------------------------------------------
 * StylePicker
 * -----------------------------------------------------------------------------------------------*/

/** Number of grid columns as laid out right now. */
function columnCount(grid: HTMLElement | null) {
  if (!grid) return 1
  const template = getComputedStyle(grid).gridTemplateColumns
  return Math.max(1, template.split(" ").filter(Boolean).length)
}

/**
 * A grid of style presets for image generation. One style or several, with an optional None,
 * a selection cap and full grid keyboard support: the arrow keys move by column and row.
 */
function StylePicker({
  styles,
  value: valueProp,
  defaultValue = [],
  onValueChange,
  multiple = false,
  max,
  noneOption = false,
  columns,
  loading = false,
  loadingCount = 8,
  empty,
  disabled = false,
  label = "Style",
  className,
  style,
  ...props
}: StylePickerProps) {
  const [valueState, setValueState] = React.useState(defaultValue)
  const value = valueProp ?? valueState
  const setValue = (next: string[]) => {
    if (valueProp === undefined) setValueState(next)
    onValueChange?.(next)
  }

  const gridRef = React.useRef<HTMLDivElement>(null)
  const tileRefs = React.useRef(new Map<string, HTMLButtonElement>())
  const noneLabel = typeof noneOption === "string" ? noneOption : "None"
  const tiles: StylePreset[] = [...(noneOption ? [{ id: NONE, label: noneLabel }] : []), ...styles]
  const isChecked = (id: string) => (id === NONE ? value.length === 0 : value.includes(id))
  const atMax = multiple && max !== undefined && value.length >= max
  const isBlocked = (preset: StylePreset) =>
    disabled || Boolean(preset.disabled) || (atMax && preset.id !== NONE && !isChecked(preset.id))

  const toggle = (id: string) => {
    if (id === NONE) return setValue([])
    if (!multiple) return setValue([id])
    if (value.includes(id)) return setValue(value.filter((v) => v !== id))
    if (atMax) return
    setValue([...value, id])
  }

  // Roving focus: one tab stop, remembered as you move.
  const [focusId, setFocusId] = React.useState<string>()
  const firstChecked = tiles.find((t) => isChecked(t.id) && !isBlocked(t))?.id
  const stop =
    (focusId && tiles.some((t) => t.id === focusId) ? focusId : undefined) ??
    firstChecked ??
    tiles.find((t) => !isBlocked(t))?.id

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = tiles.findIndex((t) => t.id === (focusId ?? stop))
    if (index < 0) return
    const cols = columnCount(gridRef.current)
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
    const deltas: Record<string, number> = {
      ArrowRight: rtl ? -1 : 1,
      ArrowLeft: rtl ? 1 : -1,
      ArrowDown: cols,
      ArrowUp: -cols,
    }
    let next: number | undefined
    if (event.key in deltas) {
      const target = index + (deltas[event.key] ?? 0)
      // Grids stop at their edges rather than wrapping, like a spreadsheet.
      if (target >= 0 && target < tiles.length) next = target
      else next = index
    } else if (event.key === "Home") next = event.ctrlKey ? 0 : index - (index % cols)
    else if (event.key === "End")
      next = event.ctrlKey
        ? tiles.length - 1
        : Math.min(tiles.length - 1, index - (index % cols) + cols - 1)
    if (next === undefined) return
    event.preventDefault()
    const tile = tiles[next]
    if (!tile) return
    setFocusId(tile.id)
    tileRefs.current.get(tile.id)?.focus()
    // Single select follows focus, like any radio group. Several styles need Space.
    if (!multiple && !isBlocked(tile)) toggle(tile.id)
  }

  const gridStyle: React.CSSProperties = {
    gridTemplateColumns: columns
      ? `repeat(${columns}, minmax(0, 1fr))`
      : "repeat(auto-fill, minmax(min(6rem, 100%), 1fr))",
    ...style,
  }

  if (loading) {
    return (
      <div
        data-slot="style-picker"
        data-loading=""
        aria-busy="true"
        className={cn("grid gap-3", className)}
        style={gridStyle}
        {...props}
      >
        {Array.from({ length: loadingCount }, (_, i) => (
          <div key={i} aria-hidden="true" className="flex flex-col gap-2">
            <span className="bg-chatcn-fill rounded-chatcn-md aspect-square" />
            <span className="bg-chatcn-fill rounded-chatcn-xs h-3 w-3/5" />
          </div>
        ))}
        <span className="sr-only">Loading styles</span>
      </div>
    )
  }

  if (styles.length === 0) {
    return (
      <div
        data-slot="style-picker"
        data-empty=""
        className={cn(
          "border-chatcn-border rounded-chatcn-lg flex flex-col items-center gap-1 border border-dashed px-6 py-8 text-center",
          className,
        )}
        {...props}
      >
        {empty ?? (
          <>
            <PaletteIcon aria-hidden="true" className="text-chatcn-fg-subtle mb-1.5 size-5" />
            <p className="chatcn-text-14 text-chatcn-fg font-medium">No styles yet</p>
            <p className="chatcn-text-13 text-chatcn-fg-muted max-w-64 text-pretty">
              Save a look from any image you like and it shows up here.
            </p>
          </>
        )}
      </div>
    )
  }

  const count = value.length
  return (
    <div data-slot="style-picker" className={cn("flex flex-col gap-2.5", className)} {...props}>
      {multiple && max !== undefined ? (
        <p
          aria-live="polite"
          className="chatcn-text-12 text-chatcn-fg-subtle flex items-center gap-1.5 tabular-nums"
        >
          <span className={cn(atMax && "text-chatcn-fg font-medium")}>
            {count} of {max}
          </span>
          <span>{atMax ? "selected. Remove one to pick another." : "selected"}</span>
        </p>
      ) : null}
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useAriaPropsSupportedByRole: a radiogroup or a group of checkboxes with grid keyboard movement */}
      <div
        ref={gridRef}
        role={multiple ? "group" : "radiogroup"}
        aria-label={label}
        aria-disabled={disabled || undefined}
        onKeyDown={onKeyDown}
        className="grid gap-x-3 gap-y-3.5"
        style={gridStyle}
      >
        {tiles.map((preset) => {
          const checked = isChecked(preset.id)
          const blocked = isBlocked(preset)
          const none = preset.id === NONE
          return (
            // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a radio or a checkbox, by `multiple`
            <button
              key={preset.id}
              ref={(node) => {
                if (node) tileRefs.current.set(preset.id, node)
                else tileRefs.current.delete(preset.id)
              }}
              type="button"
              role={multiple ? "checkbox" : "radio"}
              aria-checked={checked}
              aria-disabled={blocked || undefined}
              aria-label={
                preset.description ? `${preset.label}, ${preset.description}` : preset.label
              }
              tabIndex={stop === preset.id ? 0 : -1}
              data-checked={checked ? "" : undefined}
              data-disabled={blocked ? "" : undefined}
              onFocus={() => setFocusId(preset.id)}
              onClick={() => {
                if (!blocked) toggle(preset.id)
              }}
              onKeyDown={(event) => {
                if ((event.key === " " || event.key === "Enter") && !blocked) {
                  event.preventDefault()
                  toggle(preset.id)
                }
              }}
              className={cn(
                "group/tile chatcn-focus rounded-chatcn-md flex min-w-0 flex-col gap-2 text-start outline-offset-4",
                "data-[disabled]:cursor-not-allowed",
              )}
            >
              <span
                className={cn(
                  "bg-chatcn-fill rounded-chatcn-md relative isolate block aspect-square w-full overflow-hidden",
                  "ease-chatcn-out group-active/tile:not-group-data-[disabled]/tile:scale-[0.98] transition-[scale,opacity] duration-150 group-active/tile:duration-100",
                  "group-data-[disabled]/tile:opacity-40",
                )}
              >
                {none ? (
                  <span className="text-chatcn-fg-faint absolute inset-0 grid place-items-center">
                    <BanIcon className="size-5" />
                  </span>
                ) : (
                  <Thumbnail preset={preset} />
                )}
                {/* Hover veil, gated to real pointers. */}
                <span
                  aria-hidden="true"
                  className="bg-chatcn-alpha-200 [@media(hover:hover)_and_(pointer:fine)]:group-hover/tile:not-group-data-[disabled]/tile:opacity-100 pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-150"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_var(--chatcn-alpha-400)] forced-colors:outline-1 forced-colors:outline-solid"
                />
                {/* Selected: a 2 px accent ring with a gap of canvas inside it. */}
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute inset-0 rounded-[inherit]",
                    "shadow-[inset_0_0_0_2px_var(--chatcn-accent),inset_0_0_0_4px_var(--chatcn-bg)]",
                    "ease-chatcn-out transition-opacity duration-150",
                    checked ? "opacity-100" : "opacity-0",
                    "forced-colors:border-2 forced-colors:border-[Highlight]",
                    !checked && "forced-colors:hidden",
                  )}
                />
                {checked && !none ? (
                  <span
                    aria-hidden="true"
                    className="bg-chatcn-accent text-chatcn-accent-fg shadow-chatcn-xs absolute end-2 top-2 grid size-5 place-items-center rounded-full motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
                  >
                    <CheckIcon className="size-3" />
                  </span>
                ) : null}
              </span>
              <span className="flex min-w-0 flex-col gap-0.5 px-0.5">
                <span
                  className={cn(
                    "chatcn-text-13 truncate font-medium",
                    checked ? "text-chatcn-fg" : "text-chatcn-fg-muted",
                    "group-data-[disabled]/tile:opacity-60",
                  )}
                >
                  {preset.label}
                </span>
                {preset.description ? (
                  <span className="chatcn-text-12 text-chatcn-fg-subtle truncate">
                    {preset.description}
                  </span>
                ) : null}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export type { StylePickerProps, StylePreset }
export { StylePicker }
