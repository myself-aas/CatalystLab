"use client"

import * as React from "react"
import { Markdown } from "@/components/ui/chatcn/markdown"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { ArrowUpIcon, CircleAlertIcon, RotateCcwIcon, SquareIcon } from "@/lib/chatcn-icons"
import type { ChatcnMessage, ChatcnTextPart } from "@/lib/chatcn-types"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

/** Request status, identical to AI SDK `useChat().status`. */
type ReceiptChatStatus = "ready" | "submitted" | "streaming" | "error"

/** Controlled when `value` is defined, otherwise local state seeded from `defaultValue`. */
function useControllable<T>(
  value: T | undefined,
  defaultValue: T,
  onChange?: (next: T) => void,
): [T, (next: T) => void] {
  const [inner, setInner] = React.useState(defaultValue)
  const current = value === undefined ? inner : value
  const set = React.useCallback(
    (next: T) => {
      if (value === undefined) setInner(next)
      onChange?.(next)
    },
    [value, onChange],
  )
  return [current, set]
}

const REDUCED = "(prefers-reduced-motion: reduce)"

function subscribeReduced(callback: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {}
  const query = window.matchMedia(REDUCED)
  query.addEventListener("change", callback)
  return () => query.removeEventListener("change", callback)
}

/** True when the reader asked for less motion. False on the server. */
function useReducedMotion() {
  return React.useSyncExternalStore(
    subscribeReduced,
    () => (typeof window !== "undefined" && window.matchMedia?.(REDUCED).matches) || false,
    () => false,
  )
}

/** The prose of a message, without reasoning or tool calls. */
function messageText(message: ChatcnMessage | undefined) {
  if (!message) return ""
  return message.parts
    .filter((p): p is ChatcnTextPart => p.type === "text")
    .map((p) => p.text)
    .join("\n\n")
    .trim()
}

/** The newest message from `role`, if any. */
function lastOf(messages: ChatcnMessage[], role: ChatcnMessage["role"]) {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === role) return messages[i]
  }
  return undefined
}

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/** Read from `message.metadata` to print the receipt footer. Every field is optional. */
interface ReceiptMetadata {
  model?: string
  tokens?: number
  durationMs?: number
  /** ISO string or epoch ms. Without it the receipt prints the time it first appeared. */
  createdAt?: string | number
  /** Set by your stop handler: the receipt prints that it stopped early. */
  stopped?: boolean
}

interface ReceiptChatLabels {
  log: string
  input: string
  placeholder: string
  send: string
  stop: string
  thinking: string
  printing: string
  empty: string
  retry: string
  number: (n: number) => string
  model: string
  tokens: string
  time: string
  stopped: string
}

const defaultLabels: ReceiptChatLabels = {
  log: "Conversation",
  input: "Message",
  placeholder: "Ask anything…",
  send: "Send message",
  stop: "Stop printing",
  thinking: "Thinking",
  printing: "Printing",
  empty: "Ask anything. The answer prints here.",
  retry: "Retry response",
  number: (n) => `No. ${String(n).padStart(4, "0")}`,
  model: "Model",
  tokens: "Tokens",
  time: "Time",
  stopped: "Stopped early",
}

/** How the paper moves out of the slot. */
type ReceiptFeed = "stepper" | "smooth"

interface ReceiptChatProps extends Omit<React.ComponentProps<"div">, "children" | "title"> {
  messages: ChatcnMessage[]
  status?: ReceiptChatStatus
  /** Shown above the composer with a retry. Say how to fix it. */
  error?: React.ReactNode
  onSend?: (text: string) => void
  onStop?: () => void
  onRetry?: () => void
  /** Printed at the head of every receipt: the assistant or the shop. */
  title?: React.ReactNode
  /** `stepper` feeds in small mechanical steps like a thermal printer. Default `stepper`. */
  feed?: ReceiptFeed
  /** A barcode drawn from the message id at the foot of each receipt. Default true. */
  barcode?: boolean
  /** Extra lines at the foot of a finished receipt, under the totals. */
  renderFooter?: (message: ChatcnMessage) => React.ReactNode
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  disabled?: boolean
  autoFocus?: boolean
  /** BCP 47 locale for the printed time. Default the reader's. */
  locale?: string
  labels?: Partial<ReceiptChatLabels>
}

/* -------------------------------------------------------------------------------------------------
 * Paper
 * -----------------------------------------------------------------------------------------------*/

/** Blank paper fed out after the last line, before the cut. */
const TAIL = 28
/** Room between the line being printed and the slot. */
const HEAD_GAP = 10
/** Teeth of the torn edge, in px wide. Half of it tall. */
const TOOTH = 8

const toothTop = `conic-gradient(from 135deg at top, transparent, black 1deg 89deg, transparent 90deg) top / ${TOOTH}px 51% repeat-x`
const toothBottom = `conic-gradient(from -45deg at bottom, transparent, black 1deg 89deg, transparent 90deg) bottom / ${TOOTH}px 51% repeat-x`
const flatBottom = "linear-gradient(black, black) bottom / 100% 51% no-repeat"

/** A small, fixed lean for each torn receipt, so a stack reads as paper, not cards. */
const TILTS = [-0.7, 0.45, -0.35, 0.8, -0.5]

const paperCss = `
[data-slot=receipt-paper-shadow] {
  filter: drop-shadow(0 0 0.5px var(--chatcn-border-strong)) drop-shadow(0 1px 1.5px color-mix(in oklch, var(--chatcn-gray-1000) 9%, transparent));
}
.dark [data-slot=receipt-paper-shadow] {
  filter: drop-shadow(0 0 0.5px var(--chatcn-border-strong));
}
@media (forced-colors: active) {
  [data-slot=receipt-paper] { border: 1px solid CanvasText; mask: none !important; }
}
`

/* -------------------------------------------------------------------------------------------------
 * Receipt
 * -----------------------------------------------------------------------------------------------*/

type ReceiptPhase = "printing" | "cutting" | "torn"

const markdownComponents: React.ComponentProps<typeof Markdown>["components"] = {
  // Headings keep their level for assistive tech and print like a receipt: centered, never large.
  h1: ({ children }) => <h1 className="my-3 text-center font-medium">{children}</h1>,
  h2: ({ children }) => <h2 className="my-3 text-center font-medium">{children}</h2>,
  h3: ({ children }) => <h3 className="my-2 font-medium">{children}</h3>,
  hr: () => <Rule />,
  table: ({ children }) => (
    <table className="my-3 w-full border-collapse tabular-nums">{children}</table>
  ),
  thead: ({ children }) => (
    <thead className="text-chatcn-fg-subtle border-chatcn-border-strong border-b border-dashed">
      {children}
    </thead>
  ),
  tbody: ({ children }) => <tbody>{children}</tbody>,
  // A row with bold text is a total: it gets its own rule above.
  tr: ({ children }) => (
    <tr className="has-[strong]:border-chatcn-border-strong has-[strong]:border-t has-[strong]:border-dashed">
      {children}
    </tr>
  ),
  th: ({ children }) => (
    <th className="py-1 text-start font-normal not-first:ps-3 last:text-end">{children}</th>
  ),
  td: ({ children }) => (
    <td className="py-0.5 align-top not-first:ps-3 not-first:whitespace-nowrap last:text-end">
      {children}
    </td>
  ),
}

function Rule() {
  return (
    <div aria-hidden="true" className="border-chatcn-border-strong my-3 border-t border-dashed" />
  )
}

/** A deterministic barcode from a string: the same message always prints the same bars. */
function Barcode({ seed }: { seed: string }) {
  const bars = React.useMemo(() => {
    let h = 2166136261
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
    const next = () => {
      h ^= h << 13
      h ^= h >>> 17
      h ^= h << 5
      return (h >>> 0) / 4294967296
    }
    const out: { x: number; w: number }[] = []
    let x = 0
    // Guard bars at both ends, like a real code.
    for (const w of [1, 1]) {
      out.push({ x, w })
      x += w + 1
    }
    while (x < 150) {
      const w = 1 + Math.floor(next() * 3)
      out.push({ x, w })
      x += w + 1 + Math.floor(next() * 2)
    }
    for (const w of [1, 1]) {
      out.push({ x, w })
      x += w + 1
    }
    return { out, width: x - 1 }
  }, [seed])
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${bars.width} 28`}
      preserveAspectRatio="none"
      className="text-chatcn-fg mx-auto mt-4 h-7 w-[min(100%,10rem)]"
    >
      {bars.out.map((b) => (
        <rect key={b.x} x={b.x} width={b.w} height={28} fill="currentColor" />
      ))}
    </svg>
  )
}

function formatTime(at: number, locale?: string) {
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(at)
}

function formatSeconds(ms: number, locale?: string) {
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(ms / 1000)} s`
}

/**
 * A printer prints whole lines. While streaming, a table row that has not fully arrived is held
 * back, and so is a header row until its divider arrives, so raw pipes never print.
 */
function printable(text: string, live: boolean) {
  if (!live) return text
  const lines = text.split("\n")
  const isRow = (line: string) => line.trimStart().startsWith("|")
  // The line still arriving: a row prints only once its newline lands.
  if (isRow(lines[lines.length - 1] ?? "")) lines.pop()
  // A table prints from its first body row: header and divider alone wait.
  while (lines.length > 0 && (lines[lines.length - 1] ?? "").trim() === "") lines.pop()
  let block = 0
  while (block < lines.length && isRow(lines[lines.length - 1 - block] ?? "")) block++
  if (block > 0 && block < 3) lines.length -= block
  return lines.join("\n").trimEnd()
}

interface ReceiptProps {
  message: ChatcnMessage
  index: number
  live: boolean
  title?: React.ReactNode
  barcode: boolean
  renderFooter?: (message: ChatcnMessage) => React.ReactNode
  reduced: boolean
  locale?: string
  labels: ReceiptChatLabels
}

function Receipt({
  message,
  index,
  live,
  title,
  barcode,
  renderFooter,
  reduced,
  locale,
  labels,
}: ReceiptProps) {
  const meta = (message.metadata ?? {}) as ReceiptMetadata
  const [phase, setPhase] = React.useState<ReceiptPhase>(live ? "printing" : "torn")
  // The print time is read after mount so server and client render the same first frame.
  const [printedAt, setPrintedAt] = React.useState<number>()

  React.useEffect(() => {
    const at = meta.createdAt === undefined ? Date.now() : new Date(meta.createdAt).getTime()
    setPrintedAt(at)
    // Once per receipt: the time it printed never changes.
  }, [])

  React.useEffect(() => {
    if (live) {
      setPhase("printing")
      return
    }
    setPhase((p) => (p === "printing" ? "cutting" : p))
  }, [live])

  React.useEffect(() => {
    if (phase !== "cutting") return
    // The tail feeds out first, then the paper is cut and lifts off the slot.
    const t = setTimeout(() => setPhase("torn"), reduced ? 0 : 240)
    return () => clearTimeout(t)
  }, [phase, reduced])

  const text = printable(messageText(message), live)
  const printing = phase === "printing"
  const torn = phase === "torn"
  const tilt = TILTS[index % TILTS.length] ?? 0
  const footerRows: [string, string][] = []
  if (meta.model) footerRows.push([labels.model, meta.model])
  if (meta.tokens !== undefined)
    footerRows.push([labels.tokens, new Intl.NumberFormat(locale).format(meta.tokens)])
  if (meta.durationMs !== undefined)
    footerRows.push([labels.time, formatSeconds(meta.durationMs, locale)])
  const extra = !printing ? renderFooter?.(message) : null

  return (
    <article
      data-slot="receipt"
      data-state={phase}
      aria-label={labels.number(index + 1)}
      className="mx-auto w-(--chatcn-receipt-width) origin-bottom"
      style={{
        // While printing the blank tail is still inside the printer.
        marginBottom: printing ? -TAIL : 0,
        transform: reduced
          ? undefined
          : torn
            ? `translateY(-10px) rotate(${tilt}deg)`
            : "perspective(720px) rotateX(5deg)",
        transition: reduced ? undefined : "transform 300ms cubic-bezier(0.23, 1, 0.32, 1)",
      }}
    >
      <div data-slot="receipt-paper-shadow">
        <div
          data-slot="receipt-paper"
          className="bg-chatcn-surface text-chatcn-fg relative px-5 pt-6 font-mono"
          style={{
            paddingBottom: printing ? TAIL + HEAD_GAP : TAIL,
            mask: `${toothTop}, ${torn ? toothBottom : flatBottom}`,
            WebkitMask: `${toothTop}, ${torn ? toothBottom : flatBottom}`,
          }}
        >
          {/* The leading edge curls back a little while it hangs off the printer. */}
          {!reduced ? (
            <div
              aria-hidden="true"
              className={cn(
                // design-lint-ignore-next-line shade on the curling paper edge, not a surface fill
                "from-chatcn-fg/6 pointer-events-none absolute inset-x-0 top-0 h-10 bg-linear-to-b to-transparent transition-opacity duration-300",
                torn && "opacity-0",
              )}
            />
          ) : null}
          <header className="chatcn-text-12 text-center">
            {title ? <p className="text-chatcn-fg font-medium">{title}</p> : null}
            <p className="text-chatcn-fg-subtle mt-0.5 tabular-nums">
              {labels.number(index + 1)}
              {printedAt !== undefined ? ` · ${formatTime(printedAt, locale)}` : null}
            </p>
          </header>
          <Rule />
          <Markdown
            streaming={live}
            components={markdownComponents}
            className={cn(
              "[&>[data-slot=markdown-content]]:text-[0.8125rem] [&>[data-slot=markdown-content]]:leading-5 [&>[data-slot=markdown-content]]:tracking-normal",
              "[&_li]:my-0.5 [&_ol]:my-2 [&_ol]:ps-5 [&_p]:my-2 [&_ul]:my-2 [&_ul]:ps-5",
            )}
          >
            {text}
          </Markdown>
          {!printing ? (
            <footer className="chatcn-text-12">
              {footerRows.length > 0 || meta.stopped ? <Rule /> : null}
              {meta.stopped ? <p className="text-chatcn-fg font-medium">{labels.stopped}</p> : null}
              {footerRows.length > 0 ? (
                <dl className="text-chatcn-fg-muted grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 tabular-nums">
                  {footerRows.map(([k, v]) => (
                    <React.Fragment key={k}>
                      <dt>{k}</dt>
                      <dd className="truncate text-end">{v}</dd>
                    </React.Fragment>
                  ))}
                </dl>
              ) : null}
              {extra}
              {barcode ? <Barcode seed={message.id} /> : null}
            </footer>
          ) : null}
        </div>
      </div>
    </article>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ReceiptChat
 * -----------------------------------------------------------------------------------------------*/

/**
 * Chat as a receipt printer: each answer prints out of a slot above the composer, the paper
 * feeding up line by line as the text streams, then it is cut and settles into the thread with a
 * torn edge. Tables print as receipt lines, a bold row is a total, and the foot carries the model,
 * tokens and time from `message.metadata`.
 */
function ReceiptChat({
  messages,
  status = "ready",
  error,
  onSend,
  onStop,
  onRetry,
  title,
  feed = "stepper",
  barcode = true,
  renderFooter,
  value,
  defaultValue = "",
  onValueChange,
  disabled = false,
  autoFocus,
  locale,
  labels: labelsProp,
  className,
  style,
  ...props
}: ReceiptChatProps) {
  const labels = React.useMemo(() => ({ ...defaultLabels, ...labelsProp }), [labelsProp])
  const [draft, setDraft] = useControllable(value, defaultValue, onValueChange)
  const reduced = useReducedMotion()
  const running = status === "submitted" || status === "streaming"
  const last = messages[messages.length - 1]
  const liveId = status === "streaming" && last?.role === "assistant" ? last.id : undefined

  const logRef = React.useRef<HTMLDivElement>(null)
  const inputRef = React.useRef<HTMLTextAreaElement>(null)
  React.useEffect(() => {
    if (autoFocus) inputRef.current?.focus()
  }, [autoFocus])
  const contentRef = React.useRef<HTMLDivElement>(null)
  const pinned = React.useRef(true)
  const motion = React.useRef({ reduced, feed, live: false })
  motion.current = { reduced, feed, live: liveId !== undefined }

  // The feed: whenever the thread grows while pinned to the slot, it jumps to the bottom and the
  // content is pushed back down by the growth, then eased up to rest. Additive animations stack,
  // so a fast stream reads as one continuous feed instead of restarting on every line.
  React.useLayoutEffect(() => {
    const log = logRef.current
    const content = contentRef.current
    if (!log || !content || typeof ResizeObserver === "undefined") return
    let height = content.offsetHeight
    // Measured from layout, never scrollHeight: the feed animation itself overflows the log for a
    // moment, which would read as the reader having scrolled up.
    const bottom = () => content.offsetTop + content.offsetHeight - log.clientHeight
    const onScroll = () => {
      pinned.current = bottom() - log.scrollTop < 24
    }
    const observer = new ResizeObserver(() => {
      const next = content.offsetHeight
      const delta = next - height
      height = next
      if (!pinned.current) return
      log.scrollTop = bottom()
      const m = motion.current
      if (m.reduced || delta <= 0 || delta > log.clientHeight || !content.animate) return
      const stepper = m.feed === "stepper" && m.live
      content.animate(
        [{ transform: `translateY(${delta}px)` }, { transform: "translateY(0)" }],
        stepper
          ? {
              duration: Math.min(70 + delta * 3, 240),
              // One motor step for every 5 px of paper.
              easing: `steps(${Math.max(2, Math.round(delta / 5))}, end)`,
              composite: "add",
            }
          : { duration: 260, easing: "cubic-bezier(0.23, 1, 0.32, 1)", composite: "add" },
      )
    })
    log.addEventListener("scroll", onScroll, { passive: true })
    observer.observe(content)
    return () => {
      log.removeEventListener("scroll", onScroll)
      observer.disconnect()
    }
  }, [])

  // Sending always returns to the slot.
  const lastUserId = lastOf(messages, "user")?.id
  React.useEffect(() => {
    if (lastUserId) pinned.current = true
  }, [lastUserId])

  // Each receipt's Markdown announces its answer once, when it finishes printing.

  // Nothing for the first 300 ms, then Thinking.
  const [showThinking, setShowThinking] = React.useState(false)
  React.useEffect(() => {
    if (status !== "submitted") {
      setShowThinking(false)
      return
    }
    const t = setTimeout(() => setShowThinking(true), 300)
    return () => clearTimeout(t)
  }, [status])

  const submit = () => {
    const text = draft.trim()
    if (!text || disabled || running) return
    onSend?.(text)
    setDraft("")
  }

  let assistantIndex = -1

  return (
    <div
      data-slot="receipt-chat"
      data-status={status}
      className={cn(
        "bg-chatcn-gray-100 dark:bg-chatcn-bg text-chatcn-fg flex h-full min-h-0 flex-col",
        className,
      )}
      style={
        {
          "--chatcn-receipt-width": "min(17.5rem, 100% - 2.5rem)",
          ...style,
        } as React.CSSProperties
      }
      {...props}
    >
      <style href="chatcn-receipt-paper" precedence="default">
        {paperCss}
      </style>
      <div className="relative min-h-0 flex-1">
        <div
          ref={logRef}
          role="log"
          aria-label={labels.log}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be focusable
          tabIndex={0}
          className="focus-visible:outline-chatcn-accent absolute inset-0 [scrollbar-width:none] overflow-x-hidden overflow-y-auto overscroll-contain outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid [&::-webkit-scrollbar]:hidden"
          style={{
            maskImage: "linear-gradient(to bottom, transparent, black 2rem)",
            WebkitMaskImage: "linear-gradient(to bottom, transparent, black 2rem)",
          }}
        >
          <div ref={contentRef} className="flex min-h-full flex-col justify-end gap-6 px-4 pt-10">
            {messages.length === 0 ? (
              <div className="flex flex-col items-center gap-4">
                <p className="chatcn-text-13 text-chatcn-fg-subtle px-6 text-center text-balance">
                  {labels.empty}
                </p>
                {/* The end of the roll, waiting in the slot. */}
                <div data-slot="receipt-paper-shadow" className="w-(--chatcn-receipt-width)">
                  <div
                    aria-hidden="true"
                    className="bg-chatcn-surface h-6"
                    style={{
                      mask: `${toothTop}, ${flatBottom}`,
                      WebkitMask: `${toothTop}, ${flatBottom}`,
                    }}
                  />
                </div>
              </div>
            ) : null}
            {messages.map((m) => {
              if (m.role === "assistant") {
                assistantIndex++
                return (
                  <Receipt
                    key={m.id}
                    message={m}
                    index={assistantIndex}
                    live={m.id === liveId}
                    title={title}
                    barcode={barcode}
                    renderFooter={renderFooter}
                    reduced={reduced}
                    locale={locale}
                    labels={labels}
                  />
                )
              }
              if (m.role !== "user") return null
              return (
                <div key={m.id} className="flex justify-end pb-6 last:pb-8">
                  <p className="bg-chatcn-surface dark:bg-chatcn-gray-300 rounded-chatcn-xl chatcn-text-14 shadow-chatcn-xs max-w-[80%] px-3.5 py-2 text-pretty whitespace-pre-wrap dark:shadow-none">
                    {messageText(m)}
                  </p>
                </div>
              )
            })}
          </div>
        </div>
        {/* The printer: a slot the paper comes out of, over the clip line of the thread. */}
        <div
          aria-hidden="true"
          data-slot="receipt-slot"
          className="bg-chatcn-gray-400 dark:bg-chatcn-gray-300 pointer-events-none absolute start-1/2 bottom-0 z-10 flex h-3 w-[calc(var(--chatcn-receipt-width)+1.5rem)] translate-y-1/2 items-center rounded-full px-2.5 ltr:-translate-x-1/2 rtl:translate-x-1/2"
        >
          <div className="bg-chatcn-fg/80 dark:bg-chatcn-bg h-[3px] w-full rounded-full" />
        </div>
      </div>

      <div className="flex min-h-9 items-end justify-center px-4 pt-3">
        {status === "error" ? (
          <div
            role="alert"
            className="chatcn-text-13 text-chatcn-fg-muted flex min-w-0 items-center gap-2"
          >
            <CircleAlertIcon className="text-chatcn-red size-4 shrink-0" />
            <span className="min-w-0 text-pretty">{error}</span>
            {onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                className="text-chatcn-fg hover:bg-chatcn-fill-hover rounded-chatcn-md focus-visible:ring-chatcn-accent inline-flex h-7 shrink-0 items-center gap-1.5 px-2 font-medium outline-none focus-visible:ring-2"
              >
                <RotateCcwIcon className="size-3.5" />
                {labels.retry}
              </button>
            ) : null}
          </div>
        ) : (
          <p className="chatcn-text-12 text-chatcn-fg-subtle h-5 tabular-nums">
            {status === "submitted" && showThinking ? (
              <ShimmerText>{labels.thinking}</ShimmerText>
            ) : status === "streaming" ? (
              labels.printing
            ) : null}
          </p>
        )}
      </div>

      <form
        className="px-3 pt-2 pb-3"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="bg-chatcn-surface dark:bg-chatcn-gray-200 shadow-chatcn-border focus-within:shadow-chatcn-sm flex items-end gap-2 rounded-[1.375rem] p-1.5 ps-4">
          <textarea
            aria-label={labels.input}
            rows={1}
            value={draft}
            disabled={disabled}
            ref={inputRef}
            placeholder={labels.placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              } else if (e.key === "Escape" && running) {
                e.preventDefault()
                onStop?.()
              }
            }}
            className="chatcn-text-15 placeholder:text-chatcn-fg-faint [field-sizing:content] max-h-28 min-h-8 flex-1 resize-none bg-transparent py-1.5 outline-none disabled:opacity-50"
          />
          {running && onStop ? (
            <button
              type="button"
              aria-label={labels.stop}
              onClick={onStop}
              className="bg-chatcn-primary text-chatcn-primary-fg hover:bg-chatcn-primary-hover focus-visible:ring-chatcn-accent grid size-8 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.97] motion-safe:transition-transform"
            >
              <SquareIcon className="size-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              aria-label={labels.send}
              disabled={disabled || running || draft.trim().length === 0}
              className="bg-chatcn-primary text-chatcn-primary-fg hover:bg-chatcn-primary-hover focus-visible:ring-chatcn-accent grid size-8 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.97] disabled:opacity-40 motion-safe:transition-transform"
            >
              <ArrowUpIcon className="size-4" />
            </button>
          )}
        </div>
      </form>
    </div>
  )
}

export type { ReceiptChatLabels, ReceiptChatProps, ReceiptChatStatus, ReceiptFeed, ReceiptMetadata }
export { ReceiptChat }
