"use client"

import * as React from "react"

interface ChatcnShellKeyboard {
  /** Pixels of the layout viewport the on-screen keyboard covers. 0 when it is closed. */
  inset: number
  /** Height of the visible area above the keyboard, or undefined when nothing covers the page. */
  viewportHeight: number | undefined
  open: boolean
}

/** Keyboards under this height are accessory bars or zoom noise, not a keyboard. */
const MIN_KEYBOARD = 120

/**
 * Tracks the on-screen keyboard through `visualViewport`. iOS Safari overlays the keyboard on the
 * page instead of resizing it, so a bottom-anchored composer has to move itself by `inset`.
 * Browsers that resize the layout viewport (Chrome on Android with `interactive-widget`) report
 * an inset of 0, and the composer stays where it is.
 *
 * Updates once per frame at most, and never while the user pinch-zooms.
 */
function useChatcnShellKeyboard({
  enabled = true,
}: {
  enabled?: boolean
} = {}): ChatcnShellKeyboard {
  const [state, setState] = React.useState<ChatcnShellKeyboard>({
    inset: 0,
    viewportHeight: undefined,
    open: false,
  })

  React.useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null
    if (!enabled || !vv) return
    let frame = 0
    const measure = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        // Pinch zoom shrinks the visual viewport too; it is not a keyboard.
        if (vv.scale > 1.01) return
        const covered = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
        const open = covered >= MIN_KEYBOARD
        setState((prev) => {
          const next = {
            inset: open ? covered : 0,
            viewportHeight: open ? Math.round(vv.height) : undefined,
            open,
          }
          return prev.inset === next.inset && prev.open === next.open ? prev : next
        })
      })
    }
    measure()
    vv.addEventListener("resize", measure)
    vv.addEventListener("scroll", measure)
    return () => {
      cancelAnimationFrame(frame)
      vv.removeEventListener("resize", measure)
      vv.removeEventListener("scroll", measure)
    }
  }, [enabled])

  return state
}

export type { ChatcnShellKeyboard }
export { useChatcnShellKeyboard }
