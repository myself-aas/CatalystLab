"use client"

import * as React from "react"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { useDelayedPresence } from "@/components/ui/chatcn/thinking-indicator"
import { type FrameScriptStep, useFrameScript } from "@/lib/chatcn-frames"
import {
  ArrowUpIcon,
  BadgeCheckIcon,
  CheckIcon,
  ChevronLeftIcon,
  createIcon,
  LinkIcon,
  PlusIcon,
  ThumbsUpIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ThreadSide = "in" | "out"
type ThreadReactionIcon = "thumbs-up" | "heart" | "check"

interface ThreadCard {
  title: string
  domain: string
  /** The 120 px media slot. A quiet placeholder when left out. */
  media?: React.ReactNode
  href?: string
}

interface ThreadMessage {
  id: string
  from: ThreadSide
  text?: string
  /** A link card, drawn as its own bubble after the text. */
  card?: ThreadCard
  /** Who reacted defaults to the other side. */
  reaction?: { icon: ThreadReactionIcon; from?: ThreadSide }
  /** Under an outgoing message: "Delivered", "Read 9:42". */
  receipt?: string
}

type ThreadEvent =
  | { type: ThreadSide; id: string; text?: string; card?: ThreadCard }
  | { type: "typing"; ms: number }
  | { type: "react"; to: string; icon: ThreadReactionIcon; from?: ThreadSide }
  | { type: "receipt"; text: string }
  | { type: "wait"; ms: number }

type ThreadTint = "neutral" | "blue" | "green"

interface ThreadContact {
  name: string
  initials: string
  verified?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Geometry and motion
 * -----------------------------------------------------------------------------------------------*/

/** Bubble corners: 16 out in the open, 6 where a bubble touches the next one in a run. */
const R = 16
const R_RUN = 6
const EASE = "cubic-bezier(0.23, 1, 0.32, 1)"

/**
 * A critically damped spring that leaves with some speed: x = 1 - (1 + 0.4wt) e^-wt. It settles
 * without overshoot, as the kit's springs do, and still reads as a pop.
 */
const SPRING = `linear(${Array.from({ length: 17 }, (_, i) => {
  const t = (i / 16) * 8
  return Number((1 - (1 + 0.4 * t) * Math.exp(-t)).toFixed(4))
}).join(", ")})`

function reducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  )
}

/** The scale an element is drawn at, for frames that scale their screen. */
function drawnScale(el: HTMLElement) {
  return el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 0
}

const HeartIcon = createIcon("heart", [
  [
    "path",
    {
      d: "M12 19.5s-7.5-4.4-7.5-9.9a3.9 3.9 0 0 1 7.5-1.6 3.9 3.9 0 0 1 7.5 1.6c0 5.5-7.5 9.9-7.5 9.9",
    },
  ],
])

const REACTION_ICONS = { "thumbs-up": ThumbsUpIcon, heart: HeartIcon, check: CheckIcon }
const REACTION_LABELS = { "thumbs-up": "a thumbs up", heart: "a heart", check: "a check" }

/* -------------------------------------------------------------------------------------------------
 * Tail
 * -----------------------------------------------------------------------------------------------*/

/**
 * The tail of the last bubble in a run, drawn for the right side and mirrored for the left. One
 * soft hook: it leaves the side wall with the wall's own tangent 16 px up (the corner's full
 * sweep), curls out 6 px to a rounded tip just under the bubble, and its underside settles back
 * into the bottom edge level with it. It covers the bubble's corner and sits under the body in
 * the same fill, so the joins have no edge of their own.
 */
function Tail({
  side,
  shown,
  className,
}: {
  side: "left" | "right"
  shown: boolean
  className?: string
}) {
  return (
    <svg
      aria-hidden="true"
      data-slot="text-thread-tail"
      viewBox="0 0 24 22"
      width={24}
      height={22}
      className={cn(
        "pointer-events-none absolute -bottom-0.5 fill-current transition-opacity duration-150 forced-colors:hidden",
        side === "right" ? "-right-[7px]" : "-left-[7px] -scale-x-100",
        shown ? "opacity-100" : "opacity-0",
        className,
      )}
    >
      <path d="M17 4C17 10 18.9 14.8 22.86 18.84A1.5 1.5 0 0 1 21.8 21.4C17.5 21.4 9.5 20 5 20H1V4Z" />
    </svg>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Thread context
 * -----------------------------------------------------------------------------------------------*/

interface ThreadRefs {
  /** The size of the typing bubble while it shows, for the message that takes its place. */
  typing: { w: number; h: number } | null
}

/* -------------------------------------------------------------------------------------------------
 * Bubble
 * -----------------------------------------------------------------------------------------------*/

interface BubbleSpec {
  key: string
  from: ThreadSide
  kind: "text" | "card" | "typing"
  msg?: ThreadMessage
  /** The bubble that carries the message's reaction and receipt. */
  lead: boolean
  last: boolean
}

interface BubbleProps {
  spec: BubbleSpec
  name: string
  rtl: boolean
  prevSame: boolean
  nextSame: boolean
  gap: number
  enter: number | false
  morph: { w: number; h: number } | null
  refs: React.RefObject<ThreadRefs>
  receipt: string | undefined
  showReceipt: boolean
}

function Bubble({
  spec,
  name,
  rtl,
  prevSame,
  nextSame,
  gap,
  enter,
  morph,
  refs,
  receipt,
  showReceipt,
}: BubbleProps) {
  const { from, kind, msg } = spec
  const out = from === "out"
  const wrapRef = React.useRef<HTMLDivElement>(null)
  const bodyRef = React.useRef<HTMLDivElement>(null)
  const textRef = React.useRef<HTMLParagraphElement>(null)
  const [ghost, setGhost] = React.useState(morph)
  const tail = !nextSame
  // The sender's side tightens where the bubble meets its neighbours in the run.
  const top = prevSame ? R_RUN : R
  const bottom = nextSame ? R_RUN : R
  const physicalRight = out !== rtl
  const text = kind === "text" ? msg?.text : undefined

  // Tight bubbles: a wrapped message is as wide as its longest line, not the 75% it may take.
  // Measured again once the font has loaded, and on the first frame a scaled screen is drawn.
  React.useLayoutEffect(() => {
    const body = bodyRef.current
    const p = textRef.current
    if (!body || !p || !text) return
    let raf = 0
    let tries = 0
    let alive = true
    const fit = () => {
      const k = drawnScale(body)
      if (!k) {
        if (tries++ < 30) raf = requestAnimationFrame(fit)
        return
      }
      body.style.width = ""
      const range = document.createRange()
      range.selectNodeContents(p)
      const rects = Array.from(range.getClientRects())
      if (new Set(rects.map((r) => Math.round(r.top / k))).size < 2) return
      const widest = Math.max(...rects.map((r) => r.width / k))
      body.style.width = `${Math.ceil(widest + 0.5) + body.offsetWidth - p.offsetWidth}px`
    }
    fit()
    document.fonts?.ready.then(() => alive && fit())
    return () => {
      alive = false
      cancelAnimationFrame(raf)
    }
  }, [text])

  // Typing bubbles report their size, so the message that replaces one grows out of it.
  React.useLayoutEffect(() => {
    if (kind !== "typing") return
    const body = bodyRef.current
    if (!body) return
    const size = { w: body.offsetWidth, h: body.offsetHeight }
    refs.current.typing = size
    return () => {
      // Read by the message rendered in the same commit, then dropped.
      queueMicrotask(() => {
        if (refs.current.typing === size) refs.current.typing = null
      })
    }
  }, [kind, refs])

  // Arrivals: grow out of the typing bubble in place, or enter from the tail corner.
  React.useLayoutEffect(() => {
    const wrap = wrapRef.current
    const body = bodyRef.current
    if (!wrap || !body) return
    const still = reducedMotion()
    if (morph && !still) {
      const W = body.offsetWidth
      const H = body.offsetHeight
      const dx = Math.max(0, W - morph.w)
      const dy = Math.max(0, H - morph.h)
      // Physical corners of this incoming bubble: the sender's side is the start side.
      const s = [top, R, R, bottom]
      const radii = rtl
        ? `${R}px ${top}px ${bottom}px ${R}px`
        : `${s[0]}px ${s[1]}px ${s[2]}px ${s[3]}px`
      const from = rtl
        ? `inset(0 0 ${dy}px ${dx}px round ${radii})`
        : `inset(0 ${dx}px ${dy}px 0 round ${radii})`
      const timing = { duration: 260, easing: EASE }
      body.animate([{ clipPath: from }, { clipPath: `inset(0 0 0 0 round ${radii})` }], timing)
      wrap
        .querySelector<SVGElement>(":scope > [data-slot=text-thread-tail]")
        ?.animate([{ transform: `translateY(${-dy}px)` }, { transform: "none" }], timing)
      body
        .querySelector("[data-slot=text-thread-content]")
        ?.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 160,
          delay: 60,
          easing: EASE,
          fill: "backwards",
        })
      const g = wrap.querySelector<HTMLElement>(":scope > [data-slot=text-thread-ghost]")
      const fade = g?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: EASE })
      if (fade) fade.onfinish = () => setGhost(null)
      else setGhost(null)
      return
    }
    setGhost(null)
    if (enter === false) return
    if (still) {
      wrap.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 120,
        fill: "backwards",
        delay: enter,
      })
      return
    }
    wrap.animate(
      [
        { opacity: 0, transform: "scale(0.9)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 220, easing: EASE, delay: enter, fill: "backwards" },
    )
  }, [])

  const radius: React.CSSProperties = out
    ? {
        borderStartStartRadius: R,
        borderEndStartRadius: R,
        borderStartEndRadius: top,
        borderEndEndRadius: bottom,
      }
    : {
        borderStartStartRadius: top,
        borderEndStartRadius: bottom,
        borderStartEndRadius: R,
        borderEndEndRadius: R,
      }

  const colors = out ? "bg-(--tt-out) text-(--tt-out-fg)" : "bg-(--tt-in) text-chatcn-fg"
  const tailColor = out ? "text-(--tt-out)" : "text-(--tt-in)"
  const card = kind === "card" ? msg?.card : undefined
  const reaction = spec.lead ? msg?.reaction : undefined

  let content: React.ReactNode
  if (kind === "typing") {
    content = (
      <span data-slot="text-thread-content" className="flex h-[22px] items-center">
        <span className="sr-only">{`${name} is typing`}</span>
        <TypingDots />
      </span>
    )
  } else if (card) {
    const Root = card.href ? "a" : "div"
    content = (
      <Root
        data-slot="text-thread-content"
        {...(card.href ? { href: card.href } : null)}
        className={cn(
          "flex w-60 max-w-full flex-col",
          // The bubble clips its corners, so the ring sits inside the card's own edge.
          card.href &&
            "focus-visible:outline-chatcn-accent rounded-[inherit] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid",
        )}
      >
        <span
          data-slot="text-thread-card-media"
          className="bg-chatcn-fill-active text-chatcn-fg-faint relative grid h-[120px] place-items-center overflow-hidden after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:shadow-[inset_0_0_0_1px_var(--chatcn-alpha-400)]"
          style={{
            borderStartStartRadius: radius.borderStartStartRadius,
            borderStartEndRadius: radius.borderStartEndRadius,
          }}
        >
          {card.media ?? <LinkIcon size={24} />}
        </span>
        <span className="flex flex-col gap-0.5 px-3 pt-2 pb-2.5">
          <span className="chatcn-text-14 line-clamp-2 font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]">
            {card.title}
          </span>
          <span
            className={cn("chatcn-text-12 truncate", out ? "opacity-75" : "text-chatcn-fg-subtle")}
          >
            {card.domain}
          </span>
        </span>
      </Root>
    )
  } else {
    content = (
      <p
        ref={textRef}
        data-slot="text-thread-content"
        dir="auto"
        className="text-[17px] leading-[22px] tracking-[-0.01em] [overflow-wrap:anywhere] whitespace-pre-wrap"
      >
        {text}
      </p>
    )
  }

  return (
    <>
      <div
        ref={wrapRef}
        data-slot="text-thread-bubble"
        data-from={from}
        data-kind={kind}
        data-tail={tail ? "" : undefined}
        className={cn(
          "relative flex max-w-[75%] min-w-0 flex-col",
          out ? "items-end self-end" : "items-start self-start",
          physicalRight ? "origin-bottom-right" : "origin-bottom-left",
        )}
        style={{ marginTop: gap }}
      >
        {/* Under the body: the corner's antialiased edge falls on the same fill, so no seam. */}
        <Tail side={physicalRight ? "right" : "left"} shown={tail} className={tailColor} />
        <div
          ref={bodyRef}
          data-slot="text-thread-bubble-body"
          className={cn(
            "relative max-w-full min-w-0 overflow-hidden",
            kind !== "card" && "px-3 py-2",
            colors,
            "forced-colors:border forced-colors:border-[CanvasText]",
          )}
          style={radius}
        >
          <span className="sr-only">{out ? "You: " : `${name}: `}</span>
          {content}
        </div>
        {reaction ? <Reaction {...reaction} target={from} /> : null}
        {ghost ? (
          <div
            aria-hidden="true"
            data-slot="text-thread-ghost"
            className="pointer-events-none absolute start-0 top-0"
            style={{ width: ghost.w, height: ghost.h }}
          >
            <Tail side={rtl ? "right" : "left"} shown className="text-(--tt-in)" />
            <div
              className="relative flex size-full items-center bg-(--tt-in) px-3"
              style={{ ...radius, borderEndStartRadius: R }}
            >
              <TypingDots />
            </div>
          </div>
        ) : null}
      </div>
      {out && spec.last ? <Receipt text={receipt} shown={showReceipt} /> : null}
    </>
  )
}

/** Three dots that hold still and take the kit's text shimmer: typing, without the bounce. */
function TypingDots() {
  return (
    <ShimmerText
      aria-hidden="true"
      data-slot="text-thread-typing-dots"
      className="block px-0.5 text-[24px] leading-[22px] font-normal tracking-[0.06em] select-none"
    >
      •••
    </ShimmerText>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Reaction
 * -----------------------------------------------------------------------------------------------*/

function Reaction({
  icon,
  from,
  target,
}: {
  icon: ThreadReactionIcon
  from?: ThreadSide
  target: ThreadSide
}) {
  const Icon = REACTION_ICONS[icon]
  const mine = (from ?? (target === "in" ? "out" : "in")) === "out"
  return (
    <span
      data-slot="text-thread-reaction"
      data-from={mine ? "out" : "in"}
      className={cn(
        "absolute -top-3 z-10 grid size-[26px] place-items-center rounded-full",
        "shadow-[0_0_0_2px_var(--chatcn-bg)] forced-colors:border forced-colors:border-[CanvasText]",
        target === "in" ? "-end-3" : "-start-3",
        mine ? "bg-(--tt-out) text-(--tt-out-fg)" : "text-chatcn-fg bg-(--tt-in)",
        "transition-[scale,opacity] duration-300 starting:scale-60 starting:opacity-0",
        "motion-reduce:starting:scale-100",
      )}
      style={{ transitionTimingFunction: `${SPRING}, ${EASE}` }}
    >
      <Icon size={14} strokeWidth={2.25} />
      <span className="sr-only">{`${mine ? "You" : "They"} reacted with ${REACTION_LABELS[icon]}`}</span>
    </span>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Receipt
 * -----------------------------------------------------------------------------------------------*/

/** "Delivered" or "Read 9:42" under the last outgoing message. Opens and closes its row. */
function Receipt({ text, shown }: { text: string | undefined; shown: boolean }) {
  const kept = React.useRef(text)
  if (text) kept.current = text
  const label = text ?? kept.current
  return (
    <div
      data-slot="text-thread-receipt"
      data-state={shown ? "open" : "closed"}
      className={cn(
        "ease-chatcn-out grid self-end transition-[grid-template-rows,opacity] duration-220",
        shown ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        "motion-reduce:transition-opacity",
      )}
    >
      <div className="min-h-0 overflow-hidden">
        <p
          key={label}
          className="text-chatcn-fg-subtle pt-1 text-[11px] leading-[14px] font-medium tabular-nums transition-opacity duration-150 starting:opacity-0"
        >
          {label}
        </p>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Composer
 * -----------------------------------------------------------------------------------------------*/

function Composer({
  mode,
  placeholder,
  onSend,
}: {
  mode: "static" | "live"
  placeholder: string
  onSend?: (text: string) => void
}) {
  const [value, setValue] = React.useState("")
  const live = mode === "live"
  const send = () => {
    const text = value.trim()
    if (!text) return
    onSend?.(text)
    setValue("")
  }
  return (
    <div
      data-slot="text-thread-composer"
      data-composer={mode}
      aria-hidden={live ? undefined : true}
      inert={!live}
      className="flex shrink-0 items-end gap-2 px-3 pt-2 pb-[calc(8px+var(--chatcn-safe-bottom,0px))]"
    >
      <span
        aria-hidden="true"
        className="bg-chatcn-fill-hover text-chatcn-fg-muted mb-px grid size-[34px] shrink-0 place-items-center rounded-full"
      >
        <PlusIcon size={20} />
      </span>
      <div className="shadow-chatcn-border focus-within:shadow-chatcn-input-focus flex min-h-9 min-w-0 flex-1 items-end rounded-[18px] py-[3px] ps-3.5 pe-[3px] transition-shadow duration-150 forced-colors:border forced-colors:border-[CanvasText] forced-colors:focus-within:outline-2 forced-colors:focus-within:outline-[Highlight] forced-colors:focus-within:outline-solid">
        {live ? (
          <textarea
            data-slot="text-thread-input"
            rows={1}
            value={value}
            aria-label="Message"
            placeholder={placeholder}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229)
                return
              e.preventDefault()
              send()
            }}
            className="placeholder:text-chatcn-fg-subtle field-sizing-content max-h-[110px] min-w-0 flex-1 resize-none bg-transparent py-[4px] text-[17px] leading-[22px] outline-none"
          />
        ) : (
          <span className="text-chatcn-fg-subtle min-w-0 flex-1 truncate py-[4px] text-[17px] leading-[22px]">
            <bdi>{placeholder}</bdi>
          </span>
        )}
        <button
          type="button"
          tabIndex={live && value.trim() ? undefined : -1}
          aria-label="Send message"
          onClick={send}
          className={cn(
            "chatcn-focus relative ms-2 grid size-[30px] shrink-0 place-items-center rounded-full bg-(--tt-out) text-(--tt-out-fg)",
            // A 44 px hit area around the 30 px button.
            "after:absolute after:-inset-[7px] after:rounded-full",
            "ease-chatcn-out transition-[opacity,scale] duration-150",
            value.trim() ? "opacity-100" : "pointer-events-none scale-90 opacity-0",
          )}
        >
          <ArrowUpIcon size={18} strokeWidth={2} />
        </button>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * TextThread
 * -----------------------------------------------------------------------------------------------*/

interface TextThreadProps extends Omit<React.ComponentProps<"div">, "children"> {
  contact: ThreadContact
  messages?: readonly ThreadMessage[]
  /** The contact is typing: after 300 ms, a bubble with still, shimmering dots. */
  typing?: boolean
  /** Outgoing bubbles: `neutral` (default) is the theme's primary. */
  tint?: ThreadTint
  /** `static` (default) draws the bar, `live` takes input and sends with `onSend`. */
  composer?: "static" | "live" | "none"
  onSend?: (text: string) => void
  /** Default "Text message…". */
  placeholder?: string
  /** The day stamp above the first message, such as "Today 9:41". */
  stamp?: string
  /** One trailing icon in the header. */
  action?: React.ReactNode
  /** Makes the back chevron a button. */
  onBack?: () => void
  /** Fades the messages out, for a looping script just before it starts again. */
  clearing?: boolean
}

const TINTS: Record<ThreadTint, string> = {
  neutral: "[--tt-out:var(--chatcn-primary)] [--tt-out-fg:var(--chatcn-primary-fg)]",
  // The status hues are tuned to read on the page; a bubble under white text wants the
  // light theme's depth in both themes, so dark keeps the hue and takes the lightness back down.
  // design-lint-ignore-next-line relative color from the theme's own blue token, lightness only
  blue: "[--tt-out:var(--chatcn-blue)] dark:[--tt-out:oklch(from_var(--chatcn-blue)_0.56_c_h)] [--tt-out-fg:var(--chatcn-on-media)]",
  green:
    // design-lint-ignore-next-line relative color from the theme's own green token, lightness only
    "[--tt-out:var(--chatcn-green)] dark:[--tt-out:oklch(from_var(--chatcn-green)_0.54_calc(c*0.85)_h)] [--tt-out-fg:var(--chatcn-on-media)]",
}

/**
 * A phone text conversation with an assistant: the contact header, runs of bubbles with tails,
 * a typing bubble that grows into the reply, reactions, link cards, receipts and the composer
 * bar. It fills its parent; inside `PlainScreen` it reads the safe areas.
 */
function TextThread({
  contact,
  messages = [],
  typing = false,
  tint = "neutral",
  composer = "static",
  onSend,
  placeholder = "Text message…",
  stamp,
  action,
  onBack,
  clearing = false,
  className,
  ...props
}: TextThreadProps) {
  const rootRef = React.useRef<HTMLDivElement>(null)
  const bodyRef = React.useRef<HTMLDivElement>(null)
  const logRef = React.useRef<HTMLDivElement>(null)
  const refs = React.useRef<ThreadRefs>({ typing: null })
  const seen = React.useRef<Set<string> | null>(null)
  const atBottom = React.useRef(true)
  const [rtl, setRtl] = React.useState(false)
  const shown = useDelayedPresence(typing, 300, 0)
  const typingShown = typing && shown

  React.useLayoutEffect(() => {
    const el = rootRef.current
    if (el) setRtl(getComputedStyle(el).direction === "rtl")
  }, [])

  const bubbles: BubbleSpec[] = []
  for (const m of messages) {
    const parts: BubbleSpec["kind"][] = []
    if (m.text) parts.push("text")
    if (m.card) parts.push("card")
    parts.forEach((kind, i) => {
      bubbles.push({
        key: `${m.id}:${kind}`,
        from: m.from,
        kind,
        msg: m,
        lead: i === 0,
        last: i === parts.length - 1,
      })
    })
  }
  if (typingShown)
    bubbles.push({ key: "typing", from: "in", kind: "typing", lead: true, last: true })

  // Which bubbles are new since the last commit; the first render enters nothing.
  const prior = seen.current
  const fresh = bubbles.filter((b) => prior && !prior.has(b.key))
  const morphKey =
    fresh[0] && fresh[0].from === "in" && fresh[0].kind !== "typing" && refs.current.typing
      ? fresh[0].key
      : null
  React.useLayoutEffect(() => {
    seen.current = new Set(bubbles.map((b) => b.key))
  })

  // The receipt shows under the last outgoing message that has one.
  let receiptId: string | undefined
  for (const m of messages) if (m.from === "out") receiptId = m.receipt ? m.id : undefined

  // Keep the newest message in view while the reader is at the bottom of the thread.
  React.useEffect(() => {
    const body = bodyRef.current
    const log = logRef.current
    if (!body || !log || typeof ResizeObserver === "undefined") return
    // A new message glides into view; the thread itself shrinking (a keyboard rising under it)
    // keeps the bottom pinned as it goes.
    const ro = new ResizeObserver((entries) => {
      if (!atBottom.current) return
      const grew = entries.some((e) => e.target === log)
      body.scrollTo({
        top: body.scrollHeight,
        behavior: grew && !reducedMotion() ? "smooth" : "auto",
      })
    })
    ro.observe(log)
    ro.observe(body)
    return () => ro.disconnect()
  }, [])

  return (
    <div
      ref={rootRef}
      data-slot="text-thread"
      data-tint={tint}
      className={cn(
        "bg-chatcn-bg text-chatcn-fg flex size-full min-h-0 flex-col [--tt-in:var(--chatcn-fill-hover)]",
        TINTS[tint],
        className,
      )}
      {...props}
    >
      <ThreadHeader contact={contact} action={action} onBack={onBack} rtl={rtl} />
      <div
        ref={bodyRef}
        data-slot="text-thread-body"
        onScroll={(e) => {
          const el = e.currentTarget
          atBottom.current = el.scrollHeight - el.clientHeight - el.scrollTop < 24
        }}
        className="chatcn-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <div
          ref={logRef}
          role="log"
          aria-label={`Conversation with ${contact.name}`}
          data-slot="text-thread-log"
          data-state={clearing ? "clearing" : undefined}
          className={cn(
            "ease-chatcn-out flex flex-col px-5 pt-3 pb-3 transition-opacity duration-200",
            clearing && "opacity-0",
          )}
        >
          {stamp ? (
            <p
              data-slot="text-thread-stamp"
              className="chatcn-text-12 text-chatcn-fg-subtle mb-3 text-center tabular-nums"
            >
              {stamp}
            </p>
          ) : null}
          {bubbles.map((b, i) => {
            const prevSame = bubbles[i - 1]?.from === b.from
            const nextSame = bubbles[i + 1]?.from === b.from
            const reacted = b.lead && b.msg?.reaction
            // A reaction needs room above it, unless a receipt row already gives it.
            const prev = bubbles[i - 1]
            const roomy = prev?.last && prev.msg?.id === receiptId
            // The first bubble's reaction clears the stamp or the header the same way.
            const gap = reacted && !roomy ? 14 : i === 0 ? 0 : prevSame ? 2 : 10
            const freshIndex = fresh.indexOf(b)
            return (
              <Bubble
                key={b.key}
                spec={b}
                name={contact.name}
                rtl={rtl}
                prevSame={prevSame}
                nextSame={nextSame}
                gap={gap}
                enter={
                  freshIndex < 0
                    ? false
                    : (freshIndex - (morphKey ? 1 : 0)) * 70 + (morphKey ? 120 : 0)
                }
                morph={b.key === morphKey ? refs.current.typing : null}
                refs={refs}
                receipt={b.msg?.receipt}
                showReceipt={b.msg?.id === receiptId}
              />
            )
          })}
        </div>
      </div>
      {composer === "none" ? null : (
        <Composer mode={composer} placeholder={placeholder} onSend={onSend} />
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Header
 * -----------------------------------------------------------------------------------------------*/

function ThreadHeader({
  contact,
  action,
  onBack,
  rtl,
}: {
  contact: ThreadContact
  action?: React.ReactNode
  onBack?: () => void
  rtl: boolean
}) {
  // Mirrored from the thread's own direction, so a left to right screen inside a right to left
  // page keeps its chevron pointing back.
  const chevron = (
    <ChevronLeftIcon size={28} strokeWidth={1.75} className={rtl ? "-scale-x-100" : undefined} />
  )
  return (
    <div
      data-slot="text-thread-header"
      className="border-chatcn-border flex shrink-0 items-center gap-2 border-b ps-1.5 pe-4 pt-[var(--chatcn-safe-top,0px)]"
      style={{ height: "calc(56px + var(--chatcn-safe-top, 0px))" }}
    >
      {onBack ? (
        <button
          type="button"
          aria-label="Back"
          onClick={onBack}
          className="chatcn-focus text-chatcn-fg grid size-11 shrink-0 place-items-center rounded-full"
        >
          {chevron}
        </button>
      ) : (
        <span
          aria-hidden="true"
          className="text-chatcn-fg grid size-11 shrink-0 place-items-center"
        >
          {chevron}
        </span>
      )}
      <span
        aria-hidden="true"
        className="bg-chatcn-fg text-chatcn-bg chatcn-text-13 grid size-8 shrink-0 place-items-center rounded-full font-medium select-none"
      >
        {contact.initials}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1">
        <span className="chatcn-text-15 truncate font-semibold tracking-[-0.01em]">
          {contact.name}
        </span>
        {contact.verified ? (
          <BadgeCheckIcon
            size={16}
            strokeWidth={2}
            title="Verified"
            data-slot="text-thread-verified"
            className="shrink-0 text-(--tt-out)"
          />
        ) : null}
      </span>
      {action ? (
        <span
          data-slot="text-thread-action"
          className="text-chatcn-fg flex shrink-0 [&_svg]:size-[22px]"
        >
          {action}
        </span>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * useThreadScript
 * -----------------------------------------------------------------------------------------------*/

interface ThreadScriptOptions {
  loop?: boolean
  paused?: boolean
}

interface ThreadScriptState {
  upto: number
  clearing: boolean
}

const INITIAL: ThreadScriptState = { upto: 0, clearing: false }
const lasts = (e: ThreadEvent) => (e.type === "typing" || e.type === "wait" ? e.ms : 0)

/** The thread after the first `upto` events. */
function threadAt(events: readonly ThreadEvent[], upto: number) {
  let messages: ThreadMessage[] = []
  let typing = false
  for (const e of events.slice(0, upto)) {
    typing = e.type === "typing"
    if (e.type === "in" || e.type === "out") {
      const { type, ...rest } = e
      // A new outgoing message takes the receipt over from the one before it.
      if (type === "out")
        messages = messages.map((m) => (m.receipt ? { ...m, receipt: undefined } : m))
      messages = [...messages, { ...rest, from: type }]
    } else if (e.type === "react") {
      messages = messages.map((m) =>
        m.id === e.to ? { ...m, reaction: { icon: e.icon, from: e.from } } : m,
      )
    } else if (e.type === "receipt") {
      let last = -1
      messages.forEach((m, i) => {
        if (m.from === "out") last = i
      })
      if (last >= 0) messages = messages.map((m, i) => (i === last ? { ...m, receipt: e.text } : m))
    }
  }
  return { messages, typing }
}

/**
 * Plays a thread: messages in order, typing for its `ms`, then the next event. `wait` holds for
 * `ms`; messages, reactions and receipts take no time of their own. With `loop`, the messages
 * fade out after the last event and the story starts again. Pass `ref` to the thread's root so
 * it waits off screen.
 */
function useThreadScript(events: readonly ThreadEvent[], options: ThreadScriptOptions = {}) {
  const { loop = false, paused = false } = options
  const steps = React.useMemo(() => {
    const list: FrameScriptStep<ThreadScriptState>[] = events.map((_, i) => ({
      wait: i === 0 ? 0 : lasts(events[i - 1] as ThreadEvent),
      set: { upto: i + 1 },
    }))
    const end = events[events.length - 1]
    if (loop && end) list.push({ wait: lasts(end), set: { clearing: true } })
    return list
  }, [events, loop])
  const script = useFrameScript(steps, INITIAL, { loop, paused, loopGap: 260 })
  const { upto, clearing } = script.state
  const thread = React.useMemo(() => threadAt(events, upto), [events, upto])
  return {
    messages: thread.messages,
    typing: thread.typing && !clearing,
    clearing,
    restart: script.restart,
    ref: script.ref,
    step: script.step,
  }
}

export type {
  TextThreadProps,
  ThreadCard,
  ThreadContact,
  ThreadEvent,
  ThreadMessage,
  ThreadReactionIcon,
  ThreadScriptOptions,
  ThreadSide,
  ThreadTint,
}
export { TextThread, threadAt, useThreadScript }
