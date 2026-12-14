"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { StreamingCaret } from "@/components/ui/chatcn/streaming-caret"
import { FrameLite, type FrameLiteProps } from "@/lib/chatcn-frames"
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  CircleXIcon,
  GitBranchIcon,
  GitPullRequestIcon,
  PaperclipIcon,
  TagIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type IssueStatus = "backlog" | "todo" | "in-progress" | "in-review" | "done" | "cancelled"

interface IssueActor {
  name: string
  initials: string
  /** Agents get a square avatar with 6 px corners, people a round one. */
  kind: "person" | "agent"
}

type IssueCheckState = "running" | "passed" | "failed"

interface IssueCheck {
  name: string
  state: IssueCheckState
}

type IssueEvent =
  | { type: "created" | "assigned"; actor: IssueActor; to?: IssueActor; at: string }
  | { type: "status"; actor: IssueActor; to: IssueStatus; at: string }
  | { type: "label"; actor: IssueActor; label: string; at: string }
  | {
      type: "comment"
      actor: IssueActor
      /** A string streams word by word while `streaming`; any other node shows as is. */
      body: React.ReactNode
      at: string
      streaming?: boolean
    }
  | {
      type: "pr"
      number: number
      title: string
      branch: string
      checks: IssueCheck[]
      /** Who opened it, for the line above the card. */
      actor?: IssueActor
      at?: string
    }

interface IssueThreadIssue {
  /** Such as `ENG-412`. */
  key: string
  title: string
  /** The team or project in the breadcrumb, such as `Web`. */
  project: string
  description?: React.ReactNode
}

type IssueComposer = "static" | "live" | "none"

interface IssueThreadProps
  extends FrameLiteProps,
    Omit<React.ComponentProps<"div">, "children" | "onChange"> {
  issue: IssueThreadIssue
  events: IssueEvent[]
  status: IssueStatus
  assignee?: IssueActor
  /** The assignee is on it: the kit spinner sits beside its name. */
  working?: boolean
  labels?: string[]
  /** 0 none, 1 low, 2 medium, 3 high. */
  priority?: 0 | 1 | 2 | 3
  /** `browser` (default) draws a 44 px bar with back, forward and the address. */
  chrome?: "browser" | "none"
  /** Shown in the address pill. Default `tracker.example.com/<project>/<key>`. */
  address?: string
  /** `static` (default) draws the comment box without taking input, `live` posts with `onComment`. */
  composer?: IssueComposer
  onComment?: (text: string) => void
  /** Composer placeholder. Default "Leave a comment…". */
  placeholder?: string
  /** Fades the activity out, such as before a demo loop restarts. */
  clearing?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Constants
 * -----------------------------------------------------------------------------------------------*/

const ISSUE_VIEWPORT = { width: 1100, height: 760 }
/** Under this viewport width the sidebar moves under the title as a fact list. */
const NARROW = 760
const WORD_MS = 40

const STATUS_LABEL: Record<IssueStatus, string> = {
  backlog: "Backlog",
  todo: "Todo",
  "in-progress": "In progress",
  "in-review": "In review",
  done: "Done",
  cancelled: "Cancelled",
}

const PRIORITY_LABEL = ["No priority", "Low", "Medium", "High"] as const

/** Blue is being worked on, amber waits for a reviewer, green is finished. */
const STATUS_TONE: Record<IssueStatus, string> = {
  backlog: "text-chatcn-fg-subtle",
  todo: "text-chatcn-fg-subtle",
  "in-progress": "text-chatcn-blue",
  "in-review": "text-chatcn-amber",
  done: "text-chatcn-green",
  cancelled: "text-chatcn-fg-subtle",
}

/** How much of the inner disc is filled, clockwise from twelve. */
const STATUS_FILL: Record<IssueStatus, number> = {
  backlog: 0,
  todo: 0,
  "in-progress": 0.5,
  "in-review": 0.75,
  done: 1,
  cancelled: 0,
}

/* -------------------------------------------------------------------------------------------------
 * Status glyph
 * -----------------------------------------------------------------------------------------------*/

const glyphLayer = "ease-chatcn-out transition-opacity duration-200 motion-reduce:transition-none"

/**
 * The 14 px status mark: a dashed ring for backlog, a ring for todo, a ring with a half or three
 * quarter disc for in progress and in review, a filled disc with a check for done and with a
 * cross for cancelled. Moving between statuses sweeps the disc clockwise (two half discs turned
 * inside their own half, so only `transform` moves) while the ring and colour cross over. The
 * inner disc fades out under the solid one, so the check or cross cut from it shows.
 */
function IssueStatusGlyph({ status, className }: { status: IssueStatus; className?: string }) {
  const raw = React.useId()
  const id = raw.replace(/[^a-zA-Z0-9_-]/g, "")
  const f = STATUS_FILL[status]
  const right = Math.min(f, 0.5) * 360 - 180
  const left = Math.max(f - 0.5, 0) * 360 - 180
  const solid = status === "done" || status === "cancelled"
  // A sweep across both halves runs as one: growing fills the right half then the left,
  // shrinking empties the left then the right, each for its share of 300 ms.
  const prev = React.useRef(f)
  const from = prev.current
  React.useEffect(() => {
    prev.current = f
  }, [f])
  const dr = Math.abs(right - (Math.min(from, 0.5) * 360 - 180))
  const dl = Math.abs(left - (Math.max(from - 0.5, 0) * 360 - 180))
  const both = dr > 0 && dl > 0
  const msR = both ? Math.round((300 * dr) / (dr + dl)) : 300
  const msL = both ? 300 - msR : 300
  const grow = f > from
  // The two halves of one in-out curve, meeting at the same speed at six o'clock.
  const ease = (first: boolean) =>
    both
      ? first
        ? // design-lint-ignore-next-line first half of one in-out curve split across two half discs
          "cubic-bezier(0.55, 0, 0.85, 0.6)"
        : "cubic-bezier(0.15, 0.4, 0.45, 1)"
      : "var(--chatcn-ease-in-out)"
  const turn = (deg: number, half: "r" | "l"): React.CSSProperties => {
    const first = (half === "r") === grow
    return {
      transform: `rotate(${deg}deg)`,
      transformOrigin: "7px 7px",
      transformBox: "view-box",
      transitionDuration: `${half === "r" ? msR : msL}ms`,
      transitionDelay: both && !first ? `${half === "r" ? msL : msR}ms` : "0ms",
      transitionTimingFunction: ease(first),
    }
  }
  return (
    <svg
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      data-slot="issue-status-glyph"
      data-status={status}
      className={cn(
        "size-3.5 shrink-0 transition-[color] duration-200 motion-reduce:transition-none",
        STATUS_TONE[status],
        className,
      )}
    >
      <defs>
        <clipPath id={`${id}-r`}>
          <rect x="7" y="0" width="7" height="14" />
        </clipPath>
        <clipPath id={`${id}-l`}>
          <rect x="0" y="0" width="7" height="14" />
        </clipPath>
        <mask id={`${id}-m`} maskUnits="userSpaceOnUse" x="0" y="0" width="14" height="14">
          <rect width="14" height="14" fill="white" />
          {status === "cancelled" ? (
            <path d="M5 5L9 9M9 5L5 9" stroke="black" strokeWidth="1.5" strokeLinecap="round" />
          ) : (
            <path
              d="M4.5 7.25L6.25 9L9.5 5.5"
              stroke="black"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </mask>
      </defs>
      <circle
        cx="7"
        cy="7"
        r="6.25"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray="1.6 1.67"
        className={glyphLayer}
        style={{ opacity: status === "backlog" ? 1 : 0 }}
      />
      <circle
        cx="7"
        cy="7"
        r="6.25"
        stroke="currentColor"
        strokeWidth="1.5"
        className={glyphLayer}
        style={{ opacity: status === "backlog" || solid ? 0 : 1 }}
      />
      <g clipPath={`url(#${id}-r)`} className={glyphLayer} style={{ opacity: solid ? 0 : 1 }}>
        <path
          d="M7 3.5A3.5 3.5 0 0 1 7 10.5Z"
          fill="currentColor"
          className="transition-transform motion-reduce:transition-none"
          style={turn(right, "r")}
        />
      </g>
      <g clipPath={`url(#${id}-l)`} className={glyphLayer} style={{ opacity: solid ? 0 : 1 }}>
        <path
          d="M7 10.5A3.5 3.5 0 0 1 7 3.5Z"
          fill="currentColor"
          className="transition-transform motion-reduce:transition-none"
          style={turn(left, "l")}
        />
      </g>
      <circle
        cx="7"
        cy="7"
        r="7"
        fill="currentColor"
        mask={`url(#${id}-m)`}
        className={glyphLayer}
        style={{ opacity: solid ? 1 : 0 }}
      />
    </svg>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Avatar
 * -----------------------------------------------------------------------------------------------*/

/**
 * Initials on a tile. People are round and quiet; agents are square with 6 px corners and filled
 * with the text colour, so the shape says "agent" without an icon.
 */
function IssueAvatar({
  actor,
  size = 20,
  className,
}: {
  actor: IssueActor
  size?: 20 | 24
  className?: string
}) {
  const agent = actor.kind === "agent"
  return (
    <span
      aria-hidden="true"
      data-slot="issue-thread-avatar"
      data-actor={actor.kind}
      className={cn(
        "grid shrink-0 place-items-center font-medium select-none",
        size === 24 ? "size-6 text-[11px] leading-none" : "size-5 text-[10px] leading-none",
        agent
          ? "rounded-chatcn-sm bg-chatcn-fg text-chatcn-bg"
          : "bg-chatcn-fill-active text-chatcn-fg-muted rounded-full",
        "forced-colors:border forced-colors:border-[CanvasText]",
        className,
      )}
    >
      {actor.initials}
    </span>
  )
}

function ActorName({ actor }: { actor: IssueActor }) {
  return (
    <span data-actor={actor.kind} className="text-chatcn-fg font-medium [overflow-wrap:anywhere]">
      {actor.name}
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Streaming comment body
 * -----------------------------------------------------------------------------------------------*/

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

/**
 * A comment arriving word by word, 40 ms a word, with no effect on the words themselves. Every
 * word is laid out from the start and the ones still to come are invisible, so lines never
 * rewrap and the card is its final height from the first frame. The caret has no width.
 */
function StreamText({ text, streaming }: { text: string; streaming: boolean }) {
  const words = React.useMemo(() => text.split(/(\s+)/).filter(Boolean), [text])
  const total = words.length
  const [shown, setShown] = React.useState(streaming ? 0 : total)
  const playing = React.useRef(streaming)
  if (streaming) playing.current = true
  const prev = React.useRef(text)
  if (prev.current !== text) {
    if (!text.startsWith(prev.current)) {
      playing.current = streaming
      if (shown !== (streaming ? 0 : total)) setShown(streaming ? 0 : total)
    }
    prev.current = text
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

/* -------------------------------------------------------------------------------------------------
 * Pull request card
 * -----------------------------------------------------------------------------------------------*/

function CheckGlyph({ state }: { state: IssueCheckState }) {
  return (
    <span aria-hidden="true" className="grid size-3.5 shrink-0 place-items-center [&_svg]:size-3.5">
      <span
        key={state}
        className="grid place-items-center motion-safe:animate-[chatcn-swap_180ms_var(--chatcn-ease-out)]"
      >
        {state === "running" ? (
          <Spinner className="text-chatcn-blue" />
        ) : state === "passed" ? (
          <CircleCheckIcon className="text-chatcn-green" />
        ) : (
          <CircleXIcon className="text-chatcn-red" />
        )}
      </span>
    </span>
  )
}

function checksSummary(checks: IssueCheck[]) {
  const failed = checks.filter((c) => c.state === "failed").length
  const running = checks.filter((c) => c.state === "running").length
  const n = checks.length
  const plural = (k: number) => (k === 1 ? "check" : "checks")
  if (failed) return { phase: "failed" as const, text: `${failed} of ${n} ${plural(n)} failed` }
  if (running) return { phase: "running" as const, text: `${running} ${plural(running)} running` }
  return {
    phase: "passed" as const,
    text: n === 1 ? "Check passed" : `All ${n} checks passed`,
  }
}

const PHASE_WORD = { running: "Running", passed: "Passed", failed: "Failed" }

function PullRequestBlock({ event }: { event: Extract<IssueEvent, { type: "pr" }> }) {
  const summary = checksSummary(event.checks)
  return (
    <div
      data-slot="issue-thread-pr"
      data-checks={event.checks.length ? summary.phase : undefined}
      className="bg-chatcn-card rounded-chatcn-lg shadow-chatcn-border @container/pr mt-2 min-w-0 forced-colors:border forced-colors:border-[CanvasText]"
    >
      <div className="flex min-w-0 flex-col gap-1 px-3 py-2.5">
        <p className="chatcn-text-14 flex min-w-0 items-baseline gap-1.5">
          <span className="text-chatcn-fg min-w-0 truncate font-medium">{event.title}</span>
          <span className="text-chatcn-fg-subtle shrink-0 tabular-nums">#{event.number}</span>
        </p>
        <p className="text-chatcn-fg-muted flex min-w-0 items-center gap-1.5">
          <GitBranchIcon aria-hidden="true" className="text-chatcn-fg-subtle size-3.5 shrink-0" />
          <span dir="ltr" className="min-w-0 truncate font-mono text-[12px] leading-4">
            {event.branch}
          </span>
        </p>
      </div>
      {event.checks.length ? (
        <div
          data-slot="issue-thread-checks"
          className="border-chatcn-border flex h-9 min-w-0 items-center gap-4 border-t px-3"
        >
          <ul aria-label="Checks" className="flex min-w-0 items-center gap-4 overflow-hidden">
            {event.checks.map((c) => (
              <li
                key={c.name}
                data-slot="issue-thread-check"
                data-state={c.state}
                className="flex min-w-0 items-center gap-1.5"
              >
                <CheckGlyph state={c.state} />
                <span
                  dir="ltr"
                  className="text-chatcn-fg-muted truncate font-mono text-[12px] leading-4"
                >
                  {c.name}
                </span>
                <span className="sr-only">
                  {c.state === "running" ? "running" : c.state === "passed" ? "passed" : "failed"}
                </span>
              </li>
            ))}
          </ul>
          <span
            role="status"
            data-slot="issue-thread-checks-summary"
            className={cn(
              "chatcn-text-12 ms-auto shrink-0 whitespace-nowrap @max-[26rem]/pr:sr-only",
              summary.phase === "failed" ? "text-chatcn-red" : "text-chatcn-fg-subtle",
            )}
          >
            <span
              key={summary.text}
              className="inline-block motion-safe:animate-[chatcn-swap_180ms_var(--chatcn-ease-out)]"
            >
              {summary.text}
            </span>
          </span>
        </div>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Timeline
 * -----------------------------------------------------------------------------------------------*/

function Meta({ at }: { at?: string }) {
  if (!at) return null
  return (
    <span className="text-chatcn-fg-subtle whitespace-nowrap">
      <span aria-hidden="true"> · </span>
      <span className="sr-only">, </span>
      {at}
    </span>
  )
}

function eventLine(e: IssueEvent): React.ReactNode {
  switch (e.type) {
    case "created":
      return (
        <>
          <ActorName actor={e.actor} /> created the issue
        </>
      )
    case "assigned":
      return e.to && e.to.name !== e.actor.name ? (
        <>
          <ActorName actor={e.actor} /> assigned <ActorName actor={e.to} />
        </>
      ) : (
        <>
          <ActorName actor={e.actor} /> took the issue
        </>
      )
    case "status":
      return (
        <>
          <ActorName actor={e.actor} /> moved to{" "}
          <span className="text-chatcn-fg font-medium">{STATUS_LABEL[e.to]}</span>
        </>
      )
    case "label":
      return (
        <>
          <ActorName actor={e.actor} /> added the label{" "}
          <span className="text-chatcn-fg font-medium">{e.label}</span>
        </>
      )
    case "pr":
      return e.actor ? (
        <>
          <ActorName actor={e.actor} /> opened a pull request
        </>
      ) : (
        "Pull request linked"
      )
    default:
      return null
  }
}

/** The 20 px mark on the rail: the actor's avatar, or a glyph for what changed. */
function RailMark({ event }: { event: IssueEvent }) {
  const ring = "shadow-[0_0_0_3px_var(--chatcn-bg)]"
  switch (event.type) {
    case "created":
    case "comment":
      return <IssueAvatar actor={event.actor} className={ring} />
    case "assigned":
      return <IssueAvatar actor={event.to ?? event.actor} className={ring} />
    case "status":
      return (
        <span className="bg-chatcn-bg grid size-5 place-items-center">
          <IssueStatusGlyph status={event.to} />
        </span>
      )
    case "label":
      return (
        <span className="bg-chatcn-bg text-chatcn-fg-subtle grid size-5 place-items-center">
          <TagIcon aria-hidden="true" className="size-3.5" />
        </span>
      )
    case "pr":
      return (
        <span className="bg-chatcn-bg text-chatcn-green grid size-5 place-items-center">
          <GitPullRequestIcon aria-hidden="true" className="size-3.5" />
        </span>
      )
  }
}

function TimelineItem({
  event,
  first,
  last,
  enter,
}: {
  event: IssueEvent
  first: boolean
  last: boolean
  enter: boolean
}) {
  const comment = event.type === "comment"
  // Where the mark's centre sits from the top of the row: the comment avatar lines up with the
  // card's header line.
  const center = comment ? 22 : 10
  const actor = "actor" in event ? event.actor : undefined
  return (
    <li
      data-slot="issue-thread-event"
      data-type={event.type}
      data-actor={actor?.kind}
      data-enter={enter ? "" : undefined}
      className={cn(
        "relative grid min-w-0 grid-cols-[20px_minmax(0,1fr)] gap-x-3",
        comment || event.type === "pr" ? "pb-5" : "pb-3.5",
        enter &&
          "ease-chatcn-out transition-[opacity,translate] duration-[240ms] motion-reduce:transition-opacity starting:translate-y-1.5 starting:opacity-0 motion-reduce:starting:translate-y-0",
      )}
    >
      {/* The rail: into this mark from above, and on to the next one. */}
      {first ? null : (
        <span
          aria-hidden="true"
          className="bg-chatcn-border absolute start-[9.5px] top-0 w-px"
          style={{ height: center }}
        />
      )}
      <span
        aria-hidden="true"
        className={cn(
          "bg-chatcn-border absolute start-[9.5px] bottom-0 w-px",
          "ease-chatcn-out transition-opacity duration-[240ms] motion-reduce:transition-none",
          last ? "opacity-0" : "opacity-100",
        )}
        style={{ top: center }}
      />
      <span className="relative z-[1] flex justify-center" style={{ paddingTop: center - 10 }}>
        <RailMark event={event} />
      </span>
      {comment ? (
        <article
          data-slot="issue-thread-comment"
          data-actor={event.actor.kind}
          aria-busy={event.streaming || undefined}
          className="bg-chatcn-card rounded-chatcn-lg shadow-chatcn-border min-w-0 px-3.5 pt-3 pb-3 forced-colors:border forced-colors:border-[CanvasText]"
        >
          <p className="chatcn-text-13 min-w-0">
            <ActorName actor={event.actor} />
            <Meta at={event.at} />
          </p>
          <div
            dir="auto"
            className="chatcn-text-14 text-chatcn-fg mt-1 leading-[22px] text-pretty [overflow-wrap:anywhere]"
          >
            {typeof event.body === "string" ? (
              <StreamText text={event.body} streaming={Boolean(event.streaming)} />
            ) : (
              event.body
            )}
          </div>
        </article>
      ) : (
        <div className="min-w-0">
          <p className="chatcn-text-13 text-chatcn-fg-muted min-h-5 text-pretty">
            {eventLine(event)}
            <Meta at={event.at} />
          </p>
          {event.type === "pr" ? <PullRequestBlock event={event} /> : null}
        </div>
      )}
    </li>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Sidebar facts
 * -----------------------------------------------------------------------------------------------*/

/**
 * The status as a pill whose fill follows the label: the fill is a full width shape clipped to
 * the label's measured width, so a new status reshapes it with `clip-path` alone while the word
 * crosses over and the disc in the glyph sweeps.
 */
function StatusPill({ status }: { status: IssueStatus }) {
  const contentRef = React.useRef<HTMLSpanElement>(null)
  const [w, setW] = React.useState<number | null>(null)
  const first = React.useRef(true)
  const prevStatus = React.useRef(status)
  const changed = prevStatus.current !== status
  if (changed) {
    prevStatus.current = status
    first.current = false
  }
  // The fill only animates once it has its first width, so it never shrinks in on mount.
  const [ready, setReady] = React.useState(false)
  React.useLayoutEffect(() => {
    const el = contentRef.current
    if (!el) return
    setW(el.offsetWidth)
  }, [status])
  React.useEffect(() => {
    if (w === null || ready) return
    const id = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(id)
  }, [w, ready])
  return (
    <span
      data-slot="issue-thread-status"
      data-status={status}
      className="relative inline-flex h-6 max-w-full items-center"
    >
      <span
        aria-hidden="true"
        className={cn(
          "bg-chatcn-fill absolute inset-y-0 start-0 w-[180px]",
          "[clip-path:inset(0_calc(100%-var(--pill-w,100%))_0_0_round_12px)] rtl:[clip-path:inset(0_0_0_calc(100%-var(--pill-w,100%))_round_12px)]",
          ready &&
            "ease-chatcn-out transition-[clip-path] duration-[260ms] motion-reduce:transition-none",
          "forced-colors:hidden",
        )}
        style={{ "--pill-w": w === null ? "100%" : `${w}px` } as React.CSSProperties}
      />
      <span
        ref={contentRef}
        className="chatcn-text-13 text-chatcn-fg relative inline-flex h-6 items-center gap-1.5 ps-[7px] pe-2.5 font-medium whitespace-nowrap forced-colors:border forced-colors:border-[CanvasText]"
      >
        <IssueStatusGlyph status={status} />
        <span className="sr-only">Status: </span>
        <span
          key={status}
          aria-live="polite"
          className={cn(
            // The new word swaps in at once: the pill never shows an empty frame between words.
            !first.current && "motion-safe:animate-[chatcn-swap_200ms_var(--chatcn-ease-out)]",
          )}
        >
          {STATUS_LABEL[status]}
        </span>
      </span>
    </span>
  )
}

function PriorityBars({ level }: { level: 0 | 1 | 2 | 3 }) {
  return (
    <span
      aria-hidden="true"
      data-slot="issue-thread-priority-bars"
      // A level meter reads low to high left to right in every language.
      dir="ltr"
      className="flex size-3.5 shrink-0 items-end justify-center gap-[2px] pb-[1.5px]"
    >
      {[5, 8, 11].map((h, i) => (
        <span
          key={h}
          className={cn(
            "w-[3px] rounded-[1px]",
            i < level ? "bg-chatcn-fg-muted" : "bg-chatcn-fill-active",
          )}
          style={{ height: h }}
        />
      ))}
    </span>
  )
}

function Swap({ id, children }: { id: string; children: React.ReactNode }) {
  const first = React.useRef(id)
  const changed = React.useRef(false)
  if (first.current !== id) changed.current = true
  return (
    <span
      key={id}
      className={cn(
        "flex min-w-0 items-center gap-2",
        changed.current && "motion-safe:animate-[chatcn-swap_200ms_var(--chatcn-ease-out)]",
      )}
    >
      {children}
    </span>
  )
}

function Facts({
  status,
  assignee,
  working,
  labels,
  priority,
  pr,
  narrow,
}: {
  status: IssueStatus
  assignee?: IssueActor
  working: boolean
  labels?: string[]
  priority: 0 | 1 | 2 | 3
  pr?: Extract<IssueEvent, { type: "pr" }>
  narrow: boolean
}) {
  const summary = pr?.checks.length ? checksSummary(pr.checks) : null
  const row = narrow
    ? "flex min-w-0 flex-col gap-1"
    : "grid min-h-8 min-w-0 grid-cols-[84px_minmax(0,1fr)] items-center gap-x-3 py-1"
  const term = "chatcn-text-13 text-chatcn-fg-subtle"
  const value = "chatcn-text-13 text-chatcn-fg flex min-h-6 min-w-0 items-center"
  return (
    <dl
      data-slot="issue-thread-facts"
      className={cn(narrow ? "grid grid-cols-2 gap-x-4 gap-y-4" : "flex flex-col")}
    >
      <div className={row}>
        <dt className={term}>Status</dt>
        <dd className={value}>
          <StatusPill status={status} />
        </dd>
      </div>
      <div className={row}>
        <dt className={term}>Assignee</dt>
        <dd data-slot="issue-thread-assignee" className={value}>
          <Swap id={assignee?.name ?? "none"}>
            {assignee ? (
              <>
                <IssueAvatar actor={assignee} />
                <span data-actor={assignee.kind} className="min-w-0 truncate">
                  {assignee.name}
                </span>
                <span
                  className={cn(
                    "text-chatcn-fg-subtle grid size-3.5 shrink-0 place-items-center",
                    "ease-chatcn-out transition-opacity duration-200",
                    working && assignee.kind === "agent" ? "opacity-100" : "opacity-0",
                  )}
                >
                  {/* Kept mounted for agents so it fades out rather than vanishing. */}
                  {assignee.kind === "agent" ? (
                    <Spinner label={working ? "Working" : undefined} className="text-chatcn-blue" />
                  ) : null}
                </span>
              </>
            ) : (
              <>
                <span
                  aria-hidden="true"
                  className="border-chatcn-border-strong size-5 shrink-0 rounded-full border border-dashed"
                />
                <span className="text-chatcn-fg-subtle">Unassigned</span>
              </>
            )}
          </Swap>
        </dd>
      </div>
      <div className={row}>
        <dt className={term}>Priority</dt>
        <dd className={cn(value, "gap-2")}>
          <PriorityBars level={priority} />
          <span className={priority ? undefined : "text-chatcn-fg-subtle"}>
            {PRIORITY_LABEL[priority]}
          </span>
        </dd>
      </div>
      <div className={cn(row, !narrow && "items-start")}>
        <dt className={cn(term, !narrow && "pt-0.5")}>Labels</dt>
        <dd className={cn(value, "flex-wrap gap-1")}>
          {labels?.length ? (
            labels.map((l) => (
              <span
                key={l}
                className="chatcn-text-12 text-chatcn-fg-muted shadow-chatcn-border inline-flex h-6 items-center rounded-full px-2.5 font-medium"
              >
                {l}
              </span>
            ))
          ) : (
            <span className="text-chatcn-fg-subtle">None</span>
          )}
        </dd>
      </div>
      <div className={row}>
        <dt className={term}>Linked PR</dt>
        <dd data-slot="issue-thread-linked-pr" className={value}>
          <Swap id={pr ? String(pr.number) : "none"}>
            {pr ? (
              <>
                <span title={pr.title} className="shrink-0 tabular-nums">
                  #{pr.number}
                </span>
                {summary ? (
                  <span className="text-chatcn-fg-muted flex min-w-0 items-center gap-1.5">
                    <CheckGlyph state={summary.phase} />
                    <span className="truncate">{PHASE_WORD[summary.phase]}</span>
                  </span>
                ) : null}
              </>
            ) : (
              <span className="text-chatcn-fg-subtle">None</span>
            )}
          </Swap>
        </dd>
      </div>
    </dl>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Chrome and composer
 * -----------------------------------------------------------------------------------------------*/

function BrowserChrome({ address }: { address: string }) {
  return (
    <div
      data-slot="issue-thread-chrome"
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

function Composer({
  mode,
  placeholder,
  onComment,
}: {
  mode: "static" | "live"
  placeholder: string
  onComment?: (text: string) => void
}) {
  const [text, setText] = React.useState("")
  const live = mode === "live"
  const send = () => {
    const t = text.trim()
    if (!t) return
    onComment?.(t)
    setText("")
  }
  return (
    <form
      data-slot="issue-thread-composer"
      data-composer={mode}
      inert={!live}
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
      className="bg-chatcn-card rounded-chatcn-lg shadow-chatcn-border focus-within:shadow-chatcn-input-focus flex flex-col transition-shadow duration-150 forced-colors:border forced-colors:border-[CanvasText]"
    >
      <textarea
        aria-label="Comment"
        rows={1}
        value={text}
        readOnly={!live}
        tabIndex={live ? undefined : -1}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
            e.preventDefault()
            send()
          }
        }}
        className="chatcn-text-14 text-chatcn-fg placeholder:text-chatcn-fg-subtle min-h-11 w-full resize-none bg-transparent px-3.5 pt-3 pb-1 outline-none"
      />
      <div className="flex items-center justify-between gap-2 p-2 ps-2">
        <Button size="icon-sm" type="button" aria-label="Attach a file" tabIndex={live ? 0 : -1}>
          <PaperclipIcon />
        </Button>
        <Button
          size="sm"
          variant="outline"
          type="submit"
          disabled={live && !text.trim()}
          tabIndex={live ? 0 : -1}
        >
          Comment
        </Button>
      </div>
    </form>
  )
}

/* -------------------------------------------------------------------------------------------------
 * IssueThread
 * -----------------------------------------------------------------------------------------------*/

/**
 * An issue tracker page where the assignee can be an agent: the breadcrumb, title and
 * description, an activity timeline on a 1 px rail (created, assigned, status, label, comment and
 * pull request events), a sidebar of facts and a comment box. Agents have square avatars and
 * people round ones. Under a 760 px viewport the sidebar becomes a two column fact list under
 * the title. Everything lays out at the true `viewport` and scales to fit.
 */
function IssueThread({
  viewport = ISSUE_VIEWPORT,
  bezel = "hairline",
  radius = 12,
  screenClassName,
  safe,
  issue,
  events,
  status,
  assignee,
  working = false,
  labels,
  priority = 0,
  chrome = "browser",
  address,
  composer = "static",
  onComment,
  placeholder = "Leave a comment…",
  clearing = false,
  ...props
}: IssueThreadProps) {
  const narrow = viewport.width < NARROW
  const titleId = React.useId()
  const reduced = useReducedMotion()
  const pr = React.useMemo(() => {
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i]
      if (e?.type === "pr") return e
    }
    return undefined
  }, [events])

  // Events present at mount show at once; later ones enter.
  const lowest = React.useRef(events.length)
  if (events.length < lowest.current) lowest.current = events.length
  const enterFrom = lowest.current

  // The activity follows new events while the reader is at the bottom.
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const contentRef = React.useRef<HTMLDivElement>(null)
  const atBottom = React.useRef(true)
  // The activity joins the tab order exactly when it overflows, so keys can scroll it.
  const [scrollable, setScrollable] = React.useState(false)
  React.useEffect(() => {
    const body = scrollRef.current
    const content = contentRef.current
    if (!body || !content || typeof ResizeObserver === "undefined") return
    let last = content.offsetHeight
    const ro = new ResizeObserver(() => {
      const h = content.offsetHeight
      const grew = h > last
      last = h
      setScrollable(body.scrollHeight > body.clientHeight + 1)
      if (grew && atBottom.current && body.scrollHeight > body.clientHeight) {
        body.scrollTo({ top: body.scrollHeight, behavior: reduced ? "auto" : "smooth" })
      }
    })
    ro.observe(content)
    return () => ro.disconnect()
  }, [reduced])

  const facts = (
    <Facts
      status={status}
      assignee={assignee}
      working={working}
      labels={labels}
      priority={priority}
      pr={pr}
      narrow={narrow}
    />
  )

  return (
    <FrameLite
      slot="issue-thread"
      viewport={viewport}
      bezel={bezel}
      radius={radius}
      safe={safe}
      screenClassName={cn("bg-chatcn-bg text-chatcn-fg flex flex-col", screenClassName)}
      data-layout={narrow ? "narrow" : "wide"}
      data-status={status}
      {...props}
    >
      {chrome === "browser" ? (
        <BrowserChrome
          address={
            address ??
            `tracker.example.com/${issue.project.toLowerCase().replace(/\s+/g, "-")}/${issue.key}`
          }
        />
      ) : null}
      <div
        data-slot="issue-thread-page"
        className="flex min-h-0 flex-1 pt-[var(--chatcn-safe-top,0px)]"
      >
        <main aria-labelledby={titleId} className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* biome-ignore lint/a11y/useSemanticElements: a named scroll region, not a document section */}
          <div
            ref={scrollRef}
            data-slot="issue-thread-scroll"
            tabIndex={scrollable ? 0 : -1}
            role="region"
            aria-label={`${issue.key} ${issue.title}`}
            onScroll={(e) => {
              const el = e.currentTarget
              atBottom.current = el.scrollHeight - el.clientHeight - el.scrollTop < 24
            }}
            className="chatcn-scroll chatcn-scroll-fade focus-visible:outline-chatcn-accent min-h-0 flex-1 overflow-y-auto outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid"
          >
            <div
              ref={contentRef}
              className={cn(
                "mx-auto w-full max-w-[680px]",
                narrow ? "px-5 pt-5 pb-4" : "box-content px-10 pt-7 pb-4",
              )}
            >
              <nav
                aria-label="Breadcrumb"
                data-slot="issue-thread-breadcrumb"
                className="chatcn-text-13 text-chatcn-fg-muted flex min-w-0 items-center gap-1"
              >
                <span className="truncate">{issue.project}</span>
                <ChevronRightIcon
                  aria-hidden="true"
                  className="text-chatcn-fg-faint size-3.5 shrink-0 rtl:-scale-x-100"
                />
                <span aria-current="page" className="shrink-0 tabular-nums">
                  {issue.key}
                </span>
              </nav>
              <h1
                id={titleId}
                dir="auto"
                className={cn(
                  "text-chatcn-fg mt-2.5 font-semibold text-balance [overflow-wrap:anywhere]",
                  narrow ? "text-[20px] leading-7 tracking-[-0.018em]" : "chatcn-text-24",
                )}
              >
                {issue.title}
              </h1>
              {narrow ? (
                <div className="border-chatcn-border mt-4 border-y py-4">{facts}</div>
              ) : null}
              {issue.description ? (
                <div
                  data-slot="issue-thread-description"
                  dir="auto"
                  className="chatcn-text-15 text-chatcn-fg-muted mt-3 text-pretty [overflow-wrap:anywhere]"
                >
                  {issue.description}
                </div>
              ) : null}
              <section aria-label="Activity" className="mt-8">
                <h2 className="chatcn-text-14 text-chatcn-fg font-medium">Activity</h2>
                <ol
                  data-slot="issue-thread-timeline"
                  data-clearing={clearing ? "" : undefined}
                  className={cn(
                    "mt-4 flex flex-col",
                    "ease-chatcn-out transition-opacity duration-200",
                    clearing ? "opacity-0" : "opacity-100",
                  )}
                >
                  {events.map((e, i) => (
                    <TimelineItem
                      key={`${i}-${e.type}`}
                      event={e}
                      first={i === 0}
                      last={i === events.length - 1}
                      enter={i >= enterFrom}
                    />
                  ))}
                </ol>
              </section>
            </div>
          </div>
          {composer === "none" ? null : (
            <div
              className={cn(
                "mx-auto w-full max-w-[680px] shrink-0 pb-[calc(20px+var(--chatcn-safe-bottom,0px))]",
                narrow ? "px-5 pt-2" : "box-content px-10 pt-2",
              )}
            >
              <Composer mode={composer} placeholder={placeholder} onComment={onComment} />
            </div>
          )}
        </main>
        {narrow ? null : (
          <aside
            aria-label="Details"
            data-slot="issue-thread-sidebar"
            className="border-chatcn-border w-[260px] shrink-0 border-s px-5 pt-6"
          >
            {facts}
          </aside>
        )}
      </div>
    </FrameLite>
  )
}

export type {
  IssueActor,
  IssueCheck,
  IssueCheckState,
  IssueComposer,
  IssueEvent,
  IssueStatus,
  IssueThreadIssue,
  IssueThreadProps,
}
export { IssueAvatar, IssueStatusGlyph, IssueThread }
