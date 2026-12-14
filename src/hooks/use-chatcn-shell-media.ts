"use client"

import * as React from "react"

/** The breakpoint where the shell switches to drawers and sheets. Matches Tailwind `md`. */
const CHATCN_SHELL_MOBILE_QUERY = "(max-width: 767px)"

function subscribe(query: string) {
  return (onChange: () => void) => {
    if (typeof window === "undefined" || !window.matchMedia) return () => {}
    const list = window.matchMedia(query)
    list.addEventListener("change", onChange)
    return () => list.removeEventListener("change", onChange)
  }
}

/**
 * Live `matchMedia` result. Renders `false` on the server and during hydration, then updates,
 * so the desktop layout is the one that streams from the server.
 */
function useChatcnShellMedia(query: string) {
  const sub = React.useMemo(() => subscribe(query), [query])
  return React.useSyncExternalStore(
    sub,
    () =>
      typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : false,
    () => false,
  )
}

/** True below 768 px, where the sidebar becomes a drawer and side panels become sheets. */
function useChatcnShellMobile() {
  return useChatcnShellMedia(CHATCN_SHELL_MOBILE_QUERY)
}

/** True when the user asked for reduced motion. */
function useChatcnShellReducedMotion() {
  return useChatcnShellMedia("(prefers-reduced-motion: reduce)")
}

export {
  CHATCN_SHELL_MOBILE_QUERY,
  useChatcnShellMedia,
  useChatcnShellMobile,
  useChatcnShellReducedMotion,
}
