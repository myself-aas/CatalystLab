"use client"

import * as React from "react"
import { useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface KbdPressProps extends Omit<React.ComponentProps<"span">, "children"> {
  /**
   * The keys, as written on the caps. `mod` shows Command on Apple devices and Ctrl elsewhere;
   * `shift`, `alt`, `enter` and `escape` get their usual symbols.
   */
  keys: string[]
  /** Press the caps whenever this combination is typed anywhere on the page. */
  listen?: boolean
  /** Fires when the listened combination is typed. */
  onTrigger?: (event: KeyboardEvent) => void
  /** Increment to play a press from code, for tours and demos. */
  press?: number
}

const SYMBOLS: Record<string, [mac: string, other: string]> = {
  mod: ["⌘", "Ctrl"],
  shift: ["⇧", "Shift"],
  alt: ["⌥", "Alt"],
  enter: ["↵", "Enter"],
  escape: ["Esc", "Esc"],
  backspace: ["⌫", "Backspace"],
  up: ["↑", "↑"],
  down: ["↓", "↓"],
}

const MODIFIERS = new Set(["mod", "shift", "alt"])

/**
 * Keyboard shortcuts that press. The caps sit proud of the surface with a little depth; when the
 * shortcut fires they go down in the order a hand presses them, modifiers first and the key a beat
 * later, and come back up in reverse. Listening is optional: pass `listen` and typing the
 * combination anywhere presses them. On Apple devices `mod` reads as Command, elsewhere as Ctrl.
 */
function KbdPress({ keys, listen = false, onTrigger, press, className, ...props }: KbdPressProps) {
  const reduced = useReducedMotion()
  const [mac, setMac] = React.useState(false)
  const caps = React.useRef<(HTMLElement | null)[]>([])
  const triggerRef = React.useRef(onTrigger)
  triggerRef.current = onTrigger

  React.useEffect(() => {
    const platform =
      (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
        ?.platform ?? navigator.platform
    setMac(/mac|iphone|ipad/i.test(platform))
  }, [])

  const play = React.useCallback(() => {
    if (reduced) {
      for (const el of caps.current)
        el?.animate([{ opacity: 0.55 }, { opacity: 1 }], { duration: 220 })
      return
    }
    const n = keys.length
    caps.current.forEach((el, i) => {
      if (!el) return
      const mod = MODIFIERS.has(keys[i]?.toLowerCase() ?? "")
      // Modifiers go down first and come up last, like a real hand.
      const down = mod ? i * 30 : 60 + i * 30
      const hold = mod ? 360 + (n - i) * 30 : 260
      // Colors resolved first: var() inside animated color keyframes is not reliable everywhere.
      const css = getComputedStyle(el)
      const tone = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback
      const rest = {
        transform: "translateY(0)",
        boxShadow: "0 2px 0 0 var(--chatcn-border-strong)",
        backgroundColor: css.backgroundColor,
        borderColor: css.borderTopColor,
        color: css.color,
      }
      // Pressed, the cap sinks onto its shadow and lights in the accent, so a press reads at a
      // glance, not only up close.
      const pressed = {
        transform: "translateY(2px)",
        boxShadow: "0 0 0 0 var(--chatcn-border-strong)",
        backgroundColor: tone("--chatcn-blue-bg", css.backgroundColor),
        borderColor: tone("--chatcn-blue-border", css.borderTopColor),
        color: tone("--chatcn-blue", css.color),
      }
      el.animate([rest, { ...pressed, offset: 0.2 }, { ...pressed, offset: 0.72 }, rest], {
        duration: hold + 160,
        delay: down,
        easing: "cubic-bezier(0.23, 1, 0.32, 1)",
      })
    })
  }, [keys, reduced])

  React.useEffect(() => {
    if (press) play()
  }, [press])

  React.useEffect(() => {
    if (!listen) return
    const wanted = keys.map((k) => k.toLowerCase())
    const onKey = (e: KeyboardEvent) => {
      const needMod = wanted.includes("mod")
      if (needMod !== (mac ? e.metaKey : e.ctrlKey)) return
      if (wanted.includes("shift") !== e.shiftKey || wanted.includes("alt") !== e.altKey) return
      const main = wanted.find((k) => !MODIFIERS.has(k))
      const key = e.key.toLowerCase()
      if (main && main !== key && !(main === "escape" && key === "esc")) return
      play()
      triggerRef.current?.(e)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [listen, keys, mac, play])

  const spoken = keys.map((k) => SYMBOLS[k.toLowerCase()]?.[1] ?? k).join(" ")
  return (
    <span
      data-slot="kbd-press"
      aria-label={spoken}
      role="img"
      className={cn(
        "inline-flex items-center gap-1 [--kbd-down:0_0_0_0_var(--chatcn-border-strong)] [--kbd-rest:0_2px_0_0_var(--chatcn-border-strong)]",
        className,
      )}
      {...props}
    >
      {keys.map((k, i) => {
        const sym = SYMBOLS[k.toLowerCase()]
        const label = sym ? sym[mac ? 0 : 1] : k.length === 1 ? k.toUpperCase() : k
        return (
          <kbd
            key={i}
            ref={(el) => {
              caps.current[i] = el
            }}
            className={cn(
              "border-chatcn-border-strong bg-chatcn-card text-chatcn-fg chatcn-text-12 rounded-chatcn-sm inline-grid h-6 min-w-6 place-items-center border px-1.5 font-sans font-medium",
              "shadow-[var(--kbd-rest)]",
            )}
          >
            {label}
          </kbd>
        )
      })}
    </span>
  )
}

export type { KbdPressProps }
export { KbdPress }
