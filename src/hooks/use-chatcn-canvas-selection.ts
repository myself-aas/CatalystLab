"use client"

import * as React from "react"

export interface ChatcnCanvasSelection {
  /** The selected text, trimmed. */
  text: string
  /** A copy of the selected range. Survives focus moving into a toolbar. */
  range: Range
  /** Viewport rect around the whole selection. Updates on scroll and resize. */
  rect: DOMRect
  /** How the selection was made. Keyboard selections show without animation. */
  source: "pointer" | "keyboard"
}

export interface UseChatcnCanvasSelectionOptions {
  enabled?: boolean
  /** Ignore selections shorter than this many characters. Defaults to 1. */
  minLength?: number
}

export interface UseChatcnCanvasSelectionResult {
  selection: ChatcnCanvasSelection | null
  /** Hide until the selection changes, for example after Esc. */
  dismiss: () => void
  /**
   * Hold the current selection while focus is elsewhere, for example in an Ask field, which
   * would otherwise collapse it.
   */
  setFrozen: (frozen: boolean) => void
  /** Put the held range back into the document and focus the target. */
  restore: () => void
}

const rangeKey = (r: Range) =>
  `${r.startOffset}:${r.endOffset}:${r.toString().length}:${r.startContainer.textContent?.length ?? 0}`

/**
 * Tracks a non-empty text selection inside `ref`. Pointer selections report once the button is
 * released, so nothing chases the cursor mid-drag; keyboard selections (Shift plus arrows)
 * report on every change, flagged `keyboard` so the UI can skip animation.
 */
export function useChatcnCanvasSelection(
  ref: React.RefObject<HTMLElement | null>,
  { enabled = true, minLength = 1 }: UseChatcnCanvasSelectionOptions = {},
): UseChatcnCanvasSelectionResult {
  const [selection, setSelection] = React.useState<ChatcnCanvasSelection | null>(null)
  const source = React.useRef<"pointer" | "keyboard">("pointer")
  const pointerDown = React.useRef(false)
  const frozen = React.useRef(false)
  const dismissedKey = React.useRef<string | null>(null)
  const current = React.useRef<ChatcnCanvasSelection | null>(null)
  current.current = selection

  React.useEffect(() => {
    if (!enabled) {
      setSelection(null)
      return
    }
    const read = () => {
      if (frozen.current) return
      const target = ref.current
      const sel = document.getSelection()
      if (!target || !sel || sel.rangeCount === 0 || sel.isCollapsed) return setSelection(null)
      const range = sel.getRangeAt(0)
      if (!target.contains(range.commonAncestorContainer)) return setSelection(null)
      const text = sel.toString().trim()
      if (text.length < minLength) return setSelection(null)
      const key = rangeKey(range)
      if (dismissedKey.current === key) return
      dismissedKey.current = null
      setSelection({
        text,
        range: range.cloneRange(),
        rect: range.getBoundingClientRect(),
        source: source.current,
      })
    }

    const onPointerDown = (event: PointerEvent) => {
      const target = ref.current
      if (!target || !(event.target instanceof Node) || !target.contains(event.target)) return
      pointerDown.current = true
      source.current = "pointer"
      if (!frozen.current) setSelection(null)
    }
    const onPointerUp = () => {
      if (!pointerDown.current) return
      pointerDown.current = false
      // The selection settles after pointerup in some browsers.
      requestAnimationFrame(read)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof Node && ref.current?.contains(event.target))
        source.current = "keyboard"
    }
    const onSelectionChange = () => {
      if (pointerDown.current) return
      read()
    }
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const sel = current.current
        if (sel) setSelection({ ...sel, rect: sel.range.getBoundingClientRect() })
      })
    }

    document.addEventListener("pointerdown", onPointerDown, true)
    document.addEventListener("pointerup", onPointerUp, true)
    document.addEventListener("keydown", onKeyDown, true)
    document.addEventListener("selectionchange", onSelectionChange)
    window.addEventListener("scroll", onScroll, { capture: true, passive: true })
    window.addEventListener("resize", onScroll)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      document.removeEventListener("pointerup", onPointerUp, true)
      document.removeEventListener("keydown", onKeyDown, true)
      document.removeEventListener("selectionchange", onSelectionChange)
      window.removeEventListener("scroll", onScroll, { capture: true })
      window.removeEventListener("resize", onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [ref, enabled, minLength])

  const dismiss = React.useCallback(() => {
    const sel = current.current
    if (sel) dismissedKey.current = rangeKey(sel.range)
    frozen.current = false
    setSelection(null)
  }, [])

  const setFrozen = React.useCallback((value: boolean) => {
    frozen.current = value
  }, [])

  const restore = React.useCallback(() => {
    const sel = current.current
    frozen.current = false
    if (!sel) return
    const target = ref.current
    target?.focus({ preventScroll: true })
    const docSel = document.getSelection()
    docSel?.removeAllRanges()
    docSel?.addRange(sel.range)
  }, [ref])

  return { selection, dismiss, setFrozen, restore }
}
