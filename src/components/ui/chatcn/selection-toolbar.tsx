"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { Button } from "@/components/ui/chatcn/button"
import {
  type ChatcnCanvasSelection,
  useChatcnCanvasSelection,
} from "@/hooks/use-chatcn-canvas-selection"
import {
  ArrowUpIcon,
  CheckIcon,
  CircleHelpIcon,
  CopyIcon,
  MessageSquareIcon,
  PenLineIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface SelectionToolbarAction {
  id: string
  label: string
  icon?: React.ReactNode
}

interface SelectionToolbarProps {
  /** The element whose text selections get the toolbar. */
  target: React.RefObject<HTMLElement | null>
  /**
   * Actions in order. Defaults to Ask, Rewrite, Explain and Copy. `ask` opens a question field
   * when `onAsk` is set; `copy` copies the selection and confirms in place.
   */
  actions?: SelectionToolbarAction[]
  /** Any action except `ask` with `onAsk` set. The toolbar closes afterwards, except for Copy. */
  onAction?: (action: string, selection: ChatcnCanvasSelection) => void
  /** Called with the question typed into the Ask field. */
  onAsk?: (question: string, selection: ChatcnCanvasSelection) => void
  askPlaceholder?: string
  disabled?: boolean
  /** Ignore selections shorter than this. Defaults to 2 characters. */
  minLength?: number
  className?: string
}

const DEFAULT_ACTIONS: SelectionToolbarAction[] = [
  { id: "ask", label: "Ask", icon: <MessageSquareIcon /> },
  { id: "rewrite", label: "Rewrite", icon: <PenLineIcon /> },
  { id: "explain", label: "Explain", icon: <CircleHelpIcon /> },
  { id: "copy", label: "Copy", icon: <CopyIcon /> },
]

type Phase = "enter" | "idle" | "exit"

const GAP = 8
const EDGE = 8

/* -------------------------------------------------------------------------------------------------
 * Highlight
 *
 * While the Ask field has focus the real selection is gone, so the range is painted with the CSS
 * Custom Highlight API instead. Browsers without it simply show no highlight.
 * -----------------------------------------------------------------------------------------------*/

const HIGHLIGHT = "chatcn-selection"
const highlightCss = `::highlight(${HIGHLIGHT}) { background-color: var(--chatcn-alpha-300); color: inherit; }`

function paintHighlight(range: Range | null) {
  const registry = (globalThis.CSS as unknown as { highlights?: Map<string, unknown> } | undefined)
    ?.highlights
  const HighlightCtor = (globalThis as unknown as { Highlight?: new (r: Range) => unknown })
    .Highlight
  if (!registry || !HighlightCtor) return
  if (range) registry.set(HIGHLIGHT, new HighlightCtor(range))
  else registry.delete(HIGHLIGHT)
}

/* -------------------------------------------------------------------------------------------------
 * SelectionToolbar
 * -----------------------------------------------------------------------------------------------*/

/**
 * A floating toolbar over selected text: Ask, Rewrite, Explain and Copy. A pointer selection
 * brings it in over 150 ms (opacity and 4 px toward the text); a keyboard selection shows it
 * instantly, and it follows Shift plus arrow keys without animating. Tab moves into it, Esc
 * hands focus and the selection back to the text.
 */
function SelectionToolbar({
  target,
  actions = DEFAULT_ACTIONS,
  onAction,
  onAsk,
  askPlaceholder = "Ask about this…",
  disabled = false,
  minLength = 2,
  className,
}: SelectionToolbarProps) {
  const { selection, dismiss, setFrozen, restore } = useChatcnCanvasSelection(target, {
    enabled: !disabled,
    minLength,
  })
  const [shown, setShown] = React.useState<ChatcnCanvasSelection | null>(null)
  const [phase, setPhase] = React.useState<Phase>("idle")
  const [asking, setAsking] = React.useState(false)
  const [question, setQuestion] = React.useState("")
  const [copied, setCopied] = React.useState(false)
  const [pos, setPos] = React.useState<{ top: number; left: number; side: "top" | "bottom" }>()
  const [mounted, setMounted] = React.useState(false)
  const barRef = React.useRef<HTMLDivElement>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const instant = React.useRef(false)
  const shownRef = React.useRef(shown)
  shownRef.current = shown

  React.useEffect(() => setMounted(true), [])

  // Show, follow and hide. Entering animates only for pointer selections.
  React.useEffect(() => {
    if (selection) {
      const appearing = !shownRef.current
      setShown(selection)
      if (!appearing) return setPhase("idle")
      if (selection.source === "keyboard") return setPhase("idle")
      setPhase("enter")
      let inner = 0
      const outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => setPhase("idle"))
      })
      return () => {
        cancelAnimationFrame(outer)
        cancelAnimationFrame(inner)
      }
    }
    if (!shownRef.current || asking) return
    if (instant.current) {
      instant.current = false
      setShown(null)
      setPhase("idle")
      return
    }
    setPhase("exit")
    const id = window.setTimeout(() => {
      setShown(null)
      setPhase("idle")
    }, 110)
    return () => window.clearTimeout(id)
  }, [selection, asking])

  // Measure and place: above the selection, centered, flipped below when there is no room.
  React.useLayoutEffect(() => {
    const bar = barRef.current
    if (!shown || !bar) return
    const { width, height } = bar.getBoundingClientRect()
    const r = shown.rect
    const side = r.top - height - GAP < EDGE ? "bottom" : "top"
    const top = side === "top" ? r.top - height - GAP : r.bottom + GAP
    const left = Math.min(
      Math.max(EDGE, r.left + r.width / 2 - width / 2),
      window.innerWidth - width - EDGE,
    )
    setPos({ top, left, side })
  }, [shown, asking])

  React.useEffect(() => {
    if (!copied) return
    const id = window.setTimeout(() => setCopied(false), 1500)
    return () => window.clearTimeout(id)
  }, [copied])

  React.useEffect(() => {
    paintHighlight(asking && shown ? shown.range : null)
    if (asking) inputRef.current?.focus({ preventScroll: true })
    return () => paintHighlight(null)
  }, [asking, shown])

  // Tab from the text moves into the toolbar, which works as a single tab stop.
  React.useEffect(() => {
    const el = target.current
    if (!el || !shown || asking) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey)
        return
      const first = barRef.current?.querySelector<HTMLElement>("button")
      if (!first) return
      event.preventDefault()
      first.focus({ preventScroll: true })
    }
    el.addEventListener("keydown", onKey)
    return () => el.removeEventListener("keydown", onKey)
  }, [target, shown, asking])

  const close = (viaKeyboard: boolean) => {
    instant.current = viaKeyboard
    setAsking(false)
    setQuestion("")
    dismiss()
  }

  const backToText = () => {
    instant.current = true
    setAsking(false)
    setQuestion("")
    dismiss()
    restore()
  }

  const run = (action: SelectionToolbarAction, event: React.MouseEvent) => {
    if (!shown) return
    const keyboard = event.detail === 0
    if (action.id === "ask" && onAsk) {
      setFrozen(true)
      setAsking(true)
      return
    }
    if (action.id === "copy") {
      void navigator.clipboard?.writeText(shown.text).then(() => setCopied(true))
      onAction?.("copy", shown)
      return
    }
    onAction?.(action.id, shown)
    close(keyboard)
  }

  const submit = () => {
    const q = question.trim()
    if (!q || !shown) return
    onAsk?.(q, shown)
    setFrozen(false)
    close(true)
  }

  if (!mounted || !shown) return null

  const offsetIn = pos?.side === "bottom" ? "-translate-y-1" : "translate-y-1"

  return createPortal(
    <>
      <style href="chatcn-selection-toolbar" precedence="default">
        {highlightCss}
      </style>
      <div
        ref={barRef}
        role="toolbar"
        aria-label="Selection actions"
        aria-orientation="horizontal"
        data-slot="selection-toolbar"
        data-side={pos?.side}
        data-phase={phase}
        data-source={shown.source}
        onMouseDown={(event) => {
          // Keep the text selection alive while clicking buttons.
          if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault()
            event.stopPropagation()
            backToText()
            return
          }
          if (asking) return
          const buttons = Array.from(barRef.current?.querySelectorAll<HTMLElement>("button") ?? [])
          const i = buttons.indexOf(document.activeElement as HTMLElement)
          const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
          const step: Record<string, number> = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }
          if (event.key in step) {
            event.preventDefault()
            buttons[(i + (step[event.key] as number) + buttons.length) % buttons.length]?.focus()
          } else if (event.key === "Home" || event.key === "End") {
            event.preventDefault()
            buttons[event.key === "Home" ? 0 : buttons.length - 1]?.focus()
          } else if (event.key === "Tab") {
            event.preventDefault()
            backToText()
          }
        }}
        style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
        className={cn(
          "bg-chatcn-surface text-chatcn-fg shadow-chatcn-md rounded-chatcn-lg fixed z-50 flex items-center gap-0.5 p-1",
          "forced-colors:outline-1 forced-colors:outline-solid",
          "ease-chatcn-out transition-[opacity,translate] duration-150 motion-reduce:translate-none",
          phase === "enter" && cn("opacity-0", offsetIn),
          phase === "exit" && "opacity-0 duration-110",
          shown.source === "keyboard" && phase !== "exit" && "transition-none",
          !pos && "invisible",
          className,
        )}
      >
        {asking ? (
          <form
            className="flex w-80 max-w-[calc(100vw-2rem)] items-center gap-1 ps-2"
            onSubmit={(event) => {
              event.preventDefault()
              submit()
            }}
          >
            <MessageSquareIcon
              aria-hidden="true"
              className="text-chatcn-fg-subtle size-3.5 shrink-0"
            />
            <input
              ref={inputRef}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                // Enter during IME composition picks a candidate; it never sends.
                if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault()
              }}
              placeholder={askPlaceholder}
              aria-label="Ask about the selected text"
              className="chatcn-text-13 text-chatcn-fg placeholder:text-chatcn-fg-subtle h-7 min-w-0 flex-1 bg-transparent outline-none"
            />
            <Button
              type="submit"
              size="icon-sm"
              variant="solid"
              aria-label="Ask"
              disabled={!question.trim()}
              className="pointer-coarse:size-11"
            >
              <ArrowUpIcon />
            </Button>
          </form>
        ) : (
          actions.map((action, i) => {
            const isCopy = action.id === "copy"
            return (
              <React.Fragment key={action.id}>
                {isCopy && i > 0 ? (
                  <span aria-hidden="true" className="bg-chatcn-border mx-0.5 h-4 w-px shrink-0" />
                ) : null}
                <button
                  type="button"
                  tabIndex={i === 0 ? 0 : -1}
                  onClick={(event) => run(action, event)}
                  aria-label={isCopy && copied ? "Copied" : undefined}
                  className={cn(
                    "chatcn-focus rounded-chatcn-md inline-flex h-7 shrink-0 items-center gap-1.5 px-2 select-none",
                    "chatcn-text-13 text-chatcn-fg-muted hover:bg-chatcn-fill-hover hover:text-chatcn-fg font-medium",
                    "ease-chatcn-standard transition-[background-color,color,scale] duration-150 active:scale-(--chatcn-press-scale) active:duration-100",
                    "pointer-coarse:h-11 [&_svg]:size-3.5 [&_svg]:shrink-0",
                  )}
                >
                  {isCopy ? (
                    <span className="relative grid size-3.5 place-items-center" aria-hidden="true">
                      <CopyIcon
                        className={cn(
                          "ease-chatcn-out absolute transition-[opacity,scale,filter] duration-150",
                          copied ? "scale-75 opacity-0 blur-[2px]" : "opacity-100",
                        )}
                      />
                      <CheckIcon
                        className={cn(
                          "ease-chatcn-out absolute transition-[opacity,scale,filter] duration-150",
                          copied ? "opacity-100" : "scale-75 opacity-0 blur-[2px]",
                        )}
                      />
                    </span>
                  ) : (
                    <span aria-hidden="true" className="grid">
                      {action.icon}
                    </span>
                  )}
                  {action.label}
                </button>
              </React.Fragment>
            )
          })
        )}
        <span aria-live="polite" className="sr-only">
          {copied
            ? "Copied"
            : shown.source === "keyboard" && !asking
              ? "Text selected. Press Tab for actions."
              : ""}
        </span>
      </div>
    </>,
    document.body,
  )
}

export type { SelectionToolbarAction, SelectionToolbarProps }
export { SelectionToolbar }
