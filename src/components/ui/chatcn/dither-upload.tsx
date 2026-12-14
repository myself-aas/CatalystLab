"use client"

import * as React from "react"
import { createFrameLoop, NBSP, useFrameLoop, useReducedMotion } from "@/lib/chatcn-micro"
import { cn } from "@/lib/utils"

interface DitherUploadFile {
  name: string
  /** Bytes. */
  size: number
  /** Where to read the picture from: an object URL from `onFiles`, or a same origin address. */
  src: string
  /** Shown once it is up, for example "4032 × 2520". */
  dimensions?: string
}

interface DitherUploadProps extends Omit<React.ComponentProps<"div">, "children"> {
  /** The file being uploaded, or null for the empty zone. */
  file?: DitherUploadFile | null
  /** 0 to 1. At 1 the upload is done. */
  progress?: number
  /** Bytes per second, for the speed and the time left. */
  rate?: number
  /** Called with dropped or picked files. Make an object URL and pass it back as `file.src`. */
  onFiles?: (files: File[]) => void
  /** Called by the X: Remove once it is up, Cancel while it uploads. */
  onRemove?: () => void
  /** Why the upload failed. The picture stays where it got to, with Retry beside the message. */
  error?: string
  onRetry?: () => void
  /** Files the zone turned away: the wrong type, or larger than `maxSize`. */
  onReject?: (files: File[]) => void
  accept?: string
  /** Bytes. Larger files are turned away. */
  maxSize?: number
  /** The line under "Drop an image to upload". */
  hint?: React.ReactNode
  disabled?: boolean
}

/* Ordered dither (Bayer 8 by 8). */
const BAYER8 = (() => {
  const m = [
    [0, 32, 8, 40, 2, 34, 10, 42],
    [48, 16, 56, 24, 50, 18, 58, 26],
    [12, 44, 4, 36, 14, 46, 6, 38],
    [60, 28, 52, 20, 62, 30, 54, 22],
    [3, 35, 11, 43, 1, 33, 9, 41],
    [51, 19, 59, 27, 49, 17, 57, 25],
    [15, 47, 7, 39, 13, 45, 5, 37],
    [63, 31, 55, 23, 61, 29, 53, 21],
  ]
  const out = new Float32Array(64)
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) out[y * 8 + x] = ((m[y]?.[x] ?? 0) + 0.5) / 64
  return out
})()
const bayer = (x: number, y: number) => BAYER8[(y & 7) * 8 + (x & 7)] ?? 0.5

type RGB = [number, number, number]
const INK: RGB = [38, 33, 29]
const PAPER: RGB = [244, 239, 231]

interface Level {
  cell: number
  mode: "mono" | "duo" | "pal" | "rgb" | "full"
}
/* The preview arrives like a progressive scan: 1 bit dither first, then finer, a palette, colour. */
const LEVELS: Level[] = [
  { cell: 10, mode: "mono" },
  { cell: 6, mode: "mono" },
  { cell: 4, mode: "duo" },
  { cell: 3, mode: "pal" },
  { cell: 2, mode: "rgb" },
  { cell: 1, mode: "full" },
]
/** Progress at which each level has fully arrived. */
const EDGES = [0, 0.14, 0.34, 0.54, 0.74, 0.96]

/** A palette of the picture's own colours, picked from a coarse grid of it. */
function paletteOf(base: ImageData): RGB[] {
  const { width: w, height: h, data } = base
  const out: RGB[] = [INK, PAPER]
  for (let gy = 1; gy < 4; gy++)
    for (let gx = 1; gx < 4; gx++) {
      const i = ((Math.floor((gy * h) / 4) * w + Math.floor((gx * w) / 4)) * 4) | 0
      out.push([data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0])
    }
  return out.slice(0, 8)
}

function buildLevel(base: ImageData, { cell, mode }: Level, pal: RGB[]) {
  const { width: w, height: h, data: src } = base
  const out = new ImageData(w, h)
  const d = out.data
  for (let cy = 0; cy < h; cy += cell) {
    for (let cx = 0; cx < w; cx += cell) {
      const si = (Math.min(h - 1, cy + (cell >> 1)) * w + Math.min(w - 1, cx + (cell >> 1))) * 4
      let r = src[si] ?? 0
      let g = src[si + 1] ?? 0
      let b = src[si + 2] ?? 0
      const t = bayer(cx / cell, cy / cell)
      if (mode === "mono" || mode === "duo") {
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
        const l = Math.min(1, Math.max(0, (lum - 0.32) / 0.5))
        const k = mode === "mono" ? (l > t ? 1 : 0) : Math.min(3, Math.floor(l * 3 + t)) / 3
        r = INK[0] + (PAPER[0] - INK[0]) * k
        g = INK[1] + (PAPER[1] - INK[1]) * k
        b = INK[2] + (PAPER[2] - INK[2]) * k
      } else if (mode === "pal") {
        const o = (t - 0.5) * 70
        let best = pal[0] ?? INK
        let bd = Number.POSITIVE_INFINITY
        for (const p of pal) {
          const dd =
            (r + o - p[0]) ** 2 * 0.3 + (g + o - p[1]) ** 2 * 0.59 + (b + o - p[2]) ** 2 * 0.11
          if (dd < bd) {
            bd = dd
            best = p
          }
        }
        ;[r, g, b] = best
      } else if (mode === "rgb") {
        const q = (v: number) => (Math.min(5, Math.floor((v / 255) * 5 + t)) / 5) * 255
        r = q(r)
        g = q(g)
        b = q(b)
      }
      for (let y = cy; y < Math.min(h, cy + cell); y++)
        for (let x = cx; x < Math.min(w, cx + cell); x++) {
          const i = (y * w + x) * 4
          d[i] = r
          d[i + 1] = g
          d[i + 2] = b
          d[i + 3] = 255
        }
    }
  }
  return out
}

function rgbOf(color: string): RGB {
  const c = document.createElement("canvas")
  c.width = c.height = 1
  const x = c.getContext("2d", { willReadFrequently: true })
  if (!x) return [128, 128, 128]
  x.fillStyle = color
  x.fillRect(0, 0, 1, 1)
  const d = x.getImageData(0, 0, 1, 1).data
  return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0]
}
// design-lint-ignore-next-line a resolved token, back as the string a canvas takes
const css = (c: RGB) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

function mb(bytes: number) {
  if (bytes < 1e5) return `${Math.max(1, Math.round(bytes / 1e3))}${NBSP}KB`
  return `${(bytes / 1e6).toFixed(1)}${NBSP}MB`
}

/** Whether a file matches an `accept` list, the way the browser's own picker reads it. */
function accepts(file: File, accept: string) {
  const list = accept
    .split(",")
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean)
  if (!list.length) return true
  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()
  return list.some((a) =>
    a.startsWith(".")
      ? name.endsWith(a)
      : a.endsWith("/*")
        ? type.startsWith(a.slice(0, -1))
        : type === a,
  )
}

/**
 * An image upload where the picture is the progress. Dragging a file over the zone lights a
 * dithered spotlight under the pointer. Drop it and the preview opens from where it landed as a
 * coarse one bit dither, then arrives like a progressive scan: finer cells, a palette of its own
 * colours, then the full photo, each pass sweeping down a scan line as the bytes land. The bar is
 * an ordered dither too, its head dissolving into the track.
 */
function DitherUpload({
  file,
  progress = 0,
  rate,
  onFiles,
  onRemove,
  error,
  onRetry,
  onReject,
  accept = "image/*",
  maxSize,
  hint = maxSize ? `or browse · up to ${mb(maxSize)}` : "or browse your files",
  disabled,
  className,
  ...props
}: DitherUploadProps) {
  const reduced = useReducedMotion()
  const loopRef = useFrameLoop()
  const zoneRef = React.useRef<HTMLDivElement>(null)
  const cvRef = React.useRef<HTMLCanvasElement>(null)
  const barRef = React.useRef<HTMLCanvasElement>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [over, setOver] = React.useState(false)
  const [leaving, setLeaving] = React.useState(false)
  const [shown, setShown] = React.useState(file ?? null)
  // The last drop was turned away, and why. Cleared by the next one.
  const [refused, setRefused] = React.useState("")
  // The picture could not be read (a HEIC outside Safari, a broken file): a plain file tile.
  const [unreadable, setUnreadable] = React.useState(false)
  const st = React.useRef({
    spot: { x: 0, y: 0, a: 0, ta: 0 },
    revealAt: { x: -1, y: -1 },
    reveal: 1,
    q: 0,
    target: 0,
    fade: 1,
    out: 0,
    levels: [] as (HTMLCanvasElement | null)[],
    src: "",
    crawl: false,
  })
  const leaveTimer = React.useRef(0)
  const removeRef = React.useRef(onRemove)
  removeRef.current = onRemove

  const removed = React.useRef<DitherUploadFile | null>(null)
  const leavingRef = React.useRef(false)
  leavingRef.current = leaving
  const fileRef = React.useRef(file)
  fileRef.current = file
  // A new file opens from where it was dropped; the same file keeps its preview.
  React.useEffect(() => {
    const s = st.current
    if (file) {
      if (file.src !== s.src && file.src !== removed.current?.src) {
        s.reveal = 0
        s.q = 0
        s.fade = 1
        s.out = 0
        window.clearTimeout(leaveTimer.current)
        setLeaving(false)
      }
      // The same file again, while it leaves or after, is not a new one until it has been let go.
      if (removed.current?.src !== file.src) setShown(file)
    } else {
      removed.current = null
      if (!leavingRef.current) setShown(null)
    }
  }, [file])
  st.current.target = clamp01(progress)
  st.current.crawl = !!shown && !leaving && !error && progress < 1
  React.useEffect(() => () => window.clearTimeout(leaveTimer.current), [])

  // Builds the preview levels when the picture changes. Keyed by its address, so a parent that
  // makes a new `file` object on every progress tick never rebuilds them.
  const src = shown?.src ?? ""
  const [sized, setSized] = React.useState(true)
  React.useEffect(() => {
    const zone = zoneRef.current
    const s = st.current
    setUnreadable(false)
    s.levels = []
    if (!src || !zone) {
      s.src = ""
      return
    }
    // In a closed panel there is nothing to draw on yet; it builds when the zone has a size.
    if (!sized) {
      s.src = src
      return
    }
    s.src = src
    let cancelled = false
    const img = new Image()
    img.decoding = "async"
    img.src = src
    img
      .decode()
      .then(() => {
        if (cancelled) return
        const W = Math.round(zone.clientWidth)
        const H = Math.round(zone.clientHeight)
        const k = Math.max(2, Math.min(3, window.devicePixelRatio || 1))
        // Cover fit, like the picture would sit in the zone.
        const cover = (cw: number, ch: number) => {
          const c = document.createElement("canvas")
          c.width = cw
          c.height = ch
          const x = c.getContext("2d", { willReadFrequently: true })
          if (!x) return c
          const s0 = Math.max(cw / img.naturalWidth, ch / img.naturalHeight)
          const dw = img.naturalWidth * s0
          const dh = img.naturalHeight * s0
          x.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh)
          return c
        }
        const hi = cover(Math.round(W * k), Math.round(H * k))
        const lo = cover(W, H)
        const base = lo.getContext("2d", { willReadFrequently: true })?.getImageData(0, 0, W, H)
        if (!base) return
        const pal = paletteOf(base)
        // One level per task, so a picture landing never holds up the page.
        const levels: HTMLCanvasElement[] = []
        const next = () => {
          if (cancelled) return
          const L = LEVELS[levels.length]
          if (!L) {
            s.levels = levels
            loopRef.current?.wake()
            return
          }
          if (L.mode === "full") levels.push(hi)
          else {
            const c = document.createElement("canvas")
            c.width = W
            c.height = H
            c.getContext("2d")?.putImageData(buildLevel(base, L, pal), 0, 0)
            levels.push(c)
          }
          window.setTimeout(next, 0)
        }
        next()
      })
      .catch(() => {
        if (cancelled) return
        s.levels = []
        setUnreadable(true)
      })
    return () => {
      cancelled = true
    }
  }, [src, sized, loopRef])

  React.useEffect(() => {
    const zone = zoneRef.current
    const cv = cvRef.current
    const ctx = cv?.getContext("2d")
    if (!zone || !cv || !ctx) return
    let last = performance.now()
    let colors = {
      ink: [28, 26, 23] as RGB,
      dot: [210, 205, 198] as RGB,
      track: [230, 225, 217] as RGB,
    }
    let colorsAt = -1e9
    // Measured when it changes, never per frame: a frame must not force a layout.
    const box = { W: 0, H: 0, bar: 0 }
    const measure = () => {
      box.W = zone.clientWidth
      box.H = zone.clientHeight
      box.bar = barRef.current?.clientWidth ?? 0
      setSized(box.W > 0 && box.H > 0)
    }
    measure()
    const frame = (now: number): boolean => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const s = st.current
      if (now - colorsAt > 1000) {
        colorsAt = now
        const cs = getComputedStyle(zone)
        colors = {
          ink: rgbOf(cs.getPropertyValue("--chatcn-fg").trim() || "black"),
          dot: rgbOf(cs.getPropertyValue("--chatcn-border-strong").trim() || "silver"),
          track: rgbOf(cs.getPropertyValue("--chatcn-fill").trim() || "gainsboro"),
        }
      }
      const { W, H } = box
      if (!W || !H) return false
      const dpr = Math.min(3, window.devicePixelRatio || 1)
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
        cv.width = Math.round(W * dpr)
        cv.height = Math.round(H * dpr)
      }
      s.spot.a += (s.spot.ta - s.spot.a) * Math.min(1, dt * 10)

      // The preview follows progress closely; on remove it scans back down and fades.
      const ready = s.levels.length === LEVELS.length
      if (s.out) {
        const k = clamp01((now - s.out) / 520)
        s.q *= 1 - k * 0.2
        s.fade = 1 - clamp01((now - s.out - 380) / 260)
      } else if (ready) {
        s.q += (s.target - s.q) * Math.min(1, dt * (reduced ? 60 : 12))
        s.reveal = reduced ? 1 : Math.min(1, s.reveal + dt / 0.35)
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)
      const showPhoto = ready && s.src
      if (!showPhoto || s.reveal < 1 || s.fade < 1) {
        // The empty zone: a quiet grid of dots; a file over it lights a dithered spotlight.
        const C = 4
        ctx.fillStyle = css(colors.dot)
        const lit: [number, number][] = []
        for (let cy = 0; cy < H / C; cy++)
          for (let cx = 0; cx < W / C; cx++) {
            const x = cx * C + C / 2
            const y = cy * C + C / 2
            const glow =
              s.spot.a * clamp01(1 - Math.hypot(x - s.spot.x, y - s.spot.y) / 120) ** 1.6 * 0.85
            if (glow > bayer(cx, cy)) lit.push([cx, cy])
            else if ((cx & 1) === 0 && (cy & 1) === 0) ctx.fillRect(x - 0.7, y - 0.7, 1.4, 1.4)
          }
        ctx.fillStyle = css(colors.ink)
        for (const [cx, cy] of lit) ctx.fillRect(cx * C + 0.6, cy * C + 0.6, C - 1.2, C - 1.2)
      }
      if (showPhoto) {
        ctx.save()
        ctx.globalAlpha = s.fade
        if (s.reveal < 1) {
          const ox = s.revealAt.x < 0 ? W / 2 : s.revealAt.x
          const oy = s.revealAt.y < 0 ? H / 2 : s.revealAt.y
          ctx.beginPath()
          ctx.arc(ox, oy, Math.hypot(W, H) * (1 - (1 - s.reveal) ** 3), 0, Math.PI * 2)
          ctx.clip()
        }
        let lv = 0
        while (lv < EDGES.length - 1 && s.q >= (EDGES[lv + 1] ?? 1)) lv++
        const cur = s.levels[lv]
        if (cur) {
          ctx.imageSmoothingEnabled = lv === 5
          ctx.drawImage(cur, 0, 0, W, H)
        }
        const next = s.levels[lv + 1]
        if (lv < 5 && next) {
          const e0 = EDGES[lv] ?? 0
          const e1 = EDGES[lv + 1] ?? 1
          const y = Math.round(clamp01((s.q - e0) / (e1 - e0)) * H)
          if (y > 0) {
            ctx.imageSmoothingEnabled = lv + 1 === 5
            ctx.drawImage(next, 0, 0, next.width, (y / H) * next.height, 0, 0, W, y)
            // The scan line where the new bytes are landing.
            if (s.crawl) {
              // design-lint-ignore-next-line light on a photograph
              ctx.fillStyle = "rgba(255,255,255,0.75)"
              ctx.fillRect(0, y - 0.5, W, 1)
            }
          }
        }
        ctx.restore()
      }

      // The bar: an ordered dither fill whose head dissolves into the track.
      const bar = barRef.current
      const bctx = bar?.getContext("2d")
      if (bar && bctx) {
        const BW = box.bar
        const BH = 8
        if (bar.width !== Math.round(BW * dpr)) {
          bar.width = Math.round(BW * dpr)
          bar.height = Math.round(BH * dpr)
        }
        bctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        bctx.clearRect(0, 0, BW, BH)
        const C = 2
        const head = s.target * BW
        const crawl = reduced || !s.crawl ? 0 : Math.floor((now / 1000) * 16)
        const done = s.target >= 1
        for (let cy = 0; cy < BH / C; cy++)
          for (let cx = 0; cx < BW / C; cx++) {
            const on = done || (head - cx * C) / 30 + 0.15 > bayer(cx - crawl, cy)
            bctx.fillStyle = css(on ? colors.ink : colors.track)
            bctx.fillRect(cx * C, cy * C, C, C)
          }
      }
      return (
        s.out > 0 ||
        Math.abs(s.spot.a - s.spot.ta) > 0.01 ||
        (s.crawl && !reduced) ||
        (ready && (s.reveal < 1 || Math.abs(s.target - s.q) > 0.001))
      )
    }
    const loop = createFrameLoop(zone, frame)
    loopRef.current = loop
    const ro = new ResizeObserver(() => {
      measure()
      loop.wake()
    })
    ro.observe(zone)
    if (barRef.current) ro.observe(barRef.current)
    return () => {
      ro.disconnect()
      loop.stop()
    }
  }, [reduced, loopRef])

  const local = (e: { clientX: number; clientY: number }) => {
    const r = zoneRef.current?.getBoundingClientRect()
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : { x: 0, y: 0 }
  }
  const empty = !shown
  const failed = !!shown && !!error && !leaving
  const done = !!shown && progress >= 1 && !leaving && !failed
  const busy = !!shown && !leaving

  // Only what the zone takes reaches `onFiles`; the rest is named here and handed to `onReject`.
  const take = (all: File[]) => {
    const wrongType = all.filter((f) => !accepts(f, accept))
    const tooBig = all.filter((f) => accepts(f, accept) && maxSize != null && f.size > maxSize)
    const good = all.filter((f) => !wrongType.includes(f) && !tooBig.includes(f))
    if (wrongType.length || tooBig.length) onReject?.([...wrongType, ...tooBig])
    if (good.length) {
      setRefused("")
      onFiles?.(good)
    } else if (tooBig.length) setRefused(`That file is over ${mb(maxSize ?? 0)}`)
    else if (wrongType.length) setRefused("That file is not an image")
  }
  const leave = () => {
    // One removal per file, however fast the clicks come.
    if (leavingRef.current || !shown || removed.current?.src === shown.src) return
    removed.current = shown
    leavingRef.current = true
    const end = () => {
      st.current.out = 0
      st.current.q = 0
      st.current.fade = 1
      setLeaving(false)
      setShown(null)
      // A parent that keeps the file gets it back, once it has had time to let it go.
      const kept = fileRef.current
      if (kept)
        leaveTimer.current = window.setTimeout(() => {
          if (fileRef.current?.src !== kept.src) return
          removed.current = null
          setShown(fileRef.current)
        }, 2000)
    }
    if (!reduced) {
      st.current.out = performance.now()
      setLeaving(true)
      leaveTimer.current = window.setTimeout(end, 660)
    }
    // At once: cancelling must stop the upload now, not when the picture has faded.
    removeRef.current?.()
    if (reduced) {
      leavingRef.current = false
      const kept = fileRef.current
      leaveTimer.current = window.setTimeout(() => {
        if (kept && fileRef.current?.src === kept.src) removed.current = null
      }, 2000)
    }
  }
  const status = failed
    ? error
    : done
      ? `${shown?.name ?? "File"} uploaded`
      : busy
        ? `Uploading ${shown?.name ?? "file"}`
        : refused

  return (
    <div
      data-slot="dither-upload"
      data-state={empty ? "empty" : failed ? "error" : done ? "done" : "uploading"}
      className={cn(
        "bg-chatcn-card rounded-chatcn-xl shadow-chatcn-md border-chatcn-border w-full border p-3",
        className,
      )}
      {...props}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a drop target; the button inside picks a file */}
      <div
        ref={zoneRef}
        data-dither-zone=""
        onDragOver={(e) => {
          // Always ours, busy or not: a drop nobody takes makes the browser open the file instead.
          e.preventDefault()
          const open = empty && !disabled
          if (e.dataTransfer) e.dataTransfer.dropEffect = open ? "copy" : "none"
          if (!open) return
          const p = local(e)
          st.current.spot = { ...st.current.spot, x: p.x, y: p.y, ta: 1 }
          setOver(true)
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
          st.current.spot.ta = 0
          setOver(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          st.current.spot.ta = 0
          setOver(false)
          if (!empty || disabled) return
          st.current.revealAt = local(e)
          const files = Array.from(e.dataTransfer?.files ?? [])
          if (files.length) take(files)
        }}
        className={cn(
          "bg-chatcn-bg-subtle rounded-chatcn-lg has-[button:focus-visible]:shadow-chatcn-input-focus relative aspect-[16/10] w-full overflow-hidden",
        )}
      >
        <canvas ref={cvRef} aria-hidden className="absolute inset-0 size-full" />
        {empty ? (
          <button
            type="button"
            aria-label="Upload an image"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            className="absolute inset-0 z-10 cursor-pointer outline-none disabled:cursor-not-allowed"
          />
        ) : null}
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
          <rect
            x="0.75"
            y="0.75"
            rx="13"
            className={cn(
              "h-[calc(100%-1.5px)] w-[calc(100%-1.5px)] fill-none transition-[stroke,stroke-width] duration-200",
              busy
                ? "stroke-chatcn-border stroke-1"
                : over
                  ? "stroke-chatcn-fg stroke-[1.5] motion-safe:animate-[dither-upload-march_0.6s_linear_infinite]"
                  : "stroke-chatcn-border-strong stroke-[1.5]",
            )}
            style={{ strokeDasharray: busy ? "none" : "6 6" }}
          />
        </svg>
        <div
          aria-hidden={busy || undefined}
          className={cn(
            "pointer-events-none absolute inset-0 flex flex-col items-center justify-center transition-[opacity,filter,transform] duration-300 ease-[var(--chatcn-ease-out)]",
            busy && "scale-[0.96] opacity-0 blur-[4px] duration-200",
          )}
        >
          <span className="bg-chatcn-card text-chatcn-fg shadow-chatcn-sm rounded-chatcn-lg mb-3.5 grid size-12 place-items-center">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 15V4.5M7.5 9 12 4.5 16.5 9M4.5 14.5v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" />
            </svg>
          </span>
          <span className="bg-chatcn-bg-subtle text-chatcn-fg chatcn-text-15 rounded-chatcn-xs px-1.5 font-semibold tracking-tight">
            {over ? "Drop to upload" : "Drop an image to upload"}
          </span>
          <span
            className={cn(
              "bg-chatcn-bg-subtle chatcn-text-13 rounded-chatcn-xs mt-1.5 px-1.5",
              refused ? "text-chatcn-red" : "text-chatcn-fg-muted",
            )}
          >
            {refused || hint}
          </span>
        </div>
        {busy && unreadable ? (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <span className="bg-chatcn-card text-chatcn-fg-muted shadow-chatcn-sm rounded-chatcn-lg chatcn-text-13 px-3 py-2 font-medium">
              No preview for this file
            </span>
          </div>
        ) : null}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          if (files.length) {
            st.current.revealAt = { x: -1, y: -1 }
            take(files)
          }
          e.target.value = ""
        }}
      />
      <div
        className="grid transition-[grid-template-rows,opacity] duration-300 ease-[var(--chatcn-ease-out)]"
        style={{ gridTemplateRows: busy ? "1fr" : "0fr", opacity: busy ? 1 : 0 }}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="px-1 pt-3.5 pb-1">
            <div className="flex h-[22px] items-center justify-between gap-3">
              <div className="text-chatcn-fg chatcn-text-14 min-w-0 truncate font-mono font-medium">
                {shown?.name}
              </div>
              {!done && !failed && rate && shown ? (
                <span className="text-chatcn-fg-muted chatcn-text-13 ms-auto shrink-0 whitespace-nowrap tabular-nums">
                  {(rate / 1e6).toFixed(1)}
                  {NBSP}MB/s ·{" "}
                  {Math.max(1, Math.ceil(((1 - progress) * shown.size) / Math.max(rate, 1)))}
                  {NBSP}s left
                </span>
              ) : null}
              {busy && onRemove ? (
                <button
                  type="button"
                  aria-label={`${done || failed ? "Remove" : "Cancel upload of"} ${shown?.name ?? "file"}`}
                  onClick={leave}
                  className="text-chatcn-fg-muted bg-chatcn-fill hover:bg-chatcn-fill-hover rounded-chatcn-sm focus-visible:shadow-chatcn-input-focus relative -me-1 grid size-7 shrink-0 place-items-center transition-[background-color,transform] outline-none after:absolute after:-inset-2 active:scale-[0.94]"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
                  </svg>
                </button>
              ) : null}
            </div>
            <div className="mt-1.5 mb-3 flex h-[18px] items-center">
              {failed ? (
                <span className="chatcn-text-13 flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="text-chatcn-red min-w-0 truncate">{error}</span>
                  {onRetry ? (
                    <button
                      type="button"
                      onClick={onRetry}
                      className="text-chatcn-fg focus-visible:shadow-chatcn-input-focus rounded-chatcn-xs relative shrink-0 font-medium underline underline-offset-2 outline-none after:absolute after:-inset-x-1 after:-inset-y-2"
                    >
                      Retry
                    </button>
                  ) : null}
                </span>
              ) : done ? (
                <span className="text-chatcn-green chatcn-text-13 inline-flex items-center gap-1.5 tabular-nums motion-safe:animate-[chatcn-rise_320ms_var(--chatcn-ease-out)_100ms_both]">
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path
                      d="m5 12.5 4.5 4.5L19 7.5"
                      pathLength={1}
                      strokeDasharray="1"
                      className="motion-safe:animate-[dither-upload-draw_340ms_var(--chatcn-ease-out)_160ms_both]"
                    />
                  </svg>
                  Uploaded · {shown ? mb(shown.size) : ""}
                  {shown?.dimensions ? ` · ${shown.dimensions}` : ""}
                </span>
              ) : shown ? (
                <span className="text-chatcn-fg-muted chatcn-text-13 tabular-nums">
                  {mb(progress * shown.size)} of {mb(shown.size)}
                </span>
              ) : null}
            </div>
            <div
              role="progressbar"
              aria-label="Upload progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(clamp01(progress) * 100)}
              aria-hidden={!busy || undefined}
            >
              <canvas ref={barRef} aria-hidden className="block h-2 w-full" />
            </div>
          </div>
        </div>
      </div>
      {/* Said once per change, not on every byte. */}
      <span role="status" className="sr-only">
        {status}
      </span>
      <style>{`@keyframes dither-upload-march{to{stroke-dashoffset:-12}}@keyframes dither-upload-draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}`}</style>
    </div>
  )
}

export type { DitherUploadFile, DitherUploadProps }
export { DitherUpload }
