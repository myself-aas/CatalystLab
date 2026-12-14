"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Kbd } from "@/components/ui/chatcn/kbd"
import {
  type ChatThread,
  type GroupThreadsOptions,
  groupThreadsByDate,
  ThreadList,
  ThreadListGroup,
  ThreadListItem,
  ThreadListSkeleton,
} from "@/components/ui/chatcn/thread-list"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import {
  formatHotkey,
  hotkeyAria,
  hotkeyKeys,
  useApplePlatform,
  useChatcnHotkeys,
} from "@/hooks/use-chatcn-hotkeys"
import { type MatchRange, useChatcnShellFuzzy } from "@/hooks/use-chatcn-shell-fuzzy"
import {
  type ChatcnShellToggleSource,
  toggleSourceOf,
  useChatcnShellLayout,
  useChatcnShellSidebarPlacement,
} from "@/hooks/use-chatcn-shell-layout"
import { PanelLeftIcon, PlusIcon, RotateCcwIcon, SearchIcon, XIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Constants
 * -----------------------------------------------------------------------------------------------*/

const RAIL_WIDTH = 52
const SLIDE_MS = 280

function reducedMotion() {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
}
const NBSP = " "

/* -------------------------------------------------------------------------------------------------
 * Resize handle: a hairline on the inline-end edge. Drag, arrows, Home and End, double-click to
 * reset, Enter to collapse. Dragging well past the minimum collapses to the rail.
 * -----------------------------------------------------------------------------------------------*/

interface ResizeHandleProps {
  width: number
  min: number
  max: number
  defaultWidth: number
  onWidth: (width: number) => void
  onCollapse: () => void
}

function SidebarResizeHandle({
  width,
  min,
  max,
  defaultWidth,
  onWidth,
  onCollapse,
}: ResizeHandleProps) {
  const [dragging, setDragging] = React.useState(false)
  const clamp = (n: number) => Math.round(Math.min(max, Math.max(min, n)))

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    const rtl = getComputedStyle(target).direction === "rtl"
    const startX = event.clientX
    const startWidth = width
    setDragging(true)
    const previousCursor = document.body.style.cursor
    document.body.style.cursor = "col-resize"
    const move = (e: PointerEvent) => {
      const next = startWidth + (e.clientX - startX) * (rtl ? -1 : 1)
      if (next < min - 64) {
        end()
        onCollapse()
        return
      }
      onWidth(clamp(next))
    }
    const end = () => {
      target.removeEventListener("pointermove", move)
      target.removeEventListener("pointerup", end)
      target.removeEventListener("pointercancel", end)
      document.body.style.cursor = previousCursor
      setDragging(false)
    }
    target.addEventListener("pointermove", move)
    target.addEventListener("pointerup", end)
    target.addEventListener("pointercancel", end)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
    const step = event.shiftKey ? 24 : 8
    const grow = rtl ? "ArrowLeft" : "ArrowRight"
    const shrink = rtl ? "ArrowRight" : "ArrowLeft"
    let next: number | null = null
    if (event.key === grow) next = width + step
    else if (event.key === shrink) next = width - step
    else if (event.key === "Home") next = min
    else if (event.key === "End") next = max
    else if (event.key === "Enter") {
      event.preventDefault()
      onCollapse()
      return
    }
    if (next === null) return
    event.preventDefault()
    onWidth(clamp(next))
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable separator is the APG window splitter pattern
    <div
      role="separator"
      tabIndex={0}
      aria-label="Resize sidebar"
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      data-slot="chat-sidebar-resize"
      data-resize-handle-state={dragging ? "drag" : "idle"}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onWidth(clamp(defaultWidth))}
      className={cn(
        "group/resize absolute inset-y-0 -end-1 z-20 w-2 cursor-col-resize touch-none outline-none select-none",
        "pointer-coarse:hidden",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-y-0 start-1/2 w-[3px] -translate-x-1/2 scale-x-[0.34] opacity-0 rtl:translate-x-1/2",
          "bg-chatcn-border-strong ease-chatcn-out transition-[opacity,scale,background-color] duration-150",
          "group-hover/resize:scale-x-100 group-hover/resize:opacity-100 group-hover/resize:delay-100",
          "group-focus-visible/resize:bg-chatcn-accent group-focus-visible/resize:scale-x-100 group-focus-visible/resize:opacity-100 group-focus-visible/resize:delay-0",
          "group-data-[resize-handle-state=drag]/resize:bg-chatcn-fg group-data-[resize-handle-state=drag]/resize:scale-x-100 group-data-[resize-handle-state=drag]/resize:opacity-100 group-data-[resize-handle-state=drag]/resize:delay-0",
          "motion-reduce:transition-opacity",
        )}
      />
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Undo toast for deletes
 * -----------------------------------------------------------------------------------------------*/

interface PendingDelete {
  thread: ChatThread
  key: number
}

function UndoToast({
  pending,
  undoMs,
  onUndo,
  onExpire,
  apple,
}: {
  pending: PendingDelete | null
  undoMs: number
  onUndo: () => void
  onExpire: () => void
  apple: boolean
}) {
  const [hovered, setHovered] = React.useState(false)
  const expire = React.useRef(onExpire)
  expire.current = onExpire

  // Counts down only while visible and not hovered or focused, like a toast should. A new toast
  // starts fresh: the last one may have unmounted under the pointer without a pointerleave.
  const remaining = React.useRef(undoMs)
  const key = pending?.key
  React.useEffect(() => {
    remaining.current = undoMs
    if (key !== undefined) setHovered(false)
  }, [key, undoMs])
  React.useEffect(() => {
    if (!pending || hovered) return
    const started = Date.now()
    const id = window.setTimeout(() => expire.current(), remaining.current)
    return () => {
      window.clearTimeout(id)
      remaining.current = Math.max(800, remaining.current - (Date.now() - started))
    }
  }, [pending, hovered])

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute inset-x-2 bottom-2 z-30 flex justify-center pb-[env(safe-area-inset-bottom)]"
    >
      {pending ? (
        // biome-ignore lint/a11y/noStaticElementInteractions: hover and focus only pause the countdown
        <div
          key={pending.key}
          data-slot="chat-sidebar-undo"
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          onFocus={() => setHovered(true)}
          onBlur={() => setHovered(false)}
          className={cn(
            "bg-chatcn-surface shadow-chatcn-lg rounded-chatcn-lg pointer-events-auto flex w-full min-w-0 items-center gap-2 py-1.5 ps-3 pe-1.5",
            "forced-colors:outline-1 forced-colors:outline-solid",
            // Toast motion: 400 ms rise on the plain ease, opacity only under reduced motion.
            "ease-chatcn-standard transition-[opacity,translate] duration-400 starting:translate-y-[calc(100%+0.5rem)] starting:opacity-0",
            "motion-reduce:starting:translate-y-0",
          )}
        >
          <p className="chatcn-text-13 text-chatcn-fg min-w-0 flex-1 truncate">
            Deleted{" "}
            <span className="text-chatcn-fg-muted">{pending.thread.title || "New chat"}</span>
          </p>
          <Tooltip content="Undo" shortcut={formatHotkey("mod+z", apple)}>
            <Button
              size="xs"
              variant="subtle"
              onClick={onUndo}
              aria-keyshortcuts={hotkeyAria("mod+z")}
              className="pointer-coarse:h-9"
            >
              <RotateCcwIcon />
              Undo
            </Button>
          </Tooltip>
        </div>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Rail button
 * -----------------------------------------------------------------------------------------------*/

function RailButton({
  label,
  shortcut,
  ...props
}: React.ComponentProps<typeof Button> & { label: string; shortcut?: string }) {
  return (
    <Tooltip content={label} shortcut={shortcut} side="right">
      <Button
        size="icon-lg"
        variant="ghost"
        aria-label={label}
        className="text-chatcn-fg-muted hover:text-chatcn-fg pointer-coarse:size-11"
        {...props}
      />
    </Tooltip>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ChatSidebar
 * -----------------------------------------------------------------------------------------------*/

interface ChatSidebarProps extends Omit<React.ComponentProps<"aside">, "onSelect" | "onError"> {
  threads: ChatThread[]
  /** The open thread. */
  activeId?: string | null
  onSelect?: (id: string) => void
  /** Render rows as links. */
  getHref?: (thread: ChatThread) => string
  onNewChat?: () => void
  onRename?: (id: string, title: string) => void
  /**
   * Called when a delete is final: after the undo window, or at once when `undoMs` is 0. The row
   * leaves the list immediately either way.
   */
  onDelete?: (id: string) => void
  onPinChange?: (id: string, pinned: boolean) => void
  onShare?: (id: string) => void
  /** Extra menu items for a row, before Delete. */
  renderMenuItems?: (thread: ChatThread) => React.ReactNode
  /** How long Undo stays available, in ms. Default 5000. */
  undoMs?: number

  /** Skeleton rows instead of the list. */
  loading?: boolean
  /** The list failed to load. A string replaces the default message. */
  error?: boolean | string
  onRetry?: () => void

  /** Product name or logo, at the start of the top row. */
  brand?: React.ReactNode
  /** Under the top row: a `ProjectSwitcher`, an `AppModeSwitcher`. */
  header?: React.ReactNode
  /** Bottom of the sidebar: usually a `ChatSidebarAccount`. */
  footer?: React.ReactNode
  /** Icon-only versions of `header` and `footer` for the collapsed rail. */
  railHeader?: React.ReactNode
  railFooter?: React.ReactNode

  /** Show the filter field. Default true. */
  search?: boolean
  searchPlaceholder?: string
  /** Rail Search button. Defaults to expanding the sidebar and focusing the filter. */
  onSearchClick?: () => void

  /** Desktop rail mode. Controlled; inside `ChatLayout` the layout owns it by default. */
  collapsed?: boolean
  defaultCollapsed?: boolean
  onCollapsedChange?: (collapsed: boolean) => void
  /** Width in px while expanded. Controlled or uncontrolled. */
  width?: number
  defaultWidth?: number
  onWidthChange?: (width: number) => void
  minWidth?: number
  maxWidth?: number
  /** Drag handle on the inline-end edge. Default true. */
  resizable?: boolean

  /** Grouping options: a fixed `now` for stable demos, labels, locale. */
  grouping?: GroupThreadsOptions
  /** Bind Cmd/Ctrl+Shift+O to New chat. Default true when `onNewChat` is set. */
  hotkeys?: boolean
  newChatHotkey?: string
  sidebarHotkey?: string
}

/**
 * The thread sidebar: New chat, a filter, threads grouped by date with Pinned on top, inline
 * rename, delete with undo, and live status per thread. Collapses to a 52 px rail with tooltips,
 * resizes between 240 and 288 px, and becomes the drawer content on mobile inside `ChatLayout`.
 */
function ChatSidebar({
  threads,
  activeId = null,
  onSelect,
  getHref,
  onNewChat,
  onRename,
  onDelete,
  onPinChange,
  onShare,
  renderMenuItems,
  undoMs = 5000,
  loading = false,
  error = false,
  onRetry,
  brand,
  header,
  footer,
  railHeader,
  railFooter,
  search = true,
  searchPlaceholder = "Search chats…",
  onSearchClick,
  collapsed: collapsedProp,
  defaultCollapsed = false,
  onCollapsedChange,
  width: widthProp,
  defaultWidth = 260,
  onWidthChange,
  minWidth = 240,
  maxWidth = 288,
  resizable = true,
  grouping,
  hotkeys,
  newChatHotkey = "mod+shift+o",
  sidebarHotkey = "mod+b",
  className,
  style,
  id: idProp,
  ...props
}: ChatSidebarProps) {
  const layout = useChatcnShellLayout()
  const placement = useChatcnShellSidebarPlacement()
  const drawer = placement === "drawer"
  const apple = useApplePlatform()
  const generatedId = React.useId()
  const id = idProp ?? layout?.sidebarId ?? generatedId

  // Collapsed: controlled, else the layout's, else local.
  const [collapsedState, setCollapsedState] = React.useState(defaultCollapsed)
  const [lastSource, setLastSource] = React.useState<ChatcnShellToggleSource>("keyboard")
  const collapsedRaw = collapsedProp ?? (layout ? layout.sidebarCollapsed : collapsedState)
  const collapsed = !drawer && collapsedRaw
  const setCollapsed = (next: boolean, source: ChatcnShellToggleSource = "pointer") => {
    setLastSource(source)
    // Closing from inside the sidebar hands focus to the rail's Open button once it appears.
    if (next) restoreFocus.current = Boolean(asideRef.current?.contains(document.activeElement))
    if (collapsedProp === undefined) {
      if (layout) layout.setSidebarCollapsed(next, source)
      else setCollapsedState(next)
    }
    onCollapsedChange?.(next)
  }

  const [widthState, setWidthState] = React.useState(defaultWidth)
  const width = widthProp ?? widthState
  const setWidth = (next: number) => {
    if (widthProp === undefined) setWidthState(next)
    onWidthChange?.(next)
  }

  // Filter
  const [query, setQuery] = React.useState("")
  const searchRef = React.useRef<HTMLInputElement>(null)
  const [focusSearch, setFocusSearch] = React.useState(false)
  React.useEffect(() => {
    if (!focusSearch || collapsed) return
    searchRef.current?.focus({ preventScroll: true })
    setFocusSearch(false)
  }, [focusSearch, collapsed])

  // Deletes leave the list at once; the callback waits out the undo window.
  const [pending, setPending] = React.useState<PendingDelete | null>(null)
  const pendingRef = React.useRef(pending)
  pendingRef.current = pending
  const listRef = React.useRef<HTMLDivElement>(null)
  const commit = React.useCallback(
    (entry: PendingDelete | null) => {
      if (entry) onDelete?.(entry.thread.id)
    },
    [onDelete],
  )
  const remove = (thread: ChatThread) => {
    // Move focus to the neighbour first, so a keyboard user keeps their place.
    const rows = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>("[data-thread-row]") ?? [],
    )
    const index = rows.findIndex((r) => r.dataset.threadId === thread.id)
    const hadFocus =
      rows[index]?.contains(document.activeElement) || rows[index] === document.activeElement
    const neighbour = rows[index + 1] ?? rows[index - 1]
    if (hadFocus) neighbour?.focus()
    if (undoMs <= 0) {
      onDelete?.(thread.id)
      return
    }
    commit(pendingRef.current)
    setPending({ thread, key: Date.now() })
  }
  const undo = () => setPending(null)
  React.useEffect(() => () => commit(pendingRef.current), [commit])

  const visible = React.useMemo(
    () => threads.filter((t) => t.id !== pending?.thread.id),
    [threads, pending],
  )
  const matches = useChatcnShellFuzzy(visible, query, (t) => t.title || "New chat")
  const filtering = query.trim().length > 0
  // The clock is read after mount, never during render (Next.js prerender). Until then threads are
  // grouped against the newest one, which the first client frame corrects.
  const [now, setNow] = React.useState<number | null>(null)
  React.useEffect(() => setNow(Date.now()), [])
  const groups = React.useMemo(() => {
    if (filtering) return []
    const reference =
      grouping?.now ??
      now ??
      Math.max(0, ...visible.map((t) => new Date(t.updatedAt).getTime() || 0))
    return groupThreadsByDate(visible, { ...grouping, now: reference })
  }, [filtering, visible, grouping, now])

  const close = (source: ChatcnShellToggleSource) => {
    if (drawer) layout?.setSidebarOpen(false, source)
    else setCollapsed(true, source)
  }

  const select = (threadId: string) => {
    onSelect?.(threadId)
    if (drawer) layout?.setSidebarOpen(false, "pointer")
  }
  const newChat = onNewChat
    ? () => {
        onNewChat()
        if (drawer) layout?.setSidebarOpen(false, "pointer")
      }
    : undefined

  useChatcnHotkeys(
    {
      [newChatHotkey]: { handler: () => newChat?.(), enabled: Boolean(newChat) },
      // Without a layout the sidebar owns its own toggle.
      [sidebarHotkey]: {
        handler: (event) => {
          if (event.target instanceof HTMLElement && event.target.isContentEditable) return
          setCollapsed(!collapsedRaw, "keyboard")
        },
        enabled: !layout,
      },
      "mod+z": {
        handler: undo,
        enabled: Boolean(pending),
        allowInInput: false,
      },
    },
    { enabled: hotkeys ?? true },
  )

  // A hairline under the top area once the list scrolls.
  const [scrolled, setScrolled] = React.useState(false)

  const renderItem = (thread: ChatThread, highlight?: MatchRange[]) => (
    <ThreadListItem
      key={thread.id}
      threadId={thread.id}
      title={thread.title}
      status={thread.status}
      pinned={thread.pinned}
      active={thread.id === activeId}
      href={getHref?.(thread)}
      onSelect={() => select(thread.id)}
      highlight={highlight}
      onRename={onRename ? (title) => onRename(thread.id, title) : undefined}
      onDelete={onDelete ? () => remove(thread) : undefined}
      onPinChange={onPinChange ? (pinned) => onPinChange(thread.id, pinned) : undefined}
      onShare={onShare ? () => onShare(thread.id) : undefined}
      menuItems={renderMenuItems?.(thread)}
    />
  )

  const newChatKeys = hotkeyKeys(newChatHotkey, apple)
  // Pointer toggles slide; keyboard toggles are instant, like everything used all day.
  const animated = !drawer && (layout ? !layout.instant : lastSource === "pointer")
  const fadeIn = animated

  // The edge eases between the rail and the full width while the content keeps its final size and
  // is clipped, so it slides in and out under the edge instead of reflowing. While collapsing, the
  // full list stays until the edge reaches the rail, then the rail icons fade in.
  const asideRef = React.useRef<HTMLElement>(null)
  const railToggleRef = React.useRef<HTMLButtonElement>(null)
  const [prevCollapsed, setPrevCollapsed] = React.useState(collapsed)
  const [sliding, setSliding] = React.useState(false)
  const restoreFocus = React.useRef(false)
  if (prevCollapsed !== collapsed) {
    setPrevCollapsed(collapsed)
    setSliding(animated && !reducedMotion())
  }
  React.useEffect(() => {
    if (!sliding) return
    // A fallback for a cancelled transition: never leave the drag resize easing behind the pointer.
    const id = window.setTimeout(() => setSliding(false), SLIDE_MS + 120)
    return () => window.clearTimeout(id)
  }, [sliding])
  const showRail = collapsed && !sliding
  React.useLayoutEffect(() => {
    if (!showRail || !restoreFocus.current) return
    restoreFocus.current = false
    railToggleRef.current?.focus({ preventScroll: true })
  }, [showRail])
  const slideProps = {
    ref: asideRef,
    "data-sliding": sliding ? "" : undefined,
    onTransitionEnd: (event: React.TransitionEvent<HTMLElement>) => {
      if (event.target === event.currentTarget && event.propertyName === "width") setSliding(false)
    },
  }
  const slideClass = sliding && "overflow-hidden ease-chatcn-in-out transition-[width] duration-280"

  /* ------------------------------------------------------------------ rail */
  if (showRail) {
    return (
      <aside
        {...slideProps}
        id={id}
        aria-label="Sidebar"
        data-slot="chat-sidebar"
        data-collapsed=""
        className={cn(
          "bg-chatcn-bg-subtle border-chatcn-border relative flex h-full shrink-0 flex-col items-center gap-1 border-e pt-1.5 pb-2",
          slideClass,
          className,
        )}
        style={{ width: RAIL_WIDTH, ...style }}
        {...props}
      >
        <div
          key="rail"
          className={cn(
            "flex w-full flex-1 flex-col items-center gap-1",
            fadeIn && "ease-chatcn-out transition-opacity duration-150 starting:opacity-0",
          )}
        >
          <RailButton
            ref={railToggleRef}
            label="Open sidebar"
            shortcut={formatHotkey(sidebarHotkey, apple)}
            aria-expanded={false}
            aria-controls={id}
            aria-keyshortcuts={hotkeyAria(sidebarHotkey)}
            onClick={(event) => setCollapsed(false, toggleSourceOf(event))}
          >
            <PanelLeftIcon className="rtl:-scale-x-100" />
          </RailButton>
          {newChat ? (
            <RailButton
              label="New chat"
              shortcut={formatHotkey(newChatHotkey, apple)}
              aria-keyshortcuts={hotkeyAria(newChatHotkey)}
              onClick={newChat}
            >
              <PlusIcon />
            </RailButton>
          ) : null}
          {search || onSearchClick ? (
            <RailButton
              label="Search chats"
              onClick={(event) => {
                if (onSearchClick) return onSearchClick()
                setCollapsed(false, toggleSourceOf(event))
                setFocusSearch(true)
              }}
            >
              <SearchIcon />
            </RailButton>
          ) : null}
          {railHeader ? (
            <div className="mt-1 flex flex-col items-center gap-1">{railHeader}</div>
          ) : null}
          <div className="flex-1" />
          {railFooter ? <div className="flex flex-col items-center gap-1">{railFooter}</div> : null}
        </div>
        <UndoToast
          pending={pending}
          undoMs={undoMs}
          onUndo={undo}
          onExpire={() => {
            commit(pending)
            setPending(null)
          }}
          apple={apple}
        />
      </aside>
    )
  }

  /* ------------------------------------------------------------------ list body */
  let body: React.ReactNode
  if (loading) {
    body = <ThreadListSkeleton className="pt-2" />
  } else if (error) {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3 px-2 pt-4">
        <div className="flex flex-col gap-1">
          <p className="chatcn-text-14 text-chatcn-fg font-medium">Couldn’t load chats</p>
          <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">
            {typeof error === "string" ? error : "Check your connection, then retry."}
          </p>
        </div>
        {onRetry ? (
          <Button size="sm" variant="outline" onClick={onRetry} className="pointer-coarse:h-11">
            <RotateCcwIcon />
            Retry
          </Button>
        ) : null}
      </div>
    )
  } else if (threads.length === 0 && !pending) {
    body = (
      <div className="flex flex-col gap-1 px-2 pt-4">
        <p className="chatcn-text-14 text-chatcn-fg font-medium">No chats yet</p>
        <p className="chatcn-text-13 text-chatcn-fg-muted text-pretty">
          Chats you start show up here, newest first.
        </p>
      </div>
    )
  } else if (filtering) {
    body = matches.length ? (
      <ThreadList ref={listRef} label="Search results">
        <ThreadListGroup
          label={`${matches.length}${NBSP}${matches.length === 1 ? "result" : "results"}`}
        >
          {matches.map((m) => renderItem(m.item, m.ranges))}
        </ThreadListGroup>
      </ThreadList>
    ) : (
      <div className="flex flex-col items-start gap-2 px-2 pt-4">
        <p className="chatcn-text-13 text-chatcn-fg-muted min-w-0 text-pretty [overflow-wrap:anywhere]">
          No chats match “{query.trim()}”.
        </p>
        <Button
          size="xs"
          variant="subtle"
          onClick={() => setQuery("")}
          className="pointer-coarse:h-9"
        >
          Clear search
        </Button>
      </div>
    )
  } else {
    body = (
      <ThreadList ref={listRef}>
        {groups.map((group) => (
          <ThreadListGroup key={group.id} label={group.label}>
            {group.threads.map((t) => renderItem(t))}
          </ThreadListGroup>
        ))}
      </ThreadList>
    )
  }

  /* ------------------------------------------------------------------ expanded */
  return (
    <aside
      {...slideProps}
      id={id}
      aria-label="Sidebar"
      data-slot="chat-sidebar"
      data-placement={placement}
      data-collapsed={collapsed ? "" : undefined}
      className={cn(
        "bg-chatcn-bg-subtle relative flex h-full shrink-0 flex-col",
        !drawer && "border-chatcn-border border-e",
        slideClass,
        className,
      )}
      style={{ width: drawer ? "100%" : collapsed ? RAIL_WIDTH : width, ...style }}
      {...props}
    >
      <div
        key="expanded"
        className={cn(
          "flex min-h-0 flex-1 flex-col",
          sliding && "shrink-0",
          fadeIn && !drawer && "ease-chatcn-out transition-opacity duration-150 starting:opacity-0",
        )}
        // Final width while the edge moves, so rows clip instead of reflowing every frame.
        style={sliding ? { width: width - 1 } : undefined}
      >
        {/* Top row */}
        <div className="flex h-12 shrink-0 items-center gap-1 ps-4 pe-2 pointer-coarse:h-14">
          <div className="chatcn-text-14 text-chatcn-fg flex min-w-0 flex-1 items-center gap-2 font-semibold">
            {brand}
          </div>
          <Tooltip
            content="Close sidebar"
            shortcut={formatHotkey(sidebarHotkey, apple)}
            side={drawer ? "bottom" : "right"}
          >
            <Button
              size="icon-md"
              variant="ghost"
              aria-label="Close sidebar"
              aria-expanded
              aria-controls={id}
              aria-keyshortcuts={hotkeyAria(sidebarHotkey)}
              onClick={(event) => close(toggleSourceOf(event))}
              className="text-chatcn-fg-muted hover:text-chatcn-fg pointer-coarse:size-11"
            >
              {drawer ? <XIcon /> : <PanelLeftIcon className="rtl:-scale-x-100" />}
            </Button>
          </Tooltip>
        </div>

        <div className="flex shrink-0 flex-col gap-1 px-2 pb-2">
          {newChat ? (
            <button
              type="button"
              onClick={newChat}
              aria-keyshortcuts={hotkeyAria(newChatHotkey)}
              data-slot="chat-sidebar-new"
              className={cn(
                "group/new chatcn-focus rounded-chatcn-md chatcn-text-14 text-chatcn-fg flex h-8 w-full items-center gap-2 px-2 outline-none select-none",
                "ease-chatcn-standard hover:bg-chatcn-fill active:bg-chatcn-fill-hover transition-[background-color] duration-150",
                "pointer-coarse:h-11",
              )}
            >
              <PlusIcon aria-hidden="true" className="text-chatcn-fg-muted size-4" />
              <span className="flex-1 text-start">New chat</span>
              <span
                aria-hidden="true"
                className="flex gap-0.5 opacity-0 group-hover/new:opacity-100 group-focus-visible/new:opacity-100 pointer-coarse:hidden"
              >
                {newChatKeys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </span>
            </button>
          ) : null}
          {search ? (
            <div className="relative">
              <SearchIcon
                aria-hidden="true"
                className="text-chatcn-fg-subtle pointer-events-none absolute start-2 top-1/2 size-4 -translate-y-1/2"
              />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return
                  if (event.key === "Escape" && query) {
                    event.preventDefault()
                    event.stopPropagation()
                    setQuery("")
                  } else if (event.key === "ArrowDown") {
                    const first = listRef.current?.querySelector<HTMLElement>("[data-thread-row]")
                    if (first) {
                      event.preventDefault()
                      first.focus()
                    }
                  }
                }}
                placeholder={searchPlaceholder}
                aria-label="Search chats"
                data-slot="chat-sidebar-search"
                className={cn(
                  "rounded-chatcn-md chatcn-text-14 text-chatcn-fg placeholder:text-chatcn-fg-subtle h-8 w-full min-w-0 bg-transparent ps-8 pe-7 outline-none",
                  "ease-chatcn-standard hover:bg-chatcn-fill focus:bg-chatcn-card transition-[background-color] duration-150",
                  "focus:shadow-[0_0_0_1px_var(--chatcn-gray-900),0_0_0_4px_var(--chatcn-alpha-300)]",
                  "[&::-webkit-search-cancel-button]:appearance-none",
                  "pointer-coarse:chatcn-text-16 pointer-coarse:h-11",
                )}
              />
              {query ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery("")
                    searchRef.current?.focus()
                  }}
                  className="chatcn-focus rounded-chatcn-sm text-chatcn-fg-subtle hover:text-chatcn-fg absolute end-1 top-1/2 grid size-6 -translate-y-1/2 place-items-center outline-none pointer-coarse:size-9"
                >
                  <XIcon aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </div>
          ) : null}
          {header ? <div className="flex flex-col gap-1">{header}</div> : null}
        </div>

        <nav
          aria-label="Chats"
          data-scrolled={scrolled ? "" : undefined}
          onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 0)}
          className={cn(
            "chatcn-scroll relative min-h-0 flex-1 overflow-y-auto px-2 pb-4",
            "data-[scrolled]:border-chatcn-border border-t border-transparent transition-[border-color] duration-150",
            pending && "pb-16",
          )}
        >
          {body}
        </nav>

        {footer ? (
          <div className="border-chatcn-border shrink-0 border-t px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        ) : null}
      </div>

      <UndoToast
        pending={pending}
        undoMs={undoMs}
        onUndo={undo}
        onExpire={() => {
          commit(pending)
          setPending(null)
        }}
        apple={apple}
      />

      {resizable && !drawer && !collapsed ? (
        <SidebarResizeHandle
          width={width}
          min={minWidth}
          max={maxWidth}
          defaultWidth={defaultWidth}
          onWidth={setWidth}
          onCollapse={() => setCollapsed(true, "pointer")}
        />
      ) : null}
    </aside>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ChatSidebarAccount: the account row in the footer
 * -----------------------------------------------------------------------------------------------*/

interface ChatSidebarAccountProps extends Omit<React.ComponentProps<"button">, "children"> {
  name: string
  /** One quiet line under the name: a plan, an email, a workspace. */
  detail?: string
  /** An image URL. Initials are drawn without one. */
  avatarUrl?: string
  /** Avatar only, with the name in a tooltip, for the rail. */
  compact?: boolean
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/)
  return (
    (parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")
  ).toUpperCase()
}

/** Name, plan and avatar. Usually the trigger of an account menu: pass it as `render` to a `MenuTrigger`. */
function ChatSidebarAccount({
  name,
  detail,
  avatarUrl,
  compact = false,
  className,
  ...props
}: ChatSidebarAccountProps) {
  // Initials are drawn as generated content: the avatar is a picture of the person, so the
  // compact button's visible label stays the name its tooltip shows, not "LM".
  const avatar = (
    <span
      aria-hidden="true"
      data-initials={avatarUrl ? undefined : initials(name)}
      className="bg-chatcn-fill-active text-chatcn-fg chatcn-text-12 grid size-7 shrink-0 place-items-center overflow-hidden rounded-full font-medium data-[initials]:before:content-[attr(data-initials)]"
    >
      {avatarUrl ? <img src={avatarUrl} alt="" className="size-full object-cover" /> : null}
    </span>
  )
  const button = (
    <button
      type="button"
      data-slot="chat-sidebar-account"
      aria-label={compact ? name : undefined}
      className={cn(
        "chatcn-focus rounded-chatcn-md flex min-w-0 items-center gap-2 outline-none select-none",
        "ease-chatcn-standard hover:bg-chatcn-fill data-[popup-open]:bg-chatcn-fill-hover transition-[background-color] duration-150",
        compact ? "size-9 justify-center pointer-coarse:size-11" : "h-11 w-full px-2 text-start",
        className,
      )}
      {...props}
    >
      {avatar}
      {compact ? null : (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="chatcn-text-14 text-chatcn-fg truncate font-medium">{name}</span>
          {detail ? (
            <span className="chatcn-text-12 text-chatcn-fg-subtle truncate">{detail}</span>
          ) : null}
        </span>
      )}
    </button>
  )
  return compact ? (
    <Tooltip content={name} side="right">
      {button}
    </Tooltip>
  ) : (
    button
  )
}

export type { ChatSidebarAccountProps, ChatSidebarProps }
export { ChatSidebar, ChatSidebarAccount }
