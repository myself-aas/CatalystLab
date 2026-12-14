"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import {
  Menu,
  MenuContent,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/chatcn/menu"
import { Spinner } from "@/components/ui/chatcn/spinner"
import {
  CircleAlertIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  SkipBackIcon,
} from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type AudioPlayerStatus = "loading" | "ready" | "buffering" | "error"

interface AudioPlayerProps
  extends Omit<React.ComponentProps<"div">, "title" | "onError" | "onEnded"> {
  /** Audio URL. Plays through an internal `<audio>`. Omit it and drive the player yourself. */
  src?: string
  /** One line above the track, for example the first words of the message. */
  title?: React.ReactNode
  /** Quiet detail next to the title, for example the voice name. */
  meta?: React.ReactNode
  /** `default` is a self-contained player. `compact` is a mini player for message actions. */
  variant?: "default" | "compact"
  playing?: boolean
  defaultPlaying?: boolean
  onPlayingChange?: (playing: boolean) => void
  /** Position in seconds. Controlled; pair with `onSeek`. */
  currentTime?: number
  /** Called with the new position in seconds when the user scrubs, skips or uses the keys. */
  onSeek?: (seconds: number) => void
  /** Length in seconds. Read from the file when `src` is set. */
  duration?: number
  playbackRate?: number
  defaultPlaybackRate?: number
  onPlaybackRateChange?: (rate: number) => void
  /** Speeds offered in the menu. Default 0.75, 1, 1.25, 1.5 and 2. */
  rates?: number[]
  /**
   * `loading` while speech is generated or the file loads, `buffering` while playback stalls,
   * `error` when it failed. Derived from the audio element when `src` is set.
   */
  status?: AudioPlayerStatus
  /** Shown on `error`. Say how to fix it. */
  errorText?: React.ReactNode
  /** Shows Retry on `error`. */
  onRetry?: () => void
  /** Peak levels from 0 to 1. Draws the track as a waveform instead of a line. */
  peaks?: number[]
  /** Seconds the skip back button jumps. `false` hides it. Default 10. Not in `compact`. */
  skip?: number | false
  onEnded?: () => void
  /** Accessible name of the player. Default "Audio player". */
  label?: string
}

const DEFAULT_RATES = [0.75, 1, 1.25, 1.5, 2]
const TIMES = "×"

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

function formatTime(seconds: number) {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, "0")
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`
}

function spokenDuration(seconds: number) {
  const total = Math.max(0, Math.round(seconds))
  const m = Math.floor(total / 60)
  const s = total % 60
  const parts: string[] = []
  if (m) parts.push(`${m} ${m === 1 ? "minute" : "minutes"}`)
  if (s || !m) parts.push(`${s} ${s === 1 ? "second" : "seconds"}`)
  return parts.join(" ")
}

const formatRate = (rate: number) => `${rate}${TIMES}`

/** Controlled when the prop is set, internal state otherwise. */
function useControllable<T>(prop: T | undefined, initial: T, onChange?: (value: T) => void) {
  const [state, setState] = React.useState(initial)
  const value = prop !== undefined ? prop : state
  const set = React.useCallback(
    (next: T) => {
      if (prop === undefined) setState(next)
      onChange?.(next)
    },
    [prop, onChange],
  )
  return [value, set] as const
}

/* -------------------------------------------------------------------------------------------------
 * Scrubber
 * -----------------------------------------------------------------------------------------------*/

interface ScrubberProps {
  value: number
  duration: number
  disabled: boolean
  peaks?: number[]
  compact: boolean
  onSeek: (seconds: number) => void
  onToggle: () => void
}

/**
 * The seek bar: a real `slider` with keyboard steps, pointer capture for dragging and a time
 * preview under the pointer. Progress moves with transforms only.
 */
function Scrubber({ value, duration, disabled, peaks, compact, onSeek, onToggle }: ScrubberProps) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [drag, setDrag] = React.useState<number>()
  const [hover, setHover] = React.useState<{ x: number; t: number }>()
  const shown = drag ?? value
  const ratio = duration > 0 ? Math.min(1, Math.max(0, shown / duration)) : 0
  const pct = `${(ratio * 100).toFixed(3)}%`

  const timeAt = (clientX: number) => {
    const el = ref.current
    if (!el || duration <= 0) return { t: 0, x: 0 }
    const rect = el.getBoundingClientRect()
    const rtl = getComputedStyle(el).direction === "rtl"
    const x = Math.min(rect.width, Math.max(0, clientX - rect.left))
    const r = rect.width > 0 ? x / rect.width : 0
    return { t: (rtl ? 1 - r : r) * duration, x }
  }

  const seek = (t: number) => onSeek(Math.min(duration, Math.max(0, t)))

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
    const fwd = rtl ? "ArrowLeft" : "ArrowRight"
    const back = rtl ? "ArrowRight" : "ArrowLeft"
    let next: number | undefined
    if (event.key === fwd || event.key === "ArrowUp") next = value + 5
    else if (event.key === back || event.key === "ArrowDown") next = value - 5
    else if (event.key === "PageUp" || event.key === "l")
      next = value + (event.key === "l" ? 10 : 30)
    else if (event.key === "PageDown" || event.key === "j")
      next = value - (event.key === "j" ? 10 : 30)
    else if (event.key === "Home") next = 0
    else if (event.key === "End") next = duration
    else if (event.key === " " || event.key === "k") {
      event.preventDefault()
      onToggle()
      return
    }
    if (next === undefined) return
    event.preventDefault()
    seek(next)
  }

  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(shown)}
      aria-valuetext={`${spokenDuration(shown)} of ${spokenDuration(duration)}`}
      aria-disabled={disabled || undefined}
      data-slot="audio-player-scrubber"
      data-dragging={drag !== undefined ? "" : undefined}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        const { t } = timeAt(event.clientX)
        setDrag(t)
        seek(t)
      }}
      onPointerMove={(event) => {
        if (disabled) return
        const { t, x } = timeAt(event.clientX)
        if (event.pointerType === "mouse") setHover({ x, t })
        if (drag !== undefined) {
          setDrag(t)
          seek(t)
        }
      }}
      onPointerUp={() => setDrag(undefined)}
      onPointerCancel={() => setDrag(undefined)}
      onPointerLeave={() => setHover(undefined)}
      className={cn(
        "group/scrub chatcn-focus rounded-chatcn-xs relative flex min-w-0 flex-1 cursor-pointer touch-none items-center select-none",
        peaks ? "h-8" : compact ? "h-5" : "h-6",
        "pointer-coarse:h-11",
        disabled && "pointer-events-none cursor-default opacity-50",
      )}
    >
      {peaks && peaks.length > 0 ? (
        <Peaks peaks={peaks} pct={pct} />
      ) : (
        <div
          className={cn(
            "bg-chatcn-fill-active relative w-full overflow-hidden rounded-full",
            compact ? "h-[3px]" : "h-1",
          )}
        >
          <div
            style={{ transform: `scaleX(${ratio})` }}
            className="bg-chatcn-accent absolute inset-0 origin-left rounded-full rtl:origin-right"
          />
        </div>
      )}
      {/* Thumb. Full-width wrapper so a percentage translate lands on the track position. */}
      {peaks ? null : (
        <div
          aria-hidden="true"
          style={{ "--x": pct } as React.CSSProperties}
          className="pointer-events-none absolute inset-0 translate-x-(--x) rtl:-translate-x-(--x)"
        >
          <span
            className={cn(
              "bg-chatcn-accent shadow-chatcn-xs absolute start-0 top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full rtl:translate-x-1/2",
              "opacity-0 transition-opacity duration-150",
              "group-hover/scrub:opacity-100 group-focus-visible/scrub:opacity-100 group-data-[dragging]/scrub:opacity-100",
              "pointer-coarse:opacity-100",
            )}
          />
        </div>
      )}
      {hover && !compact ? (
        <span
          aria-hidden="true"
          style={{ transform: `translateX(${hover.x}px) translateX(-50%)` }}
          // The offset is measured in physical pixels from the left edge, so this stays physical.
          className="bg-chatcn-fg text-chatcn-bg chatcn-text-12 rounded-chatcn-xs pointer-events-none absolute bottom-full left-0 mb-1 px-1.5 py-0.5 font-medium whitespace-nowrap tabular-nums"
        >
          {formatTime(hover.t)}
        </span>
      ) : null}
    </div>
  )
}

/** Narrowest bar plus gap, in px. Below this the bars would run into each other. */
const BAR_PITCH = 3

/** Down-samples peaks to `n` bars, keeping each bucket's loudest value so no syllable is lost. */
function fitPeaks(peaks: number[], n: number) {
  if (n <= 0 || n >= peaks.length) return peaks
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const from = Math.floor((i * peaks.length) / n)
    const to = Math.max(from + 1, Math.floor(((i + 1) * peaks.length) / n))
    let max = 0
    for (let j = from; j < to; j++) max = Math.max(max, peaks[j] ?? 0)
    out.push(max)
  }
  return out
}

/**
 * A static waveform: dim bars, with the played part drawn over them in ink and clipped. The bar
 * count follows the width it has, so a narrow player draws fewer bars instead of overflowing.
 */
function Peaks({ peaks, pct }: { peaks: number[]; pct: string }) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [fit, setFit] = React.useState(peaks.length)
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setFit(Math.max(8, Math.floor((el.clientWidth + 2) / BAR_PITCH)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const shown = React.useMemo(() => fitPeaks(peaks, fit), [peaks, fit])
  const bars = (tone: string) => (
    <div className="flex h-full w-full items-center gap-[2px]">
      {shown.map((p, i) => (
        <span
          key={i}
          style={{ height: `${Math.max(12, Math.min(1, Math.max(0, p)) * 100)}%` }}
          className={cn("min-w-px flex-1 rounded-full", tone)}
        />
      ))}
    </div>
  )
  return (
    <div
      ref={ref}
      data-slot="audio-player-peaks"
      className="relative h-full w-full min-w-0 overflow-hidden py-1"
    >
      <div className="h-full">{bars("bg-chatcn-border-strong")}</div>
      <div
        style={{ "--p": pct } as React.CSSProperties}
        className="absolute inset-0 py-1 [clip-path:inset(0_calc(100%-var(--p))_0_0)] rtl:[clip-path:inset(0_0_0_calc(100%-var(--p)))]"
      >
        {bars("bg-chatcn-fg")}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * AudioPlayer
 * -----------------------------------------------------------------------------------------------*/

/**
 * Read-aloud and audio output player. Play and pause in one round button, a seek bar you can drag
 * or step with the keys, the time in tabular figures and a speed menu. Plays a `src` itself, or
 * takes `playing`, `currentTime` and `duration` from a speech engine that has no file.
 */
function AudioPlayer({
  src,
  title,
  meta,
  variant = "default",
  playing: playingProp,
  defaultPlaying = false,
  onPlayingChange,
  currentTime: timeProp,
  onSeek,
  duration: durationProp,
  playbackRate: rateProp,
  defaultPlaybackRate = 1,
  onPlaybackRateChange,
  rates = DEFAULT_RATES,
  status: statusProp,
  errorText,
  onRetry,
  peaks,
  skip = 10,
  onEnded,
  label = "Audio player",
  className,
  ...props
}: AudioPlayerProps) {
  const audio = React.useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useControllable(playingProp, defaultPlaying, onPlayingChange)
  const [rate, setRate] = useControllable(rateProp, defaultPlaybackRate, onPlaybackRateChange)
  const [mediaTime, setMediaTime] = React.useState(0)
  const [mediaDuration, setMediaDuration] = React.useState(0)
  const [mediaStatus, setMediaStatus] = React.useState<AudioPlayerStatus>(src ? "loading" : "ready")
  // Keyboard toggles swap the glyph without animation.
  const [instant, setInstant] = React.useState(false)

  const time = timeProp ?? mediaTime
  const duration = durationProp ?? mediaDuration
  const status = statusProp ?? (src ? mediaStatus : "ready")
  const ended = !playing && duration > 0 && time >= duration - 0.05
  const compact = variant === "compact"
  const busy = status === "loading"

  // Keep the element in step with the state.
  React.useEffect(() => {
    const el = audio.current
    if (!el) return
    if (playing && el.paused) el.play().catch(() => setPlaying(false))
    if (!playing && !el.paused) el.pause()
  }, [playing, setPlaying])

  React.useEffect(() => {
    if (audio.current) audio.current.playbackRate = rate
  }, [rate])

  // timeupdate fires about four times a second; follow the playhead every frame instead.
  React.useEffect(() => {
    const el = audio.current
    if (!el || !playing) return
    let raf = 0
    const tick = () => {
      setMediaTime(el.currentTime)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing])

  React.useEffect(() => {
    void src
    setMediaStatus(src ? "loading" : "ready")
    setMediaTime(0)
  }, [src])

  const seek = (seconds: number) => {
    const t = Math.min(duration || seconds, Math.max(0, seconds))
    if (audio.current) audio.current.currentTime = t
    setMediaTime(t)
    onSeek?.(t)
  }

  const toggle = (via: "pointer" | "keyboard" = "pointer") => {
    if (busy || status === "error") return
    setInstant(via === "keyboard")
    if (ended && !playing) seek(0)
    setPlaying(!playing)
  }

  const glyph = busy ? (
    <Spinner className={compact ? "size-3" : "size-4"} />
  ) : ended ? (
    <RotateCcwIcon />
  ) : playing ? (
    <PauseIcon className="fill-current" />
  ) : (
    <PlayIcon className="fill-current ltr:translate-x-px rtl:-translate-x-px rtl:-scale-x-100" />
  )
  const glyphKey = busy ? "busy" : ended ? "ended" : playing ? "pause" : "play"
  const playLabel = busy ? "Preparing audio" : ended ? "Play again" : playing ? "Pause" : "Play"

  const playButton = (
    <button
      type="button"
      aria-label={playLabel}
      aria-disabled={busy || status === "error" || undefined}
      data-slot="audio-player-toggle"
      onClick={(event) => toggle(event.detail === 0 ? "keyboard" : "pointer")}
      className={cn(
        "chatcn-focus relative grid shrink-0 place-items-center rounded-full",
        "bg-chatcn-fg text-chatcn-bg hover:bg-chatcn-gray-900 transition-[background-color,scale] duration-150",
        "active:scale-(--chatcn-press-scale-icon) active:duration-100",
        compact ? "size-6 [&_svg]:size-3" : "size-10 [&_svg]:size-4",
        compact
          ? "pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 pointer-coarse:after:content-['']"
          : "pointer-coarse:size-11",
        (busy || status === "error") && "hover:bg-chatcn-fg cursor-default",
        status === "error" && "opacity-50",
      )}
    >
      <span
        key={glyphKey}
        className={cn(
          "grid place-items-center",
          !instant && "motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]",
        )}
      >
        {glyph}
      </span>
      {status === "buffering" && playing ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[3px] grid place-items-center"
        >
          <Spinner className="text-chatcn-fg-subtle size-full" />
        </span>
      ) : null}
    </button>
  )

  const timeText =
    busy && duration <= 0 ? (
      <span className="chatcn-text-12 text-chatcn-fg-subtle whitespace-nowrap">
        Preparing audio
      </span>
    ) : (
      <span
        data-slot="audio-player-time"
        // Times read left to right in every language: "0:18 / 2:40", never "2:40 / 0:18".
        dir="ltr"
        className="chatcn-text-12 text-chatcn-fg-subtle shrink-0 whitespace-nowrap tabular-nums"
      >
        <span className="text-chatcn-fg-muted">{formatTime(time)}</span>
        <span aria-hidden="true"> / </span>
        <span className="sr-only"> of </span>
        {formatTime(duration)}
      </span>
    )

  const scrubber = (
    <Scrubber
      value={time}
      duration={duration}
      disabled={busy || status === "error" || duration <= 0}
      peaks={peaks}
      compact={compact}
      onSeek={seek}
      onToggle={() => toggle("keyboard")}
    />
  )

  const error = (
    <div
      role="alert"
      data-slot="audio-player-error"
      className="flex min-w-0 flex-1 items-center gap-2"
    >
      <CircleAlertIcon aria-hidden="true" className="text-chatcn-red size-4 shrink-0" />
      <span className="chatcn-text-13 text-chatcn-fg-muted min-w-0 flex-1 text-pretty">
        {errorText ?? "The audio could not load. Check your connection, then retry."}
      </span>
      {onRetry ? (
        <Button size="xs" variant="outline" onClick={onRetry}>
          <RotateCcwIcon />
          Retry
        </Button>
      ) : null}
    </div>
  )

  const element = src ? (
    // biome-ignore lint/a11y/useMediaCaption: speech output; the message text is the caption
    <audio
      ref={audio}
      src={src}
      preload="metadata"
      onLoadedMetadata={(event) => {
        setMediaDuration(event.currentTarget.duration)
        setMediaStatus("ready")
      }}
      onCanPlay={() => setMediaStatus("ready")}
      onWaiting={() => setMediaStatus("buffering")}
      onPlaying={() => setMediaStatus("ready")}
      onError={() => setMediaStatus("error")}
      onEnded={() => {
        setPlaying(false)
        onEnded?.()
      }}
      className="hidden"
    />
  ) : null

  if (compact) {
    return (
      // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring form semantics to a player
      <div
        role="group"
        aria-label={label}
        data-slot="audio-player"
        data-variant="compact"
        data-audio-state={status === "ready" ? (playing ? "playing" : "paused") : status}
        className={cn(
          "bg-chatcn-fill inline-flex h-8 max-w-full min-w-0 items-center gap-2.5 rounded-full ps-1 pe-3",
          className,
        )}
        {...props}
      >
        {element}
        {playButton}
        {status === "error" ? (
          <span className="chatcn-text-12 text-chatcn-fg-muted flex items-center gap-1.5">
            <CircleAlertIcon aria-hidden="true" className="text-chatcn-red size-3.5" />
            {errorText ?? "Audio unavailable"}
            {onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                className="chatcn-focus text-chatcn-fg rounded-chatcn-xs font-medium underline-offset-2 hover:underline"
              >
                Retry
              </button>
            ) : null}
          </span>
        ) : (
          <>
            <div className="flex w-24 min-w-0 sm:w-32">{scrubber}</div>
            {timeText}
          </>
        )}
      </div>
    )
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring form semantics to a player
    <div
      role="group"
      aria-label={label}
      data-slot="audio-player"
      data-variant="default"
      data-audio-state={status === "ready" ? (playing ? "playing" : "paused") : status}
      className={cn(
        "rounded-chatcn-xl bg-chatcn-card shadow-chatcn-sm flex w-full min-w-0 items-center gap-3 p-3",
        className,
      )}
      {...props}
    >
      {element}
      {playButton}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {title || meta ? (
          // One line tall: a meta with no room wraps onto a hidden second line instead of
          // shrinking to a single letter.
          <div className="flex h-5 min-w-0 flex-wrap items-baseline gap-x-2 overflow-hidden pe-1">
            {title ? (
              // The title keeps its width; the meta gives way first.
              <span className="chatcn-text-14 text-chatcn-fg max-w-full shrink-0 truncate font-medium">
                {title}
              </span>
            ) : null}
            {meta ? (
              <span className="chatcn-text-12 text-chatcn-fg-subtle min-w-12 flex-1 basis-0 truncate">
                {meta}
              </span>
            ) : null}
          </div>
        ) : null}
        {status === "error" ? (
          <div className="flex min-h-6 items-center">{error}</div>
        ) : (
          <div className="flex min-w-0 items-center gap-3">
            {scrubber}
            {timeText}
          </div>
        )}
      </div>
      {status === "error" ? null : (
        <div className="flex shrink-0 items-center gap-0.5">
          {skip !== false ? (
            <Button
              size="icon-sm"
              aria-label={`Back ${skip} seconds`}
              disabled={busy || duration <= 0}
              onClick={() => seek(time - skip)}
              className="pointer-coarse:size-11"
            >
              <SkipBackIcon className="rtl:-scale-x-100" />
            </Button>
          ) : null}
          <Menu>
            <MenuTrigger
              render={
                <Button
                  size="sm"
                  aria-label={`Playback speed, ${formatRate(rate)}`}
                  className="min-w-11 px-2 tabular-nums pointer-coarse:h-11"
                />
              }
            >
              {formatRate(rate)}
            </MenuTrigger>
            <MenuContent align="end" className="min-w-36">
              <MenuRadioGroup
                value={String(rate)}
                onValueChange={(value) => setRate(Number(value))}
              >
                <MenuLabel>Speed</MenuLabel>
                {rates.map((r) => (
                  <MenuRadioItem key={r} value={String(r)} className="tabular-nums">
                    {r === 1 ? `Normal (${formatRate(1)})` : formatRate(r)}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuContent>
          </Menu>
        </div>
      )}
    </div>
  )
}

export type { AudioPlayerProps, AudioPlayerStatus }
export { AudioPlayer }
