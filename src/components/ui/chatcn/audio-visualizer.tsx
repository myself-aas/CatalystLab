"use client"

import * as React from "react"
import {
  approach,
  type ChatcnBands,
  type ChatcnLevel,
  readBands,
  readLevel,
  synthesizeBands,
  useChatcnPrefersReducedMotion,
  useChatcnVoiceCanvas,
} from "@/hooks/use-chatcn-voice-canvas"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type AudioVisualizerVariant = "bars" | "radial" | "grid" | "line" | "dots"

type AudioVisualizerState = "idle" | "connecting" | "listening" | "thinking" | "speaking"

interface AudioVisualizerProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** Default `bars`. */
  variant?: AudioVisualizerVariant
  /** Overall level from 0 to 1, or a getter. Bands are synthesized from it when `bands` is absent. */
  level?: ChatcnLevel
  /** Band levels, lowest frequency first, or a getter such as `useChatcnAudioLevel().getBands`. */
  bands?: ChatcnBands
  /**
   * What the agent is doing. Audio drives listening and speaking; connecting sweeps a highlight
   * across, thinking breathes out from the centre, idle rests. Default `speaking`.
   */
  state?: AudioVisualizerState
  /** Bars, spokes, columns or dots. Defaults: bars 7, radial 48, grid 16, line 40, dots 9. */
  count?: number
  /** Force reduced motion on or off. Defaults to the user's setting. */
  reducedMotion?: boolean
  /** Accessible name. Defaults to "Audio: speaking" and so on. */
  label?: string
}

const COUNTS: Record<AudioVisualizerVariant, number> = {
  bars: 7,
  radial: 48,
  grid: 16,
  line: 40,
  dots: 9,
}

const SIZES: Record<AudioVisualizerVariant, string> = {
  bars: "h-16 w-40",
  radial: "size-32",
  grid: "h-16 w-48",
  line: "h-16 w-48",
  dots: "h-12 w-40",
}

const STATE_LABELS: Record<AudioVisualizerState, string> = {
  idle: "idle",
  connecting: "connecting",
  listening: "listening",
  thinking: "thinking",
  speaking: "speaking",
}

const clamp = (v: number) => Math.min(1, Math.max(0, v))

/* -------------------------------------------------------------------------------------------------
 * Values
 *
 * Every variant draws one array of values from 0 to 1, laid out so the lowest band sits in the
 * middle and higher bands spread outward. Voices carry most energy low, so the shape swells from
 * the centre like speech instead of leaning to one side like a music equalizer.
 * -----------------------------------------------------------------------------------------------*/

/** Spreads bands (lowest first) out from the centre: position i gets the band at its distance. */
function centreOut(bands: number[], count: number): number[] {
  const out = new Array<number>(count)
  const half = (count - 1) / 2
  for (let i = 0; i < count; i++) {
    const d = Math.abs(i - half) / Math.max(1, half)
    const idx = Math.min(bands.length - 1, Math.round(d * (bands.length - 1)))
    out[i] = bands[idx] ?? 0
  }
  return out
}

/** Blends each value with its neighbours and leans on the centre, so energy swells as one shape. */
function smooth(values: number[], count: number): number[] {
  return values.map((v, i) => {
    const a = values[i - 1] ?? v
    const b = values[i + 1] ?? v
    return (a * 0.25 + v * 0.5 + b * 0.25) * (1 - 0.3 * dist(i, count) ** 2) * 1.1
  })
}

/** Distance from the centre, 0 in the middle and 1 at either end. */
const dist = (i: number, count: number) =>
  count <= 1 ? 0 : Math.abs(i - (count - 1) / 2) / ((count - 1) / 2)

/** State motion without audio. Loops in `circular` variants wrap around instead of bouncing. */
function stateValues(state: AudioVisualizerState, count: number, t: number, circular: boolean) {
  const out = new Array<number>(count).fill(0)
  if (state === "connecting") {
    // A soft highlight travels across and back, or around, once every 1.6 s.
    const period = 1.6
    const u = (t % period) / period
    const pos = circular ? u * count : (0.5 - 0.5 * Math.cos(u * Math.PI * 2)) * (count - 1)
    const width = Math.max(1, count * (circular ? 0.08 : 0.16))
    for (let i = 0; i < count; i++) {
      let d = Math.abs(i - pos)
      if (circular) d = Math.min(d, count - d)
      out[i] = 0.55 * Math.exp(-((d / width) ** 2))
    }
  } else if (state === "thinking") {
    // Breathing out from the centre, one wave every 1.8 s.
    for (let i = 0; i < count; i++) {
      const d = circular ? 0.5 : dist(i, count)
      const wave = 0.5 + 0.5 * Math.sin((t * Math.PI * 2) / 1.8 - d * 2.2)
      out[i] = (0.12 + 0.22 * wave) * (1 - d * 0.35)
    }
  }
  return out
}

/** Still forms for reduced motion: each state keeps a distinct shape, nothing moves. */
function stillValues(state: AudioVisualizerState, count: number) {
  return Array.from({ length: count }, (_, i) => {
    const d = dist(i, count)
    if (state === "connecting") return i === Math.round((count - 1) / 2) ? 0.5 : 0
    if (state === "thinking") return 0.22 * (1 - d * 0.5)
    if (state === "listening") return 0.3 * (1 - d) ** 1.2
    if (state === "speaking") return 0.62 * (1 - d * 0.8) ** 1.4
    return 0
  })
}

/* -------------------------------------------------------------------------------------------------
 * Variants
 * -----------------------------------------------------------------------------------------------*/

interface Paint {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  values: number[]
  fg: string
  rest: string
}

/** Rest is faint ink; energy ramps to full ink, so quiet parts recede without a second color. */
const inkAlpha = (v: number) => 0.28 + 0.72 * clamp(v * 2.4)

function pill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, Math.min(w, h) / 2)
  else ctx.rect(x, y, w, h)
}

function paintBars({ ctx, width, height, values, fg }: Paint) {
  const n = values.length
  const gapRatio = 0.6
  const w = Math.min(height * 0.3, width / (n + (n - 1) * gapRatio))
  const gap = w * gapRatio
  const x0 = (width - (n * w + (n - 1) * gap)) / 2
  ctx.fillStyle = fg
  for (let i = 0; i < n; i++) {
    const v = values[i] ?? 0
    const h = Math.max(w, v * height)
    ctx.globalAlpha = inkAlpha(v)
    ctx.beginPath()
    pill(ctx, x0 + i * (w + gap), (height - h) / 2, w, h)
    ctx.fill()
  }
}

function paintRadial({ ctx, width, height, values, fg }: Paint) {
  const n = values.length
  const cx = width / 2
  const cy = height / 2
  const outer = Math.min(width, height) / 2 - 2
  const inner = outer * 0.48
  const lineWidth = Math.max(1.25, Math.min(3, ((Math.PI * 2 * inner) / n) * 0.42))
  ctx.strokeStyle = fg
  ctx.lineCap = "round"
  ctx.lineWidth = lineWidth
  for (let i = 0; i < n; i++) {
    const v = values[i] ?? 0
    const a = (i / n) * Math.PI * 2 - Math.PI / 2
    const len = lineWidth * 0.5 + v * (outer - inner - lineWidth)
    ctx.globalAlpha = inkAlpha(v)
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner)
    ctx.lineTo(cx + Math.cos(a) * (inner + len), cy + Math.sin(a) * (inner + len))
    ctx.stroke()
  }
}

function paintGrid({ ctx, width, height, values, fg, rest }: Paint) {
  const cols = values.length
  const gap = 2
  const cell = Math.max(2, (width - (cols - 1) * gap) / cols)
  // Odd row count, so the middle row is the baseline and energy grows up and down from it.
  let rows = Math.max(3, Math.floor((height + gap) / (cell + gap)))
  if (rows % 2 === 0) rows -= 1
  const x0 = (width - (cols * cell + (cols - 1) * gap)) / 2
  const y0 = (height - (rows * cell + (rows - 1) * gap)) / 2
  const half = (rows - 1) / 2
  const r = Math.min(2, cell / 3)
  for (let c = 0; c < cols; c++) {
    const lit = (values[c] ?? 0) * (half + 1)
    for (let row = 0; row < rows; row++) {
      const d = Math.abs(row - half)
      // The cell straddling the level lights partially, so the meter moves smoothly.
      const amount = clamp(lit - d)
      const x = x0 + c * (cell + gap)
      const y = y0 + row * (cell + gap)
      ctx.globalAlpha = 1
      ctx.fillStyle = rest
      ctx.beginPath()
      if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, cell, cell, r)
      else ctx.rect(x, y, cell, cell)
      ctx.fill()
      if (amount > 0) {
        ctx.globalAlpha = amount
        ctx.fillStyle = fg
        ctx.fill()
      }
    }
  }
}

function paintLine({ ctx, width, height, values, fg }: Paint) {
  const n = values.length
  const mid = height / 2
  const amp = height / 2 - 2
  const step = width / Math.max(1, n - 1)
  // Tapered at both ends, so the curve leaves and returns to the baseline.
  const ys = values.map((v, i) => v * amp * Math.sin((Math.PI * i) / Math.max(1, n - 1)) ** 0.8)
  ctx.strokeStyle = fg
  ctx.lineWidth = 1.5
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  for (const dir of [-1, 1]) {
    ctx.globalAlpha = dir < 0 ? 1 : 0.4
    ctx.beginPath()
    ctx.moveTo(0, mid + dir * (ys[0] ?? 0))
    for (let i = 1; i < n - 1; i++) {
      const x = i * step
      const nx = (i + 1) * step
      ctx.quadraticCurveTo(
        x,
        mid + dir * (ys[i] ?? 0),
        (x + nx) / 2,
        mid + dir * (((ys[i] ?? 0) + (ys[i + 1] ?? 0)) / 2),
      )
    }
    ctx.lineTo(width, mid + dir * (ys[n - 1] ?? 0))
    ctx.stroke()
  }
}

function paintDots({ ctx, width, height, values, fg }: Paint) {
  const n = values.length
  const pitch = width / n
  const rMax = Math.min(pitch * 0.42, height / 2)
  const rMin = Math.max(1.5, rMax * 0.28)
  ctx.fillStyle = fg
  for (let i = 0; i < n; i++) {
    const v = values[i] ?? 0
    ctx.globalAlpha = inkAlpha(v)
    ctx.beginPath()
    ctx.arc(pitch * (i + 0.5), height / 2, rMin + clamp(v * 1.3) * (rMax - rMin), 0, Math.PI * 2)
    ctx.fill()
  }
}

const PAINT: Record<AudioVisualizerVariant, (p: Paint) => void> = {
  bars: paintBars,
  radial: paintRadial,
  grid: paintGrid,
  line: paintLine,
  dots: paintDots,
}

/* -------------------------------------------------------------------------------------------------
 * AudioVisualizer
 * -----------------------------------------------------------------------------------------------*/

/**
 * Agent audio in five forms: bars, radial, grid, line and dots. Feed it bands from
 * `useChatcnAudioLevel`, or just a level and it synthesizes a speech-shaped spectrum. Without audio,
 * the state still shows: a sweep while connecting, a slow breath while thinking.
 */
function AudioVisualizer({
  variant = "bars",
  level,
  bands,
  state = "speaking",
  count: countProp,
  reducedMotion: reducedProp,
  label,
  className,
  ...props
}: AudioVisualizerProps) {
  const prefersReduced = useChatcnPrefersReducedMotion()
  const reducedMotion = reducedProp ?? prefersReduced
  const count = Math.max(1, Math.round(countProp ?? COUNTS[variant]))

  const props$ = React.useRef({ variant, level, bands, state, count })
  props$.current = { variant, level, bands, state, count }
  const values = React.useRef<number[]>([])

  const canvas = useChatcnVoiceCanvas(
    ({ ctx, width, height, dt, t, colors, reducedMotion: reduced }) => {
      const p = props$.current
      const circular = p.variant === "radial"
      const n = p.count
      if (values.current.length !== n) values.current = new Array<number>(n).fill(0)

      let target: number[]
      if (reduced) {
        target = stillValues(p.state, n)
      } else {
        const audio = p.state === "listening" || p.state === "speaking"
        // Radial wraps a full turn, so its spectrum is mirrored around the circle.
        const bandCount = circular ? Math.ceil(n / 2) : Math.ceil(n / 2) + 1
        let spectrum: number[] | undefined
        if (audio) {
          spectrum = readBands(p.bands, bandCount)
          if (!spectrum) spectrum = synthesizeBands(readLevel(p.level), bandCount, t)
        }
        const laid = spectrum
          ? circular
            ? Array.from({ length: n }, (_, i) => {
                // Folded twice: lows at the top and bottom, highs at the sides, so it stays balanced.
                const d = 1 - Math.abs(1 - (2 * Math.min(i, n - i)) / (n / 2))
                return spectrum?.[Math.min(bandCount - 1, Math.round(d * (bandCount - 1)))] ?? 0
              })
            : smooth(centreOut(spectrum, n), n)
          : new Array<number>(n).fill(0)
        const motion = stateValues(p.state, n, t, circular)
        // Speech rarely nears full scale; lift it so a normal voice fills most of the space.
        target = laid.map((v, i) => Math.max(clamp(v * 1.4) ** 0.8, motion[i] ?? 0))
      }

      // Fast rise, slower fall, per value: syllables land crisply and decay naturally.
      const cur = values.current
      let settled = true
      for (let i = 0; i < n; i++) {
        const goal = target[i] ?? 0
        const prev = cur[i] ?? 0
        const next = reduced ? goal : approach(prev, goal, goal > prev ? 24 : 8, dt)
        cur[i] = next
        if (Math.abs(next - goal) > 0.002) settled = false
      }

      PAINT[p.variant]({ ctx, width, height, values: cur, fg: colors.fg, rest: colors.fill })
      ctx.globalAlpha = 1

      if (reduced) return false
      return !(p.state === "idle" && settled)
    },
    { reducedMotion },
  )

  React.useEffect(() => {
    void [variant, state, count, level, bands]
    canvas.invalidate()
  }, [variant, state, count, level, bands, canvas.invalidate])

  return (
    <div
      role="img"
      aria-label={label ?? `Audio: ${STATE_LABELS[state]}`}
      data-slot="audio-visualizer"
      data-variant={variant}
      data-visualizer-state={state}
      className={cn("text-chatcn-fg relative shrink-0", SIZES[variant], className)}
      {...props}
    >
      {/* Children of role="img" are presentational, so the canvas needs no aria-hidden. */}
      <canvas ref={canvas.ref} className="absolute inset-0 size-full" />
    </div>
  )
}

export type { AudioVisualizerProps, AudioVisualizerState, AudioVisualizerVariant }
export { AudioVisualizer }
