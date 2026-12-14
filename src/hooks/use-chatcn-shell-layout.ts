"use client"

import * as React from "react"

/**
 * How a sidebar toggle was triggered. Keyboard toggles never animate, pointer toggles do.
 */
type ChatcnShellToggleSource = "keyboard" | "pointer"

/** Where the sidebar is drawn right now. */
type ChatcnShellSidebarPlacement = "inline" | "drawer"

interface ChatcnShellLayoutValue {
  /** Below the mobile breakpoint, or forced with `layout="mobile"`. */
  mobile: boolean
  /** Desktop: the sidebar is a 52 px icon rail. */
  sidebarCollapsed: boolean
  setSidebarCollapsed: (collapsed: boolean, source?: ChatcnShellToggleSource) => void
  /** Mobile: the drawer is open. */
  sidebarOpen: boolean
  setSidebarOpen: (open: boolean, source?: ChatcnShellToggleSource) => void
  /** Collapses or expands on desktop, opens or closes the drawer on mobile. */
  toggleSidebar: (source?: ChatcnShellToggleSource) => void
  /** The last toggle came from the keyboard, so the next transition is skipped. */
  instant: boolean
  /** Id of the sidebar element, for `aria-controls` on toggles. */
  sidebarId: string
  /** Id of the main region, for skip links. */
  mainId: string
}

const ChatcnShellLayoutContext = React.createContext<ChatcnShellLayoutValue | null>(null)
const ChatcnShellSidebarPlacementContext =
  React.createContext<ChatcnShellSidebarPlacement>("inline")

/**
 * The surrounding `ChatLayout`, or null when a sidebar or header is used on its own. Shell parts
 * read it to place the sidebar toggle, close the mobile drawer after navigation and skip
 * animations after keyboard toggles.
 */
function useChatcnShellLayout() {
  return React.useContext(ChatcnShellLayoutContext)
}

/** `drawer` while the sidebar renders inside the mobile drawer. */
function useChatcnShellSidebarPlacement() {
  return React.useContext(ChatcnShellSidebarPlacementContext)
}

/** A keyboard Enter or Space on a button arrives as a click with `detail === 0`. */
function toggleSourceOf(
  event: { detail?: number; type?: string } | undefined,
): ChatcnShellToggleSource {
  if (!event) return "keyboard"
  if (event.type === "keydown" || event.type === "keyup") return "keyboard"
  return event.detail === 0 ? "keyboard" : "pointer"
}

export type { ChatcnShellLayoutValue, ChatcnShellSidebarPlacement, ChatcnShellToggleSource }
export {
  ChatcnShellLayoutContext,
  ChatcnShellSidebarPlacementContext,
  toggleSourceOf,
  useChatcnShellLayout,
  useChatcnShellSidebarPlacement,
}
