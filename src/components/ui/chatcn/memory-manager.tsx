"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { useChatcnAutoResize } from "@/hooks/use-chatcn-auto-resize"
import { useChatcnImeSubmit } from "@/hooks/use-chatcn-ime-submit"
import { useChatcnSettingsUndo } from "@/hooks/use-chatcn-settings-undo"
import {
  CircleAlertIcon,
  LockIcon,
  MemoryIcon,
  PencilIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface Memory {
  id: string
  text: string
  /** Groups memories under a heading: "Work", "Preferences". */
  topic?: string
  /** Where it came from, usually the chat title. */
  source?: React.ReactNode
  /** When it was saved or last edited: "Oct 14". */
  updatedAt?: React.ReactNode
}

interface MemoryManagerProps extends Omit<React.ComponentProps<"div">, "children"> {
  memories: Memory[]
  /** Save an edit. Omit to make memories read only. */
  onUpdate?: (id: string, text: string) => void
  /**
   * Delete a memory. Called when the 5 second undo window closes (or the manager unmounts), so
   * your store never needs a restore. Omit to hide Delete.
   */
  onDelete?: (id: string) => void
  /** Delete everything. Shows Delete all with an inline confirmation. */
  onDeleteAll?: () => void
  /** Show skeleton rows while memories load. */
  loading?: boolean
  /** Memory is turned off. The list stays manageable and a notice explains what that means. */
  enabled?: boolean
  /** Turn memory back on. Shows Turn on in the off notice. */
  onEnable?: () => void
  /** Managed by an admin: no edits or deletes, with this note. */
  lockedReason?: React.ReactNode
  /** How full memory is, from 0 to 1. Warns at 90%. */
  usage?: number
  query?: string
  defaultQuery?: string
  onQueryChange?: (query: string) => void
  /** Group by `topic` when memories have one. Default true. */
  groupByTopic?: boolean
  /** Replace the empty state. */
  emptyState?: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const FOLD_MS = 160

function matches(memory: Memory, q: string) {
  if (!q) return true
  const needle = q.toLowerCase()
  return (
    memory.text.toLowerCase().includes(needle) ||
    (memory.topic?.toLowerCase().includes(needle) ?? false)
  )
}

/** Marks every match of `query` in `text`, case-insensitively, without regex escaping pitfalls. */
function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>
  const lower = text.toLowerCase()
  const needle = query.toLowerCase()
  const parts: React.ReactNode[] = []
  let from = 0
  let at = lower.indexOf(needle)
  while (at !== -1) {
    if (at > from) parts.push(text.slice(from, at))
    parts.push(
      <mark key={at} className="bg-chatcn-fill-active text-chatcn-fg rounded-[2px]">
        {text.slice(at, at + needle.length)}
      </mark>,
    )
    from = at + needle.length
    at = lower.indexOf(needle, from)
  }
  if (from < text.length) parts.push(text.slice(from))
  return <>{parts}</>
}

/* -------------------------------------------------------------------------------------------------
 * MemoryManager
 * -----------------------------------------------------------------------------------------------*/

/**
 * Everything the assistant remembers, searchable and editable in place. Delete hides a memory at
 * once and offers Undo for 5 seconds before it is really gone. Covers loading, empty, no results,
 * memory off, nearly full and admin-locked states.
 */
function MemoryManager({
  memories,
  onUpdate,
  onDelete,
  onDeleteAll,
  loading = false,
  enabled = true,
  onEnable,
  lockedReason,
  usage,
  query: queryProp,
  defaultQuery = "",
  onQueryChange,
  groupByTopic = true,
  emptyState,
  className,
  ...props
}: MemoryManagerProps) {
  const [queryState, setQueryState] = React.useState(defaultQuery)
  const query = queryProp ?? queryState
  const setQuery = (next: string) => {
    if (queryProp === undefined) setQueryState(next)
    onQueryChange?.(next)
  }
  const q = query.trim()
  const locked = lockedReason !== undefined && lockedReason !== null && lockedReason !== false
  const rootRef = React.useRef<HTMLDivElement>(null)
  const searchRef = React.useRef<HTMLInputElement>(null)

  const [editing, setEditing] = React.useState<string>()
  const [leaving, setLeaving] = React.useState<Set<string>>(() => new Set())
  const [confirmAll, setConfirmAll] = React.useState(false)
  const undo = useChatcnSettingsUndo<Memory>({ onCommit: (memory) => onDelete?.(memory.id) })
  const timers = React.useRef<number[]>([])
  React.useEffect(
    () => () => {
      for (const t of timers.current) window.clearTimeout(t)
    },
    [],
  )

  const hidden = (id: string) => undo.pending?.id === id
  const visible = memories.filter((m) => !hidden(m.id))
  const shown = visible.filter((m) => matches(m, q))

  const remove = (memory: Memory, from: HTMLElement) => {
    // Keep keyboard focus in the list: the next row's actions, or the search field.
    const rows = Array.from(
      rootRef.current?.querySelectorAll<HTMLElement>("[data-slot=memory-row]") ?? [],
    )
    const row = from.closest<HTMLElement>("[data-slot=memory-row]")
    const i = row ? rows.indexOf(row) : -1
    const next = rows[i + 1] ?? rows[i - 1]
    const hadFocus = row?.contains(document.activeElement) ?? false
    setLeaving((prev) => new Set(prev).add(memory.id))
    timers.current.push(
      window.setTimeout(() => {
        undo.push(memory)
        setLeaving((prev) => {
          const nextSet = new Set(prev)
          nextSet.delete(memory.id)
          return nextSet
        })
        if (hadFocus) {
          const target = next?.querySelector<HTMLElement>("[data-memory-action]")
          ;(target ?? searchRef.current)?.focus({ preventScroll: true })
        }
      }, FOLD_MS),
    )
  }

  const groups = React.useMemo(() => {
    const useTopics = groupByTopic && shown.some((m) => m.topic)
    if (!useTopics) return [{ topic: undefined as string | undefined, items: shown }]
    const map = new Map<string, Memory[]>()
    for (const m of shown) {
      const key = m.topic ?? "Other"
      map.set(key, [...(map.get(key) ?? []), m])
    }
    return Array.from(map, ([topic, items]) => ({ topic, items }))
  }, [shown, groupByTopic])

  const full = usage !== undefined && usage >= 0.9
  const percent = usage !== undefined ? Math.min(100, Math.round(usage * 100)) : undefined

  return (
    <div
      ref={rootRef}
      data-slot="memory-manager"
      data-memory-enabled={enabled ? "" : undefined}
      className={cn(
        "chatcn-text-14 text-chatcn-fg relative flex min-w-0 flex-col gap-3",
        className,
      )}
      {...props}
    >
      {/* Toolbar: search, count and capacity. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div
          className={cn(
            "bg-chatcn-fill rounded-chatcn-md relative flex h-8 min-w-48 flex-1 items-center gap-2 ps-2.5 pe-1",
            "has-[input:focus-visible]:shadow-[0_0_0_1px_var(--chatcn-gray-900),0_0_0_4px_var(--chatcn-alpha-300)]",
            "pointer-coarse:h-11",
          )}
        >
          <SearchIcon aria-hidden="true" className="text-chatcn-fg-subtle size-4 shrink-0" />
          <input
            ref={searchRef}
            type="search"
            aria-label="Search memories"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query) {
                event.stopPropagation()
                setQuery("")
              }
            }}
            placeholder="Search memories, like “pnpm”…"
            disabled={loading}
            className={cn(
              "chatcn-text-13 text-chatcn-fg placeholder:text-chatcn-fg-subtle h-full min-w-0 flex-1 bg-transparent outline-none",
              "[&::-webkit-search-cancel-button]:hidden",
            )}
          />
          {query ? (
            <Button
              size="icon-xs"
              aria-label="Clear search"
              onClick={() => {
                setQuery("")
                searchRef.current?.focus()
              }}
            >
              <XIcon />
            </Button>
          ) : null}
        </div>
        {!loading ? (
          <div className="chatcn-text-12 text-chatcn-fg-subtle flex shrink-0 items-center gap-3 tabular-nums">
            <span>
              {visible.length} {visible.length === 1 ? "memory" : "memories"}
            </span>
            {percent !== undefined ? (
              <span className="flex items-center gap-2">
                {/* biome-ignore lint/a11y/useSemanticElements: native <meter> cannot be styled consistently across browsers */}
                <span
                  role="meter"
                  aria-label="Memory used"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent}
                  aria-valuetext={`${percent}% full`}
                  className="bg-chatcn-fill-active block h-1 w-12 overflow-hidden rounded-full"
                >
                  <span
                    className={cn(
                      "block h-full origin-left rounded-full rtl:origin-right",
                      "ease-chatcn-out transition-transform duration-280 motion-reduce:transition-none",
                      full ? "bg-chatcn-fg" : "bg-chatcn-fg-subtle",
                    )}
                    style={{ transform: `scaleX(${percent / 100})` }}
                  />
                </span>
                <span className={cn(full && "text-chatcn-fg")}>{percent}% full</span>
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Notices: off, full, locked. One line each, never stacked into a wall. */}
      {!enabled ? (
        <MemoryNotice
          icon={<MemoryIcon />}
          action={
            onEnable ? (
              <Button size="sm" variant="outline" onClick={onEnable}>
                Turn on
              </Button>
            ) : null
          }
        >
          Memory is off. Saved memories are kept, but new chats don't use or update them.
        </MemoryNotice>
      ) : full ? (
        <MemoryNotice icon={<CircleAlertIcon />}>
          Memory is {percent}% full. Delete memories you no longer need so new ones can be saved.
        </MemoryNotice>
      ) : null}
      {locked ? <MemoryNotice icon={<LockIcon />}>{lockedReason}</MemoryNotice> : null}

      {/* List */}
      {loading ? (
        <MemorySkeleton />
      ) : visible.length === 0 ? (
        (emptyState ?? (
          <div className="flex flex-col items-start gap-1 py-8">
            <p className="chatcn-text-14 text-chatcn-fg font-medium">Nothing saved yet</p>
            <p className="chatcn-text-13 text-chatcn-fg-muted max-w-md text-pretty">
              As you chat, the assistant saves details worth keeping, like your stack or how you
              like answers. You can also say “remember that…” at any time.
            </p>
          </div>
        ))
      ) : shown.length === 0 ? (
        <div className="flex flex-col items-start gap-1 py-8">
          <p className="chatcn-text-14 text-chatcn-fg font-medium">No memories match “{q}”</p>
          <p className="chatcn-text-13 text-chatcn-fg-muted">
            Try a shorter word, or{" "}
            <button
              type="button"
              onClick={() => {
                setQuery("")
                searchRef.current?.focus()
              }}
              className="chatcn-focus rounded-chatcn-xs text-chatcn-fg decoration-chatcn-border-strong underline decoration-1 underline-offset-[0.22em]"
            >
              clear the search
            </button>
            .
          </p>
        </div>
      ) : (
        // Memory off steps the list down the gray ramp instead of fading it: still readable.
        <div data-paused={enabled ? undefined : ""} className="group/memories flex flex-col gap-5">
          {groups.map((group) => (
            <section key={group.topic ?? "all"} aria-label={group.topic} className="flex flex-col">
              {group.topic ? (
                <h4 className="chatcn-text-12 text-chatcn-fg-subtle flex h-7 items-center gap-1.5 font-medium">
                  {group.topic}
                  <span className="font-normal tabular-nums">{group.items.length}</span>
                </h4>
              ) : null}
              <ul className="divide-chatcn-border border-chatcn-border flex flex-col divide-y border-t">
                {group.items.map((memory) => (
                  <MemoryRow
                    key={memory.id}
                    memory={memory}
                    query={q}
                    leaving={leaving.has(memory.id)}
                    editing={editing === memory.id}
                    onEdit={!locked && onUpdate ? () => setEditing(memory.id) : undefined}
                    onCancelEdit={() => setEditing(undefined)}
                    onSave={(text) => {
                      onUpdate?.(memory.id, text)
                      setEditing(undefined)
                    }}
                    onDelete={!locked && onDelete ? (el) => remove(memory, el) : undefined}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {/* Delete all */}
      {onDeleteAll && !locked && !loading && visible.length > 1 ? (
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-1">
          {confirmAll ? (
            <DeleteAllConfirm
              count={visible.length}
              onCancel={() => setConfirmAll(false)}
              onConfirm={() => {
                setConfirmAll(false)
                undo.commit()
                onDeleteAll()
              }}
            />
          ) : (
            <Button size="sm" className="-ms-2.5" onClick={() => setConfirmAll(true)}>
              Delete all memories…
            </Button>
          )}
        </div>
      ) : null}

      {/* Undo toast: sticks to the bottom of the scroll area while the window is open. */}
      <div
        aria-live="polite"
        className="pointer-events-none sticky bottom-3 z-10 flex justify-center"
      >
        {undo.pending ? (
          // biome-ignore lint/a11y/useSemanticElements: a fieldset would add form semantics to a toast
          <div
            key={undo.pending.id}
            role="group"
            aria-label="Deleted memory"
            data-slot="memory-undo"
            onPointerEnter={undo.pause}
            onPointerLeave={undo.resume}
            onFocus={undo.pause}
            onBlur={undo.resume}
            className={cn(
              "bg-chatcn-surface shadow-chatcn-md rounded-chatcn-lg pointer-events-auto flex items-center gap-3 py-1.5 ps-3.5 pe-1.5",
              "ease-chatcn-out transition-[opacity,translate] duration-200 starting:translate-y-2 starting:opacity-0",
              "motion-reduce:starting:translate-y-0 forced-colors:outline-1 forced-colors:outline-solid",
            )}
          >
            <span className="chatcn-text-13 text-chatcn-fg">Memory deleted</span>
            <Button
              size="sm"
              variant="subtle"
              onClick={() => {
                const restored = undo.undo()
                if (!restored) return
                window.requestAnimationFrame(() =>
                  rootRef.current
                    ?.querySelector<HTMLElement>(
                      `[data-memory-id="${CSS.escape(restored.id)}"] [data-memory-action]`,
                    )
                    ?.focus({ preventScroll: true }),
                )
              }}
            >
              Undo
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Row
 * -----------------------------------------------------------------------------------------------*/

function MemoryRow({
  memory,
  query,
  leaving,
  editing,
  onEdit,
  onCancelEdit,
  onSave,
  onDelete,
}: {
  memory: Memory
  query: string
  leaving: boolean
  editing: boolean
  onEdit?: () => void
  onCancelEdit: () => void
  onSave: (text: string) => void
  onDelete?: (from: HTMLElement) => void
}) {
  const editRef = React.useRef<HTMLButtonElement>(null)
  const wasEditing = React.useRef(editing)
  React.useEffect(() => {
    // Back to the Edit button after saving or cancelling, so keyboard users stay in place.
    if (wasEditing.current && !editing) editRef.current?.focus({ preventScroll: true })
    wasEditing.current = editing
  }, [editing])

  return (
    <li
      data-slot="memory-row"
      data-memory-id={memory.id}
      className={cn(
        "ease-chatcn-out grid grid-rows-[1fr] transition-[grid-template-rows,opacity] duration-160",
        "starting:opacity-0",
        leaving && "grid-rows-[0fr] opacity-0",
        "motion-reduce:transition-opacity",
      )}
    >
      <div className="min-h-0 overflow-hidden">
        {editing ? (
          <MemoryEditor initial={memory.text} onCancel={onCancelEdit} onSave={onSave} />
        ) : (
          <div className="group/memory flex items-start gap-3 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="chatcn-text-14 text-chatcn-fg group-data-[paused]/memories:text-chatcn-fg-muted text-pretty [overflow-wrap:anywhere]">
                <Highlight text={memory.text} query={query} />
              </p>
              {memory.source || memory.updatedAt ? (
                <p className="chatcn-text-12 text-chatcn-fg-subtle flex min-w-0 items-center gap-1.5">
                  {memory.source ? <span className="min-w-0 truncate">{memory.source}</span> : null}
                  {memory.source && memory.updatedAt ? <span aria-hidden="true">·</span> : null}
                  {memory.updatedAt ? (
                    <span className="shrink-0 tabular-nums">{memory.updatedAt}</span>
                  ) : null}
                </p>
              ) : null}
            </div>
            {onEdit || onDelete ? (
              <div
                className={cn(
                  "-my-0.5 flex shrink-0 items-center gap-0.5",
                  // Revealed instantly: this is used constantly while tidying a list.
                  "opacity-0 group-focus-within/memory:opacity-100 group-hover/memory:opacity-100 pointer-coarse:opacity-100",
                )}
              >
                {onEdit ? (
                  <Tooltip content="Edit">
                    <Button
                      ref={editRef}
                      size="icon-sm"
                      data-memory-action=""
                      aria-label="Edit memory"
                      onClick={onEdit}
                      className="pointer-coarse:size-11"
                    >
                      <PencilIcon />
                    </Button>
                  </Tooltip>
                ) : null}
                {onDelete ? (
                  <Tooltip content="Delete">
                    <Button
                      size="icon-sm"
                      data-memory-action=""
                      aria-label="Delete memory"
                      onClick={(event) => onDelete(event.currentTarget)}
                      className="pointer-coarse:size-11"
                    >
                      <Trash2Icon />
                    </Button>
                  </Tooltip>
                ) : null}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </li>
  )
}

function MemoryEditor({
  initial,
  onCancel,
  onSave,
}: {
  initial: string
  onCancel: () => void
  onSave: (text: string) => void
}) {
  const [text, setText] = React.useState(initial)
  const ref = React.useRef<HTMLTextAreaElement>(null)
  useChatcnAutoResize(ref, { value: text })
  const trimmed = text.trim()
  const save = () => {
    if (!trimmed) return
    if (trimmed === initial.trim()) onCancel()
    else onSave(trimmed)
  }
  const ime = useChatcnImeSubmit({ onSubmit: save, submitOn: "enter" })

  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  return (
    <div data-slot="memory-editor" className="flex flex-col gap-2 py-2.5">
      <textarea
        ref={ref}
        value={text}
        rows={1}
        aria-label="Memory"
        onChange={(event) => setText(event.target.value)}
        {...ime}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault()
            event.stopPropagation()
            onCancel()
            return
          }
          ime.onKeyDown(event)
        }}
        className={cn(
          "rounded-chatcn-md bg-chatcn-card chatcn-text-14 text-chatcn-fg [field-sizing:content] w-full resize-none px-3 py-2 outline-none",
          "shadow-chatcn-border focus:shadow-[0_0_0_1px_var(--chatcn-gray-900),0_0_0_4px_var(--chatcn-alpha-300)]",
          "chatcn-scroll max-h-48 overflow-y-auto",
        )}
      />
      <div className="flex items-center justify-between gap-2">
        <p className="chatcn-text-12 text-chatcn-fg-subtle min-w-0 truncate">
          {trimmed ? "Enter to save, Esc to cancel" : "Write something, or delete this memory"}
        </p>
        <div className="flex shrink-0 gap-1.5">
          <Button size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button size="sm" variant="solid" disabled={!trimmed} onClick={save}>
            Save
          </Button>
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Small parts
 * -----------------------------------------------------------------------------------------------*/

function MemoryNotice({
  icon,
  action,
  children,
}: {
  icon: React.ReactNode
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div
      data-slot="memory-notice"
      className="bg-chatcn-bg-subtle rounded-chatcn-md flex min-h-10 flex-wrap items-center gap-x-3 gap-y-2 py-2 ps-3 pe-2"
    >
      <span
        aria-hidden="true"
        className="text-chatcn-fg-muted grid size-4 shrink-0 place-items-center [&_svg]:size-4"
      >
        {icon}
      </span>
      <p className="chatcn-text-13 text-chatcn-fg-muted min-w-48 flex-1 text-pretty">{children}</p>
      {action}
    </div>
  )
}

/** Mirrors the row layout so nothing jumps when memories arrive. Static: no shimmer. */
function MemorySkeleton() {
  return (
    <ul
      aria-busy="true"
      aria-label="Loading memories"
      className="divide-chatcn-border border-chatcn-border flex flex-col divide-y border-t"
    >
      {["w-4/5", "w-3/5", "w-2/3"].map((width) => (
        <li key={width} className="flex flex-col gap-2 py-3.5">
          <span className={cn("bg-chatcn-fill rounded-chatcn-xs block h-3.5", width)} />
          <span className="bg-chatcn-fill rounded-chatcn-xs block h-2.5 w-28" />
        </li>
      ))}
    </ul>
  )
}

function DeleteAllConfirm({
  count,
  onCancel,
  onConfirm,
}: {
  count: number
  onCancel: () => void
  onConfirm: () => void
}) {
  const cancelRef = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => cancelRef.current?.focus({ preventScroll: true }), [])
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset implies form submission semantics here
    <div
      role="group"
      aria-label="Confirm delete all"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation()
          onCancel()
        }
      }}
      className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2"
    >
      <p className="chatcn-text-13 text-chatcn-fg-muted min-w-48 flex-1 text-pretty">
        Delete all {count} memories? This can't be undone, and new chats start from nothing.
      </p>
      <div className="flex shrink-0 gap-1.5">
        <Button ref={cancelRef} size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" variant="solid" onClick={onConfirm}>
          Delete all
        </Button>
      </div>
    </div>
  )
}

export type { Memory, MemoryManagerProps }
export { MemoryManager }
