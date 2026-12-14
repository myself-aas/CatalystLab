"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import {
  ChevronRightIcon,
  ChevronsUpDownIcon,
  LinkIcon,
  SearchIcon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type JsonPath = (string | number)[]

interface JsonViewerProps extends Omit<React.ComponentProps<"div">, "children"> {
  data: unknown
  /** Containers shallower than this start open. Default 1: the top level is open. */
  defaultExpandDepth?: number
  /** Show the search field and toolbar. On by default. */
  toolbar?: boolean
  /** Strings longer than this are cut with an expand control. Default 120. */
  maxStringLength?: number
  /** Children shown per container before a "Show more" row. Default 100. */
  pageSize?: number
  /** Height of the tree. Number means px. Default 360. */
  maxHeight?: number | string
  /** Accessible name for the tree. */
  label?: string
  /** Initial search, for example to point at one field. */
  defaultQuery?: string
}

type Kind = "object" | "array" | "string" | "number" | "boolean" | "null" | "undefined" | "other"

interface Row {
  type: "node"
  id: string
  path: JsonPath
  key: string | number | undefined
  value: unknown
  kind: Kind
  depth: number
  size: number
  parentId: string | null
  posinset: number
  setsize: number
}

type Line =
  | Row
  | { type: "close"; id: string; depth: number; kind: "object" | "array" }
  | { type: "more"; id: string; parentId: string; depth: number; remaining: number }

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

function kindOf(value: unknown): Kind {
  if (value === null) return "null"
  if (Array.isArray(value)) return "array"
  const t = typeof value
  if (t === "object") return "object"
  if (t === "string" || t === "number" || t === "boolean" || t === "undefined") return t
  return "other"
}

function entriesOf(value: unknown): [string | number, unknown][] {
  if (Array.isArray(value)) return value.map((v, i) => [i, v])
  if (value && typeof value === "object") return Object.entries(value as Record<string, unknown>)
  return []
}

/** JSONPath: `$.items[0].name`, with bracket notation for keys that are not identifiers. */
function formatPath(path: JsonPath) {
  let out = "$"
  for (const seg of path) {
    if (typeof seg === "number") out += `[${seg}]`
    else if (/^[A-Za-z_$][\w$]*$/.test(seg)) out += `.${seg}`
    else out += `[${JSON.stringify(seg)}]`
  }
  return out
}

function stringify(value: unknown) {
  if (typeof value === "string") return value
  if (value === undefined) return "undefined"
  try {
    return JSON.stringify(value, null, 2) ?? String(value)
  } catch {
    return String(value)
  }
}

/** Ids of every container up to `depth`, for the initial open state. */
function containersTo(data: unknown, depth: number) {
  const ids = new Set<string>()
  const walk = (value: unknown, path: JsonPath, d: number) => {
    if (d >= depth) return
    for (const [k, v] of entriesOf(value)) {
      const child = [...path, k]
      const kind = kindOf(v)
      if (kind === "object" || kind === "array") {
        ids.add(formatPath(child))
        walk(v, child, d + 1)
      }
    }
  }
  walk(data, [], 0)
  return ids
}

/** Paths whose key or primitive value contains `query`, plus every ancestor id of a match. */
function search(data: unknown, query: string) {
  const q = query.toLowerCase()
  const matches: string[] = []
  const ancestors = new Set<string>()
  const walk = (value: unknown, path: JsonPath, chain: string[]) => {
    for (const [k, v] of entriesOf(value)) {
      const child = [...path, k]
      const id = formatPath(child)
      const kind = kindOf(v)
      const keyHit = typeof k === "string" && k.toLowerCase().includes(q)
      const valueHit = kind !== "object" && kind !== "array" && String(v).toLowerCase().includes(q)
      if (keyHit || valueHit) {
        matches.push(id)
        for (const a of chain) ancestors.add(a)
      }
      if (kind === "object" || kind === "array") walk(v, child, [...chain, id])
    }
  }
  walk(data, [], [])
  return { matches, ancestors }
}

function flatten(
  data: unknown,
  expanded: Set<string>,
  limits: Record<string, number>,
  pageSize: number,
): Line[] {
  const lines: Line[] = []
  const walk = (value: unknown, path: JsonPath, depth: number, parentId: string | null) => {
    const entries = entriesOf(value)
    const limit = parentId ? (limits[parentId] ?? pageSize) : (limits.$ ?? pageSize)
    entries.slice(0, limit).forEach(([k, v], i) => {
      const child = [...path, k]
      const id = formatPath(child)
      const kind = kindOf(v)
      const size = kind === "object" || kind === "array" ? entriesOf(v).length : 0
      lines.push({
        type: "node",
        id,
        path: child,
        key: k,
        value: v,
        kind,
        depth,
        size,
        parentId,
        posinset: i + 1,
        setsize: entries.length,
      })
      if ((kind === "object" || kind === "array") && size > 0 && expanded.has(id)) {
        walk(v, child, depth + 1, id)
        lines.push({ type: "close", id: `${id}:close`, depth, kind })
      }
    })
    if (entries.length > limit) {
      lines.push({
        type: "more",
        id: `${parentId ?? "$"}:more`,
        parentId: parentId ?? "$",
        depth,
        remaining: entries.length - limit,
      })
    }
  }
  const rootKind = kindOf(data)
  if (rootKind === "object" || rootKind === "array") walk(data, [], 0, null)
  else {
    lines.push({
      type: "node",
      id: "$",
      path: [],
      key: undefined,
      value: data,
      kind: rootKind,
      depth: 0,
      size: 0,
      parentId: null,
      posinset: 1,
      setsize: 1,
    })
  }
  return lines
}

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return text
  const lower = text.toLowerCase()
  const q = query.toLowerCase()
  const parts: React.ReactNode[] = []
  let i = 0
  let at = lower.indexOf(q)
  while (at >= 0) {
    if (at > i) parts.push(text.slice(i, at))
    parts.push(
      <mark
        key={at}
        className="bg-chatcn-fill-active text-chatcn-fg rounded-[2px] shadow-[0_0_0_1px_var(--chatcn-border-strong)]"
      >
        {text.slice(at, at + q.length)}
      </mark>,
    )
    i = at + q.length
    at = lower.indexOf(q, i)
  }
  if (i < text.length) parts.push(text.slice(i))
  return <>{parts}</>
}

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`

/* -------------------------------------------------------------------------------------------------
 * Value
 * -----------------------------------------------------------------------------------------------*/

function Value({
  row,
  open,
  query,
  fullString,
  maxStringLength,
  onExpandString,
}: {
  row: Row
  open: boolean
  query: string
  fullString: boolean
  maxStringLength: number
  onExpandString: () => void
}) {
  const { kind, value, size } = row
  if (kind === "object" || kind === "array") {
    const [l, r] = kind === "array" ? ["[", "]"] : ["{", "}"]
    if (size === 0) return <span className="text-chatcn-fg-subtle">{`${l}${r}`}</span>
    if (open) return <span className="text-chatcn-fg-subtle">{l}</span>
    return (
      <span className="text-chatcn-fg-subtle">
        {l}
        <span className="chatcn-text-12 mx-1 font-sans">
          {kind === "array" ? plural(size, "item", "items") : plural(size, "key", "keys")}
        </span>
        {r}
      </span>
    )
  }
  if (kind === "string") {
    const text = value as string
    const cut = !fullString && text.length > maxStringLength
    const shown = cut ? text.slice(0, maxStringLength) : text
    return (
      <span className={cn("text-chatcn-green", fullString && "break-all whitespace-pre-wrap")}>
        <Highlight text={JSON.stringify(shown).slice(0, cut ? -1 : undefined)} query={query} />
        {cut ? (
          <>
            <span className="text-chatcn-fg-subtle">…"</span>
            <button
              type="button"
              tabIndex={-1}
              onClick={(event) => {
                event.stopPropagation()
                onExpandString()
              }}
              className={cn(
                "chatcn-text-12 text-chatcn-fg-subtle hover:text-chatcn-fg rounded-chatcn-xs ms-1.5 px-1 font-sans",
                "hover:bg-chatcn-fill-hover ease-chatcn-standard transition-colors duration-150",
              )}
            >
              {`+${(text.length - maxStringLength).toLocaleString()} chars`}
            </button>
          </>
        ) : null}
      </span>
    )
  }
  // Value types in subtle hues, the way browser devtools color them: strings green, numbers blue,
  // booleans purple, null gray. The quotes and literals still say the type without color.
  if (kind === "number" || kind === "boolean") {
    return (
      <span className={kind === "number" ? "text-chatcn-blue" : "text-chatcn-purple"}>
        <Highlight text={String(value)} query={query} />
      </span>
    )
  }
  return (
    <span className="text-chatcn-fg-subtle">
      <Highlight text={kind === "null" ? "null" : String(value)} query={query} />
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * JsonViewer
 * -----------------------------------------------------------------------------------------------*/

const INDENT = 16

function JsonViewer({
  data,
  defaultExpandDepth = 1,
  toolbar = true,
  maxStringLength = 120,
  pageSize = 100,
  maxHeight = 360,
  label = "JSON",
  defaultQuery = "",
  className,
  ...props
}: JsonViewerProps) {
  const [expanded, setExpanded] = React.useState(() => {
    const open = containersTo(data, defaultExpandDepth)
    if (defaultQuery) for (const id of search(data, defaultQuery).ancestors) open.add(id)
    return open
  })
  const [limits, setLimits] = React.useState<Record<string, number>>({})
  const [fullStrings, setFullStrings] = React.useState<Set<string>>(() => new Set())
  const [query, setQuery] = React.useState(defaultQuery)
  const [activeMatch, setActiveMatch] = React.useState(0)
  const [focusedId, setFocusedId] = React.useState<string | null>(null)
  const [announcement, setAnnouncement] = React.useState("")
  const rowRefs = React.useRef(new Map<string, HTMLDivElement>())
  const treeRef = React.useRef<HTMLDivElement>(null)
  const focusOnRender = React.useRef(false)
  const treeId = React.useId()

  React.useEffect(() => {
    if (!announcement) return
    const id = window.setTimeout(() => setAnnouncement(""), 1500)
    return () => window.clearTimeout(id)
  }, [announcement])

  const lines = React.useMemo(
    () => flatten(data, expanded, limits, pageSize),
    [data, expanded, limits, pageSize],
  )
  const rows = React.useMemo(() => lines.filter((l): l is Row => l.type === "node"), [lines])
  const found = React.useMemo(() => (query ? search(data, query) : null), [data, query])
  const matchSet = React.useMemo(() => new Set(found?.matches), [found])
  const activeId = found?.matches[activeMatch]
  const current = rows.find((r) => r.id === focusedId) ?? rows[0]

  // Move DOM focus only after keyboard navigation, never on pointer or search updates.
  React.useEffect(() => {
    if (!focusOnRender.current || !current) return
    focusOnRender.current = false
    rowRefs.current.get(current.id)?.focus({ preventScroll: true })
  }, [current])

  React.useEffect(() => {
    if (!activeId) return
    // Scroll the tree only, never the page around it.
    const row = rowRefs.current.get(activeId)
    const tree = treeRef.current
    if (!row || !tree) return
    const box = tree.getBoundingClientRect()
    const r = row.getBoundingClientRect()
    if (r.top < box.top) tree.scrollTop += r.top - box.top
    else if (r.bottom > box.bottom) tree.scrollTop += r.bottom - box.bottom
  }, [activeId])

  const toggle = (id: string, open?: boolean) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      const want = open ?? !next.has(id)
      if (want) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const runSearch = (value: string) => {
    setQuery(value)
    setActiveMatch(0)
    if (!value) return
    const { ancestors } = search(data, value)
    // Open the path to every match. The user can still close them afterwards.
    if (ancestors.size) setExpanded((prev) => new Set([...prev, ...ancestors]))
  }

  const copy = (text: string, message: string) => {
    navigator.clipboard
      ?.writeText(text)
      .then(() => setAnnouncement(message))
      .catch(() => setAnnouncement("Copy failed. Allow clipboard access and try again."))
  }

  const focusRow = (row: Row | undefined) => {
    if (!row) return
    focusOnRender.current = true
    setFocusedId(row.id)
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!current || event.target !== rowRefs.current.get(current.id)) return
    const index = rows.indexOf(current)
    const isContainer = (current.kind === "object" || current.kind === "array") && current.size > 0
    const open = expanded.has(current.id)
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
    const inward = rtl ? "ArrowLeft" : "ArrowRight"
    const outward = rtl ? "ArrowRight" : "ArrowLeft"
    let handled = true
    switch (event.key) {
      case "ArrowDown":
        focusRow(rows[index + 1])
        break
      case "ArrowUp":
        focusRow(rows[index - 1])
        break
      case "Home":
        focusRow(rows[0])
        break
      case "End":
        focusRow(rows.at(-1))
        break
      case inward:
        if (isContainer && !open) toggle(current.id, true)
        else if (isContainer) focusRow(rows[index + 1])
        break
      case outward:
        if (isContainer && open) toggle(current.id, false)
        else focusRow(rows.find((r) => r.id === current.parentId))
        break
      case "Enter":
      case " ":
        if (isContainer) toggle(current.id)
        else if (current.kind === "string") {
          setFullStrings((prev) => new Set([...prev, current.id]))
        }
        break
      case "c":
        copy(stringify(current.value), "Copied value")
        break
      case "p":
        copy(formatPath(current.path), `Copied path ${formatPath(current.path)}`)
        break
      default:
        handled = false
    }
    if (handled) event.preventDefault()
  }

  const allOpen = rows.every(
    (r) => !((r.kind === "object" || r.kind === "array") && r.size > 0) || expanded.has(r.id),
  )
  const empty = data === undefined

  return (
    <div
      data-slot="json-viewer"
      className={cn(
        "rounded-chatcn-lg bg-chatcn-inset shadow-chatcn-border text-chatcn-fg flex flex-col overflow-hidden",
        "forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      {toolbar && !empty ? (
        <div className="border-chatcn-border/70 flex h-10 shrink-0 items-center gap-1 border-b ps-3 pe-1.5">
          <SearchIcon aria-hidden="true" className="text-chatcn-fg-subtle size-3.5 shrink-0" />
          <input
            type="search"
            value={query}
            aria-label="Search keys and values"
            aria-controls={treeId}
            placeholder="Search keys and values…"
            spellCheck={false}
            onChange={(event) => runSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query) {
                event.preventDefault()
                runSearch("")
              } else if (event.key === "Enter" && found?.matches.length) {
                event.preventDefault()
                const n = found.matches.length
                setActiveMatch((i) => (i + (event.shiftKey ? n - 1 : 1)) % n)
              }
            }}
            className={cn(
              "chatcn-text-13 text-chatcn-fg placeholder:text-chatcn-fg-subtle h-8 min-w-0 flex-1 bg-transparent px-1.5",
              "focus:outline-none [&::-webkit-search-cancel-button]:hidden",
            )}
          />
          {query ? (
            <>
              <span
                aria-live="polite"
                className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 px-1 tabular-nums"
              >
                {found?.matches.length
                  ? `${activeMatch + 1} of ${found.matches.length}`
                  : "No matches"}
              </span>
              <Button size="icon-xs" aria-label="Clear search" onClick={() => runSearch("")}>
                <XIcon />
              </Button>
            </>
          ) : null}
          <span aria-hidden="true" className="bg-chatcn-border mx-1 h-4 w-px shrink-0" />
          <Tooltip content={allOpen ? "Collapse all" : "Expand all"}>
            <Button
              size="icon-xs"
              aria-label={allOpen ? "Collapse all" : "Expand all"}
              onClick={() =>
                setExpanded(allOpen ? new Set() : containersTo(data, Number.POSITIVE_INFINITY))
              }
              className="pointer-coarse:size-11"
            >
              <ChevronsUpDownIcon />
            </Button>
          </Tooltip>
          <CopyButton
            size="icon-xs"
            label="Copy JSON"
            value={() => stringify(data)}
            className="pointer-coarse:size-11"
          />
        </div>
      ) : null}

      {empty ? (
        <p className="chatcn-text-13 text-chatcn-fg-subtle px-3 py-2.5">No data</p>
      ) : (
        <div
          ref={treeRef}
          id={treeId}
          role="tree"
          aria-label={label}
          onKeyDown={onKeyDown}
          style={{ maxHeight }}
          className="chatcn-text-13 chatcn-scroll overflow-auto p-1.5 font-mono leading-6"
        >
          {lines.map((line) => {
            if (line.type === "close") {
              return (
                <div
                  key={line.id}
                  aria-hidden="true"
                  className="text-chatcn-fg-subtle h-6"
                  style={{ paddingInlineStart: line.depth * INDENT + 22 }}
                >
                  {line.kind === "array" ? "]" : "}"}
                </div>
              )
            }
            if (line.type === "more") {
              return (
                <div
                  key={line.id}
                  role="none"
                  style={{ paddingInlineStart: line.depth * INDENT + 22 }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setLimits((prev) => ({
                        ...prev,
                        [line.parentId]: (prev[line.parentId] ?? pageSize) + pageSize,
                      }))
                    }
                    className={cn(
                      "chatcn-focus chatcn-text-12 text-chatcn-fg-muted hover:text-chatcn-fg rounded-chatcn-xs h-6 px-1 font-sans",
                      "hover:bg-chatcn-fill-hover ease-chatcn-standard transition-colors duration-150",
                    )}
                  >
                    Show {Math.min(pageSize, line.remaining).toLocaleString()} more of{" "}
                    {line.remaining.toLocaleString()}
                  </button>
                </div>
              )
            }
            const row = line
            const container = (row.kind === "object" || row.kind === "array") && row.size > 0
            const open = container && expanded.has(row.id)
            const focused = row.id === current?.id
            const isMatch = matchSet.has(row.id)
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the tree handles keys for every row
              <div
                key={row.id}
                ref={(el) => {
                  if (el) rowRefs.current.set(row.id, el)
                  else rowRefs.current.delete(row.id)
                }}
                role="treeitem"
                aria-level={row.depth + 1}
                aria-posinset={row.posinset}
                aria-setsize={row.setsize}
                aria-expanded={container ? open : undefined}
                aria-selected={focused}
                tabIndex={focused ? 0 : -1}
                data-match={isMatch || undefined}
                data-active-match={row.id === activeId || undefined}
                onClick={() => {
                  setFocusedId(row.id)
                  if (container) toggle(row.id)
                }}
                className={cn(
                  "group/row rounded-chatcn-xs relative flex min-h-6 cursor-default items-start pe-1 outline-none",
                  "[@media(hover:hover)_and_(pointer:fine)]:hover:bg-chatcn-fill",
                  "focus-visible:shadow-[inset_0_0_0_1.5px_var(--chatcn-accent)]",
                  // The current match: the lightest fill (value hues keep their contrast on it)
                  // and an accent edge at the start.
                  "data-[active-match]:bg-chatcn-fill",
                  "data-[active-match]:before:bg-chatcn-accent data-[active-match]:before:absolute data-[active-match]:before:inset-y-0.5 data-[active-match]:before:start-0 data-[active-match]:before:w-0.5 data-[active-match]:before:rounded-full data-[active-match]:before:content-['']",
                )}
                style={{ paddingInlineStart: row.depth * INDENT }}
              >
                <span aria-hidden="true" className="grid h-6 w-5.5 shrink-0 place-items-center">
                  {container ? (
                    <ChevronRightIcon
                      className={cn(
                        "text-chatcn-fg-subtle size-3.5 rtl:-scale-x-100",
                        open && "rotate-90 rtl:-rotate-90",
                      )}
                    />
                  ) : null}
                </span>
                <span className="min-w-0 flex-1 py-0">
                  {row.key !== undefined ? (
                    <>
                      <span
                        className={
                          typeof row.key === "number"
                            ? "text-chatcn-fg-subtle"
                            : "text-chatcn-fg-muted"
                        }
                      >
                        {typeof row.key === "number" ? (
                          row.key
                        ) : (
                          <Highlight text={JSON.stringify(row.key)} query={query} />
                        )}
                      </span>
                      <span className="text-chatcn-fg-subtle">: </span>
                    </>
                  ) : null}
                  <Value
                    row={row}
                    open={open}
                    query={query}
                    fullString={fullStrings.has(row.id)}
                    maxStringLength={maxStringLength}
                    onExpandString={() => setFullStrings((prev) => new Set([...prev, row.id]))}
                  />
                </span>
                {/* biome-ignore lint/a11y/noStaticElementInteractions: stops row toggling under the actions */}
                {/* biome-ignore lint/a11y/useKeyWithClickEvents: the actions have keyboard shortcuts on the row */}
                <span
                  onClick={(event) => event.stopPropagation()}
                  className={cn(
                    "bg-chatcn-inset rounded-chatcn-xs ms-2 flex h-6 shrink-0 items-center gap-0.5 opacity-0",
                    "group-hover/row:opacity-100 group-focus-visible/row:opacity-100 pointer-coarse:opacity-100",
                    "group-hover/row:bg-chatcn-fill",
                  )}
                >
                  <Tooltip content="Copy path" shortcut="P">
                    <Button
                      size="icon-xs"
                      tabIndex={-1}
                      aria-label={`Copy path ${formatPath(row.path)}`}
                      onClick={() =>
                        copy(formatPath(row.path), `Copied path ${formatPath(row.path)}`)
                      }
                      className="size-5 [&_svg]:size-3"
                    >
                      <LinkIcon />
                    </Button>
                  </Tooltip>
                  <CopyButton
                    size="icon-xs"
                    tabIndex={-1}
                    label="Copy value"
                    value={() => stringify(row.value)}
                    className="size-5 [&_svg]:size-3"
                  />
                </span>
              </div>
            )
          })}
        </div>
      )}
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  )
}

export type { JsonPath, JsonViewerProps }
export { formatPath, JsonViewer }
