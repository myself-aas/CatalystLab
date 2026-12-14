"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { StreamingCaret } from "@/components/ui/chatcn/streaming-caret"
import { FrameLite, type FrameLiteProps } from "@/lib/chatcn-frames"
import {
  ArchiveIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ClockIcon,
  EllipsisIcon,
  FilePenIcon,
  InboxIcon,
  ReplyIcon,
  SearchIcon,
  SendIcon,
  StarIcon,
  TrashIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface MailThread {
  id: string
  from: string
  subject: string
  snippet: string
  /** As shown, such as `9:41 AM` or `Yesterday`. */
  time: string
  unread?: boolean
  /** Outline chips after the subject. A label added after mount types in letter by letter. */
  labels?: string[]
}

type MailDraftState = "writing" | "ready" | "sent"

interface MailDraft {
  /** Paragraphs split by blank lines. Streams word by word while `writing`. */
  text: string
  state: MailDraftState
}

interface InboxFrameProps
  extends FrameLiteProps,
    Omit<React.ComponentProps<"div">, "children" | "onSelect"> {
  threads: MailThread[]
  /** The open thread. `null` opens none; leave undefined for uncontrolled selection. */
  selectedId?: string | null
  defaultSelectedId?: string | null
  /** Called with the thread a person opens, or `null` from the narrow view's back button. */
  onSelect?: (id: string | null) => void
  /** Two or three short lines over the open thread. */
  summary?: string[]
  /** The open thread's message. */
  body?: React.ReactNode
  /** The reply under the message. At `sent` the open thread leaves the list and "Sent" shows. */
  draft?: MailDraft
  onSend?: () => void
  onEdit?: () => void
  onDiscard?: () => void
  /** `browser` (default) draws a 44 px bar with back, forward and the address. */
  chrome?: "browser" | "none"
  /** Default `mail.example.com/inbox`. */
  address?: string
  /** Initials for the account at the foot of the rail. */
  account?: string
  /** Fades the list and the reading pane out, such as before a demo loop restarts. */
  clearing?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Constants and helpers
 * -----------------------------------------------------------------------------------------------*/

const INBOX_VIEWPORT = { width: 1280, height: 800 }
/** Under this viewport width one pane shows at a time. */
const NARROW = 900
const ROW_H = 76
const LETTER_MS = 16
const WORD_MS = 40
const COLLAPSE_MS = 260
const UNFOLD_MS = 280
const TOAST_MS = 1600
const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)"
/** The row closing and the rows below rising: a softer start than `EASE_OUT`, still no overshoot. */
const EASE_COLLAPSE = "cubic-bezier(0.32, 0.72, 0, 1)"

function useReducedMotion() {
  return React.useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
      mq.addEventListener("change", onChange)
      return () => mq.removeEventListener("change", onChange)
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  )
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase()
}

/* -------------------------------------------------------------------------------------------------
 * Label chip
 * -----------------------------------------------------------------------------------------------*/

const chipClass =
  "chatcn-text-12 text-chatcn-fg-muted shadow-chatcn-border inline-flex h-5 items-center rounded-full px-2 font-medium whitespace-nowrap forced-colors:border forced-colors:border-[CanvasText]"

/**
 * An outline chip. One that arrives after the list first painted types in letter by letter, 16 ms
 * a letter: its slot holds the finished width from the first frame, so the subject beside it
 * never moves, and the visible chip grows inside the slot with its end cap following the text.
 */
function LabelChip({ label, typed }: { label: string; typed: boolean }) {
  const textRef = React.useRef<HTMLSpanElement>(null)
  const layerRef = React.useRef<HTMLSpanElement>(null)
  const [type] = React.useState(typed)
  const reduced = useReducedMotion()
  React.useLayoutEffect(() => {
    const node = textRef.current?.firstChild
    const layer = layerRef.current
    if (!type || !(node instanceof Text) || !layer) return
    if (reduced) {
      layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 })
      return
    }
    const start = performance.now()
    let raf = 0
    const tick = () => {
      const n = Math.min(label.length, 1 + Math.floor((performance.now() - start) / LETTER_MS))
      node.data = label.slice(0, n)
      if (n < label.length) raf = requestAnimationFrame(tick)
    }
    tick()
    layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: EASE_OUT })
    return () => {
      cancelAnimationFrame(raf)
      node.data = label
    }
  }, [type, label, reduced])
  return (
    <span data-slot="inbox-frame-label" className="relative inline-flex shrink-0">
      <span aria-hidden="true" className={cn(chipClass, "invisible")}>
        {label}
      </span>
      <span ref={layerRef} className={cn(chipClass, "absolute inset-y-0 start-0")}>
        <span ref={textRef}>{label}</span>
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Thread list
 * -----------------------------------------------------------------------------------------------*/

function RowContent({ thread, typed }: { thread: MailThread; typed: boolean }) {
  const unread = Boolean(thread.unread)
  return (
    <>
      <span className="flex h-5 min-w-0 items-baseline gap-3">
        <span
          dir="auto"
          className={cn(
            "chatcn-text-14 text-chatcn-fg min-w-0 truncate",
            unread ? "font-semibold" : "font-normal",
          )}
        >
          {thread.from}
        </span>
        <span className="chatcn-text-12 text-chatcn-fg-subtle ms-auto shrink-0 whitespace-nowrap tabular-nums">
          <bdi>{thread.time}</bdi>
        </span>
      </span>
      <span className="flex h-5 min-w-0 items-center gap-1.5">
        <span
          dir="auto"
          className={cn(
            "chatcn-text-14 text-chatcn-fg min-w-0 truncate",
            unread ? "font-medium" : "font-normal",
          )}
        >
          {thread.subject}
        </span>
        {thread.labels?.map((l) => (
          <LabelChip key={l} label={l} typed={typed} />
        ))}
      </span>
      <span className="flex min-w-0">
        <span dir="auto" className="chatcn-text-13 text-chatcn-fg-muted min-w-0 truncate leading-4">
          {thread.snippet}
        </span>
      </span>
      {unread ? <span className="sr-only">, unread</span> : null}
    </>
  )
}

interface Departure {
  thread: MailThread
  /** Index in the new list where it stood. */
  at: number
  key: number
}

/**
 * The list as a listbox of 76 px rows. A thread that leaves is kept as a copy at its old place
 * and closes from the bottom with `clip-path` while the rows below it slide up the same distance
 * with `transform`, so the next row's top edge always meets the closing edge and nothing lays
 * out mid animation.
 */
function ThreadList({
  threads,
  selected,
  onPick,
  narrow,
  delay,
  label,
}: {
  threads: MailThread[]
  selected: string | null
  onPick: (id: string) => void
  narrow: boolean
  delay: number
  label: string
}) {
  const reduced = useReducedMotion()
  const rows = React.useRef(new Map<string, HTMLDivElement>())
  const ghosts = React.useRef(new Map<number, HTMLDivElement>())
  const [departures, setDepartures] = React.useState<Departure[]>([])
  const prev = React.useRef(threads)
  const seq = React.useRef(0)
  // Chips present when the list first paints show at once; later ones type in.
  const painted = React.useRef(false)
  React.useEffect(() => {
    painted.current = true
  }, [])

  React.useLayoutEffect(() => {
    const before = prev.current
    prev.current = threads
    if (reduced) return
    const ids = new Set(threads.map((t) => t.id))
    const gone: Departure[] = []
    let removed = 0
    before.forEach((t, i) => {
      if (ids.has(t.id)) return
      gone.push({ thread: t, at: i - removed, key: ++seq.current })
      removed++
    })
    if (gone.length) setDepartures((d) => [...d, ...gone])
  }, [threads, reduced])

  React.useLayoutEffect(() => {
    const fresh = departures.filter((d) => !ghosts.current.get(d.key)?.dataset.played)
    if (!fresh.length) return
    const timing = {
      duration: COLLAPSE_MS,
      easing: EASE_COLLAPSE,
      delay,
      fill: "backwards" as const,
    }
    threads.forEach((t, j) => {
      const shift = fresh.filter((d) => d.at <= j).length * ROW_H
      if (shift) {
        rows.current
          .get(t.id)
          ?.animate([{ transform: `translateY(${shift}px)` }, { transform: "none" }], timing)
      }
    })
    const timers = fresh.map((d) => {
      const g = ghosts.current.get(d.key)
      if (g) {
        g.dataset.played = ""
        g.animate([{ clipPath: "inset(0 0 0 0)" }, { clipPath: "inset(0 0 100% 0)" }], {
          ...timing,
          fill: "both",
        })
        g.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: COLLAPSE_MS * 0.75,
          easing: EASE_OUT,
          delay,
          fill: "both",
        })
      }
      return window.setTimeout(
        () => setDepartures((all) => all.filter((x) => x.key !== d.key)),
        COLLAPSE_MS + delay + 40,
      )
    })
    return () => {
      for (const id of timers) window.clearTimeout(id)
    }
  }, [departures, threads, delay])

  const focusRow = (i: number) => {
    const t = threads[Math.max(0, Math.min(threads.length - 1, i))]
    if (!t) return
    rows.current.get(t.id)?.focus()
    if (!narrow) onPick(t.id)
  }
  const tabStop = threads.some((t) => t.id === selected) ? selected : threads[0]?.id

  const rowClass = cn(
    "rounded-chatcn-md flex h-[76px] min-w-0 cursor-default flex-col justify-center px-3 outline-none select-none",
    "focus-visible:outline-chatcn-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid",
  )

  return (
    <div
      role="listbox"
      aria-label={label}
      data-slot="inbox-frame-list"
      className="relative px-2 pt-1 pb-2"
    >
      {threads.map((t, i) => {
        const isSel = t.id === selected
        return (
          <div
            key={t.id}
            ref={(el) => {
              if (el) rows.current.set(t.id, el)
              else rows.current.delete(t.id)
            }}
            role="option"
            aria-selected={isSel}
            tabIndex={t.id === tabStop ? 0 : -1}
            data-slot="inbox-frame-row"
            data-id={t.id}
            data-unread={t.unread ? "" : undefined}
            data-state={isSel ? "selected" : undefined}
            onClick={() => onPick(t.id)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault()
                focusRow(i + (e.key === "ArrowDown" ? 1 : -1))
              } else if (e.key === "Home" || e.key === "End") {
                e.preventDefault()
                focusRow(e.key === "Home" ? 0 : threads.length - 1)
              } else if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                onPick(t.id)
              }
            }}
            className={cn(
              rowClass,
              "relative",
              isSel
                ? "bg-chatcn-fill forced-colors:outline-1 forced-colors:-outline-offset-1 forced-colors:outline-solid"
                : "[@media(hover:hover)_and_(pointer:fine)]:hover:bg-chatcn-alpha-100",
            )}
          >
            <RowContent thread={t} typed={painted.current} />
          </div>
        )
      })}
      {departures.map((d) => (
        <div
          key={d.key}
          ref={(el) => {
            if (el) ghosts.current.set(d.key, el)
            else ghosts.current.delete(d.key)
          }}
          aria-hidden="true"
          data-slot="inbox-frame-row-leaving"
          className={cn(rowClass, "bg-chatcn-fill pointer-events-none absolute inset-x-2")}
          style={{ top: 4 + d.at * ROW_H }}
        >
          <RowContent thread={d.thread} typed={false} />
        </div>
      ))}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Draft
 * -----------------------------------------------------------------------------------------------*/

/**
 * Words arriving 40 ms apart with no effect on the words. Every word is laid out from the start
 * and the ones still to come are invisible, so lines never rewrap and the box is its final
 * height from the first frame. The caret has no width.
 */
function StreamText({ text, streaming }: { text: string; streaming: boolean }) {
  const words = React.useMemo(() => text.split(/(\s+)/).filter(Boolean), [text])
  const total = words.length
  const [shown, setShown] = React.useState(streaming ? 0 : total)
  const playing = React.useRef(streaming)
  if (streaming) playing.current = true
  const prevText = React.useRef(text)
  if (prevText.current !== text) {
    if (!text.startsWith(prevText.current)) {
      playing.current = streaming
      if (shown !== (streaming ? 0 : total)) setShown(streaming ? 0 : total)
    }
    prevText.current = text
  }
  const revealing = playing.current && shown < total
  React.useEffect(() => {
    if (!revealing) return
    const id = window.setTimeout(() => {
      setShown((s) => {
        let n = s + 1
        while (n < total && /^\s+$/.test(words[n] ?? "")) n++
        return Math.min(total, n)
      })
    }, WORD_MS)
    return () => window.clearTimeout(id)
  }, [revealing, shown, total, words])
  const visible = playing.current ? shown : total
  const done = !streaming && visible >= total
  const caret = done ? null : (
    <span className="relative" key="caret">
      <StreamingCaret
        status={visible < total ? "streaming" : "waiting"}
        className="absolute start-0.5 bottom-[0.2em] ms-0"
      />
    </span>
  )
  return (
    <>
      {visible === 0 ? caret : null}
      {words.map((w, i) => (
        <React.Fragment key={i}>
          {i < visible ? (
            w
          ) : (
            <span aria-hidden="true" className="invisible">
              {w}
            </span>
          )}
          {i === visible - 1 ? caret : null}
        </React.Fragment>
      ))}
    </>
  )
}

function DraftBox({
  to,
  draft,
  onSend,
  onEdit,
  onDiscard,
}: {
  to: string
  draft: MailDraft
  onSend?: () => void
  onEdit?: () => void
  onDiscard?: () => void
}) {
  const writing = draft.state === "writing"
  const ready = draft.state === "ready"
  const layer = "col-start-1 row-start-1 flex items-center ease-chatcn-out transition-opacity"
  return (
    <section
      aria-label={`Reply to ${to}`}
      aria-busy={writing || undefined}
      data-slot="inbox-frame-draft"
      data-state={draft.state}
      className={cn(
        "bg-chatcn-card rounded-chatcn-lg shadow-chatcn-border mt-6 forced-colors:border forced-colors:border-[CanvasText]",
        "ease-chatcn-out transition-[opacity,translate] duration-200 motion-reduce:transition-opacity starting:translate-y-1 starting:opacity-0 motion-reduce:starting:translate-y-0",
      )}
    >
      <p className="chatcn-text-13 text-chatcn-fg-muted flex h-10 min-w-0 items-center gap-2 px-4">
        <ReplyIcon aria-hidden="true" className="text-chatcn-fg-subtle size-4 shrink-0" />
        <span className="truncate">
          Reply to <span className="text-chatcn-fg">{to}</span>
        </span>
      </p>
      <div
        dir="auto"
        data-slot="inbox-frame-draft-text"
        className={cn(
          "chatcn-text-14 text-chatcn-fg px-4 pb-1 leading-[22px] text-pretty [overflow-wrap:anywhere] whitespace-pre-wrap",
          "ease-chatcn-out transition-opacity duration-200",
          writing ? "opacity-60" : "opacity-100",
        )}
      >
        <StreamText text={draft.text} streaming={writing} />
      </div>
      <div className="grid h-10 px-1.5 [&>*]:duration-150">
        <div aria-hidden={!writing} className={cn(layer, "ps-2.5", !writing && "opacity-0")}>
          <ShimmerText active={writing} className="chatcn-text-13">
            Writing a reply
          </ShimmerText>
        </div>
        <div
          inert={!ready}
          className={cn(
            layer,
            "gap-1",
            // 44 px targets on touch without changing the row.
            "pointer-coarse:[&>button]:relative pointer-coarse:[&>button]:after:absolute pointer-coarse:[&>button]:after:inset-x-0 pointer-coarse:[&>button]:after:-inset-y-1.5 pointer-coarse:[&>button]:after:content-['']",
            !ready && "opacity-0",
          )}
        >
          <Button size="sm" variant="solid" onClick={onSend}>
            <SendIcon className="rtl:-scale-x-100" />
            Send
          </Button>
          <Button size="sm" onClick={onEdit}>
            Edit
          </Button>
          <Button size="sm" onClick={onDiscard}>
            Discard
          </Button>
        </div>
        <div
          aria-hidden={draft.state !== "sent"}
          className={cn(
            layer,
            "chatcn-text-13 text-chatcn-fg-muted gap-1.5 ps-2.5",
            draft.state !== "sent" && "opacity-0",
          )}
        >
          <CheckIcon aria-hidden="true" className="size-4" />
          Sent
        </div>
      </div>
      <span role="status" className="sr-only">
        {ready ? "Draft ready" : ""}
      </span>
    </section>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Reading pane
 * -----------------------------------------------------------------------------------------------*/

/**
 * The summary over the message. When it arrives on an open thread it unfolds: the block reveals
 * from the top with `clip-path` while everything under it starts where it was and slides down by
 * the block's height, so the message never jumps and nothing lays out mid animation.
 */
function useUnfold(
  has: boolean,
  block: React.RefObject<HTMLElement | null>,
  rest: React.RefObject<HTMLElement | null>,
) {
  const reduced = useReducedMotion()
  const had = React.useRef(has)
  React.useLayoutEffect(() => {
    const was = had.current
    had.current = has
    const b = block.current
    if (!has || was || !b) return
    if (reduced) {
      b.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 })
      return
    }
    const h = b.offsetHeight + Number.parseFloat(getComputedStyle(b).marginTop)
    const timing = { duration: UNFOLD_MS, easing: EASE_OUT }
    rest.current?.animate([{ transform: `translateY(${-h}px)` }, { transform: "none" }], timing)
    b.animate([{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0 0)" }], timing)
    b.firstElementChild?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 200,
      delay: 80,
      easing: EASE_OUT,
      fill: "backwards",
    })
  }, [has, block, rest, reduced])
}

function ReadingPane({
  thread,
  summary,
  body,
  draft,
  narrow,
  onBack,
  onSend,
  onEdit,
  onDiscard,
}: {
  thread: MailThread
  summary?: string[]
  body?: React.ReactNode
  draft?: MailDraft
  narrow: boolean
  onBack: () => void
  onSend?: () => void
  onEdit?: () => void
  onDiscard?: () => void
}) {
  const subjectId = React.useId()
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const blockRef = React.useRef<HTMLDivElement>(null)
  const restRef = React.useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const hasSummary = Boolean(summary?.length)
  useUnfold(hasSummary, blockRef, restRef)

  // A reply that arrives below the fold is brought into view.
  const hasDraft = Boolean(draft)
  const draftAtMount = React.useRef(hasDraft)
  React.useEffect(() => {
    const el = scrollRef.current
    if (!hasDraft) draftAtMount.current = false
    if (!hasDraft || draftAtMount.current || !el) return
    const id = window.setTimeout(() => {
      if (el.scrollHeight > el.clientHeight + 1)
        el.scrollTo({ top: el.scrollHeight, behavior: reduced ? "auto" : "smooth" })
    }, 60)
    return () => window.clearTimeout(id)
  }, [hasDraft, reduced])

  const icon = "grid size-8 place-items-center text-chatcn-fg-subtle [&_svg]:size-4"
  return (
    <article
      aria-labelledby={subjectId}
      data-slot="inbox-frame-reader"
      className="flex h-full min-h-0 flex-col"
    >
      {narrow ? (
        <div className="flex h-12 shrink-0 items-center px-2">
          <Button
            size="sm"
            onClick={onBack}
            data-slot="inbox-frame-back"
            className="relative ps-1.5 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']"
          >
            <ArrowLeftIcon className="size-4 rtl:-scale-x-100" />
            Inbox
          </Button>
        </div>
      ) : null}
      <div
        ref={scrollRef}
        className="chatcn-scroll chatcn-scroll-fade min-h-0 flex-1 [scrollbar-gutter:stable] overflow-y-auto"
      >
        <div
          className={cn("mx-auto w-full max-w-[680px]", narrow ? "px-5 pb-6" : "px-10 pt-6 pb-6")}
        >
          <div className="flex min-w-0 items-start gap-4">
            <h2
              id={subjectId}
              dir="auto"
              className="text-chatcn-fg min-w-0 text-[22px] leading-[30px] font-semibold tracking-[-0.02em] text-balance"
            >
              {thread.subject}
            </h2>
            {narrow ? null : (
              <span aria-hidden="true" className="ms-auto -me-2 flex shrink-0 gap-0.5">
                <span className={icon}>
                  <ArchiveIcon />
                </span>
                <span className={icon}>
                  <ClockIcon />
                </span>
                <span className={icon}>
                  <TrashIcon />
                </span>
                <span className={icon}>
                  <EllipsisIcon />
                </span>
              </span>
            )}
          </div>
          <div className="mt-4 flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className="bg-chatcn-fill-active text-chatcn-fg-muted chatcn-text-13 grid size-8 shrink-0 place-items-center rounded-full font-medium forced-colors:border forced-colors:border-[CanvasText]"
            >
              {initials(thread.from)}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex min-w-0 items-baseline gap-3">
                <span
                  dir="auto"
                  className="chatcn-text-14 text-chatcn-fg min-w-0 truncate font-medium"
                >
                  {thread.from}
                </span>
                <span className="chatcn-text-12 text-chatcn-fg-subtle ms-auto shrink-0 tabular-nums">
                  <bdi>{thread.time}</bdi>
                </span>
              </span>
              <span className="chatcn-text-12 text-chatcn-fg-subtle">to me</span>
            </span>
          </div>
          {hasSummary ? (
            <div
              ref={blockRef}
              data-slot="inbox-frame-summary"
              className="bg-chatcn-bg-subtle rounded-e-chatcn-md dark:bg-chatcn-fill mt-5 border-s-2 border-[color-mix(in_oklab,var(--chatcn-fg)_20%,transparent)] py-3 ps-4 pe-5"
            >
              <div>
                <p className="chatcn-text-12 text-chatcn-fg-muted font-medium">Summary</p>
                <ul
                  className={cn(
                    "chatcn-text-14 text-chatcn-fg mt-1 flex flex-col items-start leading-[22px] text-pretty",
                    narrow && "gap-1",
                  )}
                >
                  {summary?.map((line) => (
                    <li key={line} dir="auto">
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
          <div ref={restRef}>
            <div
              dir="auto"
              data-slot="inbox-frame-body"
              className="chatcn-text-15 text-chatcn-fg mt-5 text-pretty [overflow-wrap:anywhere] [&_p+p]:mt-4"
            >
              {body}
            </div>
            {draft ? (
              <DraftBox
                to={thread.from}
                draft={draft}
                onSend={onSend}
                onEdit={onEdit}
                onDiscard={onDiscard}
              />
            ) : null}
          </div>
        </div>
      </div>
    </article>
  )
}

/**
 * Swaps its child by `id` with a crossfade: the old child stays in the same place while it fades
 * out over the new one fading in.
 */
function Crossfade({ id, children }: { id: string; children: React.ReactNode }) {
  const [state, setState] = React.useState<{
    id: string
    out: { id: string; node: React.ReactNode } | null
  }>({
    id,
    out: null,
  })
  const last = React.useRef(children)
  if (state.id !== id) setState({ id, out: { id: state.id, node: last.current } })
  last.current = children
  React.useEffect(() => {
    if (!state.out) return
    const t = window.setTimeout(() => setState((s) => ({ ...s, out: null })), 200)
    return () => window.clearTimeout(t)
  }, [state.out])
  const items = state.out ? [{ key: state.out.id, node: state.out.node, out: true }] : []
  items.push({ key: id, node: children, out: false })
  return (
    <>
      {items.map((it) => (
        <div
          key={it.key}
          inert={it.out || undefined}
          aria-hidden={it.out || undefined}
          className={cn(
            "ease-chatcn-out absolute inset-0 transition-opacity",
            it.out ? "opacity-0 duration-100" : "delay-[50ms] duration-200 starting:opacity-0",
          )}
        >
          {it.node}
        </div>
      ))}
    </>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Chrome, rail, toast
 * -----------------------------------------------------------------------------------------------*/

function BrowserChrome({ address }: { address: string }) {
  return (
    <div
      data-slot="inbox-frame-chrome"
      aria-hidden="true"
      className="border-chatcn-border bg-chatcn-bg-subtle text-chatcn-fg-subtle relative flex h-11 shrink-0 items-center border-b px-2.5"
    >
      <span className="grid size-7 place-items-center [&_svg]:size-4 rtl:[&_svg]:-scale-x-100">
        <ArrowLeftIcon />
      </span>
      <span className="text-chatcn-fg-faint grid size-7 place-items-center [&_svg]:size-4 rtl:[&_svg]:-scale-x-100">
        <ArrowRightIcon />
      </span>
      <span
        dir="ltr"
        className="bg-chatcn-fill-hover chatcn-text-13 text-chatcn-fg-muted absolute inset-x-0 mx-auto flex h-7 w-60 max-w-[calc(100%-160px)] items-center justify-center rounded-full px-3"
      >
        <span className="truncate">{address}</span>
      </span>
    </div>
  )
}

const RAIL = [InboxIcon, StarIcon, SendIcon, FilePenIcon, ArchiveIcon]

function Rail({ account }: { account?: string }) {
  return (
    <div
      aria-hidden="true"
      data-slot="inbox-frame-rail"
      className="border-chatcn-border flex w-16 shrink-0 flex-col items-center gap-1 border-e pt-1.5 pb-4"
    >
      {RAIL.map((Icon, i) => (
        <span
          key={i}
          data-active={i === 0 ? "" : undefined}
          className={cn(
            "rounded-chatcn-md grid size-10 place-items-center [&_svg]:size-5",
            i === 0 ? "bg-chatcn-fill text-chatcn-fg" : "text-chatcn-fg-subtle",
          )}
        >
          <Icon className={i === 2 ? "rtl:-scale-x-100" : undefined} />
        </span>
      ))}
      {account ? (
        <span className="bg-chatcn-fill-active text-chatcn-fg-muted chatcn-text-13 mt-auto grid size-8 place-items-center rounded-full font-medium forced-colors:border forced-colors:border-[CanvasText]">
          {account}
        </span>
      ) : null}
    </div>
  )
}

/** "Sent" at the bottom of the frame for 1,600 ms. A new `run` shows it again. */
function SentToast({ run }: { run: number }) {
  const [open, setOpen] = React.useState(false)
  React.useEffect(() => {
    if (!run) return
    setOpen(true)
    const t = window.setTimeout(() => setOpen(false), TOAST_MS)
    return () => window.clearTimeout(t)
  }, [run])
  return (
    <>
      <div
        aria-hidden="true"
        data-slot="inbox-frame-toast"
        data-state={open ? "open" : "closed"}
        className={cn(
          "bg-chatcn-fg text-chatcn-bg chatcn-text-13 pointer-events-none absolute inset-x-0 bottom-6 z-10 mx-auto flex h-9 w-fit items-center gap-2 rounded-full ps-3 pe-4 font-medium",
          "ease-chatcn-out transition-[opacity,translate] motion-reduce:transition-opacity",
          open
            ? "duration-[400ms]"
            : "translate-y-2 opacity-0 duration-300 motion-reduce:translate-y-0",
          "forced-colors:border forced-colors:border-[CanvasText]",
        )}
        style={open || run ? undefined : { visibility: "hidden" }}
      >
        <CheckIcon className="size-4" />
        Sent
      </div>
      <span role="status" className="sr-only">
        {open ? "Sent" : ""}
      </span>
    </>
  )
}

/* -------------------------------------------------------------------------------------------------
 * InboxFrame
 * -----------------------------------------------------------------------------------------------*/

/**
 * A mail client where an agent sorts the inbox into labels, writes a summary over the open
 * thread and drafts the reply: a rail of mailboxes, a dense list of threads (unread shown by
 * weight), and a reading pane. Under a 900 px viewport one pane shows at a time with a back
 * button. Everything lays out at the true `viewport` and scales to fit.
 */
function InboxFrame({
  viewport = INBOX_VIEWPORT,
  bezel = "hairline",
  radius = 12,
  screenClassName,
  safe,
  threads,
  selectedId,
  defaultSelectedId = null,
  onSelect,
  summary,
  body,
  draft,
  onSend,
  onEdit,
  onDiscard,
  chrome = "browser",
  address = "mail.example.com/inbox",
  account,
  clearing = false,
  ...props
}: InboxFrameProps) {
  const narrow = viewport.width < NARROW
  const [inner, setInner] = React.useState<string | null>(defaultSelectedId)
  const selected = selectedId !== undefined ? selectedId : inner
  const pick = (id: string | null) => {
    if (selectedId === undefined) setInner(id)
    onSelect?.(id)
  }

  const sent = draft?.state === "sent"
  const visible = React.useMemo(
    () => (sent ? threads.filter((t) => t.id !== selected) : threads),
    [threads, sent, selected],
  )
  const open = visible.find((t) => t.id === selected) ?? null
  // The narrow pane keeps showing the last thread while it slides away.
  const lastOpen = React.useRef<MailThread | null>(open)
  if (open) lastOpen.current = open
  const shown = open ?? (narrow ? lastOpen.current : null)

  const [toast, setToast] = React.useState(0)
  const wasSent = React.useRef(sent)
  React.useEffect(() => {
    if (sent && !wasSent.current) setToast((n) => n + 1)
    wasSent.current = sent
  }, [sent])

  const unread = visible.filter((t) => t.unread).length
  const fade = cn("ease-chatcn-out transition-opacity duration-200", clearing && "opacity-0")

  const reader = shown ? (
    <ReadingPane
      thread={shown}
      summary={summary}
      body={body}
      draft={draft}
      narrow={narrow}
      onBack={() => pick(null)}
      onSend={onSend}
      onEdit={onEdit}
      onDiscard={onDiscard}
    />
  ) : (
    <div className="flex h-full flex-col items-center justify-center gap-1 px-6 text-center">
      <p className="chatcn-text-14 text-chatcn-fg font-medium">No thread open</p>
      <p className="chatcn-text-13 text-chatcn-fg-subtle">Choose a thread to read it here.</p>
    </div>
  )

  const list = (
    <section aria-label="Inbox" className="flex h-full min-h-0 flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-2 ps-5 pe-3">
        <h2 className="chatcn-text-15 text-chatcn-fg font-semibold">Inbox</h2>
        <span className="chatcn-text-13 text-chatcn-fg-subtle tabular-nums">
          <bdi>{unread ? `${unread} unread` : "All read"}</bdi>
        </span>
        <span
          aria-hidden="true"
          className="text-chatcn-fg-subtle ms-auto grid size-8 place-items-center"
        >
          <SearchIcon className="size-4" />
        </span>
      </header>
      <div className={cn("chatcn-scroll chatcn-scroll-fade min-h-0 flex-1 overflow-y-auto", fade)}>
        <ThreadList
          threads={visible}
          selected={open?.id ?? null}
          onPick={pick}
          narrow={narrow}
          delay={narrow && sent ? 200 : 0}
          label="Threads"
        />
      </div>
    </section>
  )

  return (
    <FrameLite
      slot="inbox-frame"
      viewport={viewport}
      bezel={bezel}
      radius={radius}
      safe={safe}
      screenClassName={cn("bg-chatcn-bg text-chatcn-fg flex flex-col", screenClassName)}
      data-layout={narrow ? "narrow" : "wide"}
      {...props}
    >
      {chrome === "browser" ? <BrowserChrome address={address} /> : null}
      <div
        data-slot="inbox-frame-app"
        className="relative flex min-h-0 flex-1 overflow-hidden pt-[var(--chatcn-safe-top,0px)] pb-[var(--chatcn-safe-bottom,0px)]"
      >
        {narrow ? (
          <div className="relative min-w-0 flex-1">
            <div inert={Boolean(open)} className="absolute inset-0">
              {list}
            </div>
            <div
              inert={!open}
              data-slot="inbox-frame-pane"
              data-state={open ? "open" : "closed"}
              className={cn(
                "bg-chatcn-bg absolute inset-0 transition-transform motion-reduce:transition-none",
                open
                  ? "ease-chatcn-out translate-x-0 duration-[280ms]"
                  : "ease-chatcn-out translate-x-full duration-[210ms] rtl:-translate-x-full",
              )}
            >
              <div className={cn("h-full", fade)}>{reader}</div>
            </div>
          </div>
        ) : (
          <>
            <Rail account={account} />
            <div className="border-chatcn-border w-[400px] shrink-0 border-e">{list}</div>
            <div data-slot="inbox-frame-pane" className={cn("relative min-w-0 flex-1", fade)}>
              <Crossfade id={open?.id ?? "none"}>{reader}</Crossfade>
              <SentToast run={toast} />
            </div>
          </>
        )}
        {narrow ? <SentToast run={toast} /> : null}
      </div>
    </FrameLite>
  )
}

export type { InboxFrameProps, MailDraft, MailDraftState, MailThread }
export { InboxFrame }
