"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/chatcn/dialog"
import { Kbd } from "@/components/ui/chatcn/kbd"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { hotkeyKeys, useApplePlatform, useChatcnHotkeys } from "@/hooks/use-chatcn-hotkeys"
import {
  findTerms,
  type MatchRange,
  type Snippet,
  snippetAround,
  splitByRanges,
  useChatcnShellDebounced,
} from "@/hooks/use-chatcn-shell-fuzzy"
import { CircleAlertIcon, MessageSquareIcon, SearchIcon, XIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface ChatSearchMessage {
  id: string
  role: "user" | "assistant"
  text: string
}

interface ChatSearchChat {
  id: string
  title: string
  updatedAt: Date | number | string
  messages: ChatSearchMessage[]
}

interface ChatSearchResult {
  /** Unique row key. */
  id: string
  chatId: string
  title: string
  /** Ranges of `title` that matched. */
  titleRanges?: MatchRange[]
  /** The message the snippet comes from, to scroll to it on open. */
  messageId?: string
  role?: "user" | "assistant"
  /** A plain string, or a window with match ranges from `snippetAround`. */
  snippet?: Snippet | string
  /** Matches across the whole chat. Shown when more than one. */
  matchCount?: number
  updatedAt: Date | number | string
}

/** `all`, only what the user wrote, or only the assistant's replies. */
type ChatSearchRole = "all" | "user" | "assistant"

/* -------------------------------------------------------------------------------------------------
 * Search
 * -----------------------------------------------------------------------------------------------*/

function toTime(value: ChatSearchChat["updatedAt"]) {
  return value instanceof Date ? value.getTime() : new Date(value).getTime()
}

/**
 * Full-text search across chats. Every word of the query must appear in one message (or the
 * title). One result per chat, with the best message as a word-snapped snippet, ranked by title
 * hits, then match quality, then recency.
 */
function searchChats(
  chats: readonly ChatSearchChat[],
  query: string,
  { role = "all", limit = 50 }: { role?: ChatSearchRole; limit?: number } = {},
): ChatSearchResult[] {
  if (!query.trim()) return []
  const scored: { result: ChatSearchResult; score: number; time: number }[] = []
  for (const chat of chats) {
    const titleHit = role === "all" ? findTerms(query, chat.title) : null
    let best: { message: ChatSearchMessage; score: number; ranges: MatchRange[] } | null = null
    let count = 0
    for (const message of chat.messages) {
      if (role !== "all" && message.role !== role) continue
      const hit = findTerms(query, message.text)
      if (!hit) continue
      count += hit.ranges.length
      if (!best || hit.score > best.score) best = { message, score: hit.score, ranges: hit.ranges }
    }
    if (!best && !titleHit) continue
    const source = best?.message ?? chat.messages.find((m) => m.role === "user") ?? chat.messages[0]
    scored.push({
      score:
        (titleHit ? titleHit.score * 3 + 10 : 0) + (best?.score ?? 0) + Math.min(count, 10) * 0.5,
      time: toTime(chat.updatedAt),
      result: {
        id: `${chat.id}:${source?.id ?? "title"}`,
        chatId: chat.id,
        title: chat.title,
        titleRanges: titleHit?.ranges,
        messageId: source?.id,
        role: source?.role,
        snippet: source ? snippetAround(source.text, best?.ranges ?? [], 110) : undefined,
        matchCount: count + (titleHit?.ranges.length ?? 0),
        updatedAt: chat.updatedAt,
      },
    })
  }
  return scored
    .sort((a, b) => b.score - a.score || b.time - a.time)
    .slice(0, limit)
    .map((s) => s.result)
}

/** The latest chats as results, for the idle state. The snippet is the latest message. */
function recentChats(chats: readonly ChatSearchChat[], limit: number): ChatSearchResult[] {
  return [...chats]
    .sort((a, b) => toTime(b.updatedAt) - toTime(a.updatedAt))
    .slice(0, limit)
    .map((chat) => {
      const last = chat.messages[chat.messages.length - 1]
      return {
        id: `${chat.id}:recent`,
        chatId: chat.id,
        title: chat.title,
        messageId: last?.id,
        role: last?.role,
        // The whole message: the row clamps it to two lines.
        snippet: last ? snippetAround(last.text, [], 300) : undefined,
        updatedAt: chat.updatedAt,
      }
    })
}

/* -------------------------------------------------------------------------------------------------
 * Dates
 * -----------------------------------------------------------------------------------------------*/

const DAY = 86_400_000

/** "Today", "Yesterday", a weekday within a week, then "Sep 14", or "Sep 14, 2025" in other years. */
function formatChatDate(value: ChatSearchChat["updatedAt"], now: number, locale?: string) {
  const time = toTime(value)
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  const today = start.getTime()
  if (time >= today) return "Today"
  if (time >= today - DAY) return "Yesterday"
  const date = new Date(time)
  if (time >= today - 6 * DAY)
    return new Intl.DateTimeFormat(locale, { weekday: "long" }).format(date)
  const sameYear = date.getFullYear() === start.getFullYear()
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  }).format(date)
}

/* -------------------------------------------------------------------------------------------------
 * Rendering helpers
 * -----------------------------------------------------------------------------------------------*/

function Marked({
  text,
  ranges,
  variant,
}: {
  text: string
  ranges?: readonly MatchRange[]
  variant: "title" | "snippet"
}) {
  if (!ranges?.length) return <>{text}</>
  return (
    <>
      {splitByRanges(text, ranges).map((segment, i) =>
        segment.match ? (
          <mark
            key={i}
            className={
              variant === "title"
                ? "text-chatcn-fg bg-transparent font-medium"
                : "bg-chatcn-fill-active text-chatcn-fg rounded-chatcn-xs -mx-0.5 box-decoration-clone px-0.5 py-px"
            }
          >
            {segment.text}
          </mark>
        ) : (
          <React.Fragment key={i}>{segment.text}</React.Fragment>
        ),
      )}
    </>
  )
}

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

const ROLE_FILTERS: { value: ChatSearchRole; label: (assistant: string) => string }[] = [
  { value: "all", label: () => "All" },
  { value: "user", label: () => "Your messages" },
  { value: "assistant", label: (assistant) => `${assistant} replies` },
]

/* -------------------------------------------------------------------------------------------------
 * ChatSearch
 * -----------------------------------------------------------------------------------------------*/

interface ChatSearchProps
  extends Omit<React.ComponentProps<"div">, "onError" | "role" | "results"> {
  /** Chats to search locally. Leave out and pass `results` to search on a server. */
  chats?: ChatSearchChat[]
  /** Server results for the current query. Turns local search off. */
  results?: ChatSearchResult[]
  query?: string
  defaultQuery?: string
  /** Debounced by `debounceMs` in server mode. */
  onQueryChange?: (query: string) => void
  /** Server mode: a request is in flight. Results stay on screen; a spinner shows after 200 ms. */
  loading?: boolean
  /** Shows the error state with Retry. A string replaces the default message. */
  error?: boolean | string | null
  onRetry?: () => void
  /** Enter opens, Cmd/Ctrl+Enter or a middle click opens in a new tab. */
  onOpen?: (result: ChatSearchResult, options: { newTab: boolean }) => void
  /** Who the replies come from, in the snippet and the filter. Default "Assistant". */
  assistantName?: string
  /** Show All, Your messages and replies filters. Default true. */
  roleFilter?: boolean
  role?: ChatSearchRole
  defaultRole?: ChatSearchRole
  onRoleChange?: (role: ChatSearchRole) => void
  /** Recent chats while the query is empty. Default 6; 0 shows nothing. */
  recentLimit?: number
  /** Reference time for dates. Pass a fixed date for stable demos and tests. */
  now?: Date | number
  locale?: string
  /** Delay before `onQueryChange` fires in server mode, and before local results update. */
  debounceMs?: number
  placeholder?: string
  /** Escape clears the query first. Default true; the dialog turns it off so Escape closes. */
  clearOnEscape?: boolean
  autoFocus?: boolean
  inputRef?: React.Ref<HTMLInputElement>
  /** Force Mac or PC labels in the hint row. */
  apple?: boolean
}

/**
 * Full-text search across chats: a field, optional role filters, and results with the matched
 * words marked in the title and in a snippet of the message that matched. A combobox: arrows move,
 * Enter opens, Cmd/Ctrl+Enter opens in a new tab.
 */
function ChatSearch({
  chats,
  results: resultsProp,
  query: queryProp,
  defaultQuery = "",
  onQueryChange,
  loading = false,
  error,
  onRetry,
  onOpen,
  assistantName = "Assistant",
  roleFilter = true,
  role: roleProp,
  defaultRole = "all",
  onRoleChange,
  recentLimit = 6,
  now: nowProp,
  locale,
  debounceMs = 150,
  placeholder = "Search chats…",
  clearOnEscape = true,
  autoFocus = false,
  inputRef: inputRefProp,
  apple: appleProp,
  className,
  ...props
}: ChatSearchProps) {
  const detectedApple = useApplePlatform()
  const apple = appleProp ?? detectedApple
  const [queryState, setQueryState] = React.useState(defaultQuery)
  const query = queryProp ?? queryState
  const [roleState, setRoleState] = React.useState<ChatSearchRole>(defaultRole)
  const role = roleProp ?? roleState
  const server = resultsProp !== undefined
  const baseId = React.useId()
  const listboxId = `${baseId}-results`
  const localInput = React.useRef<HTMLInputElement>(null)
  // The clock is read after mount, never during render (Next.js prerender).
  const [mountTime, setMountTime] = React.useState<number | null>(null)
  React.useEffect(() => setMountTime(Date.now()), [])
  const nowTime =
    nowProp === undefined ? mountTime : typeof nowProp === "number" ? nowProp : nowProp.getTime()

  const setQuery = (next: string) => {
    if (queryProp === undefined) setQueryState(next)
    if (!server || debounceMs <= 0) onQueryChange?.(next)
  }
  const debounced = useChatcnShellDebounced(query, debounceMs)
  // Server mode: tell the caller once typing settles.
  const notified = React.useRef(query)
  React.useEffect(() => {
    if (!server || debounceMs <= 0 || notified.current === debounced) return
    notified.current = debounced
    onQueryChange?.(debounced)
  }, [server, debounced, debounceMs, onQueryChange])

  const setRole = (next: ChatSearchRole) => {
    if (roleProp === undefined) setRoleState(next)
    onRoleChange?.(next)
  }

  const searching = query.trim().length > 0
  const settledQuery = server ? query : debounced
  const results = React.useMemo(() => {
    if (server) return resultsProp ?? []
    if (!settledQuery.trim()) return recentChats(chats ?? [], recentLimit)
    return searchChats(chats ?? [], settledQuery, { role })
  }, [server, resultsProp, chats, settledQuery, role, recentLimit])
  const showingRecent = !server && !settledQuery.trim()
  const pending = loading || (!server && query !== debounced)
  const showSpinner = useDelayed(pending && searching)

  const [cursor, setCursor] = React.useState({ key: "", index: 0 })
  const listKey = `${settledQuery}|${role}`
  const active = results.length
    ? cursor.key === listKey
      ? Math.min(cursor.index, results.length - 1)
      : 0
    : -1
  const optionId = (i: number) => `${baseId}-result-${i}`

  const move = (index: number) => {
    setCursor({ key: listKey, index })
    document.getElementById(optionId(index))?.scrollIntoView({ block: "nearest" })
  }

  const open = (index: number, newTab: boolean) => {
    const result = results[index]
    if (result) onOpen?.(result, { newTab })
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    const count = results.length
    if (event.key === "ArrowDown" && count) {
      event.preventDefault()
      move((active + 1) % count)
    } else if (event.key === "ArrowUp" && count) {
      event.preventDefault()
      move((active - 1 + count) % count)
    } else if (event.key === "Enter" && active !== -1) {
      event.preventDefault()
      open(active, event.metaKey || event.ctrlKey)
    } else if (event.key === "Escape" && clearOnEscape && query) {
      event.preventDefault()
      event.stopPropagation()
      setQuery("")
    }
  }

  const setInputRef = (node: HTMLInputElement | null) => {
    localInput.current = node
    if (typeof inputRefProp === "function") inputRefProp(node)
    else if (inputRefProp) inputRefProp.current = node
  }

  React.useEffect(() => {
    if (autoFocus) localInput.current?.focus({ preventScroll: true })
  }, [autoFocus])

  const hasError = Boolean(error)
  const count = results.length
  const announcement =
    !searching || pending
      ? ""
      : hasError
        ? "Search failed"
        : count === 0
          ? "No chats match"
          : `${count} ${count === 1 ? "chat" : "chats"} found`

  return (
    <div
      data-slot="chat-search"
      data-search-state={
        hasError ? "error" : pending ? "searching" : searching ? "results" : "idle"
      }
      className={cn("flex min-h-0 flex-col", className)}
      {...props}
    >
      {/* Field */}
      <div className="flex h-12 shrink-0 items-center gap-3 px-4 pointer-coarse:h-14">
        <SearchIcon aria-hidden="true" className="text-chatcn-fg-subtle size-4.5 shrink-0" />
        <input
          ref={setInputRef}
          role="combobox"
          aria-expanded={count > 0}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={active !== -1 ? optionId(active) : undefined}
          aria-label="Search chats"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          data-slot="chat-search-input"
          value={query}
          placeholder={placeholder}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          className="chatcn-text-15 text-chatcn-fg placeholder:text-chatcn-fg-subtle pointer-coarse:chatcn-text-16 h-full min-w-0 flex-1 bg-transparent outline-none"
        />
        {showSpinner ? (
          <Spinner label="Searching" className="text-chatcn-fg-subtle size-4" />
        ) : null}
        {query ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Clear search"
            onClick={() => {
              setQuery("")
              localInput.current?.focus()
            }}
            className="-me-1 pointer-coarse:size-11"
          >
            <XIcon />
          </Button>
        ) : null}
      </div>

      {/* Filters */}
      {roleFilter && !server ? (
        <div className="flex shrink-0 items-center gap-1 px-3 pb-2.5">
          <div role="radiogroup" aria-label="Search in" className="flex items-center gap-1">
            {ROLE_FILTERS.map((f) => {
              const checked = role === f.value
              return (
                // biome-ignore lint/a11y/useSemanticElements: a pill radio, not a native input
                <button
                  key={f.value}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={checked ? 0 : -1}
                  onClick={() => setRole(f.value)}
                  onKeyDown={(event) => {
                    const i = ROLE_FILTERS.findIndex((x) => x.value === role)
                    const dir = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
                    if (!dir) return
                    event.preventDefault()
                    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
                    const next =
                      ROLE_FILTERS[
                        (i + (rtl ? -dir : dir) + ROLE_FILTERS.length) % ROLE_FILTERS.length
                      ]
                    if (!next) return
                    setRole(next.value)
                    const group = event.currentTarget.parentElement
                    group?.querySelector<HTMLElement>(`[data-role-filter="${next.value}"]`)?.focus()
                  }}
                  data-role-filter={f.value}
                  className={cn(
                    "chatcn-focus chatcn-text-13 h-7 rounded-full px-3 whitespace-nowrap select-none",
                    "ease-chatcn-standard transition-[background-color,color] duration-150",
                    checked
                      ? "bg-chatcn-fill-active text-chatcn-fg"
                      : "text-chatcn-fg-muted hover:bg-chatcn-fill hover:text-chatcn-fg",
                    "pointer-coarse:h-9",
                  )}
                >
                  {f.label(assistantName)}
                </button>
              )
            })}
          </div>
        </div>
      ) : null}

      {/* Results */}
      <div className="border-chatcn-border chatcn-scroll min-h-0 flex-auto overflow-y-auto overscroll-contain border-t">
        {hasError ? (
          <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <CircleAlertIcon aria-hidden="true" className="text-chatcn-red size-5" />
            <div className="flex flex-col gap-1">
              <p className="chatcn-text-14 text-chatcn-fg">Search is unavailable right now</p>
              <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
                {typeof error === "string" ? error : "Check your connection, then retry."}
              </p>
            </div>
            {onRetry ? (
              <Button variant="outline" size="sm" onClick={onRetry} className="pointer-coarse:h-11">
                Retry search
              </Button>
            ) : null}
          </div>
        ) : count === 0 && searching && !pending ? (
          <div className="flex flex-col items-center gap-1 px-6 py-12 text-center">
            <p className="chatcn-text-14 text-chatcn-fg text-balance">
              No chats match “{query.trim()}”
            </p>
            {role !== "all" && !server ? (
              <p className="chatcn-text-13 text-chatcn-fg-subtle">
                Only {role === "user" ? "your messages" : `${assistantName} replies`} are searched.{" "}
                <button
                  type="button"
                  onClick={() => setRole("all")}
                  className="chatcn-focus text-chatcn-fg rounded-chatcn-xs decoration-chatcn-border-strong underline underline-offset-2 hover:decoration-current"
                >
                  Search all messages
                </button>
              </p>
            ) : (
              <p className="chatcn-text-13 text-chatcn-fg-subtle text-pretty">
                Check the spelling, or search for fewer words.
              </p>
            )}
          </div>
        ) : count === 0 && !searching ? (
          <p className="chatcn-text-13 text-chatcn-fg-subtle px-6 py-12 text-center">
            {pending ? "Searching…" : "Your chats show up here."}
          </p>
        ) : (
          <div className="p-2">
            {showingRecent ? (
              <div className="chatcn-text-12 text-chatcn-fg-subtle flex h-8 items-center px-2 font-medium">
                Recent
              </div>
            ) : null}
            <div
              id={listboxId}
              role="listbox"
              aria-label={showingRecent ? "Recent chats" : "Results"}
              className={cn("flex flex-col gap-px", pending && searching && "opacity-60")}
            >
              {results.map((result, i) => {
                const isActive = i === active
                const snippet =
                  typeof result.snippet === "string"
                    ? { text: result.snippet, ranges: [], before: false, after: false }
                    : result.snippet
                return (
                  // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/useFocusableInteractive: focus stays on the combobox, which handles the keys (aria-activedescendant)
                  <div
                    key={result.id}
                    id={optionId(i)}
                    role="option"
                    aria-selected={isActive}
                    data-slot="chat-search-result"
                    data-active={isActive ? "" : undefined}
                    onPointerMove={() => {
                      if (!isActive) setCursor({ key: listKey, index: i })
                    }}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={(event) => open(i, event.metaKey || event.ctrlKey)}
                    onAuxClick={(event) => {
                      if (event.button === 1) open(i, true)
                    }}
                    className={cn(
                      "rounded-chatcn-md flex cursor-default gap-3 px-2.5 py-2.5 select-none",
                      "data-[active]:bg-chatcn-fill-hover",
                    )}
                  >
                    <MessageSquareIcon
                      aria-hidden="true"
                      className={cn(
                        "text-chatcn-fg-subtle mt-0.5 size-4 shrink-0",
                        isActive && "text-chatcn-fg",
                      )}
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex min-w-0 items-baseline gap-3">
                        <span className="chatcn-text-14 text-chatcn-fg min-w-0 flex-1 truncate">
                          <Marked text={result.title} ranges={result.titleRanges} variant="title" />
                        </span>
                        <span className="chatcn-text-12 text-chatcn-fg-subtle flex shrink-0 items-center gap-2 tabular-nums">
                          {result.matchCount && result.matchCount > 1 ? (
                            <span>{result.matchCount} matches</span>
                          ) : null}
                          <span>
                            {formatChatDate(
                              result.updatedAt,
                              nowTime ?? toTime(result.updatedAt),
                              locale,
                            )}
                          </span>
                        </span>
                      </div>
                      {snippet?.text ? (
                        <p className="chatcn-text-13 text-chatcn-fg-muted line-clamp-2 text-pretty [overflow-wrap:anywhere]">
                          {result.role ? (
                            <span className="text-chatcn-fg-subtle">
                              {result.role === "user" ? "You" : assistantName}:{" "}
                            </span>
                          ) : null}
                          {snippet.before ? "…" : null}
                          <Marked text={snippet.text} ranges={snippet.ranges} variant="snippet" />
                          {snippet.after ? "…" : null}
                        </p>
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Hints */}
      <div className="border-chatcn-border chatcn-text-12 text-chatcn-fg-subtle flex h-10 shrink-0 items-center gap-4 border-t px-4 pointer-coarse:hidden">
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
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="flex gap-0.5">
            {hotkeyKeys("mod+enter", apple).map((k) => (
              <Kbd key={k}>{k}</Kbd>
            ))}
          </span>
          Open in new tab
        </span>
      </div>

      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ChatSearchDialog
 * -----------------------------------------------------------------------------------------------*/

interface ChatSearchDialogProps extends Omit<ChatSearchProps, "clearOnEscape" | "autoFocus"> {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** Opens the dialog from anywhere, for example `mod+shift+f`. Off by default. */
  hotkey?: string | null
  /** Accessible name. Default "Search chats". */
  title?: string
  container?: React.ComponentProps<typeof DialogContent>["container"]
}

let lastModality: "keyboard" | "pointer" = "keyboard"
let tracking = false
function trackModality() {
  if (tracking || typeof document === "undefined") return
  tracking = true
  document.addEventListener("keydown", () => (lastModality = "keyboard"), true)
  document.addEventListener("pointerdown", () => (lastModality = "pointer"), true)
}

/** `ChatSearch` in a dialog near the top of the screen. Opening a result closes it. */
function ChatSearchDialog({
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  hotkey = null,
  title = "Search chats",
  container,
  onOpen,
  className,
  ...props
}: ChatSearchDialogProps) {
  const [openState, setOpenState] = React.useState(defaultOpen)
  const open = openProp ?? openState
  const inputRef = React.useRef<HTMLInputElement>(null)
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next)
    onOpenChange?.(next)
  }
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

  // Opened or closed from the keyboard (the hotkey, Enter on a trigger, Escape): no animation.
  React.useEffect(trackModality, [])
  const [instant, setInstant] = React.useState(true)
  const [prevOpen, setPrevOpen] = React.useState(open)
  if (prevOpen !== open) {
    setPrevOpen(open)
    setInstant(lastModality === "keyboard")
  }

  return (
    <Dialog open={open} onOpenChange={(next) => setOpen(next)}>
      <DialogContent
        size="lg"
        showClose={false}
        container={container}
        initialFocus={inputRef}
        className={cn(
          "top-[12dvh] max-h-[min(36rem,calc(100dvh-14dvh-1rem))] translate-y-0",
          instant && "transition-none",
          className,
        )}
        backdropClassName={instant ? "transition-none" : undefined}
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <ChatSearch
          {...props}
          inputRef={inputRef}
          clearOnEscape={false}
          className="min-h-0 flex-auto"
          onOpen={(result, options) => {
            onOpen?.(result, options)
            if (!options.newTab) setOpen(false)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

export type {
  ChatSearchChat,
  ChatSearchDialogProps,
  ChatSearchMessage,
  ChatSearchProps,
  ChatSearchResult,
  ChatSearchRole,
}
export { ChatSearch, ChatSearchDialog, formatChatDate, searchChats }
