"use client"

import * as React from "react"
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
} from "@/components/ui/chatcn/menu"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { type MatchRange, splitByRanges } from "@/hooks/use-chatcn-shell-fuzzy"
import {
  CircleAlertIcon,
  EllipsisIcon,
  HandIcon,
  PencilIcon,
  PinIcon,
  ShareIcon,
  Trash2Icon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/**
 * What a thread is doing right now.
 * - `streaming`: a response or an agent run is in progress.
 * - `needs-input`: the agent is waiting on an approval or a question.
 * - `failed`: the last run ended with an error.
 * - `unread`: a background run finished since the thread was last opened.
 */
type ThreadStatus = "idle" | "streaming" | "needs-input" | "failed" | "unread"

interface ChatThread {
  id: string
  title: string
  /** Last activity. Sorts and groups the list. */
  updatedAt: Date | number | string
  pinned?: boolean
  status?: ThreadStatus
  /** Project the thread belongs to, if any. */
  projectId?: string
}

interface ThreadGroup<T extends ChatThread = ChatThread> {
  id: string
  label: string
  threads: T[]
}

/* -------------------------------------------------------------------------------------------------
 * Grouping
 * -----------------------------------------------------------------------------------------------*/

const DAY = 86_400_000

function toTime(value: ChatThread["updatedAt"]) {
  return value instanceof Date ? value.getTime() : new Date(value).getTime()
}

function startOfDay(time: number) {
  const d = new Date(time)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

interface GroupThreadsOptions {
  /** Reference time for Today and Yesterday. Pass a fixed date for stable demos and tests. */
  now?: Date | number
  /** Put pinned threads in their own group at the top. Default true. */
  pinnedFirst?: boolean
  /** BCP 47 locale for month names. Defaults to the browser's. */
  locale?: string
  labels?: Partial<Record<"pinned" | "today" | "yesterday" | "week" | "month", string>>
}

/**
 * Sorts threads by last activity and groups them the way chat apps do: Pinned, Today, Yesterday,
 * Previous 7 days, Previous 30 days, then one group per month ("September", or "September 2025"
 * outside the current year). Empty groups are left out.
 */
function groupThreadsByDate<T extends ChatThread>(
  threads: readonly T[],
  { now = Date.now(), pinnedFirst = true, locale, labels = {} }: GroupThreadsOptions = {},
): ThreadGroup<T>[] {
  const today = startOfDay(typeof now === "number" ? now : now.getTime())
  const year = new Date(today).getFullYear()
  const sorted = [...threads].sort((a, b) => toTime(b.updatedAt) - toTime(a.updatedAt))
  const groups = new Map<string, ThreadGroup<T>>()
  const add = (id: string, label: string, thread: T) => {
    let group = groups.get(id)
    if (!group) {
      group = { id, label, threads: [] }
      groups.set(id, group)
    }
    group.threads.push(thread)
  }
  if (pinnedFirst)
    groups.set("pinned", { id: "pinned", label: labels.pinned ?? "Pinned", threads: [] })
  for (const thread of sorted) {
    if (pinnedFirst && thread.pinned) {
      add("pinned", labels.pinned ?? "Pinned", thread)
      continue
    }
    const time = toTime(thread.updatedAt)
    if (time >= today) add("today", labels.today ?? "Today", thread)
    else if (time >= today - DAY) add("yesterday", labels.yesterday ?? "Yesterday", thread)
    else if (time >= today - 7 * DAY) add("week", labels.week ?? "Previous 7 days", thread)
    else if (time >= today - 30 * DAY) add("month", labels.month ?? "Previous 30 days", thread)
    else {
      const date = new Date(time)
      const sameYear = date.getFullYear() === year
      const label = new Intl.DateTimeFormat(locale, {
        month: "long",
        year: sameYear ? undefined : "numeric",
      }).format(date)
      add(`${date.getFullYear()}-${date.getMonth()}`, label, thread)
    }
  }
  return [...groups.values()].filter((g) => g.threads.length > 0)
}

/* -------------------------------------------------------------------------------------------------
 * ThreadList: a roving-focus list. One row is in the tab order; arrows move between rows.
 * -----------------------------------------------------------------------------------------------*/

const ROW = "[data-thread-row]"

interface ThreadListProps extends React.ComponentProps<"div"> {
  /** Accessible name. Default "Chats". */
  label?: string
}

/**
 * The scrolling list of threads. Arrow keys move between rows, Home and End jump, F2 renames,
 * Delete deletes. Only one row sits in the tab order, so Tab leaves the list in one step.
 */
function ThreadList({
  label = "Chats",
  className,
  onKeyDown,
  onFocus,
  ref,
  ...props
}: ThreadListProps) {
  const listRef = React.useRef<HTMLDivElement>(null)
  const lastFocused = React.useRef<string | null>(null)

  const rows = () => Array.from(listRef.current?.querySelectorAll<HTMLElement>(ROW) ?? [])

  // Keep exactly one row (and its menu button) tabbable: the last focused, else the current
  // thread, else the first. Imperative, so rows never re-render for a focus move.
  const syncTabStops = React.useCallback(() => {
    const all = rows()
    if (!all.length) return
    const stop =
      all.find((r) => r.dataset.threadId === lastFocused.current) ??
      all.find((r) => r.getAttribute("aria-current") === "page") ??
      all[0]
    for (const row of all) {
      const on = row === stop
      row.tabIndex = on ? 0 : -1
      const more = row.parentElement?.querySelector<HTMLElement>("[data-thread-more]")
      if (more) more.tabIndex = on ? 0 : -1
    }
  }, [])

  React.useLayoutEffect(() => {
    syncTabStops()
    const node = listRef.current
    if (!node) return
    const observer = new MutationObserver(syncTabStops)
    observer.observe(node, { childList: true, subtree: true, attributeFilter: ["aria-current"] })
    return () => observer.disconnect()
  }, [syncTabStops])

  const setRefs = (node: HTMLDivElement | null) => {
    listRef.current = node
    if (typeof ref === "function") ref(node)
    else if (ref) ref.current = node
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls; this is a labelled group of links
    <div
      ref={setRefs}
      role="group"
      aria-label={label}
      data-slot="thread-list"
      className={cn("flex flex-col gap-4", className)}
      onFocus={(event) => {
        onFocus?.(event)
        const row = (event.target as HTMLElement).closest<HTMLElement>(ROW)
        if (row?.dataset.threadId) {
          lastFocused.current = row.dataset.threadId
          syncTabStops()
        }
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.defaultPrevented) return
        const target = event.target as HTMLElement
        if (!target.matches(ROW)) return
        const all = rows()
        const index = all.indexOf(target)
        let next: HTMLElement | undefined
        if (event.key === "ArrowDown") next = all[index + 1]
        else if (event.key === "ArrowUp") next = all[index - 1]
        else if (event.key === "Home") next = all[0]
        else if (event.key === "End") next = all[all.length - 1]
        else return
        event.preventDefault()
        // Keyboard moves are instant, and the row scrolls into view without smooth scrolling.
        next?.focus()
        next?.scrollIntoView({ block: "nearest" })
      }}
      {...props}
    />
  )
}

/* -------------------------------------------------------------------------------------------------
 * ThreadListGroup
 * -----------------------------------------------------------------------------------------------*/

interface ThreadListGroupProps extends Omit<React.ComponentProps<"section">, "title"> {
  label: React.ReactNode
  /** Extra control at the end of the label row, for example "See all". */
  action?: React.ReactNode
}

/** A labelled run of rows: "Today", "Previous 7 days". */
function ThreadListGroup({ label, action, className, children, ...props }: ThreadListGroupProps) {
  const id = React.useId()
  return (
    <section
      aria-labelledby={id}
      data-slot="thread-list-group"
      className={cn("flex flex-col", className)}
      {...props}
    >
      <div className="flex h-7 items-center gap-2 px-2">
        <h3
          id={id}
          className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 flex-1 truncate font-medium"
        >
          {label}
        </h3>
        {action}
      </div>
      <ul className="flex flex-col gap-px">{children}</ul>
    </section>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Status indicator
 * -----------------------------------------------------------------------------------------------*/

const STATUS_LABEL: Record<Exclude<ThreadStatus, "idle">, string> = {
  streaming: "Generating",
  "needs-input": "Needs your input",
  failed: "Failed",
  unread: "Unread",
}

/**
 * The small mark at the end of a row. Never color alone: each has a shape and a spoken label.
 * Nothing pulses; a spinner is the only motion, and only while something is running.
 */
function ThreadStatusIndicator({
  status = "idle",
  className,
}: {
  status?: ThreadStatus
  className?: string
}) {
  if (status === "idle") return null
  const label = STATUS_LABEL[status]
  return (
    <span
      data-slot="thread-status"
      data-thread-status={status}
      className={cn("grid size-4 shrink-0 place-items-center", className)}
    >
      {status === "streaming" ? (
        <Spinner className="text-chatcn-fg-subtle size-3.5" />
      ) : status === "needs-input" ? (
        <HandIcon aria-hidden="true" className="text-chatcn-fg size-3.5" />
      ) : status === "failed" ? (
        <CircleAlertIcon aria-hidden="true" className="text-chatcn-red size-3.5" />
      ) : (
        <span aria-hidden="true" className="bg-chatcn-accent size-1.5 rounded-full" />
      )}
      <span className="sr-only">{label}</span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Title with match emphasis
 * -----------------------------------------------------------------------------------------------*/

function HighlightedTitle({ text, ranges }: { text: string; ranges?: readonly MatchRange[] }) {
  if (!ranges?.length) return <>{text}</>
  return (
    <>
      {splitByRanges(text, ranges).map((segment, i) =>
        segment.match ? (
          <mark key={`${i}-${segment.text}`} className="text-chatcn-fg bg-transparent font-medium">
            {segment.text}
          </mark>
        ) : (
          <span key={`${i}-${segment.text}`} className="text-chatcn-fg-muted">
            {segment.text}
          </span>
        ),
      )}
    </>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Rename field
 * -----------------------------------------------------------------------------------------------*/

function RenameField({
  initial,
  onCommit,
  onCancel,
}: {
  initial: string
  onCommit: (title: string) => void
  onCancel: () => void
}) {
  const [value, setValue] = React.useState(initial)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const composing = React.useRef(false)
  const done = React.useRef(false)

  React.useLayoutEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
    inputRef.current?.select()
  }, [])

  const commit = () => {
    if (done.current) return
    done.current = true
    const next = value.trim()
    if (next && next !== initial) onCommit(next)
    else onCancel()
  }

  return (
    <input
      ref={inputRef}
      data-slot="thread-rename"
      aria-label="Chat title"
      value={value}
      maxLength={200}
      onChange={(event) => setValue(event.target.value)}
      onCompositionStart={() => {
        composing.current = true
      }}
      onCompositionEnd={() => {
        window.setTimeout(() => {
          composing.current = false
        }, 0)
      }}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return
        if (event.key === "Enter") {
          event.preventDefault()
          commit()
        } else if (event.key === "Escape") {
          event.preventDefault()
          done.current = true
          onCancel()
        }
      }}
      onBlur={commit}
      className={cn(
        // The row itself becomes editable: same height, radius and text position, with one inset
        // accent hairline instead of a separate input box.
        "rounded-chatcn-md bg-chatcn-card text-chatcn-fg chatcn-text-14 h-8 w-full min-w-0 px-2 outline-none",
        "caret-chatcn-accent selection:bg-chatcn-accent/20 shadow-[inset_0_0_0_1px_var(--chatcn-accent)]",
        "pointer-coarse:chatcn-text-16 pointer-coarse:h-11",
      )}
    />
  )
}

/* -------------------------------------------------------------------------------------------------
 * ThreadListItem
 * -----------------------------------------------------------------------------------------------*/

interface ThreadListItemProps extends Omit<React.ComponentProps<"li">, "title" | "onSelect"> {
  /** Used for keyboard focus tracking. */
  threadId: string
  title: string
  status?: ThreadStatus
  /** The open thread. Sets `aria-current="page"`. */
  active?: boolean
  pinned?: boolean
  /** Render the row as a link. Otherwise it is a button that calls `onSelect`. */
  href?: string
  onSelect?: () => void
  /** Ranges of `title` to emphasize, from a filter. */
  highlight?: readonly MatchRange[]
  /** Shows Rename in the menu and enables double-click and F2. */
  onRename?: (title: string) => void
  /** Shows Delete in the menu and enables the Delete key. */
  onDelete?: () => void
  /** Shows Pin or Unpin in the menu. */
  onPinChange?: (pinned: boolean) => void
  /** Shows Share in the menu. */
  onShare?: () => void
  /** Extra `MenuItem`s, placed before Delete. */
  menuItems?: React.ReactNode
  /** Controlled inline rename. */
  renaming?: boolean
  onRenamingChange?: (renaming: boolean) => void
  /** Text shown while the title is empty. Default "New chat". */
  placeholder?: string
}

/**
 * One thread. The title fades out at the end instead of an ellipsis. Hover or focus reveals the
 * actions button in the same slot as the status mark, instantly, since rows are hovered all day.
 * Double-click or F2 renames in place: Enter saves, Escape cancels.
 */
function ThreadListItem({
  threadId,
  title,
  status = "idle",
  active = false,
  pinned = false,
  href,
  onSelect,
  highlight,
  onRename,
  onDelete,
  onPinChange,
  onShare,
  menuItems,
  renaming: renamingProp,
  onRenamingChange,
  placeholder = "New chat",
  className,
  ...props
}: ThreadListItemProps) {
  const [renamingState, setRenamingState] = React.useState(false)
  const renaming = renamingProp ?? renamingState
  const [menuOpen, setMenuOpen] = React.useState(false)
  const rowRef = React.useRef<HTMLElement>(null)
  const setRenaming = (next: boolean) => {
    if (renamingProp === undefined) setRenamingState(next)
    onRenamingChange?.(next)
  }
  const finishRename = () => {
    setRenaming(false)
    // Give focus back to the row so the keyboard user keeps their place.
    requestAnimationFrame(() => rowRef.current?.focus({ preventScroll: true }))
  }

  const hasMenu = Boolean(onRename || onDelete || onPinChange || onShare || menuItems)
  const shown = title || placeholder

  // A new title (for example the generated one replacing "New chat") fades in once.
  const [titleKey, setTitleKey] = React.useState(0)
  const prevTitle = React.useRef(title)
  React.useEffect(() => {
    if (prevTitle.current !== title && !renaming) setTitleKey((k) => k + 1)
    prevTitle.current = title
  }, [title, renaming])

  const rowClass = cn(
    "chatcn-focus rounded-chatcn-md flex h-8 w-full min-w-0 items-center gap-2 ps-2 pe-8 text-start outline-none select-none",
    "chatcn-text-14 text-chatcn-fg ease-chatcn-standard transition-[background-color] duration-150",
    "hover:bg-chatcn-fill focus-visible:-outline-offset-2",
    "aria-[current=page]:bg-chatcn-fill-hover",
    "pointer-coarse:h-11 pointer-coarse:pe-11",
    hasMenu && status !== "idle" && "pointer-coarse:pe-16",
  )

  const content = (
    <>
      <span
        key={titleKey}
        data-slot="thread-title"
        className={cn(
          "min-w-0 flex-1 overflow-hidden whitespace-nowrap",
          // A fade at the end reads better than an ellipsis in a narrow column.
          "[mask-image:linear-gradient(to_left,transparent,black_20px)] rtl:[mask-image:linear-gradient(to_right,transparent,black_20px)]",
          !title && "text-chatcn-fg-subtle",
          titleKey > 0 && "ease-chatcn-out transition-opacity duration-200 starting:opacity-0",
        )}
      >
        <HighlightedTitle text={shown} ranges={title ? highlight : undefined} />
      </span>
    </>
  )

  const onRowKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === "F2" && onRename) {
      event.preventDefault()
      setRenaming(true)
    } else if (
      (event.key === "Delete" || (event.key === "Backspace" && (event.metaKey || event.ctrlKey))) &&
      onDelete
    ) {
      event.preventDefault()
      onDelete()
    } else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      if (!hasMenu) return
      event.preventDefault()
      setMenuOpen(true)
    }
  }

  const rowProps = {
    "data-thread-row": "",
    "data-thread-id": threadId,
    "aria-current": active ? ("page" as const) : undefined,
    tabIndex: -1,
    className: rowClass,
    onKeyDown: onRowKeyDown,
    onDoubleClick: onRename
      ? (event: React.MouseEvent) => {
          event.preventDefault()
          setRenaming(true)
        }
      : undefined,
  }

  return (
    <li
      data-slot="thread-list-item"
      data-active={active ? "" : undefined}
      data-renaming={renaming ? "" : undefined}
      data-thread-item-state={status}
      className={cn("group/thread relative min-w-0", className)}
      {...props}
    >
      {renaming ? (
        <RenameField
          initial={title}
          onCommit={(next) => {
            onRename?.(next)
            finishRename()
          }}
          onCancel={finishRename}
        />
      ) : href ? (
        <a
          ref={rowRef as React.Ref<HTMLAnchorElement>}
          href={href}
          onClick={onSelect}
          {...rowProps}
        >
          {content}
        </a>
      ) : (
        <button
          ref={rowRef as React.Ref<HTMLButtonElement>}
          type="button"
          onClick={onSelect}
          {...rowProps}
        >
          {content}
        </button>
      )}

      {renaming ? null : (
        <div
          className={cn(
            "pointer-events-none absolute inset-y-0 end-1 flex items-center",
            "pointer-coarse:end-0",
          )}
        >
          {/* Status and actions share one slot; hover, focus and an open menu show the actions. */}
          <ThreadStatusIndicator
            status={status}
            className={cn(
              "me-1",
              hasMenu &&
                "pointer-coarse:me-12 pointer-fine:group-focus-within/thread:invisible pointer-fine:group-hover/thread:invisible",
              hasMenu && menuOpen && "pointer-fine:invisible",
            )}
          />
          {hasMenu ? (
            <Menu open={menuOpen} onOpenChange={setMenuOpen}>
              <MenuTrigger
                data-thread-more=""
                tabIndex={-1}
                aria-label={`More actions for ${shown}`}
                className={cn(
                  "chatcn-focus rounded-chatcn-sm text-chatcn-fg-subtle pointer-events-auto absolute end-0 grid size-6 place-items-center outline-none",
                  "hover:text-chatcn-fg data-[popup-open]:text-chatcn-fg data-[popup-open]:bg-chatcn-fill-active hover:bg-chatcn-fill-active",
                  "opacity-0 group-focus-within/thread:opacity-100 group-hover/thread:opacity-100 data-[popup-open]:opacity-100",
                  // On touch there is no hover: the button stays visible and the status sits beside it.
                  "pointer-coarse:size-11 pointer-coarse:bg-transparent pointer-coarse:opacity-100",
                )}
              >
                <EllipsisIcon aria-hidden="true" className="size-4" />
              </MenuTrigger>
              <MenuContent align="start" className="w-48">
                {onRename ? (
                  <MenuItem onClick={() => setRenaming(true)}>
                    <PencilIcon />
                    Rename
                    <MenuShortcut>F2</MenuShortcut>
                  </MenuItem>
                ) : null}
                {onPinChange ? (
                  <MenuItem onClick={() => onPinChange(!pinned)}>
                    <PinIcon />
                    {pinned ? "Unpin" : "Pin"}
                  </MenuItem>
                ) : null}
                {onShare ? (
                  <MenuItem onClick={onShare}>
                    <ShareIcon />
                    Share…
                  </MenuItem>
                ) : null}
                {menuItems}
                {onDelete ? (
                  <>
                    {onRename || onPinChange || onShare || menuItems ? <MenuSeparator /> : null}
                    <MenuItem
                      onClick={onDelete}
                      className="text-chatcn-red [&>svg]:text-chatcn-red data-[highlighted]:[&>svg]:text-chatcn-red"
                    >
                      <Trash2Icon />
                      Delete
                    </MenuItem>
                  </>
                ) : null}
              </MenuContent>
            </Menu>
          ) : null}
        </div>
      )}
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Skeleton
 * -----------------------------------------------------------------------------------------------*/

const SKELETON_WIDTHS = ["72%", "54%", "86%", "61%", "78%", "45%", "68%", "83%"]

/** Placeholder rows that match the real layout. Static: no shimmer and no pulse. */
function ThreadListSkeleton({ rows = 8, className }: { rows?: number; className?: string }) {
  return (
    <div
      role="status"
      aria-label="Loading chats"
      data-slot="thread-list-skeleton"
      className={cn("flex flex-col", className)}
    >
      <div className="flex h-7 items-center px-2">
        <span className="bg-chatcn-fill rounded-chatcn-xs h-2.5 w-14" />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-8 items-center px-2 pointer-coarse:h-11">
          <span
            className="bg-chatcn-fill rounded-chatcn-xs h-3"
            style={{ width: SKELETON_WIDTHS[i % SKELETON_WIDTHS.length] }}
          />
        </div>
      ))}
    </div>
  )
}

export type {
  ChatThread,
  GroupThreadsOptions,
  ThreadGroup,
  ThreadListGroupProps,
  ThreadListItemProps,
  ThreadListProps,
  ThreadStatus,
}
export {
  groupThreadsByDate,
  ThreadList,
  ThreadListGroup,
  ThreadListItem,
  ThreadListSkeleton,
  ThreadStatusIndicator,
}
