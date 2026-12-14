"use client"

import * as React from "react"
import { Message, MessageAvatar, MessageContent } from "@/components/ui/chatcn/message"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type SkeletonRole = "user" | "assistant"

interface MessageSkeletonShape {
  from: SkeletonRole
  /** Lines of text in the message that will replace it. Wins over `chars`. */
  lines?: number
  /**
   * Length of the message text, in characters. The skeleton measures its column and the prose
   * font and works out the lines (and a short bubble's width) at the current width, so the shape
   * still matches on a phone.
   */
  chars?: number
}

interface MessageSkeletonProps extends Omit<React.ComponentProps<"div">, "children"> {
  /**
   * The exact shape of the thread when you know it (from cached metadata): one entry per
   * message with its role and its line count or text length. Overrides `count` and `startWith`,
   * so the swap to the real messages moves next to nothing.
   */
  items?: MessageSkeletonShape[]
  /** How many messages to sketch. Default 4. */
  count?: number
  /** Who wrote the first one. Turns alternate from there. Default `user`. */
  startWith?: SkeletonRole
  /** Reserve the avatar gutter, matching messages that show avatars. */
  avatar?: boolean
  /** Match `Message` layout: `auto` (bubble and flat) or the dense `compact` log. */
  layout?: "auto" | "compact"
  /** Changes the line lengths. Use a different seed per page so threads do not look stamped. */
  seed?: number
  /** Slow opacity pulse while loading. Off under reduced motion. Default true. */
  pulse?: boolean
  /**
   * Wait before showing, in ms, so fast loads never flash a skeleton. The space is reserved from
   * the first frame, so nothing moves when it appears. Default 200.
   */
  delay?: number
  /** Announced to screen readers. Default "Loading earlier messages". */
  label?: string
}

interface MessageSkeletonItemProps extends Omit<React.ComponentProps<"div">, "children"> {
  from: SkeletonRole
  /** Lines of text. Defaults to 1 for users and 3 for assistants. */
  lines?: number
  avatar?: boolean
  layout?: "auto" | "compact"
  /** Varies the line lengths. */
  seed?: number
  /** Bubble width for a user message, as a CSS length. Defaults to a varied share of the row. */
  width?: string
}

/* -------------------------------------------------------------------------------------------------
 * Shapes
 *
 * The skeleton renders through the real `Message` and `MessageContent`, so bubble padding, the
 * 68ch measure, the avatar gutter and the 24 px prose line all come from the same classes as the
 * content that replaces it. Swapping in history causes no layout shift.
 * -----------------------------------------------------------------------------------------------*/

/** Deterministic 0..1 values, so server and client draw the same lengths. */
function random(seed: number) {
  let s = (seed * 9301 + 49297) % 233280
  return () => {
    s = (s * 9301 + 49297) % 233280
    return s / 233280
  }
}

const css = `
@keyframes chatcn-skeleton-in { from { opacity: 0 } to { opacity: 1 } }
@keyframes chatcn-skeleton-pulse { from { opacity: 1 } to { opacity: 0.6 } }
`

function MessageSkeletonItem({
  from,
  lines,
  avatar = false,
  layout = "auto",
  seed = 1,
  width: widthProp,
  className,
  ...props
}: MessageSkeletonItemProps) {
  const rand = random(seed)
  const compact = layout === "compact"
  const row = compact ? "h-5" : "h-6"
  const count = Math.max(1, lines ?? (from === "user" ? 1 : 3))

  if (from === "user") {
    // A bubble is a filled shape already: its width says "short question", lines set its height.
    const width = widthProp ?? `${(count > 1 ? 58 + rand() * 20 : 26 + rand() * 30).toFixed(1)}%`
    return (
      <Message
        from="user"
        layout={compact ? "compact" : "auto"}
        animate={false}
        announce={false}
        data-skeleton=""
        className={className}
        {...props}
      >
        {avatar ? (
          <MessageAvatar aria-hidden="true">
            <span />
          </MessageAvatar>
        ) : null}
        <MessageContent aria-hidden="true" style={{ width }}>
          {Array.from({ length: count }, (_, i) => (
            <span key={i} className={cn("block", row)} />
          ))}
        </MessageContent>
      </Message>
    )
  }

  const widths = Array.from({ length: count }, (_, i) =>
    i === count - 1 && count > 1 ? 34 + rand() * 36 : 82 + rand() * 18,
  )
  return (
    <Message
      from="assistant"
      layout={compact ? "compact" : "auto"}
      animate={false}
      announce={false}
      data-skeleton=""
      className={className}
      {...props}
    >
      {avatar ? (
        <MessageAvatar aria-hidden="true">
          <span />
        </MessageAvatar>
      ) : null}
      <MessageContent aria-hidden="true">
        {widths.map((w, i) => (
          <span key={i} className={cn("flex items-center", row)}>
            <span
              style={{ width: `${w.toFixed(1)}%` }}
              className={cn("bg-chatcn-fill block rounded-full", compact ? "h-2" : "h-2.5")}
            />
          </span>
        ))}
      </MessageContent>
    </Message>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Fitting a known text length to the current width
 * -----------------------------------------------------------------------------------------------*/

interface TextMetrics {
  /** Width of the skeleton column, in px. */
  width: number
  /** Average width of one character of prose, in px. */
  char: number
  /** Width of "0" in the prose font, for the 68ch measure. */
  ch: number
}

const SAMPLE = "Moved the cleanup job to 03:30 so it no longer overlaps the backup."

/**
 * Measures the column and the prose font once, and again when the column resizes. Off (and
 * free) unless an item gives `chars`. Server render and first paint fall back to line counts.
 */
function useTextMetrics(enabled: boolean) {
  const ref = React.useRef<HTMLDivElement>(null)
  const probeRef = React.useRef<HTMLSpanElement>(null)
  const [metrics, setMetrics] = React.useState<TextMetrics | null>(null)
  React.useLayoutEffect(() => {
    const root = ref.current
    const probe = probeRef.current
    if (!enabled || !root || !probe) return
    const measure = () => {
      const zero = probe.firstElementChild as HTMLElement | null
      const sample = probe.lastElementChild as HTMLElement | null
      if (!zero || !sample) return
      const next = {
        width: root.clientWidth,
        char: sample.getBoundingClientRect().width / SAMPLE.length,
        ch: zero.getBoundingClientRect().width / 10,
      }
      setMetrics((prev) =>
        prev && prev.width === next.width && prev.char === next.char ? prev : next,
      )
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(root)
    return () => ro.disconnect()
  }, [enabled])
  const probe = enabled ? (
    <span
      ref={probeRef}
      aria-hidden="true"
      className="chatcn-text-15 invisible absolute start-0 top-0 flex whitespace-pre"
    >
      <span>0000000000</span>
      <span>{SAMPLE}</span>
    </span>
  ) : null
  return { ref, probe, metrics }
}

// Lines rarely fill to the edge: words that do not fit wrap early.
const WRAP_SLACK = 1.08

function fit(
  item: MessageSkeletonShape,
  metrics: TextMetrics | null,
  { avatar, compact }: { avatar: boolean; compact: boolean },
): { lines: number; width?: string } {
  const fallback = item.from === "user" ? 1 : 3
  if (item.lines !== undefined || item.chars === undefined || !metrics)
    return { lines: item.lines ?? fallback }
  // Compact prose is 14 px against the 15 px probe.
  const scale = compact ? 14 / 15 : 1
  const char = metrics.char * scale
  const row = metrics.width - (avatar ? 36 : 0)
  const text = item.chars * char
  if (item.from === "user") {
    if (compact) {
      const inner = row - 24
      return { lines: Math.max(1, Math.ceil((text * WRAP_SLACK) / inner)) }
    }
    // Bubbles: 80% of the row at most, 16 px of padding a side.
    const inner = row * 0.8 - 32
    if (text <= inner) return { lines: 1, width: `${Math.ceil(text + 32)}px` }
    return { lines: Math.ceil((text * WRAP_SLACK) / inner), width: "80%" }
  }
  const measure = Math.min(row, 68 * metrics.ch * scale)
  return { lines: Math.max(1, Math.ceil((text * WRAP_SLACK) / measure)) }
}

/* -------------------------------------------------------------------------------------------------
 * MessageSkeleton
 * -----------------------------------------------------------------------------------------------*/

/**
 * Placeholder for thread history while it loads: alternating user bubbles and assistant
 * paragraphs with varied line lengths. No shimmer (that is reserved for Thinking): a slow
 * 2 s opacity pulse that stops under reduced motion. Put it where the messages will render,
 * with the same gap, for example inside `ConversationContent`.
 */
function MessageSkeleton({
  items: shape,
  count = 4,
  startWith = "user",
  avatar = false,
  layout = "auto",
  seed = 7,
  pulse = true,
  delay = 200,
  label = "Loading earlier messages",
  className,
  style,
  ...props
}: MessageSkeletonProps) {
  const rand = random(seed)
  const other: SkeletonRole = startWith === "user" ? "assistant" : "user"
  const measured = useTextMetrics(Boolean(shape?.some((item) => item.chars !== undefined)))
  const items = shape
    ? shape.map((item, i) => ({
        from: item.from,
        ...fit(item, measured.metrics, { avatar, compact: layout === "compact" }),
        seed: seed * 31 + i * 7,
      }))
    : Array.from({ length: Math.max(0, count) }, (_, i) => {
        const from = i % 2 === 0 ? startWith : other
        const r = rand()
        // Mostly one-line questions; answers run 2 to 5 lines.
        const lines = from === "user" ? (r > 0.75 ? 2 : 1) : 2 + Math.floor(r * 4)
        return { from, lines, width: undefined as string | undefined, seed: seed * 31 + i * 7 }
      })

  return (
    <div
      ref={measured.ref}
      role="status"
      aria-live="polite"
      data-slot="message-skeleton"
      data-pulse={pulse ? "" : undefined}
      style={
        {
          animation:
            delay > 0
              ? `chatcn-skeleton-in 150ms var(--chatcn-ease-out) ${delay}ms backwards`
              : undefined,
          ...style,
        } as React.CSSProperties
      }
      className={cn(
        "relative flex w-full min-w-0 flex-col",
        layout === "compact" ? "gap-4" : "gap-6",
        className,
      )}
      {...props}
    >
      <style href="chatcn-message-skeleton" precedence="default">
        {css}
      </style>
      <span className="sr-only">{label}</span>
      {measured.probe}
      {items.map((item, i) => (
        <MessageSkeletonItem
          key={i}
          from={item.from}
          lines={item.lines}
          width={item.width}
          avatar={avatar}
          layout={layout}
          seed={item.seed}
          className={cn(
            pulse &&
              "motion-safe:animate-[chatcn-skeleton-pulse_2s_var(--chatcn-ease-in-out)_infinite_alternate]",
          )}
        />
      ))}
    </div>
  )
}

export type { MessageSkeletonItemProps, MessageSkeletonProps, MessageSkeletonShape }
export { MessageSkeleton, MessageSkeletonItem }
