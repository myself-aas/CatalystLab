"use client"

import * as React from "react"
import { type CaretRect, findTrigger, type TriggerChar } from "@/lib/chatcn-rich-input"

interface MentionTrigger {
  trigger: TriggerChar
  /** Text typed after the trigger. */
  query: string
  /** Index of the trigger character in the value. */
  from: number
  /** Caret index. */
  to: number
}

interface UseChatcnMentionTriggerOptions {
  value: string
  /** Default `["@", "/"]`. */
  triggers?: TriggerChar[]
  disabled?: boolean
}

/** Copies the textarea's box and type into an off-screen mirror to find the caret's position. */
function caretRect(el: HTMLTextAreaElement | HTMLInputElement, index: number): CaretRect {
  const style = window.getComputedStyle(el)
  const mirror = document.createElement("div")
  const props = [
    "boxSizing",
    "width",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "borderTopWidth",
    "borderRightWidth",
    "borderBottomWidth",
    "borderLeftWidth",
    "fontFamily",
    "fontSize",
    "fontWeight",
    "fontStyle",
    "letterSpacing",
    "lineHeight",
    "textTransform",
    "wordSpacing",
    "tabSize",
    "direction",
  ] as const
  for (const prop of props) mirror.style[prop] = style[prop]
  mirror.style.position = "absolute"
  mirror.style.visibility = "hidden"
  mirror.style.top = "0"
  mirror.style.left = "-9999px"
  mirror.style.whiteSpace = el instanceof HTMLTextAreaElement ? "pre-wrap" : "pre"
  mirror.style.overflowWrap = "anywhere"
  mirror.textContent = el.value.slice(0, index)
  const marker = document.createElement("span")
  marker.textContent = "​"
  mirror.appendChild(marker)
  document.body.appendChild(mirror)
  const box = el.getBoundingClientRect()
  const top = box.top + marker.offsetTop - el.scrollTop
  const left = box.left + marker.offsetLeft - el.scrollLeft
  const height = marker.offsetHeight
  document.body.removeChild(mirror)
  return { top, bottom: top + height, left, right: left }
}

/**
 * Detects `@` and `/` triggers in a plain textarea or input and anchors a MentionMenu or
 * SlashMenu to the caret. `complete` swaps the trigger and query for your text, the way a
 * terminal composer inserts `@src/server/runs.ts`. Escape dismisses until the trigger changes.
 *
 * Wire the menu's `menuRef.onKeyDown` into the textarea's `onKeyDown` before your own handling.
 */
function useChatcnMentionTrigger(
  ref: React.RefObject<HTMLTextAreaElement | HTMLInputElement | null>,
  { value, triggers = ["@", "/"], disabled = false }: UseChatcnMentionTriggerOptions,
) {
  const [caret, setCaret] = React.useState<number | null>(null)
  const [dismissed, setDismissed] = React.useState<number | null>(null)
  const triggerKey = triggers.join("")

  const read = React.useCallback(() => {
    const el = ref.current
    if (!el) return
    setCaret(
      document.activeElement === el && el.selectionStart === el.selectionEnd
        ? el.selectionStart
        : null,
    )
  }, [ref])

  // Typing: read the caret after React has committed the new value. Reading it from a native
  // input listener would re-render a controlled field with the old value and drop keystrokes.
  React.useLayoutEffect(read, [value, read])

  // Caret moves without edits: clicks, arrow keys, focus changes.
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const events = ["selectionchange", "keyup", "pointerup", "focus", "blur"] as const
    for (const type of events) el.addEventListener(type, read)
    document.addEventListener("selectionchange", read)
    return () => {
      for (const type of events) el.removeEventListener(type, read)
      document.removeEventListener("selectionchange", read)
    }
  }, [ref, read])

  const match = React.useMemo<MentionTrigger | null>(() => {
    if (disabled || caret === null || caret > value.length) return null
    const found = findTrigger(value.slice(0, caret), triggerKey.split("") as TriggerChar[])
    if (!found) return null
    return { trigger: found.trigger, query: found.query, from: found.offset, to: caret }
  }, [value, caret, disabled, triggerKey])

  // Forget a dismissal once its trigger is gone.
  React.useEffect(() => {
    if (dismissed !== null && match?.from !== dismissed) setDismissed(null)
  }, [match, dismissed])

  const active = match && match.from !== dismissed ? match : null
  const from = active?.from

  const anchor = React.useMemo(() => {
    if (from === undefined) return null
    return () => (ref.current ? caretRect(ref.current, from) : null)
  }, [from, ref])

  const dismiss = React.useCallback(() => {
    if (from !== undefined) setDismissed(from)
  }, [from])

  /** Replaces the trigger and query with `text` (plus a space) and returns the new value. */
  const complete = React.useCallback(
    (text: string) => {
      if (!active) return value
      const rest = value.slice(active.to)
      const insert = rest.startsWith(" ") ? text : `${text} `
      const next = value.slice(0, active.from) + insert + rest
      const at = active.from + insert.length + (rest.startsWith(" ") ? 1 : 0)
      requestAnimationFrame(() => {
        const el = ref.current
        if (!el) return
        el.focus({ preventScroll: true })
        el.setSelectionRange(at, at)
        setCaret(at)
      })
      return next
    },
    [active, value, ref],
  )

  return { match: active, anchor, dismiss, complete }
}

export type { MentionTrigger, UseChatcnMentionTriggerOptions }
export { useChatcnMentionTrigger }
