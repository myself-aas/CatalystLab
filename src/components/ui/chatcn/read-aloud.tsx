"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { Spinner } from "@/components/ui/chatcn/spinner"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import {
  type ReadAloudStatus,
  splitSentences,
  type UseChatcnReadAloudOptions,
  useChatcnReadAloud,
} from "@/hooks/use-chatcn-read-aloud"
import {
  CircleAlertIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  SquareIcon,
  Volume2Icon,
  XIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const DEFAULT_RATES = [1, 1.25, 1.5, 2]
const TIMES = "×"

function formatTime(seconds: number) {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const m = Math.floor(total / 60)
  return `${m}:${String(total % 60).padStart(2, "0")}`
}

const iconButton = cn(
  "chatcn-focus relative grid shrink-0 place-items-center rounded-full select-none",
  "ease-chatcn-standard transition-[background-color,color,scale] duration-150 active:scale-(--chatcn-press-scale-icon) active:duration-100",
  "pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 pointer-coarse:after:content-['']",
)

/* -------------------------------------------------------------------------------------------------
 * ReadAloudPlayer
 * -----------------------------------------------------------------------------------------------*/

interface ReadAloudPlayerProps
  extends Omit<React.ComponentProps<"div">, "children" | "onToggle" | "onRateChange"> {
  status: Exclude<ReadAloudStatus, "idle">
  /** 0 to 1. */
  progress?: number
  /** Seconds read so far. */
  elapsed?: number
  /** Total seconds, when known. Shown as `0:12 / 1:04`. */
  duration?: number
  rate?: number
  /** Speeds the speed button cycles through. Default 1, 1.25, 1.5 and 2. */
  rates?: number[]
  onRateChange?: (rate: number) => void
  onToggle?: () => void
  onStop?: () => void
  onRetry?: () => void
  /** Shown on `error`. Say how to fix it. */
  errorText?: React.ReactNode
  /** Skip the enter transition, for players opened from the keyboard. */
  instant?: boolean
}

/**
 * The compact player a read-aloud button turns into: play and pause, a thin progress line, the
 * time in tabular figures, a speed button that cycles 1×, 1.25×, 1.5× and 2×, and stop. It keeps
 * the 28 px height of a message action, so the toolbar never jumps when it opens.
 */
function ReadAloudPlayer({
  status,
  progress = 0,
  elapsed = 0,
  duration,
  rate = 1,
  rates = DEFAULT_RATES,
  onRateChange,
  onToggle,
  onStop,
  onRetry,
  errorText,
  instant = false,
  className,
  ...props
}: ReadAloudPlayerProps) {
  const playing = status === "playing"
  const loading = status === "loading"
  const ratio = Math.min(1, Math.max(0, progress))
  const nextRate = rates[(rates.indexOf(rate) + 1) % rates.length] ?? rates[0] ?? 1
  const rateChars = Math.max(...[...rates, rate].map((r) => `${r}${TIMES}`.length)) - 0.5

  const surface = cn(
    "bg-chatcn-fill inline-flex h-7 max-w-full min-w-0 items-center gap-1 rounded-full ps-0.5 pe-0.5",
    !instant &&
      "ease-chatcn-out origin-[left_center] transition-[opacity,scale] duration-150 rtl:origin-[right_center] starting:scale-96 starting:opacity-0 motion-reduce:starting:scale-100",
    className,
  )

  if (status === "error")
    return (
      <div
        role="alert"
        data-slot="read-aloud-player"
        data-read-aloud-state="error"
        className={cn(surface, "gap-1.5 ps-2.5")}
        {...props}
      >
        <CircleAlertIcon aria-hidden="true" className="text-chatcn-red size-3.5 shrink-0" />
        <span className="chatcn-text-12 text-chatcn-fg-muted min-w-0 truncate">
          {errorText ?? "Audio could not load. Retry, or check your connection."}
        </span>
        {onRetry ? (
          <Button size="xs" onClick={onRetry} className="text-chatcn-fg h-6 rounded-full px-2">
            <RotateCcwIcon />
            Retry
          </Button>
        ) : null}
        {onStop ? (
          <button
            type="button"
            aria-label="Close player"
            onClick={onStop}
            className={cn(
              iconButton,
              "text-chatcn-fg-subtle hover:bg-chatcn-fill-hover hover:text-chatcn-fg size-6 [&_svg]:size-3.5",
            )}
          >
            <XIcon />
          </button>
        ) : null}
      </div>
    )

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring form semantics to a player
    <div
      role="group"
      aria-label="Read aloud"
      data-slot="read-aloud-player"
      data-read-aloud-state={status}
      className={surface}
      {...props}
    >
      <button
        type="button"
        aria-label={loading ? "Cancel" : playing ? "Pause" : "Resume"}
        onClick={onToggle}
        className={cn(
          iconButton,
          "bg-chatcn-fg text-chatcn-bg hover:bg-chatcn-gray-900 size-6 [&_svg]:size-3",
        )}
      >
        <span
          key={loading ? "loading" : playing ? "pause" : "play"}
          className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
        >
          {loading ? (
            <Spinner className="size-3" />
          ) : playing ? (
            <PauseIcon className="fill-current" />
          ) : (
            <PlayIcon className="fill-current ltr:translate-x-px rtl:-translate-x-px rtl:-scale-x-100" />
          )}
        </span>
      </button>

      <div
        role="progressbar"
        aria-label="Reading progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(ratio * 100)}
        aria-busy={loading || undefined}
        className="bg-chatcn-fill-active relative ms-1.5 h-[3px] w-14 min-w-6 overflow-hidden rounded-full sm:w-20"
      >
        <div
          style={{ transform: `scaleX(${ratio})` }}
          className="bg-chatcn-accent absolute inset-0 origin-left rounded-full rtl:origin-right"
        />
      </div>

      <span
        data-slot="read-aloud-time"
        className={cn(
          "chatcn-text-12 ms-1 shrink-0 whitespace-nowrap tabular-nums",
          loading ? "text-chatcn-fg-subtle" : "text-chatcn-fg-muted",
        )}
      >
        {formatTime(elapsed)}
        {duration ? (
          <span className="text-chatcn-fg-subtle">
            <span aria-hidden="true"> / </span>
            <span className="sr-only"> of </span>
            {formatTime(duration)}
          </span>
        ) : null}
      </span>

      <button
        type="button"
        aria-label={`Speed ${rate}${TIMES}. Change to ${nextRate}${TIMES}`}
        onClick={() => onRateChange?.(nextRate)}
        disabled={!onRateChange}
        // As wide as the longest speed, so cycling 1× to 1.25× never nudges the stop button.
        style={{ minWidth: `calc(${rateChars}ch + 0.5rem)` }}
        className={cn(
          iconButton,
          "chatcn-text-12 text-chatcn-fg-muted hover:bg-chatcn-fill-hover hover:text-chatcn-fg h-6 px-1 font-medium tabular-nums",
          "disabled:pointer-events-none disabled:opacity-50",
        )}
      >
        <span dir="ltr">{`${rate}${TIMES}`}</span>
      </button>

      <button
        type="button"
        aria-label="Stop reading"
        onClick={onStop}
        className={cn(
          iconButton,
          "text-chatcn-fg-subtle hover:bg-chatcn-fill-hover hover:text-chatcn-fg size-6 [&_svg]:size-3",
        )}
      >
        <SquareIcon className="fill-current" />
      </button>

      <span aria-live="polite" className="sr-only">
        {loading ? "Preparing audio" : status === "paused" ? "Paused" : ""}
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ReadAloud
 * -----------------------------------------------------------------------------------------------*/

interface ReadAloudProps
  extends UseChatcnReadAloudOptions,
    Omit<React.ComponentProps<"div">, "children" | "onError" | "onRateChange" | "lang"> {
  /** Speeds the speed button cycles through. Default 1, 1.25, 1.5 and 2. */
  rates?: number[]
  /** Tooltip and accessible name of the idle button. Default "Read aloud". */
  label?: string
  disabled?: boolean
}

/**
 * Read a message aloud. An icon button in the message actions that turns into a compact player:
 * idle, preparing audio, playing, paused and failed. Give it `src`, or `onSynthesize` that
 * returns a URL; with neither it speaks through the browser's Web Speech API when there is one,
 * and says so when there is not. Pair with `ReadAloudText` to mark the sentence being read.
 */
function ReadAloud({
  text,
  src,
  timings,
  onSynthesize,
  speech,
  lang,
  voice,
  rate,
  defaultRate,
  onRateChange,
  onSentenceChange,
  onEnd,
  onError,
  rates = DEFAULT_RATES,
  label = "Read aloud",
  disabled = false,
  className,
  ...props
}: ReadAloudProps) {
  const reader = useChatcnReadAloud({
    text,
    src,
    timings,
    onSynthesize,
    speech,
    lang,
    voice,
    rate,
    defaultRate,
    onRateChange,
    onSentenceChange,
    onEnd,
    onError,
  })
  const [instant, setInstant] = React.useState(false)
  const idleRef = React.useRef<HTMLButtonElement>(null)
  const wrapRef = React.useRef<HTMLDivElement>(null)
  const wasOpen = React.useRef(false)

  const open = reader.status !== "idle"
  // When the player closes with focus inside it, hand focus back to the button.
  React.useEffect(() => {
    if (wasOpen.current && !open && wrapRef.current?.contains(document.activeElement))
      idleRef.current?.focus()
    if (!wasOpen.current && open && instant)
      wrapRef.current?.querySelector<HTMLButtonElement>("button")?.focus()
    wasOpen.current = open
  })
  const focusWithin = () => wrapRef.current?.contains(document.activeElement) ?? false

  return (
    <div
      ref={wrapRef}
      data-slot="read-aloud"
      data-read-aloud-state={reader.status}
      className={cn("inline-flex min-w-0 items-center", className)}
      {...props}
    >
      {open ? (
        <ReadAloudPlayer
          status={reader.status as Exclude<ReadAloudStatus, "idle">}
          progress={reader.progress}
          elapsed={reader.elapsed}
          duration={reader.duration}
          rate={reader.rate}
          rates={rates}
          onRateChange={reader.setRate}
          onToggle={reader.toggle}
          onStop={() => {
            const keep = focusWithin()
            reader.stop()
            if (keep) requestAnimationFrame(() => idleRef.current?.focus())
          }}
          onRetry={reader.retry}
          errorText={reader.error}
          instant={instant}
        />
      ) : (
        <Tooltip
          content={reader.supported ? label : "Read aloud needs speech support in this browser"}
        >
          <Button
            ref={idleRef}
            size="icon-sm"
            aria-label={label}
            aria-disabled={!reader.supported || disabled || undefined}
            data-slot="read-aloud-button"
            onClick={(event) => {
              if (!reader.supported || disabled) return
              // Keyboard opens skip the animation and move focus into the player.
              setInstant(event.detail === 0)
              reader.play()
            }}
            className={cn(
              "text-chatcn-fg-subtle hover:text-chatcn-fg relative",
              "pointer-coarse:after:absolute pointer-coarse:after:-inset-2 pointer-coarse:after:content-['']",
              (!reader.supported || disabled) &&
                "hover:text-chatcn-fg-subtle cursor-default opacity-50 hover:bg-transparent",
            )}
          >
            <Volume2Icon className="rtl:-scale-x-100" />
          </Button>
        </Tooltip>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * ReadAloudText
 * -----------------------------------------------------------------------------------------------*/

interface ReadAloudTextProps extends Omit<React.ComponentProps<"p">, "children"> {
  text: string
  /** Index of the sentence being read, from `onSentenceChange`. -1 for none. */
  active?: number
  lang?: string
}

/**
 * Plain text split into the same sentences the reader uses, with the one being read marked by a
 * light accent tint. The marking changes instantly: it follows speech, not the eye.
 */
function ReadAloudText({ text, active = -1, lang, className, ...props }: ReadAloudTextProps) {
  const sentences = React.useMemo(() => splitSentences(text, lang), [text, lang])
  const parts: React.ReactNode[] = []
  let cursor = 0
  sentences.forEach((s, i) => {
    if (s.start > cursor) parts.push(text.slice(cursor, s.start))
    parts.push(
      <span
        key={i}
        data-reading={i === active ? "" : undefined}
        className="data-[reading]:bg-chatcn-accent/12 data-[reading]:text-chatcn-fg rounded-[3px] [box-decoration-break:clone]"
      >
        {s.text}
      </span>,
    )
    cursor = s.end
  })
  if (cursor < text.length) parts.push(text.slice(cursor))

  return (
    <p data-slot="read-aloud-text" className={cn("whitespace-pre-wrap", className)} {...props}>
      {parts}
    </p>
  )
}

export type { ReadAloudPlayerProps, ReadAloudProps, ReadAloudTextProps }
export { ReadAloud, ReadAloudPlayer, ReadAloudText }
