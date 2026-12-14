"use client"

import * as React from "react"
import {
  Conversation,
  ConversationContent,
  useConversation,
} from "@/components/ui/chatcn/conversation"
import { ScrollToBottom } from "@/components/ui/chatcn/scroll-to-bottom"
import { StreamingCaret } from "@/components/ui/chatcn/streaming-caret"
import { AudioLinesIcon, KeyboardIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type TranscriptRole = "user" | "assistant" | "system"

interface TranscriptSegment {
  id: string
  role: TranscriptRole
  /** Speaker label override, for example "Noor". */
  speaker?: string
  /** Settled text. */
  text: string
  /** Words the recognizer has not settled yet, appended in a lighter gray. */
  interim?: string
  /** Milliseconds from the start of the session. Shown as m:ss. */
  at?: number
  /** `voice` (spoken, the default) or `text` (typed while in text mode). */
  channel?: "voice" | "text"
  /** Barge-in: the assistant was cut off. `text` is what was spoken before the cut. */
  interrupted?: boolean
  /** The rest of the reply that was never spoken, shown struck after the cut. */
  unspoken?: string
  /** Still being spoken or streamed. Shows the streaming caret. */
  live?: boolean
}

interface TranscriptProps extends Omit<React.ComponentProps<"div">, "children"> {
  segments: TranscriptSegment[]
  /** Label for user segments. Default "You". */
  userLabel?: string
  /** Label for assistant segments. Default "Assistant". */
  assistantLabel?: string
  /** Stick to the bottom while new speech arrives. Any upward scroll releases it. Default true. */
  follow?: boolean
  /** Makes timestamps buttons that seek playback to that moment, in ms. */
  onSeek?: (ms: number) => void
  /** The segment being played back. Highlighted and kept in view. */
  activeId?: string
  /** Default true. */
  showTimestamps?: boolean
  /**
   * `stacked`: speaker and time above the text, for live conversation. `inline`: a time and
   * speaker gutter at the start of every line, dense, for meeting capture and playback.
   */
  layout?: "stacked" | "inline"
  /** Shown while there are no segments. */
  empty?: React.ReactNode
  /** Accessible name of the transcript. Default "Transcript". */
  label?: string
  /** Read finished assistant segments to screen readers, once, never word by word. Default true. */
  announce?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

function formatTime(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, "0")
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`
}

function spokenTime(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  const parts: string[] = []
  if (m) parts.push(`${m} ${m === 1 ? "minute" : "minutes"}`)
  parts.push(`${s} ${s === 1 ? "second" : "seconds"}`)
  return parts.join(" ")
}

interface Group {
  key: string
  role: TranscriptRole
  speaker: string
  segments: TranscriptSegment[]
}

function groupSegments(
  segments: TranscriptSegment[],
  labels: { user: string; assistant: string },
): Group[] {
  const groups: Group[] = []
  for (const segment of segments) {
    const speaker =
      segment.speaker ??
      (segment.role === "user" ? labels.user : segment.role === "assistant" ? labels.assistant : "")
    const last = groups[groups.length - 1]
    if (
      last &&
      segment.role !== "system" &&
      last.role === segment.role &&
      last.speaker === speaker
    ) {
      last.segments.push(segment)
    } else {
      groups.push({ key: segment.id, role: segment.role, speaker, segments: [segment] })
    }
  }
  return groups
}

/* -------------------------------------------------------------------------------------------------
 * Parts
 * -----------------------------------------------------------------------------------------------*/

function Timestamp({
  ms,
  speaker,
  onSeek,
  className,
}: {
  ms: number
  speaker: string
  onSeek?: (ms: number) => void
  className?: string
}) {
  const text = formatTime(ms)
  if (!onSeek) {
    return (
      <time
        dateTime={`PT${Math.floor(ms / 1000)}S`}
        className={cn("chatcn-text-12 text-chatcn-fg-subtle tabular-nums", className)}
      >
        {text}
      </time>
    )
  }
  return (
    <button
      type="button"
      onClick={() => onSeek(ms)}
      // Starts with the time it shows, so voice control can say "0:02".
      aria-label={`${text}, play from ${spokenTime(ms)}${speaker ? `, ${speaker}` : ""}`}
      data-slot="transcript-seek"
      className={cn(
        "chatcn-focus chatcn-text-12 text-chatcn-fg-subtle rounded-chatcn-xs -mx-1 px-1 tabular-nums",
        "hover:bg-chatcn-fill-hover hover:text-chatcn-fg transition-colors duration-150",
        "relative pointer-coarse:after:absolute pointer-coarse:after:-inset-2 pointer-coarse:after:content-['']",
        className,
      )}
    >
      {text}
    </button>
  )
}

/** The text of one segment: settled words, interim words, the cut and the unspoken rest. */
function SegmentText({ segment }: { segment: TranscriptSegment }) {
  const typed = segment.channel === "text"
  return (
    <>
      {typed ? (
        <span className="me-1.5 inline-flex translate-y-[0.12em] align-baseline">
          <KeyboardIcon aria-hidden="true" className="text-chatcn-fg-subtle size-[1em]" />
          <span className="sr-only">Typed: </span>
        </span>
      ) : null}
      {segment.text}
      {segment.interim ? (
        <span data-slot="transcript-interim" className="text-chatcn-fg-subtle">
          {segment.text && !/\s$/.test(segment.text) ? " " : ""}
          {segment.interim}
        </span>
      ) : null}
      {segment.interrupted ? (
        <>
          {/* The cut: a hairline at the exact point the user spoke over the reply. */}
          <span
            aria-hidden="true"
            data-slot="transcript-cut"
            className="bg-chatcn-accent mx-1 inline-block h-[1.05em] w-px translate-y-[0.18em] align-baseline"
          />
          {segment.unspoken ? (
            <span
              data-slot="transcript-unspoken"
              className="text-chatcn-fg-subtle decoration-chatcn-border-strong line-through"
            >
              <span className="sr-only">Not spoken: </span>
              {segment.unspoken}
            </span>
          ) : null}
          <span className="chatcn-text-12 text-chatcn-fg-subtle ms-2 font-medium whitespace-nowrap">
            Interrupted
          </span>
        </>
      ) : null}
      {segment.live ? (
        <StreamingCaret activity={`${segment.text}${segment.interim ?? ""}`} />
      ) : null}
    </>
  )
}

/** Announces finished assistant segments through the conversation's live region. */
function useAnnounce(
  segments: TranscriptSegment[],
  enabled: boolean,
  announce?: (t: string) => void,
) {
  const seen = React.useRef<Set<string> | null>(null)
  React.useEffect(() => {
    // History present on mount is not read out.
    if (seen.current === null) {
      seen.current = new Set(segments.filter((s) => !s.live && !s.interim).map((s) => s.id))
      return
    }
    if (!enabled || !announce) return
    for (const s of segments) {
      if (s.role !== "assistant" || s.live || s.interim || seen.current.has(s.id)) continue
      seen.current.add(s.id)
      const text = s.text.trim()
      if (text) announce(s.interrupted ? `${text} (interrupted)` : text)
    }
  }, [segments, enabled, announce])
}

/* -------------------------------------------------------------------------------------------------
 * Body
 * -----------------------------------------------------------------------------------------------*/

interface BodyProps {
  segments: TranscriptSegment[]
  groups: Group[]
  layout: "stacked" | "inline"
  showTimestamps: boolean
  onSeek?: (ms: number) => void
  activeId?: string
  empty?: React.ReactNode
  announce: boolean
  announceFn?: (text: string) => void
}

function TranscriptBody({
  segments,
  groups,
  layout,
  showTimestamps,
  onSeek,
  activeId,
  empty,
  announce,
  announceFn,
}: BodyProps) {
  useAnnounce(segments, announce, announceFn)

  if (segments.length === 0) {
    return (
      <div
        data-slot="transcript-empty"
        className="flex min-h-40 flex-1 flex-col items-center justify-center gap-2 px-6 text-center"
      >
        {empty ?? (
          <>
            <AudioLinesIcon aria-hidden="true" className="text-chatcn-fg-subtle size-5" />
            <p className="chatcn-text-13 text-chatcn-fg-subtle max-w-60 text-pretty">
              What you and the assistant say appears here as you talk.
            </p>
          </>
        )}
      </div>
    )
  }

  if (layout === "inline") {
    return (
      <div data-slot="transcript-lines" className="flex flex-col">
        {groups.flatMap((group) =>
          group.segments.map((segment, i) => {
            const active = segment.id === activeId
            if (group.role === "system") {
              return (
                <p
                  key={segment.id}
                  data-slot="transcript-system"
                  className="chatcn-text-12 text-chatcn-fg-subtle py-2 text-center"
                >
                  {segment.text}
                </p>
              )
            }
            return (
              <div
                key={segment.id}
                data-slot="transcript-segment"
                data-role={segment.role}
                data-active={active ? "" : undefined}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "rounded-chatcn-md -mx-2 grid grid-cols-[auto_1fr] items-baseline gap-x-3 px-2 py-1 sm:grid-cols-[auto_5.5rem_1fr]",
                  "transition-colors duration-150",
                  active && "bg-chatcn-fill",
                  i === 0 && "not-first:mt-2",
                )}
              >
                <span className="w-10">
                  {showTimestamps && segment.at !== undefined ? (
                    <Timestamp ms={segment.at} speaker={group.speaker} onSeek={onSeek} />
                  ) : null}
                </span>
                <span
                  title={group.speaker}
                  className={cn(
                    "chatcn-text-13 text-chatcn-fg truncate leading-[22px] font-medium max-sm:col-start-2",
                    i > 0 && "max-sm:hidden sm:invisible",
                  )}
                >
                  {group.speaker}
                </span>
                <p
                  className={cn(
                    "chatcn-text-14 min-w-0 leading-[22px] text-pretty [overflow-wrap:anywhere] max-sm:col-start-2",
                    active || segment.role === "user" ? "text-chatcn-fg" : "text-chatcn-fg-muted",
                  )}
                >
                  <SegmentText segment={segment} />
                </p>
              </div>
            )
          }),
        )}
      </div>
    )
  }

  return (
    <>
      {groups.map((group) => {
        if (group.role === "system") {
          const segment = group.segments[0] as TranscriptSegment
          return (
            <div
              key={group.key}
              data-slot="transcript-system"
              className="chatcn-text-12 text-chatcn-fg-subtle flex items-center gap-3 text-center"
            >
              <span aria-hidden="true" className="bg-chatcn-border h-px flex-1" />
              <span>
                {segment.text}
                {showTimestamps && segment.at !== undefined ? (
                  <span className="tabular-nums"> · {formatTime(segment.at)}</span>
                ) : null}
              </span>
              <span aria-hidden="true" className="bg-chatcn-border h-px flex-1" />
            </div>
          )
        }
        const first = group.segments[0] as TranscriptSegment
        return (
          <section
            key={group.key}
            data-slot="transcript-group"
            data-role={group.role}
            aria-label={group.speaker}
            className="flex flex-col gap-1"
          >
            <header className="flex h-5 items-baseline gap-2">
              <span className="chatcn-text-13 text-chatcn-fg-muted font-medium">
                {group.speaker}
              </span>
              {showTimestamps && first.at !== undefined ? (
                <Timestamp ms={first.at} speaker={group.speaker} onSeek={onSeek} />
              ) : null}
            </header>
            <div className="flex flex-col gap-2">
              {group.segments.map((segment) => {
                const active = segment.id === activeId
                return (
                  <p
                    key={segment.id}
                    data-slot="transcript-segment"
                    data-role={segment.role}
                    data-active={active ? "" : undefined}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "chatcn-text-15 text-chatcn-fg max-w-[68ch] text-pretty [overflow-wrap:anywhere]",
                      "rounded-chatcn-sm -mx-2 px-2 transition-colors duration-150",
                      active && "bg-chatcn-fill",
                    )}
                  >
                    <SegmentText segment={segment} />
                  </p>
                )
              })}
            </div>
          </section>
        )
      })}
    </>
  )
}

/** Connects the body to the conversation's announcer. */
function FollowingBody(props: Omit<BodyProps, "announceFn">) {
  const ctx = useConversation()
  return <TranscriptBody {...props} announceFn={ctx?.announce} />
}

/* -------------------------------------------------------------------------------------------------
 * Transcript
 * -----------------------------------------------------------------------------------------------*/

/**
 * Live voice transcript. Groups consecutive lines by speaker, shows unsettled words in a lighter
 * gray, marks typed lines with a keyboard glyph and cuts interrupted replies at the exact point
 * the user spoke over them. Follows new speech while you are at the bottom and lets go the moment
 * you scroll up. Timestamps become seek buttons when `onSeek` is set.
 */
function Transcript({
  segments,
  userLabel = "You",
  assistantLabel = "Assistant",
  follow = true,
  onSeek,
  activeId,
  showTimestamps = true,
  layout = "stacked",
  empty,
  label = "Transcript",
  announce = true,
  className,
  ...props
}: TranscriptProps) {
  const groups = React.useMemo(
    () => groupSegments(segments, { user: userLabel, assistant: assistantLabel }),
    [segments, userLabel, assistantLabel],
  )
  const contentClass = cn(
    "max-w-none px-4 sm:px-5",
    layout === "inline" ? "gap-0 py-3" : "gap-5 py-4",
    segments.length === 0 && "min-h-full",
  )

  // Playback: keep the active line in view. Instant under reduced motion.
  const staticRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (follow || !activeId) return
    const root = staticRef.current
    const el = root?.querySelector<HTMLElement>(`[data-active]`)
    if (!root || !el) return
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    // Scroll the transcript only. scrollIntoView would also move the page while it plays.
    const box = root.getBoundingClientRect()
    const line = el.getBoundingClientRect()
    const delta =
      line.top < box.top
        ? line.top - box.top
        : line.bottom > box.bottom
          ? line.bottom - box.bottom
          : 0
    if (delta) root.scrollBy({ top: delta, behavior: reduced ? "auto" : "smooth" })
  }, [activeId, follow])

  // Static scrolling: mark which edges hide lines, so they fade instead of cutting a line in half.
  React.useLayoutEffect(() => {
    const el = staticRef.current
    if (follow || !el) return
    const update = () => {
      el.toggleAttribute("data-scroll-top", el.scrollTop > 1)
      el.toggleAttribute("data-scroll-bottom", el.scrollTop + el.clientHeight < el.scrollHeight - 1)
    }
    update()
    el.addEventListener("scroll", update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    return () => {
      el.removeEventListener("scroll", update)
      observer.disconnect()
    }
  }, [follow])

  const body = {
    segments,
    groups,
    layout,
    showTimestamps,
    onSeek,
    activeId,
    empty,
    announce,
  }

  if (!follow) {
    return (
      <div
        data-slot="transcript"
        data-layout={layout}
        className={cn("relative flex min-h-0 flex-1 flex-col overflow-hidden", className)}
        {...props}
      >
        <div
          ref={staticRef}
          role="log"
          aria-label={label}
          aria-live="off"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be focusable
          tabIndex={0}
          className={cn(
            "chatcn-scroll min-h-0 flex-1 overflow-y-auto outline-none",
            "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
            "[--edge-bottom:black] [--edge-top:black] [--fade-bottom:0px] [--fade-top:0px]",
            "data-[scroll-top]:[--edge-top:transparent] data-[scroll-top]:[--fade-top:1.5rem]",
            "data-[scroll-bottom]:[--edge-bottom:transparent] data-[scroll-bottom]:[--fade-bottom:2rem]",
            "[mask-image:linear-gradient(to_bottom,var(--edge-top),black_var(--fade-top),black_calc(100%-var(--fade-bottom)),var(--edge-bottom))]",
            // Keyboard scrolling reads every line at full strength.
            "focus-visible:[mask-image:none]",
          )}
        >
          <div className={cn("flex flex-col", contentClass)}>
            <TranscriptBody {...body} />
          </div>
        </div>
      </div>
    )
  }

  return (
    <Conversation
      anchor={false}
      data-slot="transcript"
      data-layout={layout}
      className={cn("min-h-0 flex-1", className)}
      {...props}
    >
      <ConversationContent label={label} className={contentClass}>
        <FollowingBody {...body} />
      </ConversationContent>
      <ScrollToBottom when="away" showUnread={false} />
    </Conversation>
  )
}

export type { TranscriptProps, TranscriptRole, TranscriptSegment }
export { Transcript }
