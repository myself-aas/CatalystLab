"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { CopyButton } from "@/components/ui/chatcn/copy-button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/chatcn/popover"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { formatChatcnDuration, useChatcnElapsed } from "@/hooks/use-chatcn-elapsed"
import { useChatcnHighlight } from "@/hooks/use-chatcn-highlight"
import { type ChatcnTokenLine, chatcnTokenClass } from "@/lib/chatcn-highlighter"
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CircleCheckIcon,
  CircleStopIcon,
  CircleXIcon,
  DatabaseIcon,
  DownloadIcon,
  RotateCcwIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/** One value as a driver returns it. `null` and `undefined` both render as NULL. */
type SqlValue = string | number | bigint | boolean | Date | null | undefined | object

/** A row as an array in column order, or an object keyed by column name. */
type SqlRow = SqlValue[] | Record<string, SqlValue>

type SqlColumnType = "text" | "number" | "boolean" | "date" | "json"

interface SqlColumn {
  name: string
  /** Inferred from the values when omitted: numbers align to the end in tabular figures. */
  type?: SqlColumnType
  /** Custom cell content. Return a string to keep truncation and the full value popover. */
  format?: (value: SqlValue) => React.ReactNode
}

type SqlResultState = "running" | "done" | "error" | "canceled"

interface SqlResultError {
  /** The database message without the severity, for example `column "plan_tier" does not exist`. */
  message: string
  /** 1-based character offset into the query, as Postgres reports it. Draws a caret there. */
  position?: number
  /** Severity shown before the message. Defaults to `ERROR`. */
  severity?: string
  detail?: string
  /** How to fix it. Shown after the message. */
  hint?: string
  /** SQLSTATE or driver code, for example `42703`. */
  code?: string
}

interface SqlResultProps extends Omit<React.ComponentProps<"div">, "children" | "onError"> {
  query: string
  state?: SqlResultState
  /** Database or connection name, shown in the header. */
  database?: string
  /** Column names or definitions. Taken from the first object row when omitted. */
  columns?: ReadonlyArray<SqlColumn | string>
  rows?: ReadonlyArray<SqlRow>
  /** Total rows the query returned, when more exist than `rows` holds. */
  rowCount?: number
  /** Run time in ms once finished. */
  durationMs?: number
  /** Epoch ms when the query started. Drives the live timer while running. */
  startedAt?: number
  error?: SqlResultError | string
  /** 1-based page. Paging controls show when `page`, `pageSize` and `onPageChange` are set. */
  page?: number
  pageSize?: number
  onPageChange?: (page: number) => void
  /** Height of the result scroll area. Number means px. Default 360. */
  maxHeight?: number | string
  /** Queries longer than this many lines collapse behind Show full query. `false` turns it off. Default 6. */
  collapseAfter?: number | false
  /** Text longer than this truncates and opens its full value in a popover. Default 48. */
  truncateAfter?: number
  /** Row numbers in a gutter. Default true. */
  showRowNumbers?: boolean
  /** File name for Download CSV. Default `query-result.csv`. */
  exportFilename?: string
  /** Replaces the built-in download, for example to export every row from your server. */
  onDownload?: () => void
  /** Hide Copy as CSV and Download CSV. */
  hideExport?: boolean
  /** Shows Retry query on errors and Run again after a cancel. */
  onRetry?: () => void
  /** Shows Cancel query while running. */
  onCancel?: () => void
  /** `plain` sits inside a surface you already have. */
  variant?: "card" | "plain"
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const NBSP = " "
const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 })

function isNull(value: SqlValue): value is null | undefined {
  return value === null || value === undefined
}

function normalizeColumns(
  columns: SqlResultProps["columns"],
  rows: ReadonlyArray<SqlRow>,
): SqlColumn[] {
  const list: SqlColumn[] = columns
    ? columns.map((c) => (typeof c === "string" ? { name: c } : c))
    : (() => {
        const first = rows[0]
        if (!first) return []
        if (Array.isArray(first)) return first.map((_, i) => ({ name: `column_${i + 1}` }))
        return Object.keys(first).map((name) => ({ name }))
      })()
  return list.map((column, index) =>
    column.type ? column : { ...column, type: inferType(rows, index, column.name) },
  )
}

function cellAt(row: SqlRow, index: number, name: string): SqlValue {
  return Array.isArray(row) ? row[index] : (row as Record<string, SqlValue>)[name]
}

function inferType(rows: ReadonlyArray<SqlRow>, index: number, name: string): SqlColumnType {
  let type: SqlColumnType | undefined
  for (const row of rows) {
    const value = cellAt(row, index, name)
    if (isNull(value)) continue
    const next: SqlColumnType =
      typeof value === "number" || typeof value === "bigint"
        ? "number"
        : typeof value === "boolean"
          ? "boolean"
          : value instanceof Date
            ? "date"
            : typeof value === "object"
              ? "json"
              : "text"
    if (type && type !== next) return "text"
    type = next
  }
  return type ?? "text"
}

/** Plain text for a value: what CSV, copy and the popover use. NULL is an empty string. */
function valueText(value: SqlValue, pretty = false): string {
  if (isNull(value)) return ""
  if (value instanceof Date) return value.toISOString()
  if (typeof value === "object") {
    try {
      return JSON.stringify(value, null, pretty ? 2 : undefined) ?? ""
    } catch {
      return String(value)
    }
  }
  return String(value)
}

const CSV_SPECIAL = /[",\r\n]|^\s|\s$/

/**
 * Serializes a result as RFC 4180 CSV: fields with commas, quotes, line breaks or edge spaces are
 * quoted, quotes are doubled, NULL becomes an empty field and lines end with CRLF.
 */
function sqlResultToCsv(
  columns: ReadonlyArray<SqlColumn | string>,
  rows: ReadonlyArray<SqlRow>,
): string {
  const cols = columns.map((c) => (typeof c === "string" ? c : c.name))
  const field = (text: string) => (CSV_SPECIAL.test(text) ? `"${text.replace(/"/g, '""')}"` : text)
  const lines = [cols.map(field).join(",")]
  for (const row of rows) {
    lines.push(cols.map((name, i) => field(valueText(cellAt(row, i, name)))).join(","))
  }
  return lines.join("\r\n")
}

/** Saves CSV text as a file. The BOM makes spreadsheet apps read it as UTF-8. */
function downloadCsv(csv: string, filename = "query-result.csv") {
  const blob = new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

interface ErrorLocation {
  line: number
  column: number
  /** Characters to underline: the identifier or quoted name at the position. */
  length: number
}

/** Line and column (both 1-based) of a 1-based character offset, and the token it points at. */
function locate(query: string, position: number): ErrorLocation {
  const index = Math.max(0, position - 1)
  const before = query.slice(0, index)
  const line = before.split("\n").length
  const column = before.length - before.lastIndexOf("\n")
  const token = /^(?:"[^"\n]*"|[\w$.]+)/.exec(query.slice(index))
  return { line, column, length: Math.max(1, token?.[0].length ?? 1) }
}

/** Renders a token line with characters `start` to `end` underlined in red. */
function markRange(tokens: ChatcnTokenLine, start: number, end: number) {
  const out: React.ReactNode[] = []
  let offset = 0
  tokens.forEach((token, t) => {
    const from = offset
    const to = offset + token.content.length
    offset = to
    const cls = chatcnTokenClass[token.role]
    if (to <= start || from >= end) {
      out.push(
        <span key={t} className={cls}>
          {token.content}
        </span>,
      )
      return
    }
    const a = Math.max(start, from) - from
    const b = Math.min(end, to) - from
    const head = token.content.slice(0, a)
    const tail = token.content.slice(b)
    if (head)
      out.push(
        <span key={`${t}a`} className={cls}>
          {head}
        </span>,
      )
    out.push(
      <span
        key={`${t}b`}
        data-slot="sql-result-error-token"
        className={cn(
          cls,
          "decoration-chatcn-red underline decoration-wavy decoration-1 underline-offset-3",
        )}
      >
        {token.content.slice(a, b)}
      </span>,
    )
    if (tail)
      out.push(
        <span key={`${t}c`} className={cls}>
          {tail}
        </span>,
      )
  })
  return out
}

function plural(n: number, word: string) {
  return `${n.toLocaleString("en-US")}${NBSP}${n === 1 ? word : `${word}s`}`
}

/* -------------------------------------------------------------------------------------------------
 * Status glyph
 * -----------------------------------------------------------------------------------------------*/

function SqlResultGlyph({ state }: { state: SqlResultState }) {
  let glyph: React.ReactNode = <CircleCheckIcon />
  let tone = "text-chatcn-green"
  if (state === "running") {
    glyph = <Spinner />
    tone = "text-chatcn-blue"
  } else if (state === "error") {
    glyph = <CircleXIcon />
    tone = "text-chatcn-red"
  } else if (state === "canceled") {
    glyph = <CircleStopIcon />
    tone = "text-chatcn-fg-subtle"
  }
  return (
    <span
      data-slot="sql-result-status"
      className={cn("grid size-4 shrink-0 place-items-center [&_svg]:size-4", tone)}
    >
      <span
        key={state}
        className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
      >
        {glyph}
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Query
 * -----------------------------------------------------------------------------------------------*/

function SqlQuery({
  query,
  collapseAfter,
  errorAt,
}: {
  query: string
  collapseAfter: number | false
  errorAt?: ErrorLocation
}) {
  const source = query.replace(/\s+$/, "")
  const { lines } = useChatcnHighlight(source, "sql")
  const limit = collapseAfter === false ? Number.POSITIVE_INFINITY : collapseAfter
  // Two hidden lines are not worth a button.
  const collapsible = lines.length > limit + 2
  const [expanded, setExpanded] = React.useState(false)
  // The line with the error always stays in view.
  const shownCount = collapsible && !expanded ? Math.max(limit, errorAt?.line ?? 0) : lines.length
  const collapsed = shownCount < lines.length
  const id = React.useId()

  return (
    <div
      data-slot="sql-result-query"
      // Code reads left to right in every locale, so the strip and its controls do too.
      dir="ltr"
      className="bg-chatcn-inset border-chatcn-border group/query relative border-b"
    >
      <section aria-label="SQL query">
        <pre
          id={id}
          dir="ltr"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be reachable by keyboard
          tabIndex={0}
          className={cn(
            "chatcn-scroll chatcn-text-12 overflow-x-auto py-2.5 ps-3.5 pe-10 font-mono leading-5 whitespace-pre outline-none",
            "focus-visible:shadow-[inset_0_0_0_2px_var(--chatcn-accent)]",
            collapsed && "[mask-image:linear-gradient(to_bottom,black_55%,transparent)]",
          )}
        >
          <code className="flex w-max min-w-full flex-col">
            {lines.slice(0, shownCount).map((tokens, i) => {
              const number = i + 1
              return (
                <React.Fragment key={i}>
                  <span className="min-h-5">
                    {errorAt && errorAt.line === number
                      ? markRange(tokens, errorAt.column - 1, errorAt.column - 1 + errorAt.length)
                      : tokens.map((token, t) => (
                          <span key={t} className={chatcnTokenClass[token.role]}>
                            {token.content}
                          </span>
                        ))}
                  </span>
                  {errorAt && errorAt.line === number ? (
                    <span
                      data-slot="sql-result-caret"
                      aria-hidden="true"
                      className="text-chatcn-red min-h-5 font-medium select-none"
                    >
                      {" ".repeat(Math.max(0, errorAt.column - 1))}^
                    </span>
                  ) : null}
                </React.Fragment>
              )
            })}
          </code>
        </pre>
      </section>
      <CopyButton
        size="icon-xs"
        value={source}
        label="Copy query"
        className="text-chatcn-fg-subtle bg-chatcn-inset absolute end-2 top-2 pointer-coarse:size-11"
      />
      {collapsible ? (
        <div className={cn("flex ps-1.5 pb-1.5", collapsed && "-mt-2")}>
          <Button
            size="xs"
            aria-expanded={!collapsed}
            aria-controls={id}
            onClick={() => setExpanded((v) => !v)}
            className="text-chatcn-fg-muted pointer-coarse:h-11"
          >
            {collapsed ? (
              <>
                Show full query
                <span className="text-chatcn-fg-subtle font-normal tabular-nums">
                  {plural(lines.length, "line")}
                </span>
                <ChevronDownIcon />
              </>
            ) : (
              <>
                Show less
                <ChevronUpIcon />
              </>
            )}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Cells
 * -----------------------------------------------------------------------------------------------*/

function NullBadge() {
  return (
    <span className="rounded-chatcn-xs bg-chatcn-fill text-chatcn-fg-subtle chatcn-text-12 px-1 font-mono">
      <span aria-hidden="true">NULL</span>
      <span className="sr-only">null</span>
    </span>
  )
}

function FullValue({
  column,
  text,
  pretty,
  children,
}: {
  column: SqlColumn
  text: string
  pretty: string
  children: React.ReactNode
}) {
  const mono = column.type === "json"
  return (
    <Popover>
      <PopoverTrigger
        data-slot="sql-result-cell-trigger"
        // The visible value leads the name (the full text, which the cell truncates visually).
        aria-label={`${text}, ${column.name}. Show full value`}
        className={cn(
          "chatcn-focus rounded-chatcn-xs -mx-1 block w-full min-w-48 truncate px-1 text-start outline-none",
          "decoration-chatcn-border-strong ease-chatcn-standard transition-colors duration-150",
          "hover:bg-chatcn-fill-hover data-[popup-open]:bg-chatcn-fill-active",
        )}
      >
        {children}
      </PopoverTrigger>
      <PopoverContent
        aria-label={`${column.name}, full value`}
        side="bottom"
        align="start"
        className="flex w-96 flex-col p-0"
      >
        <div className="flex h-9 shrink-0 items-center gap-2 ps-3 pe-1.5">
          <span className="chatcn-text-12 text-chatcn-fg-muted min-w-0 flex-1 truncate font-mono">
            {column.name}
          </span>
          <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
            {plural(text.length, "character")}
          </span>
          <CopyButton size="icon-xs" value={pretty} label="Copy value" />
        </div>
        <div
          className={cn(
            "chatcn-scroll max-h-64 overflow-auto px-3 pb-3 [overflow-wrap:anywhere] whitespace-pre-wrap",
            mono ? "chatcn-text-12 font-mono leading-5" : "chatcn-text-13 text-pretty",
          )}
        >
          {pretty}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function SqlCell({
  value,
  column,
  truncateAfter,
}: {
  value: SqlValue
  column: SqlColumn
  truncateAfter: number
}) {
  if (isNull(value)) return <NullBadge />
  const custom = column.format?.(value)
  if (custom !== undefined && typeof custom !== "string") return <>{custom}</>
  if (custom === undefined && (typeof value === "number" || typeof value === "bigint")) {
    return <>{numberFormat.format(value)}</>
  }
  if (custom === undefined && typeof value === "boolean") {
    return <span className="text-chatcn-fg-muted font-mono">{String(value)}</span>
  }
  const text = typeof custom === "string" ? custom : valueText(value)
  const long = text.length > truncateAfter || text.includes("\n")
  if (!long) return <>{text}</>
  const firstLine = text.split("\n")[0] ?? ""
  return (
    <FullValue
      column={column}
      text={text}
      pretty={typeof custom === "string" ? custom : valueText(value, true)}
    >
      {firstLine}
    </FullValue>
  )
}

/* -------------------------------------------------------------------------------------------------
 * SqlResult
 * -----------------------------------------------------------------------------------------------*/

/**
 * A SQL query the agent ran and what came back: the highlighted query, row count and run time,
 * a result table with a sticky header, NULL badges and full values for long cells, paging, CSV
 * export, and the running, empty, error and canceled states.
 */
function SqlResult({
  query,
  state = "done",
  database,
  columns: columnsProp,
  rows = [],
  rowCount,
  durationMs,
  startedAt,
  error,
  page,
  pageSize,
  onPageChange,
  maxHeight = 360,
  collapseAfter = 6,
  truncateAfter = 48,
  showRowNumbers = true,
  exportFilename = "query-result.csv",
  onDownload,
  hideExport = false,
  onRetry,
  onCancel,
  variant = "card",
  className,
  ...props
}: SqlResultProps) {
  const running = state === "running"
  const elapsed = useChatcnElapsed({ running, startedAt, durationMs })
  const columns = React.useMemo(() => normalizeColumns(columnsProp, rows), [columnsProp, rows])
  // Columns with long text take the leftover width and truncate, so the rest never scrolls away.
  const wide = React.useMemo(() => {
    const set = new Set<number>()
    columns.forEach((column, c) => {
      if (column.type === "number" || column.type === "boolean") return
      for (const row of rows) {
        const value = cellAt(row, c, column.name)
        if (isNull(value)) continue
        const custom = column.format?.(value)
        const text =
          typeof custom === "string" ? custom : custom === undefined ? valueText(value) : ""
        if (text.length > truncateAfter || text.includes("\n")) {
          set.add(c)
          return
        }
      }
    })
    return set
  }, [columns, rows, truncateAfter])
  const err: SqlResultError | undefined =
    typeof error === "string" ? { message: error } : (error ?? undefined)
  const errorAt =
    state === "error" && err?.position !== undefined ? locate(query, err.position) : undefined

  const total = rowCount ?? rows.length
  const paged = page !== undefined && pageSize !== undefined && onPageChange !== undefined
  const pageCount = paged ? Math.max(1, Math.ceil(total / pageSize)) : 1
  const offset = paged ? (page - 1) * pageSize : 0
  const hasRows = state !== "error" && rows.length > 0
  const empty = state === "done" && rows.length === 0
  const truncated = !paged && hasRows && total > rows.length
  const canExport = !hideExport && hasRows && !running

  const csv = () => sqlResultToCsv(columns, rows)
  const timeText =
    elapsed.ms !== undefined ? formatChatcnDuration(elapsed.ms, { precise: !running }) : undefined

  const title =
    state === "running" ? (
      <ShimmerText>Running query</ShimmerText>
    ) : state === "error" ? (
      "Query failed"
    ) : state === "canceled" ? (
      "Query canceled"
    ) : (
      "Ran query"
    )

  const meta = [state === "done" ? plural(total, "row") : null, timeText ?? null].filter(
    Boolean,
  ) as string[]

  const announcement =
    state === "done"
      ? `Query returned ${plural(total, "row")}`
      : state === "error"
        ? `Query failed: ${err?.message ?? "the database returned an error"}`
        : state === "canceled"
          ? "Query canceled"
          : ""

  const footer =
    (paged && hasRows) ||
    truncated ||
    (state === "error" && onRetry) ||
    (state === "canceled" && onRetry) ||
    (running && onCancel)

  return (
    <div
      data-slot="sql-result"
      data-sql-result-state={state}
      data-variant={variant}
      aria-busy={running || undefined}
      className={cn(
        "chatcn-text-14 text-chatcn-fg flex min-w-0 flex-col",
        variant === "card" &&
          "rounded-chatcn-lg bg-chatcn-card shadow-chatcn-sm overflow-hidden forced-colors:outline-1 forced-colors:outline-solid",
        className,
      )}
      {...props}
    >
      <div className="flex h-10 min-w-0 items-center gap-2.5 ps-3.5 pe-2 pointer-coarse:h-11">
        <SqlResultGlyph state={state} />
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className={cn("shrink-0 font-medium", state === "error" && "text-chatcn-red")}>
            {title}
          </span>
          {database ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center gap-1 self-center font-mono">
              <DatabaseIcon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">{database}</span>
            </span>
          ) : null}
        </span>
        {meta.length > 0 ? (
          <span className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 tabular-nums">
            {meta.map((part, i) => (
              <React.Fragment key={part}>
                {i > 0 ? " · " : null}
                <bdi>{part}</bdi>
              </React.Fragment>
            ))}
          </span>
        ) : null}
        {canExport ? (
          <span className="-me-0.5 flex shrink-0 items-center gap-0.5">
            <Tooltip content="Copy as CSV">
              <CopyButton value={csv} label="Copy as CSV" className="pointer-coarse:size-11" />
            </Tooltip>
            <Tooltip content="Download CSV">
              <Button
                size="icon-sm"
                aria-label="Download CSV"
                className="pointer-coarse:size-11"
                onClick={() => (onDownload ? onDownload() : downloadCsv(csv(), exportFilename))}
              >
                <DownloadIcon />
              </Button>
            </Tooltip>
          </span>
        ) : null}
      </div>

      <SqlQuery query={query} collapseAfter={collapseAfter} errorAt={errorAt} />

      {state === "error" ? (
        <div data-slot="sql-result-error" className="flex flex-col gap-1 px-3.5 py-3">
          <p className="chatcn-text-13 text-chatcn-fg font-mono [overflow-wrap:anywhere]">
            <span className="text-chatcn-red font-medium">{err?.severity ?? "ERROR"}:</span>{" "}
            {err?.message ?? "The database returned an error without a message."}
          </p>
          {errorAt || err?.code ? (
            <p className="chatcn-text-12 text-chatcn-fg-subtle tabular-nums">
              {[
                errorAt ? `Line ${errorAt.line}, column ${errorAt.column}` : null,
                err?.code ? `SQLSTATE ${err.code}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ) : null}
          {err?.detail ? (
            <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">{err.detail}</p>
          ) : null}
          {err?.hint ? (
            <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">
              <span className="text-chatcn-fg font-medium">Hint:</span> {err.hint}
            </p>
          ) : null}
        </div>
      ) : null}

      {empty ? (
        <p className="chatcn-text-13 text-chatcn-fg-subtle px-3.5 py-3">
          No rows returned. The query ran without errors and matched nothing.
        </p>
      ) : null}

      {state === "canceled" && rows.length === 0 ? (
        <p className="chatcn-text-13 text-chatcn-fg-subtle px-3.5 py-3">
          Canceled before any rows came back.
        </p>
      ) : null}

      {hasRows ? (
        <section
          data-slot="sql-result-table"
          aria-label="Query result"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be reachable by keyboard
          tabIndex={0}
          style={{ maxHeight }}
          className={cn(
            "chatcn-scroll relative overflow-auto overscroll-contain outline-none",
            "focus-visible:shadow-[inset_0_0_0_2px_var(--chatcn-accent)]",
          )}
        >
          <table
            className="chatcn-text-13 w-full border-separate border-spacing-0"
            aria-rowcount={total + 1}
          >
            <thead>
              <tr>
                {showRowNumbers ? (
                  <th
                    scope="col"
                    className="bg-chatcn-bg-subtle border-chatcn-border sticky top-0 z-10 h-8 w-px border-b ps-3.5 pe-1"
                  >
                    <span className="sr-only">Row</span>
                  </th>
                ) : null}
                {columns.map((column, i) => (
                  <th
                    key={`${column.name}-${i}`}
                    scope="col"
                    className={cn(
                      "chatcn-text-12 text-chatcn-fg-muted bg-chatcn-bg-subtle border-chatcn-border sticky top-0 z-10 h-8 border-b px-3 font-mono font-medium whitespace-nowrap",
                      column.type === "number" ? "text-end" : "text-start",
                      !showRowNumbers && i === 0 && "ps-3.5",
                      i === columns.length - 1 && "pe-3.5",
                      wide.has(i) && "w-full",
                    )}
                  >
                    {column.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={offset + r} aria-rowindex={offset + r + 2}>
                  {showRowNumbers ? (
                    <td className="chatcn-text-12 text-chatcn-fg-subtle border-chatcn-border h-8 border-b ps-3.5 pe-1 text-end font-mono tabular-nums select-none [tr:last-child>&]:border-b-0">
                      {(offset + r + 1).toLocaleString("en-US")}
                    </td>
                  ) : null}
                  {columns.map((column, c) => (
                    <td
                      key={`${column.name}-${c}`}
                      className={cn(
                        "border-chatcn-border h-8 border-b px-3 whitespace-nowrap [tr:last-child>&]:border-b-0",
                        column.type === "number" ? "text-end font-mono tabular-nums" : "text-start",
                        column.type === "json" && "chatcn-text-12 font-mono",
                        !showRowNumbers && c === 0 && "ps-3.5",
                        c === columns.length - 1 && "pe-3.5",
                        wide.has(c) && "w-full max-w-0",
                      )}
                    >
                      <SqlCell
                        value={cellAt(row, c, column.name)}
                        column={column}
                        truncateAfter={truncateAfter}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {footer ? (
        <div
          data-slot="sql-result-footer"
          className="border-chatcn-border flex min-h-10 items-center gap-1.5 border-t py-1.5 ps-3.5 pe-2"
        >
          <span className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 flex-1 truncate tabular-nums">
            {paged && hasRows
              ? `Showing ${(offset + 1).toLocaleString("en-US")} to ${(offset + rows.length).toLocaleString("en-US")} of ${plural(total, "row")}`
              : truncated
                ? `Showing ${rows.length.toLocaleString("en-US")} of ${plural(total, "row")}`
                : null}
          </span>
          {paged && hasRows ? (
            <span className="flex shrink-0 items-center gap-0.5">
              <span className="chatcn-text-12 text-chatcn-fg-subtle pe-1.5 tabular-nums">
                Page {page.toLocaleString("en-US")} of {pageCount.toLocaleString("en-US")}
              </span>
              <Button
                size="icon-sm"
                aria-label="Previous page"
                disabled={page <= 1}
                onClick={() => onPageChange(page - 1)}
                className="pointer-coarse:size-11"
              >
                <ChevronLeftIcon className="rtl:rotate-180" />
              </Button>
              <Button
                size="icon-sm"
                aria-label="Next page"
                disabled={page >= pageCount}
                onClick={() => onPageChange(page + 1)}
                className="pointer-coarse:size-11"
              >
                <ChevronRightIcon className="rtl:rotate-180" />
              </Button>
            </span>
          ) : null}
          {running && onCancel ? (
            <Button size="sm" className="pointer-coarse:h-11" onClick={onCancel}>
              <CircleStopIcon />
              Cancel query
            </Button>
          ) : null}
          {state === "error" && onRetry ? (
            <Button size="sm" className="pointer-coarse:h-11" onClick={onRetry}>
              <RotateCcwIcon />
              Retry query
            </Button>
          ) : null}
          {state === "canceled" && onRetry ? (
            <Button size="sm" className="pointer-coarse:h-11" onClick={onRetry}>
              <RotateCcwIcon />
              Run again
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Announce the outcome once, never the timer. */}
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  )
}

export type {
  SqlColumn,
  SqlColumnType,
  SqlResultError,
  SqlResultProps,
  SqlResultState,
  SqlRow,
  SqlValue,
}
export { downloadCsv, SqlResult, sqlResultToCsv }
