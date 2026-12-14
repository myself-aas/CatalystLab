"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  SelectionToolbar,
  type SelectionToolbarAction,
} from "@/components/ui/chatcn/selection-toolbar"
import { ChevronDownIcon, CopyIcon, ReplyIcon, XIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types and helpers
 * -----------------------------------------------------------------------------------------------*/

interface ChatcnQuote {
  id: string
  /** The quoted excerpt, whitespace collapsed and capped at `maxLength`. */
  text: string
  /** The message the text came from, for "jump to" links. */
  messageId?: string
  /** How the text was selected. Keyboard quotes appear without animation. */
  source?: "pointer" | "keyboard"
}

let counter = 0

/** Builds a quote from raw selected text: trims, collapses runs of whitespace, caps the length. */
function createQuote(
  text: string,
  {
    messageId,
    maxLength = 1200,
    source,
  }: Partial<Omit<ChatcnQuote, "text" | "id">> & {
    maxLength?: number
  } = {},
): ChatcnQuote {
  const flat = text
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim()
  const capped = flat.length > maxLength ? `${flat.slice(0, maxLength - 1).trimEnd()}…` : flat
  counter += 1
  return { id: `quote-${counter}`, text: capped, messageId, source }
}

/** The text to send to the model: the quote as a Markdown blockquote, then the reply. */
function withQuote(text: string, quote?: ChatcnQuote | null) {
  if (!quote) return text
  const block = quote.text
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n")
  return `${block}\n\n${text}`
}

/* -------------------------------------------------------------------------------------------------
 * QuoteReplyTrigger
 * -----------------------------------------------------------------------------------------------*/

interface QuoteReplyTriggerProps extends Omit<React.ComponentProps<"div">, "onCopy"> {
  /** Called with the quote when Reply is chosen. Show a `QuoteReplyChip` and focus the composer. */
  onReply: (quote: ChatcnQuote) => void
  /** Called after the selection is copied. Copy confirms in place. */
  onCopy?: (text: string) => void
  /** Id of the message this text belongs to, carried on the quote. */
  messageId?: string
  /** Show Copy next to Reply. Default true. */
  copy?: boolean
  /** Label of the reply action. Default "Reply". */
  replyLabel?: string
  /** Ignore selections shorter than this. Default 2 characters. */
  minLength?: number
  /** Longest quote kept, in characters. Longer selections end with an ellipsis. Default 1200. */
  maxLength?: number
  disabled?: boolean
}

/**
 * Wrap an assistant message. Selecting text inside it brings up a small Reply and Copy toolbar
 * over the selection: animated in for a pointer selection, instant for a keyboard one (Shift and
 * the arrow keys with caret browsing, or a screen reader's selection). Tab moves into the
 * toolbar, the arrow keys move between actions, Esc returns to the text.
 */
function QuoteReplyTrigger({
  onReply,
  onCopy,
  messageId,
  copy = true,
  replyLabel = "Reply",
  minLength = 2,
  maxLength = 1200,
  disabled = false,
  className,
  children,
  ...props
}: QuoteReplyTriggerProps) {
  const ref = React.useRef<HTMLDivElement>(null)
  const actions = React.useMemo<SelectionToolbarAction[]>(
    () => [
      { id: "reply", label: replyLabel, icon: <ReplyIcon /> },
      ...(copy ? [{ id: "copy", label: "Copy", icon: <CopyIcon /> }] : []),
    ],
    [copy, replyLabel],
  )

  return (
    <div ref={ref} data-slot="quote-reply-trigger" className={cn("min-w-0", className)} {...props}>
      {children}
      <SelectionToolbar
        target={ref}
        actions={actions}
        disabled={disabled}
        minLength={minLength}
        onAction={(id, selection) => {
          if (id === "copy") return onCopy?.(selection.text)
          if (id !== "reply") return
          onReply(createQuote(selection.text, { messageId, maxLength, source: selection.source }))
          // The quote now lives in the composer; drop the highlight so it does not linger.
          document.getSelection()?.removeAllRanges()
        }}
      />
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * QuoteReplyChip
 * -----------------------------------------------------------------------------------------------*/

interface QuoteReplyChipProps extends Omit<React.ComponentProps<"div">, "children"> {
  quote: ChatcnQuote | string
  /** Shows the remove button. Backspace in an empty composer is a good second way to call it. */
  onRemove?: () => void
  /** Lines shown before Show more. Default 2. */
  lines?: 1 | 2 | 3
  expanded?: boolean
  defaultExpanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
}

/**
 * The quote above the composer, in the composer's header. The excerpt is clamped to two lines
 * with a toggle when it runs longer, and a remove button at the end. Put it in
 * `PromptInputHeader` with 8 px padding so its 8 px radius sits concentric in the 16 px card.
 */
function QuoteReplyChip({
  quote,
  onRemove,
  lines = 2,
  expanded: expandedProp,
  defaultExpanded = false,
  onExpandedChange,
  className,
  ...props
}: QuoteReplyChipProps) {
  const text = typeof quote === "string" ? quote : quote.text
  const source = typeof quote === "string" ? undefined : quote.source
  const [inner, setInner] = React.useState(defaultExpanded)
  const expanded = expandedProp ?? inner
  const setExpanded = (next: boolean) => {
    if (expandedProp === undefined) setInner(next)
    onExpandedChange?.(next)
  }
  const textRef = React.useRef<HTMLParagraphElement>(null)
  const [overflows, setOverflows] = React.useState(false)
  const textId = React.useId()

  React.useLayoutEffect(() => {
    const el = textRef.current
    if (!el) return
    const measure = () => {
      if (expanded) return
      setOverflows(el.scrollHeight > el.clientHeight + 1)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [text, expanded])

  const clamp = lines === 1 ? "line-clamp-1" : lines === 3 ? "line-clamp-3" : "line-clamp-2"

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring form semantics to a chip
    <div
      role="group"
      aria-label="Replying to"
      data-slot="quote-reply-chip"
      data-expanded={expanded ? "" : undefined}
      className={cn(
        "bg-chatcn-fill rounded-chatcn-md flex w-full min-w-0 items-start gap-2 py-1 ps-2.5 pe-1",
        // Pointer replies ease in; keyboard ones appear at once.
        source !== "keyboard" &&
          "ease-chatcn-out transition-[opacity,translate] duration-150 starting:translate-y-1 starting:opacity-0 motion-reduce:starting:translate-y-0",
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className="text-chatcn-fg-subtle flex h-6 shrink-0 items-center">
        <ReplyIcon className="size-3.5 rtl:-scale-x-100" />
      </span>
      <p
        ref={textRef}
        id={textId}
        className={cn(
          "chatcn-text-13 text-chatcn-fg-muted min-w-0 flex-1 py-0.5 break-words whitespace-pre-line",
          expanded ? "chatcn-scroll max-h-40 overflow-y-auto pe-1" : clamp,
        )}
      >
        {text}
      </p>
      <span className="flex shrink-0 items-center">
        {overflows || expanded ? (
          <Button
            size="icon-xs"
            aria-label={expanded ? "Show less of the quote" : "Show the whole quote"}
            aria-expanded={expanded}
            aria-controls={textId}
            onClick={() => setExpanded(!expanded)}
            className="text-chatcn-fg-subtle hover:text-chatcn-fg relative pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 pointer-coarse:after:content-['']"
          >
            <ChevronDownIcon
              className={cn(
                "ease-chatcn-out transition-transform duration-150",
                expanded && "rotate-180",
              )}
            />
          </Button>
        ) : null}
        {onRemove ? (
          <Button
            size="icon-xs"
            aria-label="Remove quote"
            onClick={onRemove}
            className="text-chatcn-fg-subtle hover:text-chatcn-fg relative pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 pointer-coarse:after:content-['']"
          >
            <XIcon />
          </Button>
        ) : null}
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * QuoteReplyBlock
 * -----------------------------------------------------------------------------------------------*/

interface QuoteReplyBlockProps extends Omit<React.ComponentProps<"div">, "children" | "onSelect"> {
  quote: ChatcnQuote | string
  /** Makes the block a button that jumps to the quoted message. */
  onSelect?: (quote: ChatcnQuote | string) => void
  /** Lines shown. The full text stays readable to screen readers. Default 2. */
  lines?: 1 | 2 | 3
}

/**
 * The quote on a sent message: one quiet line or two above the text, in the next gray step down,
 * aligned with the message (end for user bubbles). Pass `onSelect` to jump to the source.
 */
function QuoteReplyBlock({
  quote,
  onSelect,
  lines = 2,
  className,
  ...props
}: QuoteReplyBlockProps) {
  const text = typeof quote === "string" ? quote : quote.text
  const clamp = lines === 1 ? "line-clamp-1" : lines === 3 ? "line-clamp-3" : "line-clamp-2"
  const body = (
    <>
      <span aria-hidden="true" className="flex h-5 shrink-0 items-center">
        <ReplyIcon className="size-3.5 rtl:-scale-x-100" />
      </span>
      <span className="sr-only">Replying to: </span>
      <span className={cn("min-w-0 text-start break-words whitespace-pre-line", clamp)}>
        {text}
      </span>
    </>
  )
  const base = cn(
    "chatcn-text-13 text-chatcn-fg-subtle flex max-w-[80%] min-w-0 items-start gap-1.5",
    className,
  )

  if (onSelect)
    return (
      <div data-slot="quote-reply-block" className={base} {...props}>
        <button
          type="button"
          onClick={() => onSelect(quote)}
          aria-label={`Jump to quoted message: ${text}`}
          className={cn(
            "chatcn-focus rounded-chatcn-xs flex min-w-0 items-start gap-1.5 text-start",
            "hover:text-chatcn-fg-muted transition-colors duration-150",
          )}
        >
          {body}
        </button>
      </div>
    )

  return (
    <div data-slot="quote-reply-block" className={base} {...props}>
      {body}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Namespace
 * -----------------------------------------------------------------------------------------------*/

/** The three pieces under one name: `QuoteReply.Trigger`, `QuoteReply.Chip`, `QuoteReply.Block`. */
const QuoteReply = {
  Trigger: QuoteReplyTrigger,
  Chip: QuoteReplyChip,
  Block: QuoteReplyBlock,
}

export type { ChatcnQuote, QuoteReplyBlockProps, QuoteReplyChipProps, QuoteReplyTriggerProps }
export { createQuote, QuoteReply, QuoteReplyBlock, QuoteReplyChip, QuoteReplyTrigger, withQuote }
