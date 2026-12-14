"use client"

import * as React from "react"
import { StreamingCaret } from "@/components/ui/chatcn/streaming-caret"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { VoiceOrb, type VoiceOrbState } from "@/components/ui/chatcn/voice-orb"
import {
  approach,
  type ChatcnLevel,
  readLevel,
  useChatcnPrefersReducedMotion,
} from "@/hooks/use-chatcn-voice-canvas"
import { FrameLite, type FrameLiteProps } from "@/lib/chatcn-frames"
import {
  CaptionsIcon,
  MicIcon,
  MicOffIcon,
  MonitorIcon,
  PhoneOffIcon,
  UsersIcon,
  VideoIcon,
  VideoOffIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/** Five calm tile tones, taken from the theme's status hues and mixed far toward the stage. */
type MeetingTone = 1 | 2 | 3 | 4 | 5

interface MeetingPerson {
  id: string
  name: string
  /** One or two letters for the tile. */
  initials: string
  /** Default: picked from the position in the list. */
  tone?: MeetingTone
  muted?: boolean
  /** The person viewing the call: the tile reads "You" and follows the mic button. */
  self?: boolean
}

interface MeetingAssistant {
  name: string
  /** The orb's state. Default `listening`. */
  state?: VoiceOrbState
  /** The orb's level. A getter animates at 60 fps without re-rendering. */
  level?: ChatcnLevel
}

interface MeetingCaption {
  id: string
  /** Who said it, as shown in the captions bar. */
  speaker: string
  /** What has been heard so far. Append to it; the bar rolls up as lines fill. */
  text: string
  /** Still being spoken. Screen readers hear a caption once it is no longer live. */
  live?: boolean
}

type MeetingNoteKind = "decision" | "action"

interface MeetingNote {
  id: string
  kind: MeetingNoteKind
  text: string
  /** Meeting time it came up, such as `12:04`. */
  at: string
  /** Words append at 40 ms each while true. */
  streaming?: boolean
}

interface MeetingGridProps
  extends FrameLiteProps,
    Omit<React.ComponentProps<"div">, "children" | "title"> {
  people: MeetingPerson[]
  /** The note taking assistant's tile, last in the grid. */
  assistant?: MeetingAssistant
  /** Id of the person speaking. Their tile wears the ring. */
  speaking?: string | null
  /** The speaker's level from 0 to 1, or a getter. The ring's opacity follows it. */
  level?: ChatcnLevel
  captions?: MeetingCaption[]
  notes?: MeetingNote[]
  /** The meeting name in the control bar. */
  title?: string
  /** Time since the meeting started, such as `12:04`. */
  elapsed?: string
  /** Captions shown at first. Default true; the captions button toggles them. */
  defaultCaptions?: boolean
  onLeave?: () => void
  /** Fades the captions and the notes added since mount, such as before a demo loop restarts. */
  clearing?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Constants
 * -----------------------------------------------------------------------------------------------*/

const MEETING_VIEWPORT = { width: 1280, height: 760 }
/** Under this viewport width the notes move under the stage. */
const NARROW = 760
const NOTES_WIDTH = 340
const WORD_MS = 40

const TONES: Record<MeetingTone, string> = {
  1: "[--mg-tone:var(--chatcn-blue)]",
  2: "[--mg-tone:var(--chatcn-teal)]",
  3: "[--mg-tone:var(--chatcn-purple)]",
  4: "[--mg-tone:var(--chatcn-amber)]",
  5: "[--mg-tone:var(--chatcn-green)]",
}

/**
 * The stage is near black in both themes: the foreground at 96% in light, the canvas lifted by 4%
 * of the foreground in dark, so both land on the same lightness. Tiles sit one step above it. The
 * ring is the primary, lifted until it reads on the stage, so the ink theme gets a light ring and
 * a coloured theme keeps its hue.
 */
const STAGE_VARS = cn(
  "[--mg-stage:color-mix(in_oklab,var(--chatcn-fg)_96%,var(--chatcn-bg))]",
  "dark:[--mg-stage:color-mix(in_oklab,var(--chatcn-bg)_96%,var(--chatcn-fg))]",
  "[--mg-tile:color-mix(in_oklab,var(--mg-stage),var(--chatcn-on-media)_7%)]",
  "[--mg-ink:var(--chatcn-on-media)]",
  "[--mg-ink-muted:color-mix(in_oklab,var(--chatcn-on-media)_72%,var(--mg-stage))]",
  "[--mg-ring:color-mix(in_oklab,var(--chatcn-on-media)_88%,var(--mg-stage))]",
  // design-lint-ignore-next-line derived from the primary token, lifted so it reads on the stage
  "supports-[color:oklch(from_red_l_c_h)]:[--mg-ring:oklch(from_var(--chatcn-primary)_max(l,0.86)_c_h)]",
)

const onStageFocus =
  "outline-none focus-visible:[outline:2px_solid_var(--mg-ring)] focus-visible:[outline-offset:2px]"

/* -------------------------------------------------------------------------------------------------
 * Speaking ring
 * -----------------------------------------------------------------------------------------------*/

/**
 * The 2 px ring on the speaking tile. Its opacity follows the level from 0.4 to 1, read once per
 * frame, rising fast and falling slowly so it breathes with the voice instead of flickering
 * between syllables. It eases out when the speaker stops and the loop sleeps once it is gone.
 * Under reduced motion the ring is a steady 1 while speaking.
 */
function SpeakingRing({
  speaking,
  level,
  reduced,
}: {
  speaking: boolean
  level?: ChatcnLevel
  reduced: boolean
}) {
  const ref = React.useRef<HTMLSpanElement>(null)
  const value = React.useRef(0)
  const levelRef = React.useRef(level)
  levelRef.current = level

  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    if (reduced) {
      value.current = speaking ? 1 : 0
      el.style.opacity = String(value.current)
      return
    }
    let raf = 0
    let last = 0
    const tick = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60
      last = now
      const heard = Math.min(1, readLevel(levelRef.current) / 0.7)
      const target = speaking ? 0.4 + 0.6 * heard : 0
      const rate = target > value.current ? 16 : speaking ? 4 : 9
      value.current = approach(value.current, target, rate, dt)
      el.style.opacity = value.current.toFixed(3)
      if (!speaking && value.current < 0.004) {
        value.current = 0
        el.style.opacity = "0"
        return
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [speaking, reduced])

  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-slot="meeting-grid-ring"
      className="rounded-chatcn-lg pointer-events-none absolute inset-0 shadow-[inset_0_0_0_2px_var(--mg-ring)] forced-colors:border-2 forced-colors:border-[Highlight]"
      style={{ opacity: 0 }}
    />
  )
}

/* -------------------------------------------------------------------------------------------------
 * Tiles
 * -----------------------------------------------------------------------------------------------*/

function NameChip({ children, muted }: { children: React.ReactNode; muted?: boolean }) {
  return (
    <span
      data-slot="meeting-grid-name"
      className="rounded-chatcn-xs chatcn-text-13 bg-chatcn-on-media-shadow absolute start-2 bottom-2 inline-flex h-6 max-w-[calc(100%-16px)] items-center gap-1.5 px-2 font-medium text-[var(--mg-ink)] forced-colors:border"
    >
      {muted ? (
        <MicOffIcon aria-label="Muted" className="-ms-0.5 size-3.5 shrink-0 text-[var(--mg-ink)]" />
      ) : null}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  )
}

function PersonTile({
  person,
  index,
  speaking,
  level,
  muted,
  reduced,
  compact,
  style,
}: {
  style: React.CSSProperties
  person: MeetingPerson
  index: number
  speaking: boolean
  level?: ChatcnLevel
  muted: boolean
  reduced: boolean
  compact: boolean
}) {
  const tone = person.tone ?? (((index % 5) + 1) as MeetingTone)
  const label = person.self ? "You" : person.name
  return (
    <li
      data-slot="meeting-grid-tile"
      data-speaking={speaking ? "" : undefined}
      data-muted={muted ? "" : undefined}
      aria-label={`${person.self ? `${person.name} (you)` : person.name}${muted ? ", muted" : ""}${speaking ? ", speaking" : ""}`}
      style={style}
      className={cn(
        "rounded-chatcn-lg relative grid min-w-0 place-items-center overflow-hidden",
        "bg-[color-mix(in_oklab,var(--mg-tone)_12%,var(--mg-tile))] forced-colors:border",
        TONES[tone],
      )}
    >
      <span
        aria-hidden="true"
        data-slot="meeting-grid-initials"
        className={cn(
          "grid place-items-center rounded-full font-medium text-[var(--mg-ink)] select-none",
          "bg-[color-mix(in_oklab,var(--mg-tone)_44%,var(--mg-tile))]",
          compact
            ? "size-[52px] text-[19px] leading-none tracking-[-0.01em]"
            : "size-[72px] text-[26px] leading-none tracking-[-0.015em]",
        )}
      >
        {person.initials}
      </span>
      <NameChip muted={muted}>{label}</NameChip>
      <SpeakingRing speaking={speaking} level={level} reduced={reduced} />
    </li>
  )
}

function AssistantTile({
  assistant,
  compact,
  reduced,
  style,
}: {
  style: React.CSSProperties
  assistant: MeetingAssistant
  compact: boolean
  reduced: boolean
}) {
  const state = assistant.state ?? "listening"
  return (
    <li
      data-slot="meeting-grid-assistant"
      data-state={state}
      aria-label={`${assistant.name}, taking notes`}
      style={style}
      className="rounded-chatcn-lg relative grid min-w-0 place-items-center overflow-hidden bg-[var(--mg-tile)] forced-colors:border"
    >
      <VoiceOrb
        state={state}
        level={assistant.level}
        size={compact ? 64 : 96}
        reducedMotion={reduced || undefined}
        label={`${assistant.name}: ${state}`}
        className="text-[var(--mg-ink)]"
      />
      <NameChip>{`${assistant.name}, taking notes`}</NameChip>
    </li>
  )
}

/** Columns and rows for `n` tiles: 1, 2 across, 2 by 2, then 3 by 2, then 3 by 3. */
function gridShape(n: number, narrow: boolean) {
  if (n <= 1) return { cols: 1, rows: 1 }
  if (n === 2) return narrow ? { cols: 1, rows: 2 } : { cols: 2, rows: 1 }
  if (n <= 4) return { cols: 2, rows: 2 }
  if (n <= 6) return narrow ? { cols: 2, rows: 3 } : { cols: 3, rows: 2 }
  return { cols: 3, rows: Math.ceil(n / 3) }
}

/* -------------------------------------------------------------------------------------------------
 * Captions
 * -----------------------------------------------------------------------------------------------*/

/**
 * Two lines of captions at the bottom of the stage. Text appends as it is heard; when a word
 * starts a new line, the block rolls up one line from where it was (a measured transform, so an
 * earlier roll still in flight is continued, never restarted). Screen readers hear each caption
 * once, when it is no longer live.
 */
function CaptionsBar({
  captions,
  reduced,
  narrow,
  clearing,
}: {
  captions: MeetingCaption[]
  reduced: boolean
  narrow: boolean
  clearing: boolean
}) {
  const inner = React.useRef<HTMLDivElement>(null)
  const lastH = React.useRef(0)
  const shown = captions.slice(-3)

  React.useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    const h = el.offsetHeight
    const grew = h - lastH.current
    lastH.current = h
    if (grew <= 0 || reduced || h === grew) {
      if (grew < 0) {
        el.style.transition = "none"
        el.style.transform = ""
      }
      return
    }
    // Continue from wherever an earlier roll has got to.
    const current = new DOMMatrixReadOnly(getComputedStyle(el).transform).m42
    el.style.transition = "none"
    el.style.transform = `translateY(${current + grew}px)`
    void el.offsetHeight
    el.style.transition = "transform 240ms var(--chatcn-ease-out)"
    el.style.transform = "translateY(0px)"
  })

  return (
    <div
      data-slot="meeting-grid-captions"
      role="log"
      aria-label="Captions"
      className={cn(
        "flex shrink-0 justify-center",
        narrow ? "h-[60px] px-4 pt-2.5 pb-2.5" : "h-[68px] px-6 pt-2.5 pb-2.5",
        "ease-chatcn-out transition-opacity duration-200",
        clearing ? "opacity-0" : "opacity-100",
      )}
    >
      <div
        className={cn(
          "flex w-full max-w-[720px] flex-col justify-end overflow-hidden",
          narrow ? "h-10" : "h-12",
        )}
      >
        <div ref={inner} className="will-change-transform">
          {shown.map((c) => (
            <p
              key={c.id}
              data-slot="meeting-grid-caption"
              data-live={c.live ? "" : undefined}
              dir="auto"
              className={cn(
                "text-pretty [overflow-wrap:anywhere] text-[var(--mg-ink-muted)]",
                narrow ? "text-[14px] leading-5" : "text-[16px] leading-6",
              )}
            >
              <span aria-hidden="true">
                <span className="font-semibold text-[var(--mg-ink)]">{c.speaker}</span> {c.text}
              </span>
              {c.live ? null : <span className="sr-only">{`${c.speaker}: ${c.text}`}</span>}
            </p>
          ))}
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Notes
 * -----------------------------------------------------------------------------------------------*/

/**
 * A note arriving word by word, 40 ms a word, with no effect on the words. The words still to
 * come are laid out and invisible from the first frame, so lines never rewrap and the row is its
 * final height before the first word shows.
 */
function StreamWords({ text, streaming }: { text: string; streaming: boolean }) {
  const words = React.useMemo(() => text.split(/(\s+)/).filter(Boolean), [text])
  const total = words.length
  const [shown, setShown] = React.useState(streaming ? 0 : total)
  const playing = React.useRef(streaming)
  if (streaming) playing.current = true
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

/**
 * One note. A note added after mount opens its row (grid rows 0fr to 1fr, so the section below
 * glides down rather than jumping) and fades in; the words then append.
 */
function NoteRow({
  note,
  enter,
  reduced,
  clearing,
}: {
  note: MeetingNote
  enter: boolean
  reduced: boolean
  clearing: boolean
}) {
  const [open, setOpen] = React.useState(!enter)
  React.useEffect(() => {
    if (open) return
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setOpen(true)))
    return () => cancelAnimationFrame(id)
  }, [open])
  return (
    <li
      data-slot="meeting-grid-note"
      data-kind={note.kind}
      data-state={note.streaming ? "streaming" : "done"}
      className={cn(
        "grid",
        reduced
          ? "ease-chatcn-out transition-opacity duration-150"
          : "ease-chatcn-out transition-[grid-template-rows,opacity] duration-[240ms]",
        open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        open && !(enter && clearing) ? "opacity-100" : "opacity-0",
        reduced && "grid-rows-[1fr]",
      )}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="flex items-start gap-2.5 pb-3">
          <span aria-hidden="true" className="flex h-5 w-4 shrink-0 items-center justify-center">
            {note.kind === "action" ? (
              <span className="rounded-chatcn-xs border-chatcn-border-strong size-3.5 border-[1.5px]" />
            ) : (
              <span className="bg-chatcn-fg-faint size-1.5 rounded-full forced-colors:bg-[CanvasText]" />
            )}
          </span>
          <p
            dir="auto"
            className="chatcn-text-14 text-chatcn-fg min-w-0 flex-1 text-pretty [overflow-wrap:anywhere]"
          >
            <StreamWords text={note.text} streaming={!!note.streaming} />
          </p>
          <time
            data-slot="meeting-grid-note-time"
            className="rounded-chatcn-xs bg-chatcn-fill text-chatcn-fg-subtle mt-px inline-flex h-[18px] shrink-0 items-center px-1.5 text-[12px] leading-none font-medium tabular-nums"
          >
            {note.at}
          </time>
        </div>
      </div>
    </li>
  )
}

function NotesSection({
  title,
  notes,
  enterFrom,
  reduced,
  clearing,
}: {
  title: string
  notes: MeetingNote[]
  enterFrom: Set<string>
  reduced: boolean
  clearing: boolean
}) {
  return (
    <section aria-label={title} data-slot="meeting-grid-notes-section" className="mt-5 first:mt-0">
      <h3 className="chatcn-text-13 text-chatcn-fg-subtle mb-2.5 font-medium">{title}</h3>
      {notes.length ? (
        <ol className="flex flex-col">
          {notes.map((n) => (
            <NoteRow
              key={n.id}
              note={n}
              enter={enterFrom.has(n.id)}
              reduced={reduced}
              clearing={clearing}
            />
          ))}
        </ol>
      ) : (
        <p className="chatcn-text-13 text-chatcn-fg-subtle pb-3">None yet</p>
      )}
    </section>
  )
}

function NotesPanel({
  notes,
  assistant,
  title,
  narrow,
  reduced,
  clearing,
}: {
  notes: MeetingNote[]
  assistant?: MeetingAssistant
  title?: string
  narrow: boolean
  reduced: boolean
  clearing: boolean
}) {
  // Notes present at mount show at once; later ones open their row.
  const initial = React.useRef<Set<string> | null>(null)
  if (initial.current === null) initial.current = new Set(notes.map((n) => n.id))
  const enterFrom = React.useMemo(
    () => new Set(notes.filter((n) => !initial.current?.has(n.id)).map((n) => n.id)),
    [notes],
  )
  const decisions = notes.filter((n) => n.kind === "decision")
  const actions = notes.filter((n) => n.kind === "action")

  // The list joins the tab order exactly when it overflows, so keys can scroll it.
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const [scrollable, setScrollable] = React.useState(false)
  React.useEffect(() => {
    const el = scrollRef.current
    const content = el?.firstElementChild
    if (!el || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(() => setScrollable(el.scrollHeight > el.clientHeight + 1))
    ro.observe(el)
    if (content) ro.observe(content)
    return () => ro.disconnect()
  }, [])

  // Screen readers hear each note once, when it has finished arriving.
  const [said, setSaid] = React.useState("")
  const heard = React.useRef(new Set(notes.filter((n) => !n.streaming).map((n) => n.id)))
  React.useEffect(() => {
    for (const n of notes) {
      if (n.streaming || heard.current.has(n.id)) continue
      heard.current.add(n.id)
      setSaid(`${n.kind === "action" ? "Action item" : "Decision"}: ${n.text}`)
    }
  }, [notes])

  return (
    <aside
      aria-label="Notes"
      data-slot="meeting-grid-notes"
      className={cn(
        "bg-chatcn-bg text-chatcn-fg flex min-h-0 flex-col",
        narrow ? "border-chatcn-border flex-1 border-t" : "border-chatcn-border shrink-0 border-s",
      )}
      style={narrow ? undefined : { width: NOTES_WIDTH }}
    >
      <header className={cn("shrink-0", narrow ? "px-4 pt-4 pb-3" : "px-5 pt-5 pb-4")}>
        <h2 className="chatcn-text-15 text-chatcn-fg font-semibold">Notes</h2>
        <p className="chatcn-text-13 text-chatcn-fg-subtle mt-0.5 truncate">
          {assistant ? `${assistant.name} is taking notes` : title}
        </p>
      </header>
      <div
        ref={scrollRef}
        tabIndex={scrollable ? 0 : -1}
        {...(scrollable ? { role: "region", "aria-label": "Notes list" } : null)}
        className={cn(
          "chatcn-scroll min-h-0 flex-1 overflow-y-auto outline-none focus-visible:[outline:2px_solid_var(--chatcn-accent)] focus-visible:[outline-offset:-2px]",
          narrow ? "px-4 pb-[calc(16px+var(--chatcn-safe-bottom,0px))]" : "px-5 pb-5",
        )}
      >
        <div>
          {notes.length === 0 ? (
            <p
              data-slot="meeting-grid-notes-empty"
              className="chatcn-text-14 text-chatcn-fg-subtle text-pretty"
            >
              Decisions and action items appear here as they come up in the call.
            </p>
          ) : (
            <>
              <NotesSection
                title="Decisions"
                notes={decisions}
                enterFrom={enterFrom}
                reduced={reduced}
                clearing={clearing}
              />
              <NotesSection
                title="Action items"
                notes={actions}
                enterFrom={enterFrom}
                reduced={reduced}
                clearing={clearing}
              />
            </>
          )}
        </div>
      </div>
      <span aria-live="polite" className="sr-only">
        {said}
      </span>
    </aside>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Control bar
 * -----------------------------------------------------------------------------------------------*/

function RoundToggle({
  label,
  pressed,
  inverted,
  onClick,
  children,
}: {
  label: string
  pressed: boolean
  /** Off states the room should notice (mic, camera) invert: a light disc with a dark glyph. */
  inverted?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        onClick={onClick}
        className={cn(
          "relative grid size-10 shrink-0 place-items-center rounded-full [&_svg]:size-5 [@media(pointer:coarse)]:size-11",
          // The hit area reaches into the gaps, so it stays 44 px when a small embed scales the call down.
          "before:absolute before:-inset-1 before:rounded-full",
          "ease-chatcn-out transition-[background-color,color,scale] duration-150 active:scale-[0.97]",
          inverted
            ? "bg-[var(--mg-ink)] text-[var(--mg-stage)]"
            : pressed
              ? "bg-[color-mix(in_oklab,var(--mg-ring)_30%,var(--mg-stage))] text-[var(--mg-ink)]"
              : "bg-[color-mix(in_oklab,var(--mg-ink)_10%,var(--mg-stage))] text-[var(--mg-ink)] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[color-mix(in_oklab,var(--mg-ink)_16%,var(--mg-stage))]",
          "forced-colors:border forced-colors:aria-pressed:bg-[Highlight] forced-colors:aria-pressed:text-[HighlightText]",
          onStageFocus,
        )}
      >
        {children}
      </button>
    </Tooltip>
  )
}

function ControlBar({
  title,
  elapsed,
  count,
  narrow,
  micOn,
  cameraOn,
  sharing,
  captionsOn,
  onMic,
  onCamera,
  onShare,
  onCaptions,
  onLeave,
}: {
  title?: string
  elapsed?: string
  count: number
  narrow: boolean
  micOn: boolean
  cameraOn: boolean
  sharing: boolean
  captionsOn: boolean
  onMic: () => void
  onCamera: () => void
  onShare: () => void
  onCaptions: () => void
  onLeave?: () => void
}) {
  return (
    <div
      data-slot="meeting-grid-controls"
      role="toolbar"
      aria-label="Call controls"
      className={cn("relative flex h-16 shrink-0 items-center", narrow ? "px-3" : "px-5")}
    >
      {narrow ? null : (
        <p className="chatcn-text-13 flex min-w-0 flex-1 items-center gap-2 text-[var(--mg-ink-muted)]">
          {elapsed ? (
            <span
              data-slot="meeting-grid-elapsed"
              className="font-medium text-[var(--mg-ink)] tabular-nums"
            >
              {elapsed}
            </span>
          ) : null}
          {elapsed && title ? <span aria-hidden="true">·</span> : null}
          {title ? <span className="min-w-0 truncate">{title}</span> : null}
        </p>
      )}
      <div
        className={cn(
          "flex items-center gap-2",
          narrow
            ? "w-full justify-center"
            : "absolute start-1/2 -translate-x-1/2 rtl:translate-x-1/2",
        )}
      >
        <RoundToggle
          label={micOn ? "Mute microphone" : "Unmute microphone"}
          pressed={!micOn}
          inverted={!micOn}
          onClick={onMic}
        >
          {micOn ? <MicIcon /> : <MicOffIcon />}
        </RoundToggle>
        <RoundToggle
          label={cameraOn ? "Turn camera off" : "Turn camera on"}
          pressed={!cameraOn}
          inverted={!cameraOn}
          onClick={onCamera}
        >
          {cameraOn ? <VideoIcon /> : <VideoOffIcon />}
        </RoundToggle>
        <RoundToggle
          label={sharing ? "Stop sharing" : "Share screen"}
          pressed={sharing}
          onClick={onShare}
        >
          <MonitorIcon />
        </RoundToggle>
        <RoundToggle
          label={captionsOn ? "Hide captions" : "Show captions"}
          pressed={captionsOn}
          onClick={onCaptions}
        >
          <CaptionsIcon />
        </RoundToggle>
        <button
          type="button"
          data-slot="meeting-grid-leave"
          onClick={onLeave}
          className={cn(
            "chatcn-text-14 relative ms-2 inline-flex h-10 shrink-0 items-center gap-2 rounded-full ps-3.5 pe-4 font-medium text-[var(--mg-ink)] [&_svg]:size-[18px] [@media(pointer:coarse)]:h-11",
            "before:absolute before:-inset-1 before:rounded-full",
            "shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--mg-ink)_28%,transparent)]",
            "ease-chatcn-out transition-[background-color,scale] duration-150 active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[color-mix(in_oklab,var(--mg-ink)_10%,var(--mg-stage))]",
            "forced-colors:border",
            onStageFocus,
          )}
        >
          <PhoneOffIcon />
          Leave
        </button>
      </div>
      {narrow ? null : (
        <p className="chatcn-text-13 flex flex-1 items-center justify-end gap-1.5 text-[var(--mg-ink-muted)] tabular-nums">
          <UsersIcon aria-hidden="true" className="size-4" />
          <span>
            {count}
            <span className="sr-only"> in the call</span>
          </span>
        </p>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * MeetingGrid
 * -----------------------------------------------------------------------------------------------*/

/**
 * A video call window with a note taking assistant: people as initials tiles on calm tones, a
 * 2 px speaking ring that follows the speaker's level, the assistant's tile with the voice orb,
 * two lines of captions that roll up, and a notes panel where decisions and action items arrive
 * with the meeting time they came up. Under a 760 px viewport the notes move under the stage.
 * Everything lays out at the true `viewport` and scales to fit.
 */
function MeetingGrid({
  viewport = MEETING_VIEWPORT,
  bezel = "hairline",
  radius = 12,
  screenClassName,
  safe,
  people,
  assistant,
  speaking = null,
  level,
  captions = [],
  notes = [],
  title,
  elapsed,
  defaultCaptions = true,
  onLeave,
  clearing = false,
  className,
  ...props
}: MeetingGridProps) {
  const narrow = viewport.width < NARROW
  const reduced = useChatcnPrefersReducedMotion()
  const self = people.find((p) => p.self)
  const [micOn, setMicOn] = React.useState(!self?.muted)
  const [cameraOn, setCameraOn] = React.useState(true)
  const [sharing, setSharing] = React.useState(false)
  const [captionsOn, setCaptionsOn] = React.useState(defaultCaptions)
  const tiles = people.length + (assistant ? 1 : 0)
  const { cols, rows } = gridShape(tiles, narrow)
  const tileStyle: React.CSSProperties = {
    width: `calc((100% - ${(cols - 1) * 8}px) / ${cols})`,
    height: `calc((100% - ${(rows - 1) * 8}px) / ${rows})`,
  }

  return (
    <FrameLite
      slot="meeting-grid"
      viewport={viewport}
      bezel={bezel}
      radius={radius}
      safe={safe}
      screenClassName={cn(
        "flex bg-[var(--mg-stage)]",
        narrow ? "flex-col" : "flex-row",
        STAGE_VARS,
        screenClassName,
      )}
      data-layout={narrow ? "narrow" : "wide"}
      aria-label={title ? `Call: ${title}` : "Call"}
      role="region"
      className={className}
      {...props}
    >
      <div
        data-slot="meeting-grid-stage"
        className={cn(
          "flex min-w-0 flex-col pt-[calc(12px+var(--chatcn-safe-top,0px))]",
          narrow ? "shrink-0" : "min-h-0 flex-1",
        )}
      >
        <ul
          aria-label="Participants"
          data-slot="meeting-grid-tiles"
          data-cols={cols}
          className={cn(
            "flex min-h-0 flex-wrap content-stretch justify-center gap-2 px-3",
            narrow ? "shrink-0" : "flex-1",
            !captionsOn && "pb-3",
          )}
          style={narrow ? { height: rows * 148 + (rows - 1) * 8 } : undefined}
        >
          {people.map((p, i) => (
            <PersonTile
              key={p.id}
              style={tileStyle}
              person={p}
              index={i}
              speaking={speaking === p.id}
              level={speaking === p.id ? level : undefined}
              muted={p.self ? !micOn : !!p.muted}
              reduced={reduced}
              compact={narrow}
            />
          ))}
          {assistant ? (
            <AssistantTile
              style={tileStyle}
              assistant={assistant}
              compact={narrow}
              reduced={reduced}
            />
          ) : null}
        </ul>
        {captionsOn ? (
          <CaptionsBar captions={captions} reduced={reduced} narrow={narrow} clearing={clearing} />
        ) : null}
        <ControlBar
          title={title}
          elapsed={elapsed}
          count={people.length}
          narrow={narrow}
          micOn={micOn}
          cameraOn={cameraOn}
          sharing={sharing}
          captionsOn={captionsOn}
          onMic={() => setMicOn((v) => !v)}
          onCamera={() => setCameraOn((v) => !v)}
          onShare={() => setSharing((v) => !v)}
          onCaptions={() => setCaptionsOn((v) => !v)}
          onLeave={onLeave}
        />
      </div>
      <NotesPanel
        notes={notes}
        assistant={assistant}
        title={title}
        narrow={narrow}
        reduced={reduced}
        clearing={clearing}
      />
    </FrameLite>
  )
}

export type {
  MeetingAssistant,
  MeetingCaption,
  MeetingGridProps,
  MeetingNote,
  MeetingNoteKind,
  MeetingPerson,
  MeetingTone,
}
export { MeetingGrid }
