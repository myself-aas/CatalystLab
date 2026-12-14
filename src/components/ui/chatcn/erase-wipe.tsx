"use client"

import { MICRO_EASE } from "@/lib/chatcn-micro"

interface EraseWipeOptions {
  /** The text field being cleared. */
  field: HTMLElement
  /** Clear the value here; it runs once the eraser has passed. */
  onCleared: () => void
  /** Milliseconds. Default scales with the text, 280 to 520. */
  duration?: number
}

/**
 * Clearing the composer as wiping a board. A small eraser enters at the end of the text and
 * sweeps back to the start, and the words disappear behind it as it passes; when it reaches the
 * start it lifts away and the field is empty. Long drafts take a little longer, never more than
 * half a second. Under reduced motion the field just clears.
 */
async function eraseWipe({ field, onCleared, duration }: EraseWipeOptions): Promise<void> {
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  const text = (field as HTMLTextAreaElement).value ?? field.textContent ?? ""
  if (still || !text) {
    onCleared()
    return
  }
  const r = field.getBoundingClientRect()
  const s = getComputedStyle(field)
  const padStart = Number.parseFloat(s.paddingInlineStart) || 0
  const padTop = Number.parseFloat(s.paddingTop) || 0
  const line = Number.parseFloat(s.lineHeight) || 24
  // How far the text reaches: measure it in the field's own font.
  const probe = document.createElement("canvas").getContext("2d")
  if (probe) probe.font = s.font
  const firstLine = text.split("\n")[0] ?? ""
  const multi =
    text.includes("\n") || (probe?.measureText(text).width ?? 0) > r.width - padStart * 2
  const reach = multi
    ? r.width - padStart * 2
    : Math.min(r.width - padStart * 2, probe?.measureText(firstLine).width ?? r.width)
  const rtl = s.direction === "rtl"
  const ms = duration ?? Math.min(520, 280 + reach * 0.6)

  const eraser = document.createElement("div")
  eraser.setAttribute("aria-hidden", "true")
  eraser.className =
    "pointer-events-none fixed z-[2147483000] rounded-[5px] bg-chatcn-card shadow-chatcn-sm border border-chatcn-border-strong"
  const h = Math.min(r.height - padTop, multi ? r.height - padTop * 2 : line + 4)
  const startX = rtl ? r.right - padStart - reach - 7 : r.left + padStart + reach - 7
  Object.assign(eraser.style, {
    left: `${startX}px`,
    top: `${r.top + padTop - 2}px`,
    width: "14px",
    height: `${h}px`,
  })
  document.body.appendChild(eraser)
  const travel = rtl ? reach : -reach
  const sweep = eraser.animate(
    [
      { transform: "translateY(-6px) rotate(-8deg)", opacity: 0, offset: 0 },
      {
        transform: "translateY(0) rotate(0deg)",
        opacity: 1,
        offset: 0.14,
        easing: MICRO_EASE.inOut,
      },
      { transform: `translateX(${travel}px)`, opacity: 1, offset: 0.9 },
      { transform: `translateX(${travel}px) translateY(-6px) rotate(8deg)`, opacity: 0, offset: 1 },
    ],
    { duration: ms + 120, easing: "linear" },
  )
  // The words go behind the eraser: the field is clipped from its end back to its start.
  const from = r.width - padStart - reach
  const to = r.width - padStart
  const inset = (v: number) => (rtl ? `inset(0 0 0 ${v}px)` : `inset(0 ${v}px 0 0)`)
  const wipe = field.animate(
    [
      { clipPath: inset(0), offset: 0 },
      { clipPath: inset(from), offset: 0.14, easing: MICRO_EASE.inOut },
      { clipPath: inset(to), offset: 0.9 },
      { clipPath: inset(to), offset: 1 },
    ],
    { duration: ms + 120, easing: "linear", fill: "forwards" },
  )
  const crumbs = crumble({
    field,
    text: multi ? "" : firstLine,
    eraser,
    rtl,
    padStart,
    padTop,
    line,
    style: s,
  })
  try {
    await sweep.finished
  } catch {
    // Cancelled: clear anyway.
  }
  eraser.remove()
  onCleared()
  wipe.cancel()
  crumbs?.settle()
}

interface Crumb {
  hx: number
  hy: number
  x: number
  y: number
  vx: number
  vy: number
  s: number
  a: number
  t: number
  live: boolean
}

/**
 * The letters crumble under the eraser: the line is drawn into grains of its own ink, and each
 * grain breaks off as the eraser reaches it, kicked along the stroke and up, then falls away and
 * fades below the field like rubbings brushed off a page.
 */
function crumble({
  field,
  text,
  eraser,
  rtl,
  padStart,
  padTop,
  line,
  style,
}: {
  field: HTMLElement
  text: string
  eraser: HTMLElement
  rtl: boolean
  padStart: number
  padTop: number
  line: number
  style: CSSStyleDeclaration
}) {
  if (!text.trim()) return null
  const r = field.getBoundingClientRect()
  const SUB = 2
  const w = Math.ceil(r.width)
  const h = Math.ceil(line + 8)
  const off = document.createElement("canvas")
  off.width = w * SUB
  off.height = h * SUB
  const o = off.getContext("2d", { willReadFrequently: true })
  if (!o) return null
  o.scale(SUB, SUB)
  o.font = style.font
  o.fillStyle = style.color
  o.textBaseline = "middle"
  o.direction = rtl ? "rtl" : "ltr"
  o.textAlign = rtl ? "right" : "left"
  o.fillText(text, rtl ? w - padStart : padStart, h / 2 + 0.5)
  const data = o.getImageData(0, 0, off.width, off.height).data
  const top = r.top + padTop + line / 2 - h / 2
  const grains: Crumb[] = []
  let seed = 11
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0
      for (let j = 0; j < SUB; j++)
        for (let i = 0; i < SUB; i++)
          a += data[((y * SUB + j) * off.width + x * SUB + i) * 4 + 3] ?? 0
      a /= 255 * SUB * SUB
      if (a < 0.35) continue
      grains.push({
        hx: r.left + x + 0.5,
        hy: top + y + 0.5,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        s: 0.8 + rnd() * 0.9,
        a,
        t: rnd(),
        live: false,
      })
    }
  if (!grains.length) return null

  const PAD = 80
  const cv = document.createElement("canvas")
  cv.setAttribute("aria-hidden", "true")
  const dpr = Math.min(3, window.devicePixelRatio || 1)
  const cw = r.width + PAD * 2
  const ch = r.height + PAD * 2
  cv.width = Math.round(cw * dpr)
  cv.height = Math.round(ch * dpr)
  Object.assign(cv.style, {
    position: "fixed",
    left: `${r.left - PAD}px`,
    top: `${r.top - PAD}px`,
    width: `${cw}px`,
    height: `${ch}px`,
    pointerEvents: "none",
    zIndex: "2147482999",
  })
  document.body.appendChild(cv)
  const ctx = cv.getContext("2d")
  if (!ctx) {
    cv.remove()
    return null
  }
  const dir = rtl ? 1 : -1
  let raf = 0
  let last = performance.now()
  let done = false
  const step = (now: number) => {
    const dt = Math.min(0.034, (now - last) / 1000)
    last = now
    ctx.setTransform(dpr, 0, 0, dpr, (PAD - r.left) * dpr, (PAD - r.top) * dpr)
    ctx.clearRect(r.left - PAD, r.top - PAD, cw, ch)
    ctx.fillStyle = style.color
    // Where the eraser's working edge is right now.
    const er = eraser.isConnected ? eraser.getBoundingClientRect() : null
    const edge = er
      ? rtl
        ? er.left
        : er.right
      : rtl
        ? Number.POSITIVE_INFINITY
        : Number.NEGATIVE_INFINITY
    let alive = 0
    for (const g of grains) {
      if (!g.live) {
        const passed = rtl ? g.hx <= edge - g.t * 4 : g.hx >= edge + g.t * 4
        if (!passed) continue
        g.live = true
        g.x = g.hx
        g.y = g.hy
        g.vx = dir * (40 + g.t * 150)
        g.vy = -(30 + ((g.t * 97) % 1) * 120)
      }
      g.vy += 1100 * dt
      g.vx *= Math.exp(-dt * 2.2)
      g.x += g.vx * dt
      g.y += g.vy * dt
      g.a -= dt * (0.9 + g.t * 0.8)
      if (g.a <= 0) continue
      alive++
      ctx.globalAlpha = Math.min(1, g.a)
      ctx.fillRect(g.x - g.s / 2, g.y - g.s / 2, g.s, g.s)
    }
    ctx.globalAlpha = 1
    if (done && !alive) {
      cv.remove()
      return
    }
    raf = requestAnimationFrame(step)
  }
  raf = requestAnimationFrame(step)
  return {
    settle: () => {
      done = true
      // With the eraser gone every grain still waiting breaks off, so nothing lingers.
      window.setTimeout(() => {
        cancelAnimationFrame(raf)
        cv.remove()
      }, 1600)
    },
  }
}

export type { EraseWipeOptions }
export { eraseWipe }
