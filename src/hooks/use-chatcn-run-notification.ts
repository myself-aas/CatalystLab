"use client"

import * as React from "react"

/**
 * System notifications for background agent runs: "needs your input" and "done".
 *
 * - Asks for permission only when you call `request()`, from a click. Browsers block prompts that
 *   arrive on page load, and users deny them.
 * - By default, notifies only while the tab is hidden. When the tab is visible, the in-page
 *   toast is enough and a second, system-level ping is noise.
 * - Counts pending notifications in the tab title, `(2) Runs`, and clears the count when the
 *   tab becomes visible again.
 * - Clicking a notification focuses the tab and calls your `onClick`, so it can deep-link to the
 *   exact step that needs approval.
 * - Safe on the server and in browsers without the Notification API: `supported` is false and
 *   `notify` returns undefined.
 */

export type ChatcnRunNotificationPermission = NotificationPermission | "unsupported"

export interface ChatcnRunNotifyOptions {
  title: string
  body?: string
  /** Same tag replaces the earlier notification instead of stacking a new one. Use the run id. */
  tag?: string
  /** Icon URL. Defaults to the page favicon when the browser picks one. */
  icon?: string
  /** Keep it on screen until the user acts. Use for "needs your input". */
  requireInteraction?: boolean
  /** Called after the tab is focused. */
  onClick?: () => void
  /** Notify even while the tab is visible. Default false. */
  force?: boolean
}

export interface UseChatcnRunNotificationOptions {
  /** Prefix the tab title with the pending count while hidden. Default true. */
  titleBadge?: boolean
}

export interface ChatcnRunNotification {
  supported: boolean
  permission: ChatcnRunNotificationPermission
  /** Ask for permission. Call it from a click handler. Resolves to the new permission. */
  request: () => Promise<ChatcnRunNotificationPermission>
  /** Show a notification. Returns it, or undefined when skipped (visible tab, no permission). */
  notify: (options: ChatcnRunNotifyOptions) => Notification | undefined
  /** Notifications shown while the tab was hidden, cleared when it becomes visible. */
  pending: number
}

const BADGE = /^\(\d+\)\s/

function readPermission(): ChatcnRunNotificationPermission {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported"
  return window.Notification.permission
}

export function useChatcnRunNotification({
  titleBadge = true,
}: UseChatcnRunNotificationOptions = {}): ChatcnRunNotification {
  const [permission, setPermission] = React.useState<ChatcnRunNotificationPermission>("default")
  const [pending, setPending] = React.useState(0)
  const live = React.useRef(new Set<Notification>())

  // Read on mount, not during render, so server and client markup agree.
  React.useEffect(() => setPermission(readPermission()), [])

  // Clear the count and close stale notifications once the user is back.
  React.useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return
      setPending(0)
      for (const n of live.current) n.close()
      live.current.clear()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [])

  React.useEffect(() => {
    if (!titleBadge) return
    const base = document.title.replace(BADGE, "")
    document.title = pending > 0 ? `(${pending}) ${base}` : base
  }, [pending, titleBadge])

  // Restore the title when the component that owns the hook goes away.
  React.useEffect(
    () => () => {
      document.title = document.title.replace(BADGE, "")
    },
    [],
  )

  const request = React.useCallback(async () => {
    const current = readPermission()
    if (current === "unsupported" || current !== "default") {
      setPermission(current)
      return current
    }
    const next = await window.Notification.requestPermission()
    setPermission(next)
    return next
  }, [])

  const notify = React.useCallback((options: ChatcnRunNotifyOptions) => {
    if (readPermission() !== "granted") return undefined
    const hidden = document.visibilityState === "hidden"
    if (!hidden && !options.force) return undefined
    // A tag replaces its earlier notification, so it must not count twice in the title.
    const replaces =
      options.tag !== undefined && [...live.current].some((other) => other.tag === options.tag)
    let n: Notification
    try {
      n = new window.Notification(options.title, {
        body: options.body,
        tag: options.tag,
        icon: options.icon,
        requireInteraction: options.requireInteraction,
      })
    } catch {
      // Android Chrome only allows notifications from a service worker and throws here.
      return undefined
    }
    live.current.add(n)
    n.onclick = () => {
      window.focus()
      n.close()
      options.onClick?.()
    }
    n.onclose = () => live.current.delete(n)
    if (hidden && !replaces) setPending((count) => count + 1)
    return n
  }, [])

  return {
    supported: permission !== "unsupported",
    permission,
    request,
    notify,
    pending,
  }
}
