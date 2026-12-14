"use client"

import * as React from "react"
import {
  type ChatcnLevel,
  readLevel,
  useChatcnPrefersReducedMotion,
  useChatcnVoiceCanvas,
} from "@/hooks/use-chatcn-voice-canvas"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

interface WaveformProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** `bars` for rounded level bars, `line` for one continuous stroke. Default `bars`. */
  variant?: "bars" | "line"
  /**
   * Live level from 0 to 1. The waveform keeps a scrolling history, newest at the end. Pass a
   * getter (`() => number`) to scroll at 60 fps without re-rendering.
   */
  level?: ChatcnLevel
  /** False rests on a flat baseline and stops the scroll. Default true. */
  active?: boolean
  /** A recorded waveform (any length, any scale) to show instead of live levels. */
  peaks?: number[]
  /** Played portion of `peaks`, from 0 to 1. Played bars are ink, the rest faint. */
  progress?: number
  /** Bar width in px, or the stroke width for `line`. Default 3 for bars, 1.5 for line. */
  barWidth?: number
  /** Gap between bars in px. Default 2. */
  gap?: number
  /** Force reduced motion on or off. Defaults to the user's setting. */
  reducedMotion?: boolean
  /** Accessible name. Defaults to "Input level", or "Waveform, 40 percent played" for peaks. */
  label?: string
}

/** New samples per second. With 3 px bars and 2 px gaps the history scrolls at 80 px a second. */
const RATE = 16
/** Width of the fade at the oldest end, as a fraction of the width. */
const FADE = 0.14

const clamp = (v: number) => Math.min(1, Math.max(0, v))

/** Speech sits low on a linear scale; a gentle curve lets quiet syllables still read. */
const shape = (v: number) => clamp(v) ** 0.75

/** Resamples peaks to `count` values by taking the loudest in each slice, normalized to 1. */
function resamplePeaks(peaks: number[], count: number): number[] {
  if (count <= 0 || peaks.length === 0) return []
  let max = 0
  for (const p of peaks) max = Math.max(max, Math.abs(p))
  const scale = max > 0 ? 1 / max : 0
  const out = new Array<number>(count)
  for (let i = 0; i < count; i++) {
    const from = Math.floor((i * peaks.length) / count)
    const to = Math.max(from + 1, Math.floor(((i + 1) * peaks.length) / count))
    let m = 0
    for (let j = from; j < to; j++) m = Math.max(m, Math.abs(peaks[j] ?? 0))
    out[i] = m * scale
  }
  return out
}

/* -------------------------------------------------------------------------------------------------
 * Drawing
 * -----------------------------------------------------------------------------------------------*/

function drawBars(
  ctx: CanvasRenderingContext2D,
  values: number[],
  x0: number,
  step: number,
  bar: number,
  height: number,
) {
  const mid = height / 2
  const min = Math.min(bar, height)
  ctx.beginPath()
  for (let i = 0; i < values.length; i++) {
    const h = Math.max(min, shape(values[i] ?? 0) * height)
    const x = x0 + i * step
    if (typeof ctx.roundRect === "function") ctx.roundRect(x, mid - h / 2, bar, h, bar / 2)
    else ctx.rect(x, mid - h / 2, bar, h)
  }
  ctx.fill()
}

/** One stroke whose swing follows the levels: alternate samples go up and down, smoothed. */
function drawLine(
  ctx: CanvasRenderingContext2D,
  values: number[],
  x0: number,
  step: number,
  height: number,
  lineWidth: number,
) {
  const mid = height / 2
  const amp = (height - lineWidth * 2) / 2
  const pts: [number, number][] = values.map((v, i) => [
    x0 + i * step + step / 2,
    mid + (i % 2 === 0 ? -1 : 1) * shape(v) * amp,
  ])
  if (pts.length < 2) return
  ctx.beginPath()
  const first = pts[0] as [number, number]
  ctx.moveTo(first[0], first[1])
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i] as [number, number]
    const q = pts[i + 1] as [number, number]
    ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
  }
  const last = pts[pts.length - 1] as [number, number]
  ctx.lineTo(last[0], last[1])
  ctx.lineWidth = lineWidth
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.stroke()
}

/** Fades the oldest end out, so history leaves instead of being cut off. Alpha only. */
function fadeEdge(ctx: CanvasRenderingContext2D, width: number, height: number, rtl: boolean) {
  const w = width * FADE
  const g = rtl
    ? ctx.createLinearGradient(width, 0, width - w, 0)
    : ctx.createLinearGradient(0, 0, w, 0)
  g.addColorStop(0, "black")
  g.addColorStop(1, "transparent")
  ctx.save()
  ctx.globalCompositeOperation = "destination-out"
  ctx.globalAlpha = 1
  ctx.fillStyle = g
  ctx.fillRect(rtl ? width - w : 0, 0, w, height)
  ctx.restore()
}

/* -------------------------------------------------------------------------------------------------
 * Waveform
 * -----------------------------------------------------------------------------------------------*/

/**
 * Live input or output levels as a scrolling history, the voice-memo way: each bar is a moment,
 * newest at the end, the oldest fading out at the start. Or a recorded waveform with a played
 * portion. Canvas, sized by CSS; colors follow the theme and `text-*` classes.
 */
function Waveform({
  variant = "bars",
  level,
  active = true,
  peaks,
  progress,
  barWidth,
  gap = 2,
  reducedMotion: reducedProp,
  label,
  className,
  ...props
}: WaveformProps) {
  const prefersReduced = useChatcnPrefersReducedMotion()
  const reducedMotion = reducedProp ?? prefersReduced
  const bar = barWidth ?? (variant === "line" ? 1.5 : 3)
  // The line swings once per sample, so it samples sparser than bars to read as a wave.
  const step = variant === "line" ? Math.max(10, bar + gap) : bar + gap
  const isStatic = peaks !== undefined

  const props$ = React.useRef({ variant, level, active, peaks, progress, bar, gap, step, isStatic })
  props$.current = { variant, level, active, peaks, progress, bar, gap, step, isStatic }

  const m = React.useRef({
    history: [] as number[],
    /** Seconds since the last sample, for the sub-sample scroll offset. */
    since: 0,
    /** Loudest reading since the last sample: bars show peaks, not whatever frame landed. */
    hold: 0,
    rtl: false,
    lastReduced: 0,
  })

  const canvas = useChatcnVoiceCanvas(
    ({ ctx, width, height, dt, t, colors, reducedMotion: reduced }) => {
      const p = props$.current
      const st = m.current
      const count = Math.max(1, Math.floor((width + p.gap) / p.step))
      ctx.fillStyle = colors.fg
      ctx.strokeStyle = colors.fg

      // Recorded: played portion in ink over the faint rest, split mid-bar where progress lands.
      if (p.isStatic) {
        const raw = resamplePeaks(p.peaks ?? [], count)
        const values = st.rtl ? raw.reverse() : raw
        const x0 = (width - (count * p.step - p.gap)) / 2
        const paint = (color: string) => {
          ctx.fillStyle = color
          ctx.strokeStyle = color
          if (p.variant === "line") drawLine(ctx, values, x0, p.step, height, p.bar)
          else drawBars(ctx, values, x0, p.step, p.bar, height)
        }
        paint(colors.faint)
        const split = clamp(p.progress ?? 0) * width
        if (split > 0) {
          ctx.save()
          ctx.beginPath()
          ctx.rect(st.rtl ? width - split : 0, 0, split, height)
          ctx.clip()
          paint(colors.fg)
          ctx.restore()
        }
        return false
      }

      // Resting: a flat run of dots in faint ink, and the history starts over.
      if (!p.active) {
        st.history = []
        st.hold = 0
        ctx.fillStyle = colors.faint
        ctx.strokeStyle = colors.faint
        const values = new Array<number>(count).fill(0)
        if (p.variant === "line") drawLine(ctx, values, 0, p.step, height, p.bar)
        else drawBars(ctx, values, 0, p.step, p.bar, height)
        return false
      }

      const now = readLevel(p.level)

      // Reduced motion: nothing travels. Bars hold their places and show the current level as a
      // centred hump, updated about eight times a second without easing.
      if (reduced) {
        if (t - st.lastReduced >= 0.12 || st.history.length !== count) {
          st.lastReduced = t
          st.history = Array.from({ length: count }, (_, i) => {
            const x = count === 1 ? 0 : (i / (count - 1)) * 2 - 1
            return now * (0.35 + 0.65 * Math.cos((x * Math.PI) / 2) ** 2)
          })
        }
        if (p.variant === "line") drawLine(ctx, st.history, 0, p.step, height, p.bar)
        else drawBars(ctx, st.history, 0, p.step, p.bar, height)
        return true
      }

      st.hold = Math.max(st.hold, now)
      st.since += dt
      const interval = 1 / RATE
      while (st.since >= interval) {
        st.since -= interval
        // The line swings per sample; uneven swings read as a voice, even swings as a tone.
        st.history.push(p.variant === "line" ? st.hold * (0.45 + 0.55 * Math.random()) : st.hold)
        st.hold = now
      }
      // One extra sample slides in from the end as the history scrolls.
      const keep = count + 1
      if (st.history.length > keep) st.history.splice(0, st.history.length - keep)
      const values =
        st.history.length < keep
          ? [...new Array<number>(keep - st.history.length).fill(0), ...st.history]
          : st.history
      const offset = (st.since / interval) * p.step
      // The newest bar lands flush at the end and the history slides toward the start.
      let x0 = width - p.bar - (keep - 1) * p.step - offset
      let drawn = values
      if (st.rtl) {
        drawn = [...values].reverse()
        x0 = offset
      }
      if (p.variant === "line") drawLine(ctx, drawn, x0, p.step, height, p.bar)
      else drawBars(ctx, drawn, x0, p.step, p.bar, height)
      fadeEdge(ctx, width, height, st.rtl)
      return true
    },
    { reducedMotion },
  )

  // Direction, read once the element exists. History grows toward the end in both directions.
  const ref = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    if (ref.current) m.current.rtl = getComputedStyle(ref.current).direction === "rtl"
  })

  React.useEffect(() => {
    void [variant, active, peaks, progress, bar, gap, level]
    canvas.invalidate()
  }, [variant, active, peaks, progress, bar, gap, level, canvas.invalidate])

  const played = Math.round(clamp(progress ?? 0) * 100)
  return (
    <div
      ref={ref}
      role="img"
      aria-label={
        label ?? (isStatic ? `Waveform, ${played} percent played` : active ? "Input level" : "Idle")
      }
      data-slot="waveform"
      data-variant={variant}
      data-active={active ? "" : undefined}
      className={cn("text-chatcn-fg relative h-8 w-full min-w-0", className)}
      {...props}
    >
      {/* Children of role="img" are presentational, so the canvas needs no aria-hidden. */}
      <canvas ref={canvas.ref} className="absolute inset-0 size-full" />
    </div>
  )
}

export type { WaveformProps }
export { Waveform }
