"use client"

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import * as React from "react"
import { Kbd } from "@/components/ui/chatcn/kbd"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  hotkeyAria,
  hotkeyKeys,
  useApplePlatform,
  useChatcnHotkeys,
} from "@/hooks/use-chatcn-hotkeys"
import {
  fuzzyMatch,
  type MatchRange,
  splitByRanges,
  useChatcnShellFuzzy,
} from "@/hooks/use-chatcn-shell-fuzzy"
import { SearchIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Motion
 *
 * The palette is opened dozens of times a day, mostly from the keyboard, so it follows Raycast:
 * opened or closed with a key, it appears and leaves instantly. Opened with a pointer, it fades
 * in over 150 ms (opacity only, no scale) and out over 110 ms. The list height follows the
 * results over 150 ms so the panel never jumps; reduced motion snaps it.
 * -----------------------------------------------------------------------------------------------*/

type Modality = "keyboard" | "pointer"

let lastModality: Modality = "keyboard"
let tracking = false

/** Remembers whether the last interaction was a key or a pointer, for open and close motion. */
function trackModality() {
  if (tracking || typeof document === "undefined") return
  tracking = true
  document.addEventListener("keydown", () => (lastModality = "keyboard"), true)
  document.addEventListener("pointerdown", () => (lastModality = "pointer"), true)
}

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface CommandPaletteItem {
  id: string
  /** The searchable, emphasized text. */
  label: string
  /** Group id. Items without one go in an unlabeled group at the top. */
  group?: string
  /** 16 px icon before the label. */
  icon?: React.ReactNode
  /** A hotkey string such as `mod+shift+o`, rendered as platform-aware keys. */
  shortcut?: string
  /** Muted text at the end of the row, for example a date or "Model". */
  hint?: React.ReactNode
  /** Extra words that match without being shown: synonyms, ids, file names. */
  keywords?: string
  disabled?: boolean
  /** Keep the palette open after selecting, for toggles. */
  keepOpen?: boolean
  onSelect?: () => void
}

interface CommandPaletteGroup {
  id: string
  /** Sentence case: "Chats", "Actions", "Models". */
  label: string
  /** Rows shown while the query is empty. Searching shows every match. */
  emptyLimit?: number
  /** Only show this group once the user types. */
  searchOnly?: boolean
}

interface CommandPaletteProps {
  items: CommandPaletteItem[]
  /** Group order and labels. Groups not listed follow in order of appearance. */
  groups?: CommandPaletteGroup[]
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** The query. Controlled with `onQueryChange`, for example to fetch chats from a server. */
  query?: string
  defaultQuery?: string
  onQueryChange?: (query: string) => void
  /** Rank and filter `items` by the query. Turn off when the server already filtered them. */
  filter?: boolean
  /** Shows a spinner in the field after 200 ms, and "Searching…" while there are no rows. */
  loading?: boolean
  /** Toggles the palette from anywhere. Default `mod+k`. Pass `null` to bind nothing. */
  hotkey?: string | null
  /** Called after an item's own `onSelect`. */
  onSelect?: (item: CommandPaletteItem) => void
  placeholder?: string
  /** Accessible name of the dialog. Default "Command palette". */
  label?: string
  /** Under "No results for …". */
  emptyHint?: React.ReactNode
  /** Replaces the key hints at the bottom. Pass `false` to hide them. */
  footer?: React.ReactNode | false
  /** Force Mac or PC key labels, for screenshots. Detected by default. */
  apple?: boolean
  /** Portal container. Defaults to `document.body`. */
  container?: DialogPrimitive.Portal.Props["container"]
  className?: string
}

interface RankedItem {
  item: CommandPaletteItem
  ranges: MatchRange[]
  score: number
}

interface RenderedGroup {
  id: string
  label?: string
  rows: RankedItem[]
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

function useControllable<T>(prop: T | undefined, initial: T, onChange?: (value: T) => void) {
  const [state, setState] = React.useState(initial)
  const value = prop !== undefined ? prop : state
  const set = React.useCallback(
    (next: T) => {
      if (prop === undefined) setState(next)
      onChange?.(next)
    },
    [prop, onChange],
  )
  return [value, set] as const
}

/** True only after `active` has held for `delay` ms, so fast results never flash a spinner. */
function useDelayed(active: boolean, delay = 200) {
  const [shown, setShown] = React.useState(false)
  React.useEffect(() => {
    if (!active) {
      setShown(false)
      return
    }
    const id = window.setTimeout(() => setShown(true), delay)
    return () => window.clearTimeout(id)
  }, [active, delay])
  return shown
}

function Emphasis({ text, ranges }: { text: string; ranges: readonly MatchRange[] }) {
  if (!ranges.length) return <>{text}</>
  return (
    <>
      {splitByRanges(text, ranges).map((segment, i) =>
        segment.match ? (
          <mark key={i} className="text-chatcn-fg bg-transparent font-medium">
            {segment.text}
          </mark>
        ) : (
          <span key={i} className="text-chatcn-fg-muted">
            {segment.text}
          </span>
        ),
      )}
    </>
  )
}

/** Platform-aware keys for one hotkey string, as a row of `Kbd`s. */
function HotkeyKbds({
  combo,
  apple,
  className,
}: {
  combo: string
  apple: boolean
  className?: string
}) {
  return (
    <span aria-hidden="true" className={cn("flex shrink-0 items-center gap-0.5", className)}>
      {hotkeyKeys(combo, apple).map((key, i) => (
        <Kbd key={i}>{key}</Kbd>
      ))}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * CommandPalette
 * -----------------------------------------------------------------------------------------------*/

/**
 * Cmd/Ctrl+K: one field that finds chats, runs actions and switches models. Fuzzy matching with
 * the matched letters emphasized, groups with labels, shortcut hints, and full keyboard control:
 * arrows (or Ctrl+N and Ctrl+P) move, Home and End jump, Enter runs, Escape closes.
 */
function CommandPalette({
  items,
  groups = [],
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  query: queryProp,
  defaultQuery = "",
  onQueryChange,
  filter = true,
  loading = false,
  hotkey = "mod+k",
  onSelect,
  placeholder = "Search chats, actions and models…",
  label = "Command palette",
  emptyHint = "Try fewer letters, or a word from the chat title.",
  footer,
  apple: appleProp,
  container,
  className,
}: CommandPaletteProps) {
  const detectedApple = useApplePlatform()
  const apple = appleProp ?? detectedApple
  const [open, setOpenState] = useControllable(openProp, defaultOpen, onOpenChange)
  const [query, setQuery] = useControllable(queryProp, defaultQuery, onQueryChange)
  const [cursorState, setCursorState] = React.useState({ query: defaultQuery, index: -1 })
  const inputRef = React.useRef<HTMLInputElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)
  const contentRef = React.useRef<HTMLDivElement>(null)
  const baseId = React.useId()
  const listboxId = `${baseId}-listbox`

  React.useEffect(trackModality, [])

  // Decide the motion for this open or close at the moment it flips. Starts instant, so a palette
  // that renders open never fades in.
  const [instant, setInstant] = React.useState(true)
  const [prevOpen, setPrevOpen] = React.useState(open)
  if (prevOpen !== open) {
    setPrevOpen(open)
    setInstant(lastModality === "keyboard")
  }

  const setOpen = React.useCallback(
    (next: boolean) => {
      setOpenState(next)
      if (next) {
        // A fresh palette every time: empty query, first row active.
        if (queryProp === undefined) setQuery("")
        setCursorState({ query: "", index: -1 })
      }
    },
    [setOpenState, setQuery, queryProp],
  )

  const openRef = React.useRef(open)
  openRef.current = open
  useChatcnHotkeys(
    hotkey
      ? {
          [hotkey]: () => {
            lastModality = "keyboard"
            setOpen(!openRef.current)
          },
        }
      : {},
  )

  /* Ranking --------------------------------------------------------------------------------*/

  const searching = query.trim().length > 0
  const ranked = useChatcnShellFuzzy(
    items,
    filter ? query : "",
    (item) => item.label,
    (item) => item.keywords,
  )

  const rendered = React.useMemo<RenderedGroup[]>(() => {
    const meta = new Map(groups.map((g, i) => [g.id, { ...g, order: i }]))
    const buckets = new Map<string, RenderedGroup & { best: number; order: number }>()
    const appearance: string[] = []
    for (const r of ranked) {
      const key = r.item.group ?? ""
      let bucket = buckets.get(key)
      if (!bucket) {
        const g = meta.get(key)
        if (!searching && g?.searchOnly) continue
        if (!appearance.includes(key)) appearance.push(key)
        bucket = {
          id: key,
          label: g?.label ?? (key || undefined),
          rows: [],
          best: r.score,
          order: g ? g.order : groups.length + appearance.indexOf(key),
        }
        buckets.set(key, bucket)
      }
      const limit = meta.get(key)?.emptyLimit
      if (!searching && limit !== undefined && bucket.rows.length >= limit) continue
      bucket.rows.push(r)
    }
    const list = [...buckets.values()].filter((b) => b.rows.length > 0)
    // Ungrouped first; while searching, the group with the best match leads.
    list.sort((a, b) => {
      if (a.id === "" || b.id === "") return a.id === "" ? -1 : 1
      return searching && filter ? b.best - a.best || a.order - b.order : a.order - b.order
    })
    return list
  }, [ranked, groups, searching, filter])

  const flat = React.useMemo(() => rendered.flatMap((g) => g.rows), [rendered])
  const enabledIndexes = React.useMemo(
    () => flat.map((r, i) => (r.item.disabled ? -1 : i)).filter((i) => i !== -1),
    [flat],
  )

  // The cursor belongs to the query it was set for: a new query always starts at the top match.
  const cursor = cursorState.query === query ? cursorState.index : -1
  const active =
    cursor !== -1 && flat[cursor] && !flat[cursor]?.item.disabled
      ? cursor
      : (enabledIndexes[0] ?? -1)
  const setActiveIndex = (index: number) => setCursorState({ query, index })
  const optionId = (i: number) => `${baseId}-option-${i}`

  /* List height ---------------------------------------------------------------------------*/

  const [height, setHeight] = React.useState<number>()
  const [measured, setMeasured] = React.useState(false)
  React.useLayoutEffect(() => {
    if (!open) {
      setMeasured(false)
      setHeight(undefined)
      return
    }
    const node = contentRef.current
    if (!node) return
    const update = () => setHeight(node.offsetHeight)
    update()
    // Enable the height transition only after the first measurement, so opening never grows.
    const frame = requestAnimationFrame(() => setMeasured(true))
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [open])

  /* Selection -----------------------------------------------------------------------------*/

  const select = (index: number) => {
    const row = flat[index]
    if (!row || row.item.disabled) return
    row.item.onSelect?.()
    onSelect?.(row.item)
    if (!row.item.keepOpen) {
      lastModality = "keyboard"
      setOpen(false)
    }
  }

  const move = (to: number) => {
    if (!enabledIndexes.length) return
    setActiveIndex(to)
    const el = document.getElementById(optionId(to))
    // Instant: arrow-key movement never animates, and the scroll is never smooth.
    el?.scrollIntoView({ block: "nearest" })
  }

  const step = (dir: 1 | -1) => {
    if (!enabledIndexes.length) return
    const at = enabledIndexes.indexOf(active)
    const next =
      at === -1
        ? enabledIndexes[0]
        : enabledIndexes[(at + dir + enabledIndexes.length) % enabledIndexes.length]
    if (next !== undefined) move(next)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    const ctrlOnly = event.ctrlKey && !event.metaKey && !event.altKey
    if (event.key === "ArrowDown" || (ctrlOnly && event.key === "n")) {
      event.preventDefault()
      step(1)
    } else if (event.key === "ArrowUp" || (ctrlOnly && event.key === "p")) {
      event.preventDefault()
      step(-1)
    } else if (event.key === "Home" && !event.shiftKey) {
      event.preventDefault()
      const first = enabledIndexes[0]
      if (first !== undefined) move(first)
    } else if (event.key === "End" && !event.shiftKey) {
      event.preventDefault()
      const last = enabledIndexes[enabledIndexes.length - 1]
      if (last !== undefined) move(last)
    } else if (event.key === "Enter") {
      event.preventDefault()
      if (active !== -1) select(active)
    }
  }

  // Hover moves the highlight only when the pointer itself moves, never when the list scrolls
  // under a still pointer during keyboard navigation.
  const pointer = React.useRef<{ x: number; y: number } | null>(null)
  const onPointerMove = (event: React.PointerEvent, index: number) => {
    const last = pointer.current
    pointer.current = { x: event.clientX, y: event.clientY }
    if (last && last.x === event.clientX && last.y === event.clientY) return
    if (index !== active && !flat[index]?.item.disabled) setActiveIndex(index)
  }

  /* Status --------------------------------------------------------------------------------*/

  const showSpinner = useDelayed(loading)
  const resultsLabel = searching
    ? loading && !flat.length
      ? ""
      : flat.length === 0
        ? `No results for ${query.trim()}`
        : `${flat.length} ${flat.length === 1 ? "result" : "results"}`
    : ""
  const [announcement, setAnnouncement] = React.useState("")
  React.useEffect(() => {
    const id = window.setTimeout(() => setAnnouncement(resultsLabel), 400)
    return () => window.clearTimeout(id)
  }, [resultsLabel])

  let index = -1

  return (
    <DialogPrimitive.Root
      open={open}
      // The document listeners already saw the key or pointer that caused this change.
      onOpenChange={(next) => setOpen(next)}
    >
      <DialogPrimitive.Portal container={container}>
        <DialogPrimitive.Backdrop
          data-slot="command-palette-backdrop"
          data-palette-instant={instant ? "" : undefined}
          className={cn(
            "bg-chatcn-scrim fixed inset-0 z-50",
            "ease-chatcn-out transition-opacity duration-150",
            "data-[ending-style]:opacity-0 data-[ending-style]:duration-110 data-[starting-style]:opacity-0",
            "data-[palette-instant]:transition-none",
          )}
        />
        <DialogPrimitive.Popup
          data-slot="command-palette"
          data-palette-instant={instant ? "" : undefined}
          aria-label={label}
          initialFocus={inputRef}
          className={cn(
            "bg-chatcn-surface text-chatcn-fg shadow-chatcn-xl rounded-chatcn-xl fixed top-[12dvh] left-1/2 z-50 -translate-x-1/2",
            "flex max-h-[calc(100dvh-14dvh-1rem)] w-[min(40rem,calc(100vw-2rem))] flex-col overflow-hidden outline-none",
            "ease-chatcn-out transition-opacity duration-150",
            "data-[ending-style]:opacity-0 data-[ending-style]:duration-110 data-[starting-style]:opacity-0",
            "data-[palette-instant]:transition-none",
            "forced-colors:outline-1 forced-colors:outline-solid",
            className,
          )}
        >
          <DialogPrimitive.Title className="sr-only">{label}</DialogPrimitive.Title>

          <div className="flex h-13 shrink-0 items-center gap-3 px-4 pointer-coarse:h-14">
            <SearchIcon aria-hidden="true" className="text-chatcn-fg-subtle size-4.5 shrink-0" />
            <input
              ref={inputRef}
              role="combobox"
              aria-expanded="true"
              aria-controls={listboxId}
              aria-autocomplete="list"
              aria-activedescendant={active !== -1 ? optionId(active) : undefined}
              aria-label={placeholder.replace(/…$/, "")}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              data-slot="command-palette-input"
              value={query}
              placeholder={placeholder}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onKeyDown}
              className={cn(
                "chatcn-text-15 text-chatcn-fg placeholder:text-chatcn-fg-subtle h-full min-w-0 flex-1 bg-transparent outline-none",
                "pointer-coarse:chatcn-text-16",
              )}
            />
            {showSpinner ? (
              <Spinner label="Searching" className="text-chatcn-fg-subtle size-4" />
            ) : null}
          </div>

          <div
            ref={listRef}
            data-slot="command-palette-list"
            data-measured={measured ? "" : undefined}
            className={cn(
              "border-chatcn-border chatcn-scroll min-h-0 overflow-y-auto overscroll-contain border-t",
              "chatcn-scroll max-h-[min(25rem,60dvh)]",
              "data-[measured]:ease-chatcn-out data-[measured]:transition-[height] data-[measured]:duration-150 motion-reduce:transition-none",
            )}
            style={height !== undefined ? { height } : undefined}
          >
            <div ref={contentRef}>
              <div
                id={listboxId}
                role="listbox"
                aria-label="Results"
                className={cn("flex flex-col p-2", flat.length === 0 && "hidden")}
              >
                {rendered.map((group) => {
                  const labelId = `${baseId}-group-${group.id || "top"}`
                  return (
                    // biome-ignore lint/a11y/useSemanticElements: option groups inside a listbox
                    <div
                      key={group.id || "top"}
                      role="group"
                      aria-labelledby={group.label ? labelId : undefined}
                      className="flex flex-col not-first:mt-2"
                    >
                      {group.label ? (
                        <div
                          id={labelId}
                          className="chatcn-text-12 text-chatcn-fg-subtle flex h-8 items-center px-2 font-medium select-none"
                        >
                          {group.label}
                        </div>
                      ) : null}
                      {group.rows.map((row) => {
                        index++
                        const i = index
                        const isActive = i === active
                        const { item } = row
                        return (
                          // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/useFocusableInteractive: focus stays on the combobox, which handles the keys (aria-activedescendant)
                          <div
                            key={item.id}
                            id={optionId(i)}
                            role="option"
                            aria-selected={isActive}
                            aria-disabled={item.disabled || undefined}
                            aria-keyshortcuts={
                              item.shortcut ? hotkeyAria(item.shortcut) : undefined
                            }
                            data-slot="command-palette-item"
                            data-active={isActive ? "" : undefined}
                            onPointerMove={(event) => onPointerMove(event, i)}
                            onPointerDown={(event) => event.preventDefault()}
                            onClick={() => select(i)}
                            className={cn(
                              "rounded-chatcn-md flex h-10 cursor-default items-center gap-3 px-2 select-none",
                              "chatcn-text-14 text-chatcn-fg",
                              "data-[active]:bg-chatcn-fill-hover",
                              "aria-disabled:opacity-50",
                              "[&_svg]:size-4 [&_svg]:shrink-0",
                              "pointer-coarse:min-h-11",
                            )}
                          >
                            {item.icon ? (
                              <span
                                aria-hidden="true"
                                className={cn(
                                  "text-chatcn-fg-subtle grid size-4 shrink-0 place-items-center",
                                  isActive && "text-chatcn-fg",
                                )}
                              >
                                {item.icon}
                              </span>
                            ) : null}
                            <span className="min-w-0 flex-1 truncate">
                              <Emphasis
                                text={item.label}
                                ranges={
                                  !searching
                                    ? []
                                    : filter
                                      ? row.ranges
                                      : // Pre-filtered items still show what matched.
                                        (fuzzyMatch(query.trim(), item.label)?.ranges ?? [])
                                }
                              />
                            </span>
                            {item.hint ? (
                              <span className="chatcn-text-13 text-chatcn-fg-subtle shrink-0 tabular-nums">
                                {item.hint}
                              </span>
                            ) : null}
                            {item.shortcut ? (
                              <HotkeyKbds combo={item.shortcut} apple={apple} />
                            ) : null}
                          </div>
                        )
                      })}
                    </div>
                  )
                })}
              </div>

              {flat.length === 0 ? (
                <div
                  data-slot="command-palette-empty"
                  className="flex flex-col items-center gap-1 px-6 py-10 text-center"
                >
                  {loading ? (
                    <p className="chatcn-text-14 text-chatcn-fg-muted">Searching…</p>
                  ) : searching ? (
                    <>
                      <p className="chatcn-text-14 text-chatcn-fg text-balance">
                        No results for “{query.trim()}”
                      </p>
                      {emptyHint ? (
                        <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
                          {emptyHint}
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <p className="chatcn-text-14 text-chatcn-fg-muted">Type to search.</p>
                  )}
                </div>
              ) : null}
            </div>
          </div>

          {footer === false ? null : (
            <div
              data-slot="command-palette-footer"
              className="border-chatcn-border chatcn-text-12 text-chatcn-fg-subtle flex h-10 shrink-0 items-center gap-4 border-t px-4 pointer-coarse:hidden"
            >
              {footer ?? (
                <>
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="flex gap-0.5">
                      <Kbd>↑</Kbd>
                      <Kbd>↓</Kbd>
                    </span>
                    Navigate
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Kbd aria-hidden="true">↵</Kbd>
                    Open
                  </span>
                  <span className="ms-auto flex items-center gap-1.5">
                    <Kbd aria-hidden="true">Esc</Kbd>
                    Close
                  </span>
                </>
              )}
            </div>
          )}

          <span aria-live="polite" className="sr-only">
            {announcement}
          </span>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/* -------------------------------------------------------------------------------------------------
 * CommandPaletteTrigger
 * -----------------------------------------------------------------------------------------------*/

interface CommandPaletteTriggerProps extends React.ComponentProps<"button"> {
  /** Shown as a hint after the label. Default `mod+k`. Pass `null` to hide it. */
  hotkey?: string | null
  apple?: boolean
}

/**
 * A quiet search-field-shaped button that opens the palette: "Search…" and the shortcut. Pass
 * `onClick={() => setOpen(true)}`; a pointer open fades in, a keyboard open is instant.
 */
function CommandPaletteTrigger({
  hotkey = "mod+k",
  apple: appleProp,
  className,
  children = "Search…",
  ...props
}: CommandPaletteTriggerProps) {
  const detectedApple = useApplePlatform()
  const apple = appleProp ?? detectedApple
  return (
    <button
      type="button"
      data-slot="command-palette-trigger"
      aria-keyshortcuts={hotkey ? hotkeyAria(hotkey) : undefined}
      className={cn(
        "chatcn-focus rounded-chatcn-md bg-chatcn-fill text-chatcn-fg-subtle chatcn-text-14 flex h-8 w-full min-w-0 items-center gap-2 ps-2.5 pe-1.5 text-start",
        "ease-chatcn-standard hover:bg-chatcn-fill-hover hover:text-chatcn-fg-muted transition-[background-color,color] duration-150",
        "pointer-coarse:h-11",
        className,
      )}
      {...props}
    >
      <SearchIcon aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hotkey ? (
        <HotkeyKbds combo={hotkey} apple={apple} className="pointer-coarse:hidden" />
      ) : null}
    </button>
  )
}

export type {
  CommandPaletteGroup,
  CommandPaletteItem,
  CommandPaletteProps,
  CommandPaletteTriggerProps,
}
export { CommandPalette, CommandPaletteTrigger }
