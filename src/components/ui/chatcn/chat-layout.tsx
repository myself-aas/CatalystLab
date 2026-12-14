"use client"

import { Dialog } from "@base-ui/react/dialog"
import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  ResizableGroup,
  ResizableHandle,
  ResizablePanel,
  type ResizableSize,
} from "@/components/ui/chatcn/resizable"
import { useChatcnHotkeys } from "@/hooks/use-chatcn-hotkeys"
import {
  ChatcnShellLayoutContext,
  type ChatcnShellLayoutValue,
  ChatcnShellSidebarPlacementContext,
  type ChatcnShellToggleSource,
} from "@/hooks/use-chatcn-shell-layout"
import { useChatcnShellMobile } from "@/hooks/use-chatcn-shell-media"
import { ChevronLeftIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Motion
 *
 * - Mobile drawer: slides in from the inline start, 500 ms on ease-chatcn-drawer, out in 375 ms,
 *   with the scrim on the same curve. Drag it back toward the edge to close; it tracks the finger
 *   and closes past a third of its width or on a flick. A swipe in from the screen edge opens it.
 * - Desktop panel: 16 px from the side plus opacity, 280 ms, out in 200 ms. The thread reflows
 *   beside it instead of being covered.
 * - Mobile panel: a full-screen sheet pushed in from the inline end, 500 ms on the drawer curve.
 * - Anything toggled from the keyboard (Cmd/Ctrl+B, Escape) is instant. Reduced motion keeps
 *   short fades and drops movement.
 * -----------------------------------------------------------------------------------------------*/

const PANEL_EXIT_MS = 200

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  )
}

/**
 * The last kind of input anywhere on the page. Dismissals (Escape, a click on the scrim) are
 * animated or instant depending on it, without reading primitive-specific event details.
 */
function useLastInput() {
  const last = React.useRef<ChatcnShellToggleSource>("pointer")
  React.useEffect(() => {
    const key = () => {
      last.current = "keyboard"
    }
    const pointer = () => {
      last.current = "pointer"
    }
    window.addEventListener("keydown", key, true)
    window.addEventListener("pointerdown", pointer, true)
    return () => {
      window.removeEventListener("keydown", key, true)
      window.removeEventListener("pointerdown", pointer, true)
    }
  }, [])
  return last
}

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

/* -------------------------------------------------------------------------------------------------
 * Drawer (mobile sidebar)
 * -----------------------------------------------------------------------------------------------*/

function SidebarDrawer({
  open,
  instant,
  onOpenChange,
  container,
  children,
}: {
  open: boolean
  instant: boolean
  onOpenChange: (open: boolean, source: ChatcnShellToggleSource) => void
  container?: React.ComponentProps<typeof Dialog.Portal>["container"]
  children: React.ReactNode
}) {
  const popupRef = React.useRef<HTMLDivElement>(null)
  const lastInput = useLastInput()
  const drag = React.useRef<{
    x: number
    y: number
    t: number
    dx: number
    v: number
    locked: boolean | null
  } | null>(null)

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" || event.button !== 0) return
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      t: event.timeStamp,
      dx: 0,
      v: 0,
      locked: null,
    }
  }
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current
    const popup = popupRef.current
    if (!state || !popup) return
    const rtl = getComputedStyle(popup).direction === "rtl"
    const rawX = (event.clientX - state.x) * (rtl ? -1 : 1)
    const rawY = event.clientY - state.y
    // About 10 px of hysteresis before deciding: vertical means the list scrolls, not the drawer.
    if (state.locked === null) {
      if (Math.hypot(rawX, rawY) < 10) return
      state.locked = Math.abs(rawX) > Math.abs(rawY) && rawX < 0
      if (state.locked) event.currentTarget.setPointerCapture(event.pointerId)
    }
    if (!state.locked) return
    // Closing tracks 1:1; pulling it further open meets resistance.
    const dx = rawX > 0 ? Math.sqrt(rawX) * 2 : rawX
    const dt = Math.max(1, event.timeStamp - state.t)
    state.v = (dx - state.dx) / dt
    state.dx = dx
    state.t = event.timeStamp
    popup.style.transition = "none"
    popup.style.translate = `${rtl ? -dx : dx}px 0`
  }
  const onPointerUp = () => {
    const state = drag.current
    const popup = popupRef.current
    drag.current = null
    if (!state?.locked || !popup) return
    popup.style.transition = ""
    const dismiss = -state.dx > popup.offsetWidth / 3 || state.v < -0.5
    if (dismiss) onOpenChange(false, "pointer")
    // Clear the inline offset once the CSS exit (or the snap back) has taken over.
    requestAnimationFrame(() => {
      popup.style.translate = ""
    })
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => onOpenChange(next, lastInput.current)}>
      <Dialog.Portal container={container}>
        <Dialog.Backdrop
          data-drawer-instant={instant ? "" : undefined}
          className={cn(
            "bg-chatcn-scrim fixed inset-0 z-50",
            "ease-chatcn-drawer transition-opacity duration-500",
            "data-[ending-style]:opacity-0 data-[ending-style]:duration-[375ms] data-[starting-style]:opacity-0",
            "data-[drawer-instant]:transition-none",
          )}
        />
        <Dialog.Popup
          ref={popupRef}
          // Focus the drawer itself: a ring and a tooltip on Close would greet every open.
          initialFocus={popupRef}
          aria-label="Sidebar"
          data-slot="chat-layout-drawer"
          data-drawer-instant={instant ? "" : undefined}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className={cn(
            "bg-chatcn-bg-subtle shadow-chatcn-xl fixed inset-y-0 start-0 z-50 flex w-[min(85vw,320px)] flex-col overflow-hidden outline-none",
            "overscroll-contain ps-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)]",
            "ease-chatcn-drawer transition-[translate,opacity] duration-500",
            "data-[starting-style]:-translate-x-full rtl:data-[starting-style]:translate-x-full",
            "data-[ending-style]:-translate-x-full data-[ending-style]:duration-[375ms] rtl:data-[ending-style]:translate-x-full",
            "motion-reduce:data-[starting-style]:translate-x-0 motion-reduce:data-[starting-style]:opacity-0",
            "motion-reduce:duration-150 motion-reduce:data-[ending-style]:translate-x-0 motion-reduce:data-[ending-style]:opacity-0",
            "data-[drawer-instant]:transition-none",
            "forced-colors:outline-1 forced-colors:outline-solid",
          )}
        >
          <ChatcnShellSidebarPlacementContext.Provider value="drawer">
            {children}
          </ChatcnShellSidebarPlacementContext.Provider>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Panel sheet (mobile panel)
 * -----------------------------------------------------------------------------------------------*/

function PanelSheet({
  open,
  onOpenChange,
  label,
  backLabel,
  container,
  children,
}: {
  open: boolean
  onOpenChange?: (open: boolean) => void
  label: string
  backLabel: string
  container?: React.ComponentProps<typeof Dialog.Portal>["container"]
  children: React.ReactNode
}) {
  const titleId = React.useId()
  const [instant, setInstant] = React.useState(false)
  const lastInput = useLastInput()
  const popupRef = React.useRef<HTMLDivElement>(null)

  // Swipe back from the start edge, as on a phone: the sheet follows the finger 1:1 and closes
  // past a third of the width or on a flick, else it settles back.
  const drag = React.useRef<{ x: number; y: number; t: number; dx: number; v: number } | null>(null)
  const locked = React.useRef<boolean | null>(null)
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" || event.button !== 0) return
    const rect = event.currentTarget.getBoundingClientRect()
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
    const fromEdge = rtl ? rect.right - event.clientX : event.clientX - rect.left
    if (fromEdge > 24) return
    drag.current = { x: event.clientX, y: event.clientY, t: event.timeStamp, dx: 0, v: 0 }
    locked.current = null
  }
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current
    const popup = popupRef.current
    if (!state || !popup) return
    const rtl = getComputedStyle(popup).direction === "rtl"
    const rawX = (event.clientX - state.x) * (rtl ? -1 : 1)
    const rawY = event.clientY - state.y
    if (locked.current === null) {
      if (Math.hypot(rawX, rawY) < 10) return
      locked.current = rawX > Math.abs(rawY)
      if (locked.current) event.currentTarget.setPointerCapture(event.pointerId)
    }
    if (!locked.current) return
    const dx = Math.max(0, rawX)
    const dt = Math.max(1, event.timeStamp - state.t)
    state.v = (dx - state.dx) / dt
    state.dx = dx
    state.t = event.timeStamp
    popup.style.transition = "none"
    popup.style.translate = `${rtl ? -dx : dx}px 0`
  }
  const onPointerUp = () => {
    const state = drag.current
    const popup = popupRef.current
    drag.current = null
    if (!state || !locked.current || !popup) return
    locked.current = null
    popup.style.transition = ""
    if (state.dx > popup.offsetWidth / 3 || state.v > 0.5) {
      setInstant(false)
      onOpenChange?.(false)
    }
    requestAnimationFrame(() => {
      popup.style.translate = ""
    })
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setInstant(lastInput.current === "keyboard")
        onOpenChange?.(next)
      }}
    >
      <Dialog.Portal container={container}>
        <Dialog.Popup
          ref={popupRef}
          // Focus the sheet itself, so no ring and tooltip greet every open.
          initialFocus={popupRef}
          aria-labelledby={titleId}
          data-slot="chat-layout-panel-sheet"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          data-drawer-instant={instant ? "" : undefined}
          className={cn(
            "bg-chatcn-bg fixed inset-0 z-50 flex flex-col outline-none",
            "overscroll-contain pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]",
            "ease-chatcn-drawer transition-[translate,opacity] duration-500",
            "data-[starting-style]:translate-x-full rtl:data-[starting-style]:-translate-x-full",
            "data-[ending-style]:translate-x-full data-[ending-style]:duration-[375ms] rtl:data-[ending-style]:-translate-x-full",
            "motion-reduce:data-[starting-style]:translate-x-0 motion-reduce:data-[starting-style]:opacity-0",
            "motion-reduce:duration-150 motion-reduce:data-[ending-style]:translate-x-0 motion-reduce:data-[ending-style]:opacity-0",
            "data-[drawer-instant]:transition-none",
          )}
        >
          {/* Three columns keep the title centered whatever the back label's length. */}
          <div className="grid h-12 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1 px-2 pointer-coarse:h-14">
            <Dialog.Close
              render={
                <Button
                  variant="ghost"
                  size="sm"
                  className="justify-self-start pointer-coarse:h-11"
                >
                  <ChevronLeftIcon className="rtl:-scale-x-100" />
                  {backLabel}
                </Button>
              }
            />
            <Dialog.Title
              id={titleId}
              className="chatcn-text-14 text-chatcn-fg max-w-[40vw] min-w-0 truncate text-center font-medium"
            >
              {label}
            </Dialog.Title>
            <span aria-hidden="true" />
          </div>
          <div className="min-h-0 flex-1">{children}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ChatLayout
 * -----------------------------------------------------------------------------------------------*/

interface ChatLayoutProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** The thread: usually a `ChatHeader`, a conversation and a composer. */
  children: React.ReactNode
  /** Usually a `ChatSidebar`. On mobile it moves into a drawer. */
  sidebar?: React.ReactNode
  /** Desktop rail mode. Controlled or uncontrolled. */
  sidebarCollapsed?: boolean
  defaultSidebarCollapsed?: boolean
  onSidebarCollapsedChange?: (collapsed: boolean) => void
  /** Mobile drawer. Controlled or uncontrolled. */
  sidebarOpen?: boolean
  defaultSidebarOpen?: boolean
  onSidebarOpenChange?: (open: boolean) => void

  /** Side panel: an artifact, a preview, a workspace. Beside the thread on desktop. */
  panel?: React.ReactNode
  panelOpen?: boolean
  onPanelOpenChange?: (open: boolean) => void
  /** Accessible name of the panel, and the title of the mobile sheet. Default "Panel". */
  panelLabel?: string
  /** The back button on the phone sheet. Default "Back to chat". */
  panelBackLabel?: string
  /** Panel width on open. Percent of the main area, or pixels like `"560px"`. Default 45. */
  panelDefaultSize?: ResizableSize
  panelMinSize?: ResizableSize
  panelMaxSize?: ResizableSize
  /** The thread never gets narrower than this. Default `"360px"`. */
  threadMinSize?: ResizableSize
  /** Persist the thread and panel split in localStorage under this key. */
  autoSaveId?: string

  /** `auto` switches to drawers and sheets below 768 px. Force one for previews. */
  layout?: "auto" | "desktop" | "mobile"
  /** Fill the viewport (`100dvh`) instead of the parent. */
  fullHeight?: boolean
  /** Bind Cmd/Ctrl+B to the sidebar. Default true. */
  hotkeys?: boolean
  sidebarHotkey?: string
  /** Swipe in from the start edge to open the drawer on touch screens. Default true. */
  edgeSwipe?: boolean
  /** Portal container for the drawer and sheet, for example a phone frame in a demo. */
  container?: React.ComponentProps<typeof Dialog.Portal>["container"]
  /** Skip link text. Default "Skip to chat". */
  skipLabel?: string
}

/**
 * The app shell: sidebar, thread and an optional side panel that resizes with the shared
 * `Resizable`. Below 768 px the sidebar becomes a drawer and the panel a full-screen sheet.
 * Landmarks, a skip link, safe areas and Cmd/Ctrl+B come built in.
 */
function ChatLayout({
  children,
  sidebar,
  sidebarCollapsed: collapsedProp,
  defaultSidebarCollapsed = false,
  onSidebarCollapsedChange,
  sidebarOpen: openProp,
  defaultSidebarOpen = false,
  onSidebarOpenChange,
  panel,
  panelOpen = false,
  onPanelOpenChange,
  panelLabel = "Panel",
  panelBackLabel = "Back to chat",
  panelDefaultSize = 45,
  panelMinSize = "320px",
  panelMaxSize = 70,
  threadMinSize = "360px",
  autoSaveId,
  layout = "auto",
  fullHeight = false,
  hotkeys = true,
  sidebarHotkey = "mod+b",
  edgeSwipe = true,
  container,
  skipLabel = "Skip to chat",
  className,
  ...props
}: ChatLayoutProps) {
  const small = useChatcnShellMobile()
  const mobile = layout === "mobile" || (layout === "auto" && small)
  const [collapsed, setCollapsedValue] = useControllable(
    collapsedProp,
    defaultSidebarCollapsed,
    onSidebarCollapsedChange,
  )
  const [open, setOpenValue] = useControllable(openProp, defaultSidebarOpen, onSidebarOpenChange)
  const [instant, setInstant] = React.useState(false)
  const sidebarId = React.useId()
  const mainId = React.useId()

  // Leaving mobile closes the drawer, so it never reappears on the next phone-width resize.
  React.useEffect(() => {
    if (!mobile && open) setOpenValue(false)
  }, [mobile, open, setOpenValue])

  const value = React.useMemo<ChatcnShellLayoutValue>(() => {
    const setSidebarCollapsed = (next: boolean, source: ChatcnShellToggleSource = "pointer") => {
      setInstant(source === "keyboard")
      setCollapsedValue(next)
    }
    const setSidebarOpen = (next: boolean, source: ChatcnShellToggleSource = "pointer") => {
      setInstant(source === "keyboard")
      setOpenValue(next)
    }
    return {
      mobile,
      sidebarCollapsed: collapsed,
      setSidebarCollapsed,
      sidebarOpen: open,
      setSidebarOpen,
      toggleSidebar: (source = "pointer") =>
        mobile ? setSidebarOpen(!open, source) : setSidebarCollapsed(!collapsed, source),
      instant,
      sidebarId,
      mainId,
    }
  }, [mobile, collapsed, open, instant, sidebarId, mainId, setCollapsedValue, setOpenValue])

  useChatcnHotkeys(
    {
      [sidebarHotkey]: {
        handler: (event) => {
          // Rich text editors use Cmd+B for bold.
          if (event.target instanceof HTMLElement && event.target.isContentEditable) return
          value.toggleSidebar("keyboard")
        },
        enabled: Boolean(sidebar),
      },
    },
    { enabled: hotkeys },
  )

  // Edge swipe: a horizontal touch drag that starts within 20 px of the start edge opens the drawer.
  const swipe = React.useRef<{ x: number; y: number } | null>(null)
  const edgeHandlers =
    mobile && edgeSwipe && sidebar
      ? {
          onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
            if (event.pointerType !== "touch" || open) return
            const rect = event.currentTarget.getBoundingClientRect()
            const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
            const fromEdge = rtl ? rect.right - event.clientX : event.clientX - rect.left
            swipe.current = fromEdge <= 20 ? { x: event.clientX, y: event.clientY } : null
          },
          onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
            const start = swipe.current
            if (!start) return
            const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
            const dx = (event.clientX - start.x) * (rtl ? -1 : 1)
            const dy = Math.abs(event.clientY - start.y)
            if (dy > 24) swipe.current = null
            else if (dx > 48) {
              swipe.current = null
              value.setSidebarOpen(true, "pointer")
            }
          },
          onPointerUp: () => {
            swipe.current = null
          },
        }
      : {}

  // Keep the desktop panel mounted through its exit, then give the thread its space back.
  const [panelMounted, setPanelMounted] = React.useState(panelOpen && Boolean(panel))
  const [panelClosing, setPanelClosing] = React.useState(false)
  React.useEffect(() => {
    if (panelOpen && panel) {
      setPanelMounted(true)
      setPanelClosing(false)
      return
    }
    if (!panelMounted) return
    setPanelClosing(true)
    const id = window.setTimeout(
      () => {
        setPanelMounted(false)
        setPanelClosing(false)
      },
      prefersReducedMotion() ? 0 : PANEL_EXIT_MS,
    )
    return () => window.clearTimeout(id)
  }, [panelOpen, panel, panelMounted])

  const main = (
    <main
      id={mainId}
      tabIndex={-1}
      data-slot="chat-layout-main"
      className="bg-chatcn-bg relative flex size-full min-h-0 min-w-0 flex-col outline-none"
    >
      {children}
    </main>
  )

  // One tree on desktop whether or not the panel is open, so opening it never remounts the thread.
  const desktopMain = !mobile ? (
    <ResizableGroup direction="horizontal" autoSaveId={autoSaveId} className="min-w-0 flex-1">
      <ResizablePanel id={`${mainId}-thread`} minSize={panelMounted ? threadMinSize : undefined}>
        {main}
      </ResizablePanel>
      {panel && panelMounted ? (
        <>
          <ResizableHandle aria-label={`Resize ${panelLabel.toLowerCase()}`} />
          <ResizablePanel
            id={`${mainId}-panel`}
            defaultSize={panelDefaultSize}
            minSize={panelMinSize}
            maxSize={panelMaxSize}
          >
            <aside
              aria-label={panelLabel}
              data-slot="chat-layout-panel"
              data-closing={panelClosing ? "" : undefined}
              className={cn(
                "bg-chatcn-bg size-full min-h-0",
                "ease-chatcn-out transition-[translate,opacity] duration-280",
                "starting:translate-x-4 starting:opacity-0 rtl:starting:-translate-x-4",
                "data-[closing]:translate-x-4 data-[closing]:opacity-0 data-[closing]:duration-200 rtl:data-[closing]:-translate-x-4",
                "motion-reduce:data-[closing]:translate-x-0 motion-reduce:starting:translate-x-0",
              )}
            >
              {panel}
            </aside>
          </ResizablePanel>
        </>
      ) : null}
    </ResizableGroup>
  ) : null

  return (
    <ChatcnShellLayoutContext.Provider value={value}>
      <div
        data-slot="chat-layout"
        data-layout={mobile ? "mobile" : "desktop"}
        data-sidebar-state={
          mobile ? (open ? "open" : "closed") : collapsed ? "collapsed" : "expanded"
        }
        className={cn(
          "bg-chatcn-bg text-chatcn-fg relative flex w-full min-w-0 overflow-hidden",
          fullHeight ? "h-dvh" : "h-full",
          "ps-[env(safe-area-inset-left)] pe-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]",
          className,
        )}
        {...edgeHandlers}
        {...props}
      >
        <a
          href={`#${mainId}`}
          onClick={(event) => {
            event.preventDefault()
            const node = document.getElementById(mainId)
            const target =
              node?.querySelector<HTMLElement>("textarea, [contenteditable=true]") ?? node
            target?.focus()
          }}
          className={cn(
            "bg-chatcn-fg text-chatcn-bg rounded-chatcn-md chatcn-text-13 chatcn-focus absolute start-2 top-2 z-[60] px-3 py-1.5 font-medium",
            "-translate-y-12 opacity-0 focus:translate-y-0 focus:opacity-100",
          )}
        >
          {skipLabel}
        </a>

        {sidebar && !mobile ? sidebar : null}

        {desktopMain ?? <div className="flex min-w-0 flex-1">{main}</div>}

        {sidebar && mobile ? (
          <SidebarDrawer
            open={open}
            instant={instant}
            container={container}
            onOpenChange={(next, source) => value.setSidebarOpen(next, source)}
          >
            {sidebar}
          </SidebarDrawer>
        ) : null}

        {panel && mobile ? (
          <PanelSheet
            open={panelOpen}
            onOpenChange={onPanelOpenChange}
            label={panelLabel}
            backLabel={panelBackLabel}
            container={container}
          >
            {panel}
          </PanelSheet>
        ) : null}
      </div>
    </ChatcnShellLayoutContext.Provider>
  )
}

export type { ChatLayoutProps }
export { ChatLayout }
