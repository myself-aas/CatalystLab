"use client"

import * as React from "react"
import { Button } from "@/components/ui/chatcn/button"
import { ShimmerText } from "@/components/ui/chatcn/shimmer-text"
import { Tooltip } from "@/components/ui/chatcn/tooltip"
import { CircleXIcon, ClockIcon, ImageOffIcon, RotateCcwIcon, XIcon } from "@/lib/chatcn-icons"
import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

type ImageLoaderStatus = "queued" | "generating" | "done" | "error"

/**
 * How the placeholder resolves into the image.
 * - `denoise`: coarse monochrome noise that gets finer step by step, like a diffusion preview.
 * - `mosaic`: a grid of small rounded squares that settle from coarse to fine blocks.
 * - `scan`: a soft edge travels down; finished image above it, a dithered preview below.
 */
type ImageLoaderVariant = "denoise" | "mosaic" | "scan"

/** `"3:2"`, `"9:16"`, or a number (width over height). */
type ImageLoaderAspectRatio = `${number}:${number}` | number

interface ImageLoaderProps extends Omit<React.ComponentProps<"div">, "children"> {
  /**
   * The image. Optional until `status` is `done`. While generating, pass a partial image from the
   * provider here and the placeholder resolves into it.
   */
  src?: string
  /** Describes the finished image. */
  alt: string
  status: ImageLoaderStatus
  /** Default `denoise`. */
  variant?: ImageLoaderVariant
  /** 0 to 1. Leave it out when the provider reports nothing: the placeholder runs indeterminate. */
  progress?: number
  /** Default 1. Sets the frame from the first paint, so nothing shifts when the image lands. */
  aspectRatio?: ImageLoaderAspectRatio
  /** Place in line while queued. 1 means next. */
  queuePosition?: number
  /** Seconds left, when the provider estimates it. */
  eta?: number
  /** Why it failed and what to do. Shown on frames 240 px and wider. */
  error?: React.ReactNode
  onRetry?: () => void
  onCancel?: () => void
  /** Seeds the placeholder pattern, so a grid of loaders does not look identical. Default 1. */
  seed?: number
  /** Intrinsic size of the finished image, passed to the `<img>`. */
  width?: number
  height?: number
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

function parseRatio(ratio: ImageLoaderAspectRatio | undefined): number {
  if (typeof ratio === "number") return ratio > 0 ? ratio : 1
  if (!ratio) return 1
  const [w, h] = ratio.split(":").map(Number)
  return w && h && w > 0 && h > 0 ? w / h : 1
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const easeOut = (t: number) => 1 - (1 - t) ** 3

/** `8 s`, `1 min 20 s`. Non-breaking spaces keep the number with its unit. */
function formatEta(seconds: number) {
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  const rest = s % 60
  return rest ? `${m} min ${rest} s` : `${m} min`
}

/** Small seeded PRNG (mulberry32): same seed, same pattern. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* -------------------------------------------------------------------------------------------------
 * Painter: everything the canvas needs, created once per mount
 *
 * Colors come from the theme tokens at runtime: each `--chatcn-*` value is painted into a 1 px
 * probe canvas and read back as RGB, so any color format the browser knows works, and a scoped
 * theme on a parent element is respected. The finished image is only ever drawn, never read
 * back, so cross-origin images without CORS headers work too.
 * -----------------------------------------------------------------------------------------------*/

type Rgb = readonly [number, number, number]

interface Palette {
  /** The frame fill, `--chatcn-fill`. */
  base: Rgb
  /** Dark end of the noise in light mode, `--chatcn-fill-active`. */
  lo: Rgb
  /** Light end, `--chatcn-fg-faint`. */
  hi: Rgb
  hiCss: string
  baseCss: string
}

const FIELD = 96

interface Painter {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  /** Device px. */
  w: number
  h: number
  dpr: number
  palette: Palette
  /** Smooth value noise, FIELD x FIELD, 0 to 1: the composition the placeholder settles into. */
  field: Float32Array
  /** Small buffers for noise, dither and downsampled images. */
  small: HTMLCanvasElement
  smallCtx: CanvasRenderingContext2D
  /** Full-size layers for masking and mosaic crossfades. */
  layer: HTMLCanvasElement
  layerCtx: CanvasRenderingContext2D
  prev: HTMLCanvasElement
  prevCtx: CanvasRenderingContext2D
  /** Cached dither for the scan variant, keyed by size and palette. */
  dither?: { key: string; canvas: HTMLCanvasElement }
  mosaic: { level: number; prev: number; changedAt: number; key: string }
  /** Queued: the same pattern at low contrast, so waiting reads quieter than working. */
  calm: boolean
}

function context(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("ImageLoader needs a 2D canvas context.")
  return ctx
}

function offscreen() {
  const canvas = document.createElement("canvas")
  canvas.width = 1
  canvas.height = 1
  return { canvas, ctx: context(canvas) }
}

function hex(c: Rgb) {
  return `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`
}

function readPalette(el: Element): Palette {
  const probe = document.createElement("canvas")
  probe.width = 1
  probe.height = 1
  const ctx = probe.getContext("2d", { willReadFrequently: true })
  const style = getComputedStyle(el)
  const read = (name: string, fallback: Rgb): Rgb => {
    const value = style.getPropertyValue(name).trim()
    if (!ctx || !value) return fallback
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = "black"
    ctx.fillStyle = value
    ctx.fillRect(0, 0, 1, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0]
  }
  const base = read("--chatcn-fill", [247, 247, 247])
  const hi = read("--chatcn-fg-faint", [160, 160, 160])
  return {
    base,
    lo: read("--chatcn-fill-active", [232, 232, 232]),
    hi,
    hiCss: hex(hi),
    baseCss: hex(base),
  }
}

/** Two octaves of smoothed value noise, contrast stretched to 0..1. */
function makeField(seed: number) {
  const rand = rng(seed * 7919 + 17)
  const lattice = (n: number) => Array.from({ length: (n + 1) * (n + 1) }, rand)
  const octaves = [
    { n: 4, a: lattice(4), w: 0.7 },
    { n: 9, a: lattice(9), w: 0.3 },
  ]
  const smooth = (t: number) => t * t * (3 - 2 * t)
  const out = new Float32Array(FIELD * FIELD)
  let min = 1
  let max = 0
  for (let y = 0; y < FIELD; y++) {
    for (let x = 0; x < FIELD; x++) {
      let v = 0
      for (const { n, a, w } of octaves) {
        const fx = (x / FIELD) * n
        const fy = (y / FIELD) * n
        const ix = Math.floor(fx)
        const iy = Math.floor(fy)
        const tx = smooth(fx - ix)
        const ty = smooth(fy - iy)
        const at = (i: number, j: number) => a[j * (n + 1) + i] ?? 0
        const top = lerp(at(ix, iy), at(ix + 1, iy), tx)
        const bottom = lerp(at(ix, iy + 1), at(ix + 1, iy + 1), tx)
        v += lerp(top, bottom, ty) * w
      }
      out[y * FIELD + x] = v
      if (v < min) min = v
      if (v > max) max = v
    }
  }
  const range = max - min || 1
  for (let i = 0; i < out.length; i++) out[i] = ((out[i] ?? 0) - min) / range
  return out
}

const sample = (field: Float32Array, u: number, v: number) =>
  field[
    Math.min(FIELD - 1, Math.floor(clamp01(v) * FIELD)) * FIELD +
      Math.min(FIELD - 1, Math.floor(clamp01(u) * FIELD))
  ] ?? 0

function createPainter(canvas: HTMLCanvasElement, seed: number): Painter {
  const small = offscreen()
  const layer = offscreen()
  const prev = offscreen()
  return {
    canvas,
    ctx: context(canvas),
    w: 0,
    h: 0,
    dpr: 1,
    palette: readPalette(canvas),
    field: makeField(seed),
    small: small.canvas,
    smallCtx: small.ctx,
    layer: layer.canvas,
    layerCtx: layer.ctx,
    prev: prev.canvas,
    prevCtx: prev.ctx,
    mosaic: { level: -1, prev: -1, changedAt: 0, key: "" },
    calm: false,
  }
}

function resize(canvas: HTMLCanvasElement, w: number, h: number) {
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
}

/** Draws `img` into the rect with `object-fit: cover`. */
function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) {
  const iw = img.naturalWidth || dw
  const ih = img.naturalHeight || dh
  const scale = Math.max(dw / iw, dh / ih)
  const sw = dw / scale
  const sh = dh / scale
  ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, dx, dy, dw, dh)
}

function fillBase(p: Painter) {
  const { ctx, w, h } = p
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = "source-over"
  ctx.fillStyle = p.palette.baseCss
  ctx.fillRect(0, 0, w, h)
}

/** The image at a reduced resolution, upscaled. `smooth` blurs it, otherwise it pixelates. */
function drawLowRes(
  p: Painter,
  target: CanvasRenderingContext2D,
  img: HTMLImageElement,
  shortSide: number,
  smooth: boolean,
) {
  const short = Math.min(p.w, p.h)
  const rw = Math.max(1, Math.round((shortSide * p.w) / short))
  const rh = Math.max(1, Math.round((shortSide * p.h) / short))
  resize(p.small, rw, rh)
  p.smallCtx.imageSmoothingEnabled = true
  p.smallCtx.imageSmoothingQuality = "high"
  drawCover(p.smallCtx, img, 0, 0, rw, rh)
  target.imageSmoothingEnabled = smooth
  target.imageSmoothingQuality = "high"
  target.drawImage(p.small, 0, 0, rw, rh, 0, 0, p.w, p.h)
}

/* --- denoise -------------------------------------------------------------------------------- */

const DENOISE_STEPS = 20

function paintDenoise(
  p: Painter,
  img: HTMLImageElement | null,
  progress: number,
  noiseSeed: number,
  indeterminate: boolean,
) {
  const { ctx, w, h, palette, dpr } = p
  // Diffusion runs in discrete steps; so does the preview.
  const t = indeterminate ? 0.3 : Math.floor(progress * DENOISE_STEPS) / DENOISE_STEPS
  const short = Math.min(w, h)
  fillBase(p)
  if (img) drawLowRes(p, ctx, img, Math.max(2, short * lerp(0.025, 1, t * t)), true)

  const amount = img ? (1 - t) ** 1.4 : 1
  if (amount < 0.01) return
  // Grain from about 1/14 of the frame down to one CSS pixel.
  const cell = Math.max(dpr, lerp(short / 14, dpr, t ** 0.4))
  const cap = img ? 384 : 256
  const nw = Math.min(cap, Math.ceil(w / cell))
  const nh = Math.min(cap, Math.ceil(h / cell))
  resize(p.small, nw, nh)
  const data = p.smallCtx.createImageData(nw, nh)
  const px = data.data
  const rand = rng(noiseSeed)
  // Without an image the noise is the picture: the smooth field emerges as steps go by.
  const structure = img ? 0 : 0.2 + 0.65 * t
  const alpha = Math.round((img ? amount * 0.9 : 1) * 255)
  const { lo, hi } = palette
  const contrast = p.calm ? 0.38 : 0.72
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const white = rand()
      const raw = structure ? lerp(white, sample(p.field, x / nw, y / nh), structure) : white
      // Keep the noise in the light half of the ramp: texture, not static.
      const v = 0.06 + raw * contrast
      const i = (y * nw + x) * 4
      px[i] = lo[0] + (hi[0] - lo[0]) * v
      px[i + 1] = lo[1] + (hi[1] - lo[1]) * v
      px[i + 2] = lo[2] + (hi[2] - lo[2]) * v
      px[i + 3] = alpha
    }
  }
  p.smallCtx.putImageData(data, 0, 0)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(p.small, 0, 0, nw, nh, 0, 0, w, h)
}

/* --- mosaic --------------------------------------------------------------------------------- */

/** Squares across the short side, coarse to fine. Cells never get smaller than 4 CSS px. */
function mosaicLevels(shortCss: number) {
  const levels = [3, 4, 6, 8, 12, 16, 24, 32, 44].filter((n) => shortCss / n >= 4)
  return levels.length ? levels : [3]
}

function squaresPath(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cols: number,
  dpr: number,
  each?: (x: number, y: number, size: number, cx: number, cy: number) => void,
) {
  const short = Math.min(w, h)
  const size = short / cols
  const nx = Math.ceil(w / size)
  const ny = Math.ceil(h / size)
  const ox = (w - nx * size) / 2
  const oy = (h - ny * size) / 2
  const gap = Math.max(dpr, size * 0.12)
  const side = size - gap
  const radius = Math.max(dpr, side * 0.26)
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const sx = ox + x * size + gap / 2
      const sy = oy + y * size + gap / 2
      if (each) {
        ctx.beginPath()
        each(x, y, side, (sx + side / 2) / w, (sy + side / 2) / h)
      }
      if (ctx.roundRect) ctx.roundRect(sx, sy, side, side, radius)
      else ctx.rect(sx, sy, side, side)
      if (each) ctx.fill()
    }
  }
  return { nx, ny }
}

/** One mosaic level into `target`, full size. */
function paintMosaicLevel(
  p: Painter,
  target: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  cols: number,
  now: number,
  live: boolean,
) {
  const { w, h, dpr, palette } = p
  target.globalAlpha = 1
  target.globalCompositeOperation = "source-over"
  target.clearRect(0, 0, w, h)
  if (img) {
    const short = Math.min(w, h)
    const size = short / cols
    // Blocks of the image, one color per square, then cut to rounded squares.
    const nx = Math.ceil(w / size)
    const ny = Math.ceil(h / size)
    resize(p.small, nx, ny)
    p.smallCtx.imageSmoothingEnabled = true
    p.smallCtx.imageSmoothingQuality = "high"
    drawCover(p.smallCtx, img, 0, 0, nx, ny)
    target.imageSmoothingEnabled = false
    target.drawImage(
      p.small,
      0,
      0,
      nx,
      ny,
      (w - nx * size) / 2,
      (h - ny * size) / 2,
      nx * size,
      ny * size,
    )
    target.globalCompositeOperation = "destination-in"
    target.fillStyle = palette.baseCss
    target.beginPath()
    squaresPath(target, w, h, cols, dpr)
    target.fill()
    target.globalCompositeOperation = "source-over"
    return
  }
  target.fillStyle = palette.hiCss
  const time = now / 1000
  squaresPath(target, w, h, cols, dpr, (x, y, _size, u, v) => {
    const hash = rng(x * 92821 + y * 68917 + cols * 7)()
    const twinkle = live ? 0.12 * Math.sin(time * 2.4 + hash * 6.283) : 0
    const value = 0.15 + 0.6 * sample(p.field, u, v) + 0.25 * (hash - 0.5) + twinkle
    target.globalAlpha = clamp01(value) * (p.calm ? 0.4 : 0.8)
  })
  target.globalAlpha = 1
}

function paintMosaic(
  p: Painter,
  img: HTMLImageElement | null,
  progress: number,
  now: number,
  indeterminate: boolean,
  live: boolean,
  animate: boolean,
) {
  const { ctx, w, h, dpr } = p
  const levels = mosaicLevels(Math.min(w, h) / dpr)
  const index = indeterminate
    ? Math.min(1, levels.length - 1)
    : Math.min(levels.length - 1, Math.floor(progress * levels.length))
  const state = p.mosaic
  const key = `${w}x${h}`
  if (state.key !== key) {
    state.key = key
    state.level = index
    state.prev = -1
  }
  if (index !== state.level) {
    state.prev = animate ? state.level : -1
    state.level = index
    state.changedAt = now
  }
  const settle = state.prev < 0 ? 1 : easeOut(clamp01((now - state.changedAt) / 240))
  if (settle >= 1) state.prev = -1

  resize(p.layer, w, h)
  resize(p.prev, w, h)
  fillBase(p)
  if (state.prev >= 0) {
    paintMosaicLevel(p, p.prevCtx, img, levels[state.prev] ?? 3, now, live)
    ctx.globalAlpha = 1 - settle
    ctx.drawImage(p.prev, 0, 0)
  }
  paintMosaicLevel(p, p.layerCtx, img, levels[index] ?? 3, now, live)
  ctx.globalAlpha = settle
  ctx.drawImage(p.layer, 0, 0)
  ctx.globalAlpha = 1
}

/** Mosaic needs frames only while squares settle or twinkle. */
const mosaicSettling = (p: Painter) => p.mosaic.prev >= 0

/* --- scan ----------------------------------------------------------------------------------- */

const DITHER_ALPHA = 0.78
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

/** Ordered 1-bit dither of the field in token grays. Cached: it only changes with size or theme. */
function ditherCanvas(p: Painter) {
  const { w, h, dpr, palette } = p
  const key = `${w}x${h}:${palette.hiCss}:${palette.baseCss}`
  if (p.dither?.key === key) return p.dither.canvas
  const cell = Math.max(dpr * 2, Math.min(w, h) / 256)
  const nw = Math.ceil(w / cell)
  const nh = Math.ceil(h / cell)
  const canvas = p.dither?.canvas ?? document.createElement("canvas")
  resize(canvas, nw, nh)
  const ctx = context(canvas)
  const data = ctx.createImageData(nw, nh)
  const px = data.data
  const { hi } = palette
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const threshold = ((BAYER[(y % 4) * 4 + (x % 4)] ?? 0) + 0.5) / 16
      const v = 0.12 + 0.62 * sample(p.field, x / nw, y / nh)
      const i = (y * nw + x) * 4
      px[i] = hi[0]
      px[i + 1] = hi[1]
      px[i + 2] = hi[2]
      px[i + 3] = v > threshold ? Math.round(DITHER_ALPHA * 255) : 0
    }
  }
  ctx.putImageData(data, 0, 0)
  p.dither = { key, canvas }
  return canvas
}

const SCAN_LOOP_MS = 2400

function paintScan(
  p: Painter,
  img: HTMLImageElement | null,
  progress: number,
  now: number,
  indeterminate: boolean,
) {
  const { ctx, w, h, dpr, palette } = p
  const short = Math.min(w, h)
  fillBase(p)

  // Below the edge: the fine preview.
  if (img) drawLowRes(p, ctx, img, Math.max(8, Math.round(short / dpr / 5)), false)
  else {
    const dither = ditherCanvas(p)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(dither, 0, 0, dither.width, dither.height, 0, 0, w, h)
  }

  // Above the edge: the resolved layer, faded out across a soft edge.
  resize(p.layer, w, h)
  const layer = p.layerCtx
  layer.globalCompositeOperation = "source-over"
  layer.globalAlpha = 1
  layer.clearRect(0, 0, w, h)
  if (img) {
    layer.imageSmoothingEnabled = true
    layer.imageSmoothingQuality = "high"
    drawCover(layer, img, 0, 0, w, h)
  } else {
    const n = 48
    resize(p.small, n, n)
    const data = p.smallCtx.createImageData(n, n)
    const { hi, base } = palette
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        // The continuous-tone version of the dither below: same field, same average density.
        const v = (0.12 + 0.62 * sample(p.field, x / n, y / n)) * DITHER_ALPHA
        const i = (y * n + x) * 4
        data.data[i] = lerp(base[0], hi[0], v)
        data.data[i + 1] = lerp(base[1], hi[1], v)
        data.data[i + 2] = lerp(base[2], hi[2], v)
        data.data[i + 3] = 255
      }
    }
    p.smallCtx.putImageData(data, 0, 0)
    layer.imageSmoothingEnabled = true
    layer.imageSmoothingQuality = "high"
    layer.drawImage(p.small, 0, 0, n, n, 0, 0, w, h)
  }

  const feather = Math.max(20 * dpr, h * 0.12)
  layer.globalCompositeOperation = "destination-in"
  let edge: number
  if (indeterminate) {
    // A band of resolved tone passes over the preview, leaves at the bottom, comes back at the top.
    const k = (now % SCAN_LOOP_MS) / SCAN_LOOP_MS
    edge = lerp(-feather, h + feather * 2, k)
    const g = layer.createLinearGradient(0, edge - feather * 2, 0, edge)
    g.addColorStop(0, "transparent")
    g.addColorStop(0.75, "black")
    g.addColorStop(1, "transparent")
    layer.fillStyle = g
  } else {
    edge = progress * (h + feather)
    const g = layer.createLinearGradient(0, edge - feather, 0, edge)
    g.addColorStop(0, "black")
    g.addColorStop(1, "transparent")
    layer.fillStyle = g
  }
  layer.fillRect(0, 0, w, h)
  layer.globalCompositeOperation = "source-over"
  ctx.drawImage(p.layer, 0, 0)

  // The edge itself: one quiet line where resolved meets preview.
  if (!indeterminate && progress > 0 && progress < 1) {
    const y = Math.round(edge - feather * 0.5)
    ctx.globalAlpha = 0.35
    ctx.fillStyle = palette.hiCss
    ctx.fillRect(0, y, w, Math.max(1, dpr))
    ctx.globalAlpha = 1
  }
}

/* -------------------------------------------------------------------------------------------------
 * Image loading for the canvas
 * -----------------------------------------------------------------------------------------------*/

/** Decodes `src` off-DOM for the canvas. Returns the element once it can be drawn. */
function useDecodedImage(src: string | undefined) {
  const [state, setState] = React.useState<{
    src?: string
    img: HTMLImageElement | null
    failed: boolean
  }>({ img: null, failed: false })
  React.useEffect(() => {
    if (!src) return
    let alive = true
    const img = new Image()
    img.decoding = "async"
    img.onload = () => {
      if (alive) setState({ src, img, failed: false })
    }
    img.onerror = () => {
      if (alive) setState({ src, img: null, failed: true })
    }
    img.src = src
    return () => {
      alive = false
      img.onload = null
      img.onerror = null
    }
  }, [src])
  if (!src) return { img: null, ready: false, failed: false }
  // Keep the previous partial image on screen until the next one has decoded.
  const current = state.src === src
  return { img: state.img, ready: current && !state.failed, failed: current && state.failed }
}

/* -------------------------------------------------------------------------------------------------
 * ImageLoader
 * -----------------------------------------------------------------------------------------------*/

const REVEAL_MS = 420
const BOIL_MS = 100
const FRAME_MS = 33

/** A hairline drawn inside the frame so light images never bleed into the canvas. */
const HAIRLINE =
  "pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_var(--chatcn-alpha-400)] forced-colors:outline-solid forced-colors:outline-1"

/** Small chrome that sits on the frame: opaque surface, so it reads over any pattern or image. */
const CHIP =
  "bg-chatcn-surface text-chatcn-fg shadow-chatcn-xs pointer-events-auto inline-flex h-6 items-center rounded-full"

/**
 * The frame an image generation renders into: a live placeholder while the model works, then the
 * reveal. One canvas, one animation loop, paused offscreen and in background tabs. The finished
 * image is a real `<img>`, so it stays sharp at any size and keeps its `alt`.
 */
function ImageLoader({
  src,
  alt,
  status,
  variant = "denoise",
  progress,
  aspectRatio = 1,
  queuePosition,
  eta,
  error,
  onRetry,
  onCancel,
  seed = 1,
  width,
  height,
  className,
  style,
  ...props
}: ImageLoaderProps) {
  const ratio = parseRatio(aspectRatio)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const canvasRef = React.useRef<HTMLCanvasElement>(null)

  // Restored from history: already done on first render, so the image fades in with no reveal.
  const [instant, setInstant] = React.useState(() => status === "done")
  if (instant && status !== "done") setInstant(false)
  const [revealed, setRevealed] = React.useState(instant)
  if (revealed && status !== "done") setRevealed(false)

  const decoded = useDecodedImage(src)
  const [domImage, setDomImage] = React.useState<{ src?: string; ok: boolean | null }>({
    src,
    ok: null,
  })
  if (domImage.src !== src) setDomImage({ src, ok: null })
  const imgRef = React.useCallback(
    (img: HTMLImageElement | null) => {
      if (img?.complete && img.naturalWidth > 0) {
        setDomImage((s) => (s.src === src && s.ok !== true ? { src, ok: true } : s))
      }
    },
    [src],
  )

  const done = status === "done"
  const unavailable = done && (!src || decoded.failed || domImage.ok === false)
  const indeterminate = progress === undefined
  const percent = indeterminate ? undefined : Math.round(clamp01(progress) * 100)

  // Announce once per generation, on the reveal or the failure.
  const [message, setMessage] = React.useState("")
  const announced = React.useRef(false)
  React.useEffect(() => {
    if (status === "queued" || status === "generating") {
      announced.current = false
      setMessage("")
    } else if (status === "error" && !announced.current) {
      announced.current = true
      setMessage("Image generation failed")
    }
  }, [status])
  const finishReveal = React.useCallback(() => {
    setRevealed(true)
    if (!announced.current) {
      announced.current = true
      setMessage("Image ready")
    }
  }, [])

  // Latest props for the animation loop, which lives outside React renders.
  const live = React.useRef({
    status,
    progress,
    variant,
    img: decoded.img,
    ready: decoded.ready,
    finishReveal,
    canvasDone: instant,
  })
  live.current = {
    status,
    progress,
    variant,
    img: decoded.img,
    ready: decoded.ready,
    finishReveal,
    canvasDone: instant || revealed,
  }
  const kick = React.useRef<() => void>(() => {})

  React.useEffect(() => {
    const canvas = canvasRef.current
    const root = rootRef.current
    if (!canvas || !root) return
    const painter = createPainter(canvas, seed)
    const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)")
    const display = { p: 0, last: 0, painted: 0, boiled: 0, noise: seed, revealAt: 0, from: 0 }
    let raf = 0
    let onscreen = true
    let usedImage = false

    const frame = (now: number) => {
      raf = 0
      const s = live.current
      if (s.canvasDone || painter.w === 0) return
      const reduced = reducedQuery.matches
      const active = s.status === "generating"
      const indet = s.progress === undefined
      const target = indet ? 0 : clamp01(s.progress ?? 0)
      const dt = display.last ? Math.min(100, now - display.last) : 16
      display.last = now

      let revealing = false
      if (s.status === "done") {
        if (!s.img || !s.ready) return
        if (reduced) {
          s.finishReveal()
          return
        }
        if (!display.revealAt) {
          display.revealAt = now
          // From a placeholder that never saw the image, start from a coarse step so it resolves.
          display.from = usedImage ? display.p : Math.min(display.p, 0.4)
        }
        const k = clamp01((now - display.revealAt) / REVEAL_MS)
        display.p = lerp(display.from, 1, easeOut(k))
        revealing = true
        if (k >= 1) {
          s.finishReveal()
          return
        }
      } else {
        if (display.revealAt) {
          // A new run in the same frame: start over from noise.
          display.revealAt = 0
          display.p = 0
          usedImage = false
        }
        if (s.status === "queued") display.p = 0
        else if (s.status === "generating") {
          // Ease toward the reported progress so jumps from the provider read as motion.
          display.p = reduced ? target : lerp(display.p, target, 1 - Math.exp(-dt / 180))
        }
      }

      const moving = active && !reduced
      if (!revealing && moving && now - display.painted < FRAME_MS) {
        raf = requestAnimationFrame(frame)
        return
      }
      display.painted = now
      if (moving && now - display.boiled >= BOIL_MS) {
        display.boiled = now
        display.noise = (display.noise * 16807 + 1) % 2147483647
      }
      if (s.img) usedImage = true
      painter.calm = s.status === "queued"
      const img = s.img
      const showIndet = active && indet && !revealing
      if (s.variant === "mosaic")
        paintMosaic(painter, img, display.p, now, showIndet, moving, !reduced)
      else if (s.variant === "scan") paintScan(painter, img, display.p, now, showIndet)
      else paintDenoise(painter, img, display.p, display.noise, showIndet)

      const easing = Math.abs(display.p - target) > 0.002
      const more =
        revealing ||
        (moving && (indet || s.variant !== "scan" || easing)) ||
        (!reduced && mosaicSettling(painter))
      if (more && onscreen && !document.hidden) raf = requestAnimationFrame(frame)
    }

    const request = () => {
      if (!raf) raf = requestAnimationFrame(frame)
    }
    kick.current = request

    const measure = () => {
      const rect = root.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const scale = Math.min(dpr, 2048 / Math.max(1, rect.width, rect.height))
      painter.dpr = scale
      painter.w = Math.max(0, Math.round(rect.width * scale))
      painter.h = Math.max(0, Math.round(rect.height * scale))
      resize(canvas, Math.max(1, painter.w), Math.max(1, painter.h))
      request()
    }
    measure()
    const resizeObserver = new ResizeObserver(measure)
    resizeObserver.observe(root)

    const intersection = new IntersectionObserver(([entry]) => {
      onscreen = entry?.isIntersecting ?? true
      if (onscreen) request()
    })
    intersection.observe(root)

    // Theme switches: class or attribute changes on <html> or <body>, or the OS scheme.
    const repaint = () => {
      painter.palette = readPalette(canvas)
      painter.dither = undefined
      request()
    }
    const themeObserver = new MutationObserver(repaint)
    for (const el of [document.documentElement, document.body]) {
      themeObserver.observe(el, {
        attributes: true,
        attributeFilter: ["class", "style", "data-theme"],
      })
    }
    const schemeQuery = window.matchMedia("(prefers-color-scheme: dark)")
    schemeQuery.addEventListener("change", repaint)
    reducedQuery.addEventListener("change", request)
    document.addEventListener("visibilitychange", request)

    return () => {
      if (raf) cancelAnimationFrame(raf)
      kick.current = () => {}
      resizeObserver.disconnect()
      intersection.disconnect()
      themeObserver.disconnect()
      schemeQuery.removeEventListener("change", repaint)
      reducedQuery.removeEventListener("change", request)
      document.removeEventListener("visibilitychange", request)
    }
    // The canvas mounts again when a restored image is generated anew, hence `instant`.
  }, [seed, instant])

  // Every prop change that alters the picture asks for a frame.
  // The loop reads props from a ref; these are only the triggers.
  React.useEffect(() => {
    kick.current()
  }, [status, progress, variant, decoded.img, revealed])

  // The canvas stays mounted after the reveal so it can fade out under the image.
  const showCanvas = !instant
  const showImage = done && Boolean(src) && !decoded.failed
  const imageVisible = instant ? domImage.ok === true : revealed && domImage.ok !== false

  return (
    <div
      ref={rootRef}
      data-slot="image-loader"
      data-loader-state={status}
      data-variant={variant}
      aria-busy={status === "queued" || status === "generating" || undefined}
      className={cn(
        "bg-chatcn-fill rounded-chatcn-lg @container relative isolate w-full overflow-hidden",
        className,
      )}
      style={{ aspectRatio: ratio, ...style }}
      {...props}
    >
      {showCanvas ? (
        <canvas
          ref={canvasRef}
          data-slot="image-loader-canvas"
          // Out of flow even without styles, so resizing the bitmap never resizes the frame.
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            pointerEvents: "none",
          }}
          className={cn(
            "absolute inset-0 size-full",
            "ease-chatcn-out-soft transition-opacity duration-300 motion-reduce:duration-150",
            revealed && "opacity-0",
            (status === "error" || unavailable) && "opacity-40",
          )}
        />
      ) : null}

      {showImage ? (
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          width={width}
          height={height}
          draggable={false}
          decoding="async"
          onLoad={() => setDomImage((s) => (s.ok === true ? s : { src, ok: true }))}
          onError={() => setDomImage({ src, ok: false })}
          data-slot="image-loader-image"
          className={cn(
            "absolute inset-0 size-full object-cover select-none",
            "ease-chatcn-out-soft transition-opacity duration-300 motion-reduce:duration-150",
            imageVisible ? "opacity-100" : "opacity-0",
          )}
        />
      ) : null}

      {status === "queued" || status === "generating" ? (
        <LoaderStatus
          status={status}
          percent={percent}
          queuePosition={queuePosition}
          eta={eta}
          onCancel={onCancel}
        />
      ) : null}

      {status === "error" ? <LoaderError error={error} onRetry={onRetry} /> : null}

      {unavailable && status === "done" ? (
        <div className="text-chatcn-fg-subtle absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center">
          <ImageOffIcon aria-hidden="true" className="size-5" />
          <span className="chatcn-text-12 @max-[159px]:sr-only">Image unavailable</span>
        </div>
      ) : null}

      <span aria-hidden="true" className={HAIRLINE} />
      <span aria-live="polite" className="sr-only">
        {message}
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------------------------------
 * Chrome
 * -----------------------------------------------------------------------------------------------*/

function LoaderStatus({
  status,
  percent,
  queuePosition,
  eta,
  onCancel,
}: {
  status: "queued" | "generating"
  percent?: number
  queuePosition?: number
  eta?: number
  onCancel?: () => void
}) {
  const queued = status === "queued"
  const valueText = queued
    ? queuePosition
      ? `Queued, position ${queuePosition}`
      : "Queued"
    : [
        percent !== undefined ? `${percent}%` : null,
        eta !== undefined ? `about ${formatEta(eta)} left` : null,
      ]
        .filter(Boolean)
        .join(", ") || "Generating"
  return (
    <>
      <span
        role="progressbar"
        aria-label={queued ? "Waiting to generate" : "Generating image"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={queued ? undefined : percent}
        aria-valuetext={valueText}
        className="sr-only"
      />

      {/* Frames under 160 px: a 2 px progress line, or a clock while queued. */}
      <div aria-hidden="true" className="hidden @max-[159px]:contents">
        {queued ? (
          <span className={cn(CHIP, "absolute start-1.5 bottom-1.5 size-5 justify-center")}>
            <ClockIcon className="text-chatcn-fg-subtle size-3" />
          </span>
        ) : percent !== undefined ? (
          <span className="bg-chatcn-alpha-300 absolute inset-x-0 bottom-0 h-0.5">
            <span
              className="bg-chatcn-accent block h-full origin-left transition-transform duration-300 ease-linear motion-reduce:transition-none rtl:origin-right"
              style={{ transform: `scaleX(${percent / 100})` }}
            />
          </span>
        ) : null}
      </div>

      <div
        data-slot="image-loader-status"
        className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-2 @max-[159px]:hidden @min-[320px]:p-3"
      >
        <span
          aria-hidden="true"
          className={cn(CHIP, "chatcn-text-12 min-w-0 gap-1.5 ps-2 pe-2.5 tabular-nums")}
        >
          {queued ? (
            <>
              <ClockIcon className="text-chatcn-fg-subtle size-3 shrink-0" />
              <span className="text-chatcn-fg-muted font-medium">Queued</span>
              {queuePosition ? (
                <span className="text-chatcn-fg-subtle truncate @max-[219px]:hidden">
                  Position {queuePosition}
                </span>
              ) : null}
            </>
          ) : (
            <>
              <ShimmerText className="truncate">Generating</ShimmerText>
              {percent !== undefined ? (
                <span className="text-chatcn-fg-subtle shrink-0">{percent}%</span>
              ) : null}
              {eta !== undefined ? (
                <span className="text-chatcn-fg-subtle shrink-0 @max-[259px]:hidden">
                  <span aria-hidden="true" className="me-1.5">
                    ·
                  </span>
                  <bdi>{formatEta(eta)} left</bdi>
                </span>
              ) : null}
            </>
          )}
        </span>
        {onCancel ? (
          <Tooltip content="Cancel">
            <Button
              size="icon-xs"
              aria-label="Cancel generation"
              onClick={onCancel}
              className={cn(
                CHIP,
                "text-chatcn-fg-muted hover:bg-chatcn-surface hover:text-chatcn-fg size-6 pointer-coarse:size-11",
              )}
            >
              <XIcon />
            </Button>
          </Tooltip>
        ) : null}
      </div>
    </>
  )
}

function LoaderError({ error, onRetry }: { error?: React.ReactNode; onRetry?: () => void }) {
  return (
    <div
      data-slot="image-loader-error"
      className="absolute inset-0 grid place-items-center overflow-hidden p-3 text-center"
    >
      <div className="flex max-w-72 flex-col items-center gap-1">
        <CircleXIcon
          aria-hidden="true"
          className={cn("text-chatcn-red mb-1 size-5", onRetry && "@max-[159px]:hidden")}
        />
        <p className="chatcn-text-13 text-chatcn-fg font-medium text-balance @max-[159px]:sr-only">
          Generation failed
        </p>
        <p className="chatcn-text-12 text-chatcn-fg-muted text-pretty @max-[239px]:sr-only">
          {error ?? "The image service stopped responding. Retry, or try again in a minute."}
        </p>
        {onRetry ? (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={onRetry}
              className="mt-2 @max-[159px]:hidden pointer-coarse:h-11"
            >
              <RotateCcwIcon />
              Retry
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Retry generation"
              onClick={onRetry}
              className="hidden @max-[159px]:inline-flex"
            >
              <RotateCcwIcon className="text-chatcn-red" />
            </Button>
          </>
        ) : null}
      </div>
    </div>
  )
}

export type { ImageLoaderAspectRatio, ImageLoaderProps, ImageLoaderStatus, ImageLoaderVariant }
export { ImageLoader }
