"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Menu, MenuContent, MenuTrigger } from "@/components/ui/chatcn/menu"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { formatHotkey, hotkeyAria } from "@/hooks/use-chatcn-hotkeys"
import { toggleSourceOf, useChatcnShellLayout } from "@/hooks/use-chatcn-shell-layout"
import {
  CircleDashedIcon,
  EllipsisIcon,
  PanelLeftIcon,
  PlusIcon,
  ShareIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Editable title
 * -----------------------------------------------------------------------------------------------*/

interface TitleProps {
  title: string
  placeholder: string
  editable: boolean
  onTitleChange?: (title: string) => void
}

/**
 * The title as a quiet button. Click (or Enter) turns it into a field of the same size: Enter
 * saves, Escape cancels, blur saves. A new title, such as the generated one replacing "New chat",
 * fades in once.
 */
function ChatHeaderTitle({ title, placeholder, editable, onTitleChange }: TitleProps) {
  const [editing, setEditing] = React.useState(false)
  const [draft, setDraft] = React.useState(title)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const buttonRef = React.useRef<HTMLButtonElement>(null)
  const composing = React.useRef(false)
  const [titleKey, setTitleKey] = React.useState(0)
  const previous = React.useRef(title)

  React.useEffect(() => {
    if (previous.current !== title) setTitleKey((k) => k + 1)
    previous.current = title
  }, [title])

  React.useLayoutEffect(() => {
    if (!editing) return
    inputRef.current?.focus({ preventScroll: true })
    inputRef.current?.select()
  }, [editing])

  const shown = title || placeholder
  const textClass = "chatcn-text-14 font-medium tracking-[-0.003em]"

  if (editing) {
    const finish = (save: boolean) => {
      setEditing(false)
      const next = draft.trim()
      if (save && next && next !== title) onTitleChange?.(next)
      requestAnimationFrame(() => buttonRef.current?.focus({ preventScroll: true }))
    }
    return (
      <input
        ref={inputRef}
        data-slot="chat-header-title-input"
        aria-label="Chat title"
        value={draft}
        maxLength={200}
        onChange={(event) => setDraft(event.target.value)}
        onCompositionStart={() => {
          composing.current = true
        }}
        onCompositionEnd={() => {
          window.setTimeout(() => {
            composing.current = false
          }, 0)
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return
          if (event.key === "Enter") {
            event.preventDefault()
            finish(true)
          } else if (event.key === "Escape") {
            event.preventDefault()
            finish(false)
          }
        }}
        onBlur={() => finish(true)}
        className={cn(
          textClass,
          "rounded-chatcn-md bg-chatcn-card text-chatcn-fg h-8 w-[min(28rem,100%)] min-w-0 px-2 outline-none",
          "shadow-[0_0_0_1px_var(--chatcn-gray-900),0_0_0_4px_var(--chatcn-alpha-300)]",
          "pointer-coarse:chatcn-text-16",
        )}
      />
    )
  }

  const text = (
    <span
      key={titleKey}
      className={cn(
        "min-w-0 truncate",
        !title && "text-chatcn-fg-subtle",
        titleKey > 0 && "ease-chatcn-out transition-opacity duration-200 starting:opacity-0",
      )}
    >
      {shown}
    </span>
  )

  if (!editable) {
    return (
      <h1
        data-slot="chat-header-title"
        className={cn(textClass, "text-chatcn-fg flex min-w-0 px-2")}
      >
        {text}
      </h1>
    )
  }

  return (
    <h1 data-slot="chat-header-title" className="flex min-w-0">
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Rename chat: ${shown}`}
        onClick={() => {
          setDraft(title)
          setEditing(true)
        }}
        className={cn(
          textClass,
          "chatcn-focus rounded-chatcn-md text-chatcn-fg flex h-8 min-w-0 items-center px-2 outline-none",
          "ease-chatcn-standard hover:bg-chatcn-fill transition-[background-color] duration-150",
          "pointer-coarse:h-11",
        )}
      >
        {text}
      </button>
    </h1>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Temporary chat badge
 * -----------------------------------------------------------------------------------------------*/

interface ChatHeaderTemporaryBadgeProps {
  /** Tooltip copy. Say what happens to the chat. */
  description?: string
  className?: string
}

/** Marks a chat that is not saved to history. A dashed ring: the same chat, without a trace. */
function ChatHeaderTemporaryBadge({
  description = "Not saved to history or used to update memory. Deleted after 30 days.",
  className,
}: ChatHeaderTemporaryBadgeProps) {
  return (
    <Tooltip content={description}>
      <span
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the tooltip holds the explanation, so keyboard users need to reach it
        tabIndex={0}
        data-slot="chat-header-temporary"
        className={cn(
          "chatcn-focus chatcn-text-12 text-chatcn-fg-muted shadow-chatcn-border inline-flex h-6 shrink-0 items-center gap-1 rounded-full ps-1.5 pe-2 font-medium outline-none",
          className,
        )}
      >
        <CircleDashedIcon aria-hidden="true" className="size-3.5" />
        Temporary
      </span>
    </Tooltip>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ChatHeader
 * -----------------------------------------------------------------------------------------------*/

interface ChatHeaderProps extends Omit<React.ComponentProps<"header">, "title"> {
  title?: string
  /** Shown while `title` is empty. Default "New chat". */
  placeholder?: string
  /** Click the title to rename. Default true when `onTitleChange` is set. */
  editable?: boolean
  onTitleChange?: (title: string) => void
  /** A model control, usually a `ModelPicker` with `size="sm"`. Sits after the title. */
  model?: React.ReactNode
  /** Shows the Temporary badge. */
  temporary?: boolean
  temporaryDescription?: string
  /** Shows Share. */
  onShare?: () => void
  /** `MenuItem`s for the More menu. No menu without them. */
  menu?: React.ReactNode
  /** Extra controls before Share, for example a panel toggle. */
  actions?: React.ReactNode
  /**
   * Show the sidebar toggle (and New chat, when `onNewChat` is set) at the start. `auto`
   * (default) shows them inside a `ChatLayout` on mobile, where the sidebar is a drawer.
   */
  sidebarToggle?: "auto" | boolean
  /** Toggle handler outside a `ChatLayout`. Inside one, the layout handles it. */
  onSidebarToggle?: () => void
  /** New chat button at the start, next to the sidebar toggle. */
  onNewChat?: () => void
  newChatHotkey?: string
  sidebarHotkey?: string
  /**
   * The bottom hairline. `auto` (default) draws it only while the thread below is scrolled, so the
   * header stays quiet at the top. `true` always, `false` never.
   */
  bordered?: boolean | "auto"
}

/**
 * Watches the scroll containers next to the header (the thread, a page) and reports whether the
 * main one is scrolled away from the top. Small scrollers, such as a code block, are ignored.
 */
function useScrolledBelow(ref: React.RefObject<HTMLElement | null>, enabled: boolean) {
  const [scrolled, setScrolled] = React.useState(false)
  React.useEffect(() => {
    const header = ref.current
    const scope = header?.parentElement
    if (!enabled || !header || !scope) return
    const isMain = (node: Element): node is HTMLElement =>
      node instanceof HTMLElement &&
      !header.contains(node) &&
      node.scrollHeight > node.clientHeight + 1 &&
      node.clientHeight >= scope.clientHeight / 2
    const onScroll = (event: Event) => {
      const target = event.target
      if (target instanceof Element && isMain(target)) setScrolled(target.scrollTop > 0)
    }
    // A thread that opens already scrolled (pinned to the newest message) starts with the line.
    // Only the first few levels: a thread's scroller sits right beside the header.
    const walk = (node: Element, depth: number): boolean =>
      (isMain(node) && node.scrollTop > 0) ||
      (depth < 3 && Array.from(node.children).some((child) => walk(child, depth + 1)))
    if (Array.from(scope.children).some((child) => walk(child, 0))) setScrolled(true)
    // Scroll events do not bubble, but they do pass through ancestors on the way down.
    scope.addEventListener("scroll", onScroll, { capture: true, passive: true })
    return () => scope.removeEventListener("scroll", onScroll, { capture: true })
  }, [ref, enabled])
  return scrolled
}

/**
 * The bar above a thread: an editable title, the model, a Temporary badge, Share and a More
 * menu. Inside `ChatLayout` it also carries the sidebar toggle on mobile. 48 px tall, 44 px
 * touch targets on coarse pointers, safe-area aware through the layout.
 */
function ChatHeader({
  title = "",
  placeholder = "New chat",
  editable,
  onTitleChange,
  model,
  temporary = false,
  temporaryDescription,
  onShare,
  menu,
  actions,
  sidebarToggle = "auto",
  onSidebarToggle,
  onNewChat,
  newChatHotkey = "mod+shift+o",
  sidebarHotkey = "mod+b",
  bordered = "auto",
  className,
  ref,
  ...props
}: ChatHeaderProps) {
  const headerRef = React.useRef<HTMLElement>(null)
  const scrolled = useScrolledBelow(headerRef, bordered === "auto")
  const showBorder = bordered === "auto" ? scrolled : bordered
  const layout = useChatcnShellLayout()
  const showToggle =
    (sidebarToggle === true && Boolean(layout || onSidebarToggle)) ||
    (sidebarToggle === "auto" && Boolean(layout?.mobile))
  const canEdit = editable ?? Boolean(onTitleChange)
  const touchIcon = "pointer-coarse:size-11"

  return (
    <header
      ref={(node) => {
        headerRef.current = node
        if (typeof ref === "function") ref(node)
        else if (ref) ref.current = node
      }}
      data-slot="chat-header"
      data-bordered={showBorder ? "" : undefined}
      className={cn(
        "bg-chatcn-bg relative z-10 flex h-12 shrink-0 items-center gap-1 px-2",
        "after:bg-chatcn-border after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:opacity-0",
        "after:transition-opacity after:duration-150",
        showBorder && "after:opacity-100",
        "pointer-coarse:h-14",
        className,
      )}
      {...props}
    >
      {showToggle ? (
        <>
          <Tooltip content="Open sidebar" shortcut={formatHotkey(sidebarHotkey)}>
            <Button
              size="icon-md"
              variant="ghost"
              aria-label="Open sidebar"
              aria-controls={layout?.sidebarId}
              aria-expanded={
                layout ? (layout.mobile ? layout.sidebarOpen : !layout.sidebarCollapsed) : undefined
              }
              aria-keyshortcuts={hotkeyAria(sidebarHotkey)}
              className={touchIcon}
              onClick={(event) =>
                layout ? layout.toggleSidebar(toggleSourceOf(event)) : onSidebarToggle?.()
              }
            >
              <PanelLeftIcon className="rtl:-scale-x-100" />
            </Button>
          </Tooltip>
          {onNewChat ? (
            <Tooltip content="New chat" shortcut={formatHotkey(newChatHotkey)}>
              <Button
                size="icon-md"
                variant="ghost"
                aria-label="New chat"
                aria-keyshortcuts={hotkeyAria(newChatHotkey)}
                className={touchIcon}
                onClick={onNewChat}
              >
                <PlusIcon />
              </Button>
            </Tooltip>
          ) : null}
        </>
      ) : null}

      <div className="flex min-w-0 flex-1 items-center gap-1">
        <ChatHeaderTitle
          title={title}
          placeholder={placeholder}
          editable={canEdit}
          onTitleChange={onTitleChange}
        />
        {temporary ? (
          <ChatHeaderTemporaryBadge description={temporaryDescription} className="ms-1" />
        ) : null}
        {model ? (
          <div className="ms-1 flex min-w-0 shrink-0 items-center max-sm:hidden">{model}</div>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {actions}
        {onShare ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={onShare}
            className="max-sm:hidden pointer-coarse:h-11"
          >
            <ShareIcon />
            Share
          </Button>
        ) : null}
        {onShare ? (
          <Tooltip content="Share">
            <Button
              size="icon-md"
              variant="ghost"
              aria-label="Share"
              onClick={onShare}
              className={cn(touchIcon, "sm:hidden")}
            >
              <ShareIcon />
            </Button>
          </Tooltip>
        ) : null}
        {menu ? (
          <Menu>
            <Tooltip content="More">
              <MenuTrigger
                render={
                  <Button
                    size="icon-md"
                    variant="ghost"
                    aria-label="More"
                    className={cn(
                      touchIcon,
                      "data-[popup-open]:bg-chatcn-fill-hover data-[popup-open]:text-chatcn-fg",
                    )}
                  />
                }
              >
                <EllipsisIcon />
              </MenuTrigger>
            </Tooltip>
            <MenuContent align="end" className="w-56">
              {menu}
            </MenuContent>
          </Menu>
        ) : null}
      </div>
    </header>
  )
}

export type { ChatHeaderProps, ChatHeaderTemporaryBadgeProps }
export { ChatHeader, ChatHeaderTemporaryBadge }
