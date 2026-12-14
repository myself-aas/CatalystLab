"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Kbd } from "@/components/ui/chatcn/kbd"
import { useMessage } from "@/components/ui/chatcn/message"
import { CircleAlertIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

interface MessageEditProps extends Omit<React.ComponentProps<"form">, "onSubmit" | "defaultValue"> {
  /** The message text to start from. */
  defaultValue: string
  /** Called with the new text. Saving unchanged text cancels instead. */
  onSave: (text: string) => void
  onCancel: () => void
  /** Replies after this message that saving will replace. Shows a warning when above 0. */
  replies?: number
  /** Grow up to this height before scrolling, in px. Defaults to 40% of the viewport. */
  maxHeight?: number
  /** Accessible name of the field. Defaults to "Edit message". */
  label?: string
  /**
   * When the editor closes with focus inside it, move focus back to where editing started: the
   * element focused before it opened, else the message's Edit action. Defaults to true.
   */
  returnFocus?: boolean
}

/**
 * Inline editor that replaces a user message. Inside a bubble it opens on the bubble's own fill
 * and radius with the first line at the same height, so the message reads as opened, not swapped.
 * Enter saves, Shift+Enter adds a line, Esc cancels, and focus returns to the Edit action.
 * Enter never saves while an IME is composing, so Japanese, Chinese and Korean input work.
 */
function MessageEdit({
  defaultValue,
  onSave,
  onCancel,
  replies = 0,
  maxHeight,
  label = "Edit message",
  returnFocus = true,
  className,
  ...props
}: MessageEditProps) {
  const [value, setValue] = React.useState(defaultValue)
  const ref = React.useRef<HTMLTextAreaElement>(null)
  const warningId = React.useId()
  const bubble = useMessage()?.layout === "bubble"

  // Autosize: measure, then set the height directly. Nothing animates, so typing never lags.
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const cap = maxHeight ?? Math.round(window.innerHeight * 0.4)
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, cap)}px`
    el.style.overflowY = el.scrollHeight > cap ? "auto" : "hidden"
  }, [value, maxHeight])

  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const message = el.closest<HTMLElement>('[data-slot="message"]')
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
    if (!returnFocus) return
    return () => {
      // Runs after the editor left the DOM. If focus went with it, it lands on the body: send it
      // back to the opener, or to the Edit action the message renders in the editor's place.
      requestAnimationFrame(() => {
        const active = document.activeElement
        if (active && active !== document.body) return
        const target =
          (opener?.isConnected && opener !== document.body ? opener : null) ??
          message?.querySelector<HTMLElement>('[data-slot="message-action"][aria-label^="Edit"]') ??
          message?.querySelector<HTMLElement>('[data-slot="message-action"]')
        target?.focus({ preventScroll: true })
      })
    }
  }, [returnFocus])

  const trimmed = value.trim()
  const save = () => {
    if (!trimmed) return
    if (trimmed === defaultValue.trim()) onCancel()
    else onSave(trimmed)
  }

  return (
    <form
      data-slot="message-edit"
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
      data-bubble={bubble ? "" : undefined}
      className={cn(
        // 10 px inset plus the 6 px button radius makes the 16 px frame concentric; text sits 16 px in.
        "rounded-chatcn-xl flex w-full flex-col gap-2 p-2.5",
        bubble
          ? // The bubble's own surface. A hairline appears only while the field has focus.
            "bg-chatcn-fill transition-shadow duration-150 focus-within:shadow-[inset_0_0_0_1px_var(--chatcn-border)]"
          : "bg-chatcn-card shadow-chatcn-sm focus-within:shadow-chatcn-sm-hover transition-shadow duration-150",
        className,
      )}
      {...props}
    >
      <textarea
        ref={ref}
        value={value}
        rows={1}
        aria-label={label}
        aria-describedby={replies > 0 ? warningId : undefined}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault()
            event.stopPropagation()
            onCancel()
            return
          }
          if (event.key !== "Enter" || event.shiftKey) return
          // keyCode 229 covers Safari, which ends composition before keydown.
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          event.preventDefault()
          save()
        }}
        className={cn(
          // In a bubble the first line sits where the sent text sat: 10 px down, 16 px in.
          "chatcn-text-15 text-chatcn-fg block w-full resize-none bg-transparent px-1.5 outline-none",
          bubble ? "pt-0" : "pt-0.5",
          "placeholder:text-chatcn-fg-subtle [overflow-wrap:anywhere]",
        )}
      />
      <div className="flex min-h-7 flex-wrap items-center justify-end gap-1.5 ps-1.5">
        {replies > 0 ? (
          <p
            id={warningId}
            className="chatcn-text-12 text-chatcn-fg-subtle me-auto flex items-center gap-1.5 [&_svg]:size-3.5 [&_svg]:shrink-0"
          >
            <CircleAlertIcon aria-hidden="true" />
            Saving replaces {replies} {replies === 1 ? "reply" : "replies"}
          </p>
        ) : (
          <p className="chatcn-text-12 text-chatcn-fg-subtle me-auto hidden items-center gap-1 sm:flex">
            <Kbd>Esc</Kbd> to cancel
          </p>
        )}
        <Button size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" variant="solid" disabled={!trimmed}>
          Save
        </Button>
      </div>
    </form>
  )
}

export type { MessageEditProps }
export { MessageEdit }
