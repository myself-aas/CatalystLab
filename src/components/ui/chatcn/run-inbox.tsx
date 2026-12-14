"use client"

import * as React from "react"
import {
  type BackgroundRunData,
  BackgroundRunRow,
  type BackgroundRunStatus,
} from "@/components/ui/chatcn/background-run"
import { Button } from "@/components/ui/chatcn/button"
import { CheckCheckIcon, InboxIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Filters
 * -----------------------------------------------------------------------------------------------*/

type RunInboxFilter = "all" | "needs-input" | "running" | "done"

const FILTERS: { id: RunInboxFilter; label: string; match: (s: BackgroundRunStatus) => boolean }[] =
  [
    { id: "all", label: "All", match: () => true },
    { id: "needs-input", label: "Needs input", match: (s) => s === "needs-input" },
    { id: "running", label: "Running", match: (s) => s === "running" || s === "queued" },
    {
      id: "done",
      label: "Done",
      match: (s) => s === "done" || s === "failed" || s === "cancelled",
    },
  ]

const EMPTY: Record<RunInboxFilter, { title: string; body: string }> = {
  all: {
    title: "No runs yet",
    body: "Start a task in the background and it shows up here while you work on something else.",
  },
  "needs-input": {
    title: "Nothing needs you",
    body: "When a run stops for an approval or a question, it waits here.",
  },
  running: { title: "Nothing running", body: "Queued and running tasks show up here." },
  done: { title: "Nothing finished yet", body: "Finished, failed and cancelled runs land here." },
}

/* -------------------------------------------------------------------------------------------------
 * RunInbox
 * -----------------------------------------------------------------------------------------------*/

interface RunInboxProps extends Omit<React.ComponentProps<"section">, "onSelect" | "title"> {
  runs: BackgroundRunData[]
  /** Heading. Default "Runs". */
  title?: React.ReactNode
  filter?: RunInboxFilter
  defaultFilter?: RunInboxFilter
  onFilterChange?: (filter: RunInboxFilter) => void
  /** The run open in a detail pane, if any. */
  selectedId?: string
  /** A row was opened. Mark it read in your store. */
  onOpen?: (run: BackgroundRunData) => void
  /** Shows Mark all read while anything is unread. */
  onMarkAllRead?: () => void
  /** Shows skeleton rows in place of the list. */
  loading?: boolean
}

/**
 * Inbox for background runs. Needs input has its own filter with a count, unread runs carry a
 * static dot and a heavier title, and arrow keys move through the rows. Rows stay in the order
 * you pass, so put waiting runs first if that is what your product wants.
 */
function RunInbox({
  runs,
  title = "Runs",
  filter: filterProp,
  defaultFilter = "all",
  onFilterChange,
  selectedId,
  onOpen,
  onMarkAllRead,
  loading = false,
  className,
  ...props
}: RunInboxProps) {
  const [filterState, setFilterState] = React.useState(defaultFilter)
  const filter = filterProp ?? filterState
  const setFilter = (next: RunInboxFilter) => {
    if (filterProp === undefined) setFilterState(next)
    onFilterChange?.(next)
  }

  const match = FILTERS.find((f) => f.id === filter)?.match ?? (() => true)
  const shown = runs.filter((r) => match(r.status))
  const counts = Object.fromEntries(
    FILTERS.map((f) => [f.id, runs.filter((r) => f.match(r.status)).length]),
  ) as Record<RunInboxFilter, number>
  const unread = runs.filter((r) => r.unread).length
  const headingId = React.useId()
  const listRef = React.useRef<HTMLUListElement>(null)

  // Arrow keys move between rows. Instant: keyboard movement never animates.
  const onKeyDown = (event: React.KeyboardEvent<HTMLUListElement>) => {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"]
    if (!keys.includes(event.key)) return
    const rows = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>("[data-slot=background-run-row]") ?? [],
    )
    if (rows.length === 0) return
    const i = rows.indexOf(document.activeElement as HTMLButtonElement)
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? rows.length - 1
          : event.key === "ArrowDown"
            ? Math.min(rows.length - 1, i + 1)
            : Math.max(0, i - 1)
    event.preventDefault()
    rows[next]?.focus()
  }

  return (
    <section
      aria-labelledby={headingId}
      data-slot="run-inbox"
      className={cn("flex min-w-0 flex-col gap-2", className)}
      {...props}
    >
      <header className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 ps-2">
        <h2 id={headingId} className="chatcn-text-14 text-chatcn-fg me-auto font-medium">
          {title}
          {unread > 0 ? (
            <span className="text-chatcn-fg-subtle ms-1.5 font-normal tabular-nums">
              {unread} unread
            </span>
          ) : null}
        </h2>
        {onMarkAllRead && unread > 0 ? (
          <Button size="xs" onClick={onMarkAllRead}>
            <CheckCheckIcon />
            Mark all read
          </Button>
        ) : null}
      </header>

      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would add form semantics to a toolbar */}
      <div
        role="group"
        aria-label="Filter runs"
        data-slot="run-inbox-filters"
        className="bg-chatcn-fill rounded-chatcn-md flex w-full [scrollbar-width:none] gap-0.5 overflow-x-auto p-0.5"
      >
        {FILTERS.map((f) => {
          const active = f.id === filter
          const count = counts[f.id]
          const accent = f.id === "needs-input" && count > 0
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(f.id)}
              className={cn(
                "chatcn-focus rounded-chatcn-sm chatcn-text-13 inline-flex h-7 flex-1 shrink-0 items-center justify-center gap-1.5 px-2.5 whitespace-nowrap",
                "ease-chatcn-standard transition-[background-color,color,box-shadow] duration-150",
                active
                  ? "bg-chatcn-card text-chatcn-fg shadow-chatcn-xs font-medium"
                  : "text-chatcn-fg-muted hover:text-chatcn-fg",
                "pointer-coarse:h-10",
              )}
            >
              {f.label}
              {f.id !== "all" && count > 0 ? (
                <span
                  className={cn(
                    "chatcn-text-12 grid h-4 min-w-4 place-items-center rounded-full px-1 tabular-nums",
                    accent
                      ? "bg-chatcn-accent text-chatcn-accent-fg font-medium"
                      : "text-chatcn-fg-subtle",
                  )}
                >
                  {count}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>

      {loading ? (
        // The final row's geometry: unread slot, glyph, then title, step and context lines at their
        // real line heights, so nothing moves when the runs arrive.
        <ul aria-busy="true" aria-label="Loading runs" className="flex flex-col gap-px">
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex items-start gap-2.5 py-2.5 ps-2 pe-2.5">
              <span className="h-5 w-1.5 shrink-0" />
              <span className="bg-chatcn-fill mt-0.5 size-4 shrink-0 rounded-full" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex h-5 items-center gap-2">
                  <span className="bg-chatcn-fill rounded-chatcn-xs h-3 flex-1" />
                  <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-10" />
                </span>
                <span className="flex h-5 items-center">
                  <span
                    className={cn(
                      "bg-chatcn-fill rounded-chatcn-xs h-2.5",
                      i === 1 ? "w-3/5" : "w-4/5",
                    )}
                  />
                </span>
                <span className="flex h-4 items-center">
                  <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-2/5" />
                </span>
              </span>
              <span className="size-4 shrink-0" />
            </li>
          ))}
        </ul>
      ) : shown.length === 0 ? (
        <div
          data-slot="run-inbox-empty"
          className="flex flex-col items-center gap-1 px-6 py-10 text-center"
        >
          <InboxIcon aria-hidden="true" className="text-chatcn-fg-subtle mb-2 size-5" />
          <p className="chatcn-text-14 text-chatcn-fg font-medium text-balance">
            {EMPTY[filter].title}
          </p>
          <p className="chatcn-text-13 text-chatcn-fg-subtle max-w-64 text-pretty">
            {EMPTY[filter].body}
          </p>
        </div>
      ) : (
        <ul
          ref={listRef}
          aria-labelledby={headingId}
          onKeyDown={onKeyDown}
          className="flex flex-col gap-px"
        >
          {shown.map((run) => (
            <li key={run.id}>
              <BackgroundRunRow
                run={run}
                selected={run.id === selectedId}
                onClick={() => onOpen?.(run)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export type { RunInboxFilter, RunInboxProps }
export { RunInbox }
